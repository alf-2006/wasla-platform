import { createClient } from '@supabase/supabase-js';
import { config } from './config.js';
import type { AdminRequest } from './adminAuth.js';
import {
  announcementMessageValues,
  DEFAULT_TEMPLATES,
  renderTemplate,
  resolveTemplate,
  taskMessageValues,
  TEMPLATE_MAX_LENGTH,
  type MessageKind,
} from './messageTemplate.js';

type TaskRecord = {
  id: number;
  title: string;
  description?: string | null;
  has_deadline: boolean;
  deadline_date: string | null;
  assigned_to: string[] | string | null;
  bonus_points?: number | null;
  target_team_ids?: Array<number | string> | null;
};
type MemberRecord = { id: number; full_name: string; phone: string | null; work_status: string | null };
type AnnouncementRecord = { id: number; title: string; content: string; priority: string };
type SupabaseLike = { rpc: (fn: string) => PromiseLike<{ data: unknown; error: unknown }> };

/** هوية المنصة المستخدمة في نص الرسائل — بتتقري من get_platform_settings (هجرة 0024). */
export type MessageBrand = { short_name: string; admin_signature: string };
export const DEFAULT_MESSAGE_BRAND: MessageBrand = Object.freeze({ short_name: 'الفريق', admin_signature: 'الإدارة' });

/** مميزات الخدمة — لوحة الإدارة بتقراها من /health و /v1/status عشان تعرف المزايا المدعومة. */
export const BRIDGE_FEATURES = Object.freeze([
  'message-templates',
  'task-details',
  'delivery-queue',
  'groups',
  'media-attachments',
  'auto-reconnect',
  'reminders',
]);

export const DEFAULT_REMINDER_TEMPLATE = [
  'تذكير سريع يا {الاسم_الأول} ⏰،',
  '',
  'المهمة *«{عنوان_المهمة}»* على منصة {اسم_المنصة} قرب موعد تسليمها:',
  '📅 *الموعد النهائي:* {الموعد_النهائي}',
  '🎁 *بونص المهمة بعد الاعتماد:* {البونص}',
  '',
  'من فضلك ادخل على البوابة وسلم شغلك قبل الموعد:',
  '🔗 {رابط_البوابة}',
  '',
  'بالتوفيق،',
  'فريق {توقيع_الإدارة}.',
].join('\n');

function cleanText(value: unknown, fallback: string, max: number) {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return trimmed ? trimmed.slice(0, max) : fallback;
}

export function brandFromSettings(raw: unknown): MessageBrand {
  const settings = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    short_name: cleanText(settings.short_name, DEFAULT_MESSAGE_BRAND.short_name, 40),
    admin_signature: cleanText(settings.admin_signature, DEFAULT_MESSAGE_BRAND.admin_signature, 80),
  };
}

/** لو الهجرة مش متطبقة أو حصل خطأ، الرسائل بتطلع بالهوية الافتراضية بدل ما تفشل. */
export async function fetchMessageBrand(client: SupabaseLike): Promise<MessageBrand> {
  try {
    const { data, error } = await client.rpc('get_platform_settings');
    return error ? DEFAULT_MESSAGE_BRAND : brandFromSettings(data);
  } catch {
    return DEFAULT_MESSAGE_BRAND;
  }
}

const TEMPLATE_KEYS: Readonly<Record<MessageKind, string>> = { task: 'whatsapp_task', announcement: 'whatsapp_announcement' };

/**
 * القالب الأساسي المحفوظ من الإعدادات (هجرة 0027). '' = القالب المدمج.
 * لو الهجرة مش متطبقة أو المسؤول مش قادر يقرا، بنرجع '' فالرسالة بتطلع بالقالب المدمج بدل ما تفشل.
 */
export async function fetchStoredTemplate(client: SupabaseLike, kind: MessageKind): Promise<string> {
  try {
    const { data, error } = await client.rpc('get_message_templates');
    if (error || !data || typeof data !== 'object') return '';
    const value = (data as Record<string, unknown>)[TEMPLATE_KEYS[kind]];
    return typeof value === 'string' ? value : '';
  } catch {
    return '';
  }
}

/**
 * نص الرسالة المعدّلة وقت الإرسال (اختياري).
 * undefined/null/'' = استخدم القالب المحفوظ. أي حاجة غير نص أو أطول من الحد = خطأ واضح.
 */
export function parseCustomTemplate(value: unknown): { ok: true; template: string } | { ok: false; error: string } {
  if (value === undefined || value === null) return { ok: true, template: '' };
  if (typeof value !== 'string') return { ok: false, error: 'نص الرسالة لازم يكون نص.' };
  if (Array.from(value).length > TEMPLATE_MAX_LENGTH) return { ok: false, error: `نص الرسالة لازم ميزيدش عن ${TEMPLATE_MAX_LENGTH} حرف.` };
  return { ok: true, template: value };
}

