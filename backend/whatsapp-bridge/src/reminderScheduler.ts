import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { config } from './config.js';
import { getStatus, phoneToJid, sendPayload } from './connection.js';
import { sendQueue, maskPhone, type QueueRecipient } from './sendQueue.js';
import { fetchMessageBrand, normalizePhone, buildReminderMessageText } from './taskMessage.js';

export type ReminderSettings = {
  enabled: boolean;
  hours_before: number[];
  send_whatsapp: boolean;
  send_push: boolean;
  quiet_hours_start: number;
  quiet_hours_end: number;
  reminder_template: string;
};

type TaskRow = {
  id: number;
  title: string;
  description?: string | null;
  has_deadline: boolean;
  deadline_date: string | null;
  assigned_to: string[] | string | null;
  tracking: Record<string, { status?: string }> | null;
  bonus_points?: number | null;
};

type MemberRow = {
  id: number;
  full_name: string;
  phone: string | null;
  work_status: string | null;
  push_subscription?: unknown;
};

/** Returns current hour (0-23) in Africa/Cairo timezone. */
export function getCairoHour(now: Date = new Date()): number {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Cairo',
    hour: '2-digit',
    hourCycle: 'h23',
  }).format(now);
  const hour = Number(formatted);
  return Number.isFinite(hour) ? hour % 24 : now.getUTCHours();
}