export function normalizePhone(raw: string) {
  let digits = raw.replace(/\D/g, '');
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('01') && digits.length === 11) digits = `20${digits.slice(1)}`;
  return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
}

/** رسالة المهمة بالقالب (المعدّل أو المحفوظ أو الأساسي) — نفس المحرك اللي بتستخدمه معاينة لوحة الإدارة. */
export function buildTaskMessageText(
  member: Pick<MemberRecord, 'full_name'>,
  task: Pick<TaskRecord, 'title' | 'has_deadline' | 'deadline_date' | 'bonus_points'> & { description?: string | null },
  baseUrl: string,
  brand: MessageBrand = DEFAULT_MESSAGE_BRAND,
  template: string = DEFAULT_TEMPLATES.task,
  teamNames: readonly string[] = [],
) {
  return renderTemplate(resolveTemplate('task', template), taskMessageValues(member.full_name, task, brand, baseUrl, teamNames));
}

export function buildAnnouncementMessageText(
  member: Pick<MemberRecord, 'full_name'>,
  ann: Pick<AnnouncementRecord, 'title' | 'content' | 'priority'>,
  baseUrl: string,
  brand: MessageBrand = DEFAULT_MESSAGE_BRAND,
  template: string = DEFAULT_TEMPLATES.announcement,
) {
  return renderTemplate(resolveTemplate('announcement', template), announcementMessageValues(member.full_name, ann, brand, baseUrl));
}

export function buildReminderMessageText(
  member: Pick<MemberRecord, 'full_name'>,
  task: Pick<TaskRecord, 'title' | 'has_deadline' | 'deadline_date' | 'bonus_points'> & { description?: string | null },
  windowHours: number,
  baseUrl: string,
  brand: MessageBrand = DEFAULT_MESSAGE_BRAND,
  customTemplate = '',
  teamNames: readonly string[] = [],
) {
  const tpl = customTemplate.trim() || DEFAULT_REMINDER_TEMPLATE;
  const values = {
    ...taskMessageValues(member.full_name, task, brand, baseUrl, teamNames),
    الساعات_المتبقية: `${windowHours} ساعة`,
  };
  return renderTemplate(tpl, values);
}

/** رسالة جاهزة لعضو واحد، أو سبب واضح لعدم الإرسال له */
export type PreparedMessage =
  | { memberId: number; ok: true; phone: string; memberName: string; text: string }
  | { memberId: number; ok: false; error: string };

export type PreparedGroupMessage = {
  jid: string;
  groupName: string;
  text: string;
};

export type PreparedBatch = {
  title: string;
  templateSource: 'custom' | 'saved' | 'default';
  templateBody: string;
  messages: PreparedMessage[];
  groupMessages?: PreparedGroupMessage[];
};

export function adminClient(admin: AdminRequest) {
  return createClient(config.supabaseUrl, config.supabaseAnonKey, { auth: { persistSession: false }, global: { headers: { Authorization: `Bearer ${admin.token}` } } });
}

type AdminClient = ReturnType<typeof adminClient>;

function uniqueIds(ids: readonly unknown[]): number[] {
  const out: number[] = [];
  for (const id of ids) {
    const n = Number(id);
    if (Number.isInteger(n) && n > 0 && !out.includes(n)) out.push(n);
  }
  return out;
}

/** الأعضاء على دفعات (بدل طلب لكل عضو) */
async function fetchMembers(client: AdminClient, ids: readonly number[]): Promise<Map<number, MemberRecord>> {
  const map = new Map<number, MemberRecord>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data, error } = await client.from('members').select('id,full_name,phone,work_status').in('id', ids.slice(i, i + 200));
    if (error) throw new Error('مش قادرين نوصل لبيانات الأعضاء.');
    for (const row of (data ?? []) as MemberRecord[]) map.set(Number(row.id), row);
  }
  return map;
}

/** أسماء الفرق الداخلية المستهدفة بالمهمة (هجرة 0025/0026). أي خطأ = من غير أسماء فرق. */
async function fetchTeamNames(client: AdminClient, teamIds: readonly unknown[] | null | undefined): Promise<string[]> {
  const ids = uniqueIds(teamIds ?? []);
  if (ids.length === 0) return [];
  try {
    const { data, error } = await client.from('internal_teams').select('id,name').in('id', ids);
    if (error || !Array.isArray(data)) return [];
    const byId = new Map((data as Array<{ id: number; name: string }>).map((t) => [Number(t.id), t.name]));
    return ids.map((id) => byId.get(id)).filter((name): name is string => typeof name === 'string' && name.trim() !== '');
  } catch {
    return [];
  }
}

function templateSource(custom: string, saved: string): PreparedBatch['templateSource'] {
  if (custom.trim()) return 'custom';
  return saved.trim() ? 'saved' : 'default';
}

export type GroupTarget = { jid: string; name: string };

export async function prepareTaskMessages(
  admin: AdminRequest,
  taskId: number,
  memberIds: readonly unknown[],
  baseUrl: string,
  customTemplate = '',
  groupTargets: readonly GroupTarget[] = [],
): Promise<PreparedBatch> {
  const client = adminClient(admin);
  const ids = uniqueIds(memberIds);
  const [{ data: taskData, error: taskError }, brand, saved] = await Promise.all([
    // "*" بدل قائمة أعمدة: يعمل قبل وبعد الهجرات اللي زوّدت أعمدة (bonus_points / target_team_ids)
    client.from('tasks').select('*').eq('id', taskId).single(),
    fetchMessageBrand(client),
    customTemplate.trim() ? Promise.resolve('') : fetchStoredTemplate(client, 'task'),
  ]);
  const task = taskData as TaskRecord | null;
  if (taskError || !task) throw new Error('المهمة مش موجودة أو مش قادرين نوصل لها.');
  const [members, teamNames] = await Promise.all([
    ids.length > 0 ? fetchMembers(client, ids) : Promise.resolve(new Map<number, MemberRecord>()),
    fetchTeamNames(client, task.target_team_ids),
  ]);
  const template = resolveTemplate('task', customTemplate, saved);
  const assigned = task.assigned_to === 'ALL' ? null : new Set((Array.isArray(task.assigned_to) ? task.assigned_to : []).map(String));
  const messages = ids.map((memberId): PreparedMessage => {
    const member = members.get(memberId);
    if (!member) return { memberId, ok: false, error: 'العضو مش موجود أو مش قادرين نوصل له.' };
    if (member.work_status === 'inactive' || (assigned && !assigned.has(String(member.id)))) return { memberId, ok: false, error: 'لازم تختار عضو نشط ومتسند له المهمة.' };
    const phone = member.phone ? normalizePhone(member.phone) : null;
    if (!phone) return { memberId, ok: false, error: 'رقم العضو مش صالح. ضيف رقم دولي من صفحة الأعضاء.' };
    return { memberId, ok: true, phone, memberName: member.full_name, text: buildTaskMessageText(member, task, baseUrl, brand, template, teamNames) };
  });
  const groupMessages: PreparedGroupMessage[] = groupTargets.map((g) => ({
    jid: g.jid,
    groupName: g.name,
    text: buildTaskMessageText({ full_name: g.name }, task, baseUrl, brand, template, teamNames),
  }));
  return { title: task.title, templateSource: templateSource(customTemplate, saved), templateBody: template, messages, groupMessages };
}

export async function prepareAnnouncementMessages(
  admin: AdminRequest,
  announcementId: number,
  memberIds: readonly unknown[],
  baseUrl: string,
  customTemplate = '',
  groupTargets: readonly GroupTarget[] = [],
): Promise<PreparedBatch> {
  const client = adminClient(admin);
  const ids = uniqueIds(memberIds);
  const [{ data: annData, error: annError }, brand, saved] = await Promise.all([
    client.from('announcements').select('id,title,content,priority').eq('id', announcementId).single(),
    fetchMessageBrand(client),
    customTemplate.trim() ? Promise.resolve('') : fetchStoredTemplate(client, 'announcement'),
  ]);
  const ann = annData as AnnouncementRecord | null;
  if (annError || !ann) throw new Error('الإعلان مش موجود أو مش قادرين نوصل له.');
  const members = ids.length > 0 ? await fetchMembers(client, ids) : new Map<number, MemberRecord>();
  const template = resolveTemplate('announcement', customTemplate, saved);
  const messages = ids.map((memberId): PreparedMessage => {
    const member = members.get(memberId);
    if (!member) return { memberId, ok: false, error: 'العضو مش موجود أو مش قادرين نوصل له.' };
    const phone = member.phone ? normalizePhone(member.phone) : null;
    if (!phone) return { memberId, ok: false, error: 'رقم العضو مش صالح.' };
    return { memberId, ok: true, phone, memberName: member.full_name, text: buildAnnouncementMessageText(member, ann, baseUrl, brand, template) };
  });
  const groupMessages: PreparedGroupMessage[] = groupTargets.map((g) => ({
    jid: g.jid,
    groupName: g.name,
    text: buildAnnouncementMessageText({ full_name: g.name }, ann, baseUrl, brand, template),
  }));
  return { title: ann.title, templateSource: templateSource(customTemplate, saved), templateBody: template, messages, groupMessages };
}