/** Checks if `hour` falls inside [start, end), supporting wrap-around like 23 -> 8. */
export function isWithinQuietHours(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

/** Parses YYYY-MM-DD (treated as 23:59 Cairo = 21:59 UTC) or full ISO timestamp. */
export function parseDeadlineTimestamp(raw: string | null | undefined): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const parsed = Date.parse(`${trimmed}T23:59:00+02:00`);
    return Number.isFinite(parsed) ? parsed : null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Matches the smallest active reminder window whose threshold has been crossed
 * while the deadline is still in the future.
 */
export function matchReminderWindow(
  deadlineRaw: string | null | undefined,
  nowMs: number,
  hoursBefore: readonly number[],
): number | null {
  const deadlineMs = parseDeadlineTimestamp(deadlineRaw);
  if (!deadlineMs || deadlineMs <= nowMs) return null;
  const remainingHours = (deadlineMs - nowMs) / 3_600_000;
  const sorted = [...hoursBefore].filter((h) => Number.isFinite(h) && h > 0).sort((a, b) => a - b);
  for (const windowHours of sorted) {
    if (remainingHours <= windowHours) return windowHours;
  }
  return null;
}

/** Returns current YYYY-MM-DD date in Africa/Cairo timezone. */
export function getCairoDateString(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? String(now.getUTCFullYear());
  const month = parts.find((p) => p.type === 'month')?.value ?? String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = parts.find((p) => p.type === 'day')?.value ?? String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/** Excludes members who currently hold an approved leave request. */
export function filterMembersOnLeave<T extends { id: number }>(
  members: readonly T[],
  activeLeaveMemberIds: ReadonlySet<number>,
): { eligible: T[]; skippedOnLeave: number } {
  if (activeLeaveMemberIds.size === 0) {
    return { eligible: [...members], skippedOnLeave: 0 };
  }
  const eligible: T[] = [];
  let skippedOnLeave = 0;
  for (const m of members) {
    if (activeLeaveMemberIds.has(m.id)) {
      skippedOnLeave += 1;
    } else {
      eligible.push(m);
    }
  }
  return { eligible, skippedOnLeave };
}

export type ReminderSweepResult = {
  skippedReason?: string;
  tasksScanned: number;
  whatsappQueued: number;
  pushSent: number;
  skippedOnLeave: number;
  errors: string[];
};

export async function runReminderSweep(
  client: SupabaseClient,
  options: { ignoreQuietHours?: boolean; ignoreEnabled?: boolean; pushAuthHeader?: string } = {},
): Promise<ReminderSweepResult> {
  const errors: string[] = [];
  const { data: settingsData, error: settingsErr } = await client.rpc('get_reminder_settings');
  if (settingsErr || !settingsData || typeof settingsData !== 'object') {
    return { skippedReason: 'تعذر قراءة إعدادات التذكيرات (تأكد من تطبيق هجرة 0029).', tasksScanned: 0, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }
  const settings = settingsData as ReminderSettings;
  if (!options.ignoreEnabled && !settings.enabled) {
    return { skippedReason: 'التذكيرات التلقائية غير مفعّلة.', tasksScanned: 0, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }

  const now = new Date();
  const cairoHour = getCairoHour(now);
  if (!options.ignoreQuietHours && isWithinQuietHours(cairoHour, settings.quiet_hours_start, settings.quiet_hours_end)) {
    return { skippedReason: 'داخل ساعات الهدوء.', tasksScanned: 0, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }

  const hoursBefore = Array.isArray(settings.hours_before) && settings.hours_before.length > 0 ? settings.hours_before : [24, 3];
  const { data: tasksData, error: tasksErr } = await client
    .from('tasks')
    .select('id,title,description,has_deadline,deadline_date,assigned_to,tracking,bonus_points')
    .eq('has_deadline', true);
  if (tasksErr || !Array.isArray(tasksData)) {
    return { skippedReason: 'تعذر قراءة المهام.', tasksScanned: 0, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }

  const nowMs = now.getTime();
  const candidates: Array<{ task: TaskRow; windowHours: number }> = [];
  for (const task of tasksData as TaskRow[]) {
    if (task.title?.startsWith('[[WASLA_')) continue;
    const matched = matchReminderWindow(task.deadline_date, nowMs, hoursBefore);
    if (matched !== null) candidates.push({ task, windowHours: matched });
  }

  if (candidates.length === 0) {
    return { tasksScanned: tasksData.length, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }

  const { data: membersData, error: membersErr } = await client
    .from('members')
    .select('id,full_name,phone,work_status,push_subscription')
    .neq('work_status', 'inactive');
  if (membersErr || !Array.isArray(membersData)) {
    return { skippedReason: 'تعذر قراءة الأعضاء.', tasksScanned: tasksData.length, whatsappQueued: 0, pushSent: 0, skippedOnLeave: 0, errors: [] };
  }

  // Fetch members currently on approved leave (gracefully no-ops if migration 0036 not yet applied)
  const activeLeaveIds = new Set<number>();
  try {
    const { data: leavesData } = await client.rpc('get_active_leaves', { p_date: getCairoDateString(now) });
    if (Array.isArray(leavesData)) {
      for (const row of leavesData as Array<{ member_id?: number }>) {
        if (typeof row.member_id === 'number') activeLeaveIds.add(row.member_id);
      }
    }
  } catch {
    // Fallback: DB-level claim_task_reminder() guard still enforces leave pause
  }

  const { eligible: activeMembers, skippedOnLeave } = filterMembersOnLeave(
    membersData as MemberRow[],
    activeLeaveIds,
  );
  const brand = await fetchMessageBrand(client);
  const waStatus = getStatus();
  const canSendWhatsApp = settings.send_whatsapp && (waStatus.dryRun || (waStatus.enabled && waStatus.connected));
  let whatsappQueued = 0;
  let pushSent = 0;

  for (const { task, windowHours } of candidates) {
    const assignedSet = task.assigned_to === 'ALL'
      ? null
      : new Set((Array.isArray(task.assigned_to) ? task.assigned_to : []).map(String));
    const tracking = task.tracking ?? {};

    const pendingMembers = activeMembers.filter((m) => {
      if (assignedSet && !assignedSet.has(String(m.id))) return false;
      const st = tracking[String(m.id)]?.status;
      return st !== 'under_review' && st !== 'approved';
    });

    if (pendingMembers.length === 0) continue;

    // 1. WhatsApp reminders
    if (canSendWhatsApp) {
      const recipients: QueueRecipient[] = [];
      for (const member of pendingMembers) {
        const phone = member.phone ? normalizePhone(member.phone) : null;
        if (!phone) continue;
        const { data: claimed } = await client.rpc('claim_task_reminder', {
          p_task_id: task.id,
          p_member_id: member.id,
          p_window_hours: windowHours,
          p_channel: 'whatsapp',
        });
        if (claimed !== true) continue;

        const text = buildReminderMessageText(member, task, windowHours, config.publicWebUrl, brand, settings.reminder_template);
        recipients.push({
          memberId: member.id,
          recipientType: 'member',
          recipientName: member.full_name,
          jid: phoneToJid(phone),
          phoneMasked: maskPhone(phone),
          text,
        });
      }

      if (recipients.length > 0) {
        whatsappQueued += recipients.length;
        await sendQueue.enqueueCampaign(
          client,
          {
            kind: 'reminder',
            sourceTaskId: task.id,
            title: `تذكير تلقائي (${windowHours}س): ${task.title}`,
            templateSource: settings.reminder_template?.trim() ? 'saved' : 'default',
            templateBody: settings.reminder_template ?? '',
            targetType: 'members',
            createdByEmail: 'system:reminder-scheduler',
          },
          recipients,
          sendPayload,
          {
            minDelayMs: config.minDelayMs,
            maxDelayMs: config.maxDelayMs,
            cooldownEvery: config.cooldownEvery,
            cooldownMs: config.cooldownMs,
            dryRun: config.dryRun,
          },
        );
      }
    }

    // 2. Push reminders (via Supabase push-notify Edge Function when auth available)
    if (settings.send_push && (options.pushAuthHeader || config.reminderCronSecret)) {
      const pushMemberIds: number[] = [];
      for (const member of pendingMembers) {
        if (!member.push_subscription) continue;
        const { data: claimed } = await client.rpc('claim_task_reminder', {
          p_task_id: task.id,
          p_member_id: member.id,
          p_window_hours: windowHours,
          p_channel: 'push',
        });
        if (claimed === true) pushMemberIds.push(member.id);
      }

      for (let i = 0; i < pushMemberIds.length; i += 50) {
        const chunk = pushMemberIds.slice(i, i + 50);
        try {
          const headers: Record<string, string> = {
            'Content-Type': 'application/json',
            apikey: config.supabaseAnonKey,
            Origin: config.publicWebUrl,
          };
          if (options.pushAuthHeader) headers.Authorization = options.pushAuthHeader;
          if (config.reminderCronSecret) headers['x-reminder-secret'] = config.reminderCronSecret;
          const resp = await fetch(`${config.supabaseUrl}/functions/v1/push-notify`, {
            method: 'POST',
            headers,
            body: JSON.stringify({
              title: `تذكير: ${task.title}`.slice(0, 120),
              body: `متبقي أقل من ${windowHours} ساعة على الموعد النهائي لتسليم المهمة.`.slice(0, 500),
              memberIds: chunk,
              url: '/portal',
            }),
          });
          if (resp.ok) {
            const payload = (await resp.json()) as { sent?: number };
            pushSent += Number(payload.sent ?? 0);
          } else {
            errors.push(`Push HTTP ${resp.status} لمهمة #${task.id}`);
          }
        } catch (err) {
          errors.push(`Push error: ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }
  }

  return { tasksScanned: tasksData.length, whatsappQueued, pushSent, skippedOnLeave, errors };
}

let schedulerTimer: NodeJS.Timeout | null = null;
let sweeping = false;

export function isReminderSchedulerReady(): boolean {
  return Boolean(config.supabaseUrl && config.supabaseServiceRoleKey);
}

export function startReminderScheduler(): boolean {
  if (!isReminderSchedulerReady()) {
    console.info('WhatsApp QR bridge: reminder scheduler idle (SUPABASE_SERVICE_ROLE_KEY not configured).');
    return false;
  }
  if (schedulerTimer) return true;
  const serviceClient = createClient(config.supabaseUrl, config.supabaseServiceRoleKey, {
    auth: { persistSession: false },
  });

  const tick = async () => {
    if (sweeping) return;
    sweeping = true;
    try {
      const res = await runReminderSweep(serviceClient);
      if (res.whatsappQueued > 0 || res.pushSent > 0 || res.skippedOnLeave > 0 || res.errors.length > 0) {
        console.info(`Reminder sweep: scanned=${res.tasksScanned} wa=${res.whatsappQueued} push=${res.pushSent} skippedOnLeave=${res.skippedOnLeave} errors=${res.errors.length}`);
      }
    } catch (err) {
      console.error('Reminder sweep error:', err instanceof Error ? err.message : err);
    } finally {
      sweeping = false;
    }
  };

  schedulerTimer = setInterval(() => { void tick(); }, config.reminderPollMs);
  console.info(`WhatsApp QR bridge: reminder scheduler active (every ${Math.round(config.reminderPollMs / 1000)}s).`);
  return true;
}
