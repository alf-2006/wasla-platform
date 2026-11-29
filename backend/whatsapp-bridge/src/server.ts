import { installLibsignalLogFilter } from './logFilter.js';
installLibsignalLogFilter();

import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { config, isConfigured, resolvePublicPortalOrigin } from './config.js';
import { HttpError, requireAdmin, type AdminRequest } from './adminAuth.js';
import { allowRequest } from './rateLimit.js';
import {
  bootAutoReconnect,
  disableBridge,
  enableBridge,
  getStatus,
  isValidGroupJid,
  listGroups,
  phoneToJid,
  revokeSession,
  sendPayload,
  setDryRun,
} from './connection.js';
import { downloadMediaFromStorage, parseMediaDescriptor, type LoadedMedia } from './mediaLoader.js';
import { maskPhone, sendQueue, type QueueRecipient } from './sendQueue.js';
import { isReminderSchedulerReady, runReminderSweep, startReminderScheduler } from './reminderScheduler.js';
import {
  adminClient,
  BRIDGE_FEATURES,
  normalizePhone,
  parseCustomTemplate,
  prepareAnnouncementMessages,
  prepareTaskMessages,
  type GroupTarget,
  type PreparedBatch,
} from './taskMessage.js';

type JsonRecord = Record<string, unknown>;
const send = (res: ServerResponse, status: number, body: JsonRecord, origin = '') => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(origin ? { 'Access-Control-Allow-Origin': origin, Vary: 'Origin' } : {}) });
  res.end(JSON.stringify(body));
};

async function readBody(req: IncomingMessage): Promise<JsonRecord> {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk.toString();
    if (raw.length > 65_536) throw new HttpError(413, 'حجم الطلب أكبر من المسموح.');
  }
  try {
    return raw ? JSON.parse(raw) as JsonRecord : {};
  } catch {
    throw new HttpError(400, 'صيغة الطلب غير صالحة.');
  }
}

function parseGroupTargets(rawGroups: unknown, rawJids: unknown): GroupTarget[] {
  const seen = new Set<string>();
  const out: GroupTarget[] = [];
  if (Array.isArray(rawGroups)) {
    for (const item of rawGroups) {
      if (!item || typeof item !== 'object') continue;
      const obj = item as Record<string, unknown>;
      const jid = typeof obj.jid === 'string' ? obj.jid.trim() : '';
      if (!isValidGroupJid(jid) || seen.has(jid)) continue;
      seen.add(jid);
      const name = typeof obj.name === 'string' && obj.name.trim() ? obj.name.trim().slice(0, 120) : 'مجموعة واتساب';
      out.push({ jid, name });
    }
  } else if (Array.isArray(rawJids)) {
    for (const entry of rawJids) {
      const jid = typeof entry === 'string' ? entry.trim() : '';
      if (!isValidGroupJid(jid) || seen.has(jid)) continue;
      seen.add(jid);
      out.push({ jid, name: 'مجموعة واتساب' });
    }
  }
  if (out.length > 20) throw new HttpError(400, 'الحد الأقصى 20 مجموعة في الحملة الواحدة.');
  return out;
}

function batchToRecipients(batch: PreparedBatch): QueueRecipient[] {
  const recipients: QueueRecipient[] = batch.messages.map((m) => (
    m.ok
      ? {
          memberId: m.memberId,
          recipientType: 'member',
          recipientName: m.memberName,
          jid: phoneToJid(m.phone),
          phoneMasked: maskPhone(m.phone),
          text: m.text,
        }
      : {
          memberId: m.memberId,
          recipientType: 'member',
          recipientName: `عضو #${m.memberId}`,
          jid: '',
          text: '',
          preError: m.error,
        }
  ));
  for (const gm of batch.groupMessages ?? []) {
    recipients.push({
      memberId: null,
      recipientType: 'group',
      recipientName: gm.groupName,
      jid: gm.jid,
      phoneMasked: 'مجموعة',
      text: gm.text,
    });
  }
  return recipients;
}

async function dispatchBatch(
  admin: AdminRequest,
  batch: PreparedBatch,
  opts: {
    kind: 'task' | 'announcement' | 'group';
    titleKey: 'taskTitle' | 'announcementTitle';
    sourceTaskId?: number | null;
    sourceAnnouncementId?: number | null;
    media?: LoadedMedia | null;
    asyncMode: boolean;
  },
): Promise<JsonRecord> {
  const client = adminClient(admin);
  const recipients = batchToRecipients(batch);
  const hasMembers = batch.messages.length > 0;
  const hasGroups = (batch.groupMessages?.length ?? 0) > 0;
  const targetType = hasMembers && hasGroups ? 'mixed' : hasGroups ? 'group' : 'members';

  const { key, progress, done } = await sendQueue.enqueueCampaign(
    client,
    {
      kind: opts.kind,
      sourceTaskId: opts.sourceTaskId ?? null,
      sourceAnnouncementId: opts.sourceAnnouncementId ?? null,
      title: batch.title,
      templateSource: batch.templateSource,
      templateBody: batch.templateBody,
      targetType,
      createdByEmail: admin.email,
      media: opts.media ?? null,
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

  // Return immediately for large campaigns when frontend opts into async tracking,
  // or await completion cleanly for small batches / legacy callers.
  if (opts.asyncMode && recipients.length > 3 && !config.dryRun) {
    return {
      accepted: true,
      queued: true,
      campaignId: progress.campaignId,
      campaignKey: key,
      status: progress.status,
      total: progress.total,
      sent: progress.sent,
      failed: progress.failed,
      errors: progress.errors,
      simulated: progress.simulated,
      templateSource: batch.templateSource,
      [opts.titleKey]: batch.title,
    };
  }

  const final = await done;
  return {
    accepted: final.sent > 0,
    queued: false,
    campaignId: final.campaignId,
    campaignKey: key,
    status: final.status,
    total: final.total,
    sent: final.sent,
    failed: final.failed,
    errors: final.errors,
    simulated: final.simulated,
    templateSource: batch.templateSource,
    [opts.titleKey]: batch.title,
  };
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  const origin = req.headers.origin ?? '';
  if (origin && !config.origins.includes(origin.toLowerCase())) return send(res, 403, { error: 'النطاق غير مسموح.' });
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS', 'Access-Control-Allow-Headers': 'authorization,content-type', Vary: 'Origin' });
    return res.end();
  }
  // حد عام لكل IP لمنع إغراق الخدمة قبل أي مصادقة
  const forwarded = typeof req.headers['x-forwarded-for'] === 'string' ? req.headers['x-forwarded-for'].split(',')[0] : '';
  const clientIp = (forwarded || req.socket.remoteAddress || 'unknown').trim();
  if (!allowRequest(`ip:${clientIp}`, 90, 60_000)) {
    return send(res, 429, { error: 'طلبات كتير على خدمة واتساب. استنى دقيقة وجرّب تاني.' }, origin);
  }
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`);
  if (req.method === 'GET' && url.pathname === '/health') {
    return send(res, 200, {
      ok: true,
      configured: isConfigured(),
      dryRun: config.dryRun,
      features: BRIDGE_FEATURES,
      reminderSchedulerReady: isReminderSchedulerReady(),
    }, origin);
  }
  try {
    const admin = await requireAdmin(req.headers.authorization);
    // حد لكل حساب مشرف على كل الخدمة + حد أشد على مسارات الإرسال الجماعي
    if (!allowRequest(`admin:${admin.userId}`, 60, 60_000)) {
      return send(res, 429, { error: 'طلبات كتير على حسابك. استنى شوية وجرّب تاني.' }, origin);
    }
    const heavySend = req.method === 'POST' && (
      url.pathname === '/v1/send-task'
      || url.pathname === '/v1/send-announcement'
      || url.pathname === '/v1/send-media'
      || url.pathname === '/v1/send-poll-reminder'
      || url.pathname === '/v1/retry-campaign'
      || url.pathname === '/v1/reminders/run-now'
    );
    if (heavySend && !allowRequest(`admin-send:${admin.userId}`, 8, 60_000)) {
      return send(res, 429, { error: 'حملات الإرسال كتيرة في وقت قصير. استنى دقيقة قبل حملة جديدة.' }, origin);
    }
    if (req.method === 'GET' && url.pathname === '/v1/status') {
      return send(res, 200, {
        configured: isConfigured(),
        features: BRIDGE_FEATURES,
        reminderSchedulerReady: isReminderSchedulerReady(),
        ...getStatus(),
      }, origin);
    }
    if (req.method === 'GET' && url.pathname === '/v1/groups') {
      const refresh = url.searchParams.get('refresh') === '1';
      const groups = await listGroups(refresh);
      return send(res, 200, { groups }, origin);
    }
    const campaignMatch = req.method === 'GET' ? url.pathname.match(/^\/v1\/campaigns\/([A-Za-z0-9_-]{1,64})$/) : null;
    if (campaignMatch) {
      const found = sendQueue.getCampaign(campaignMatch[1]);
      if (!found) return send(res, 404, { error: 'الحملة غير موجودة في الطابور النشط.' }, origin);
      return send(res, 200, found as unknown as JsonRecord, origin);
    }

    if (req.method !== 'POST') return send(res, 405, { error: 'الطريقة غير مدعومة.' }, origin);
    if (!isConfigured() && url.pathname !== '/v1/disconnect') return send(res, 503, { error: 'أكمل إعداد خدمة الربط ومفتاح تشفير الجلسة أولًا.' }, origin);
    if (url.pathname === '/v1/connect') return send(res, 200, { configured: isConfigured(), ...await enableBridge() }, origin);
    if (url.pathname === '/v1/disconnect') return send(res, 200, { configured: isConfigured(), ...await disableBridge() }, origin);
    if (url.pathname === '/v1/revoke') return send(res, 200, { configured: isConfigured(), ...await revokeSession() }, origin);

    if (url.pathname === '/v1/send-task') {
      const body = await readBody(req);
      const memberIds = Array.isArray(body.memberIds) ? body.memberIds : [];
      const groupTargets = parseGroupTargets(body.groups, body.groupJids);
      if (!Number.isInteger(body.taskId) || (memberIds.length === 0 && groupTargets.length === 0) || body.consentConfirmed !== true) {
        return send(res, 400, { error: 'اختر مهمة ومستلمين (أعضاء أو مجموعات) وأكّد الموافقة على واتساب.' }, origin);
      }
      const custom = parseCustomTemplate(body.message);
      if (!custom.ok) return send(res, 400, { error: custom.error }, origin);
      const parsedMedia = parseMediaDescriptor(body.media);
      if (!parsedMedia.ok) return send(res, 400, { error: parsedMedia.error }, origin);
      const client = adminClient(admin);
      const loadedMedia = parsedMedia.media ? await downloadMediaFromStorage(client, parsedMedia.media) : null;
      const batch = await prepareTaskMessages(admin, Number(body.taskId), memberIds, resolvePublicPortalOrigin(origin, config.publicWebUrl), custom.template, groupTargets);
      return send(res, 200, await dispatchBatch(admin, batch, {
        kind: memberIds.length === 0 && groupTargets.length > 0 ? 'group' : 'task',
        titleKey: 'taskTitle',
        sourceTaskId: Number(body.taskId),
        media: loadedMedia,
        asyncMode: body.async === true,
      }), origin);
    }

    if (url.pathname === '/v1/send-announcement') {
      const body = await readBody(req);
      const memberIds = Array.isArray(body.memberIds) ? body.memberIds : [];
      const groupTargets = parseGroupTargets(body.groups, body.groupJids);
      if (!Number.isInteger(body.announcementId) || (memberIds.length === 0 && groupTargets.length === 0)) {
        return send(res, 400, { error: 'اختر الإعلان ومستلمين (أعضاء أو مجموعات).' }, origin);
      }
      const custom = parseCustomTemplate(body.message);
      if (!custom.ok) return send(res, 400, { error: custom.error }, origin);
      const parsedMedia = parseMediaDescriptor(body.media);
      if (!parsedMedia.ok) return send(res, 400, { error: parsedMedia.error }, origin);
      const client = adminClient(admin);
      const loadedMedia = parsedMedia.media ? await downloadMediaFromStorage(client, parsedMedia.media) : null;
      const batch = await prepareAnnouncementMessages(admin, Number(body.announcementId), memberIds, resolvePublicPortalOrigin(origin, config.publicWebUrl), custom.template, groupTargets);
      return send(res, 200, await dispatchBatch(admin, batch, {
        kind: memberIds.length === 0 && groupTargets.length > 0 ? 'group' : 'announcement',
        titleKey: 'announcementTitle',
        sourceAnnouncementId: Number(body.announcementId),
        media: loadedMedia,
        asyncMode: body.async === true,
      }), origin);
    }

    if (url.pathname === '/v1/send-media') {
      const body = await readBody(req);
      const memberId = Number(body.memberId);
      if (!Number.isInteger(memberId) || memberId <= 0) {
        return send(res, 400, { error: 'اختر عضوًا صالحًا لإرسال الملف.' }, origin);
      }
      const caption = typeof body.caption === 'string' ? body.caption.trim().slice(0, 2000) : '';
      const parsedMedia = parseMediaDescriptor(body.media);
      if (!parsedMedia.ok || !parsedMedia.media) {
        return send(res, 400, { error: parsedMedia.ok ? 'المرفق مطلوب.' : parsedMedia.error }, origin);
      }
      const client = adminClient(admin);
      const { data: memberRow, error: memberErr } = await client
        .from('members')
        .select('id,full_name,phone,work_status')
        .eq('id', memberId)
        .single();
      if (memberErr || !memberRow) return send(res, 404, { error: 'العضو غير موجود.' }, origin);
      const phone = memberRow.phone ? normalizePhone(String(memberRow.phone)) : null;
      if (!phone) return send(res, 400, { error: 'رقم هاتف العضو غير صالح.' }, origin);
      const loadedMedia = await downloadMediaFromStorage(client, parsedMedia.media);
      const title = typeof body.title === 'string' && body.title.trim() ? body.title.trim().slice(0, 200) : loadedMedia.fileName;
      const { key, done } = await sendQueue.enqueueCampaign(
        client,
        {
          kind: 'certificate',
          title,
          templateSource: 'custom',
          templateBody: caption,
          targetType: 'members',
          createdByEmail: admin.email,
          media: loadedMedia,
        },
        [{
          memberId,
          recipientType: 'member',
          recipientName: String(memberRow.full_name),
          jid: phoneToJid(phone),
          phoneMasked: maskPhone(phone),
          text: caption,
        }],
        sendPayload,
        {
          minDelayMs: config.minDelayMs,
          maxDelayMs: config.maxDelayMs,
          cooldownEvery: config.cooldownEvery,
          cooldownMs: config.cooldownMs,
          dryRun: config.dryRun,
        },
      );
      const final = await done;
      return send(res, 200, {
        accepted: final.sent > 0,
        campaignId: final.campaignId,
        campaignKey: key,
        sent: final.sent,
        failed: final.failed,
        errors: final.errors,
        simulated: final.simulated,
      }, origin);
    }

    if (url.pathname === '/v1/send-poll-reminder') {
      const body = await readBody(req);
      const pollId = Number(body.pollId);
      const rawMemberIds = Array.isArray(body.memberIds) ? body.memberIds.map(Number).filter((id) => Number.isInteger(id) && id > 0) : [];
      if (!Number.isInteger(pollId) || pollId <= 0 || rawMemberIds.length === 0) {
        return send(res, 400, { error: 'اختر التصويت والأعضاء الذين لم يصوّتوا بعد.' }, origin);
      }
      const uniqueIds = [...new Set(rawMemberIds)].slice(0, 150);
      const client = adminClient(admin);
      const { data: pollRow, error: pollErr } = await client
        .from('polls')
        .select('id,title,description,closes_at')
        .eq('id', pollId)
        .single();
      if (pollErr || !pollRow) return send(res, 404, { error: 'التصويت غير موجود.' }, origin);

      const { data: membersRows, error: memErr } = await client
        .from('members')
        .select('id,full_name,phone')
        .in('id', uniqueIds);
      if (memErr || !Array.isArray(membersRows)) return send(res, 500, { error: 'تعذر قراءة بيانات الأعضاء.' }, origin);

      const customText = typeof body.message === 'string' && body.message.trim()
        ? body.message.trim().slice(0, 1500)
        : '';
      const portalLink = `${resolvePublicPortalOrigin(origin, config.publicWebUrl)}/portal`;
      const recipients = membersRows.map((m) => {
        const phone = m.phone ? normalizePhone(String(m.phone)) : null;
        const firstName = String(m.full_name || '').trim().split(/\s+/)[0] || 'صديقنا';
        const text = customText
          ? customText.replace(/\{name\}|\{first_name\}/g, firstName)
          : `أهلاً يا ${firstName} 👋\n\nتذكير لطيف بالمشاركة في التصويت المفتوح:\n📊 *${String(pollRow.title)}*\n\nرأيك مهم جداً للفريق — شارك الآن من بوابتك:\n${portalLink}`;
        return phone
          ? {
              memberId: Number(m.id),
              recipientType: 'member' as const,
              recipientName: String(m.full_name),
              jid: phoneToJid(phone),
              phoneMasked: maskPhone(phone),
              text,
            }
          : {
              memberId: Number(m.id),
              recipientType: 'member' as const,
              recipientName: String(m.full_name),
              jid: '',
              phoneMasked: '',
              text,
              preError: 'رقم هاتف العضو غير صالح.',
            };
      });

      const { key, done } = await sendQueue.enqueueCampaign(
        client,
        {
          kind: 'reminder',
          title: `تذكير تصويت: ${String(pollRow.title)}`.slice(0, 200),
          templateSource: customText ? 'custom' : 'default',
          templateBody: customText || `تذكير تصويت: ${String(pollRow.title)}`,
          targetType: 'members',
          createdByEmail: admin.email,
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
      const final = await done;
      return send(res, 200, {
        campaignId: final.campaignId,
        campaignKey: key,
        sent: final.sent,
        failed: final.failed,
        errors: final.errors,
        simulated: final.simulated,
      }, origin);
    }

    if (url.pathname === '/v1/retry-campaign') {
      const body = await readBody(req);
      const campaignId = Number(body.campaignId);
      if (!Number.isInteger(campaignId) || campaignId <= 0) {
        return send(res, 400, { error: 'معرّف الحملة غير صالح.' }, origin);
      }
      const client = adminClient(admin);
      const { data: retryData, error: retryErr } = await client.rpc('get_whatsapp_campaign_retry_batch', { p_campaign_id: campaignId });
      if (retryErr || !retryData || typeof retryData !== 'object') {
        return send(res, 400, { error: retryErr?.message || 'تعذر تجهيز إعادة الإرسال.' }, origin);
      }
      const retryBatch = retryData as {
        campaign_id: number;
        title: string;
        media_path?: string | null;
        media_mime?: string | null;
        media_filename?: string | null;
        items: Array<{
          id: number;
          member_id?: number | null;
          recipient_type: 'member' | 'group';
          recipient_name: string;
          recipient_jid: string;
          rendered_message: string;
        }>;
      };
      if (!Array.isArray(retryBatch.items) || retryBatch.items.length === 0) {
        return send(res, 200, { campaignId, sent: 0, failed: 0, errors: [], message: 'لا توجد رسائل فاشلة قابلة لإعادة الإرسال في هذه الحملة.' }, origin);
      }
      let loadedMedia: LoadedMedia | null = null;
      if (retryBatch.media_path && retryBatch.media_mime) {
        const parsed = parseMediaDescriptor({
          path: retryBatch.media_path,
          mimeType: retryBatch.media_mime,
          fileName: retryBatch.media_filename ?? undefined,
        });
        if (parsed.ok && parsed.media) {
          loadedMedia = await downloadMediaFromStorage(client, parsed.media);
        }
      }
      const recipients: QueueRecipient[] = retryBatch.items.map((i) => ({
        dbItemId: i.id,
        memberId: i.member_id ?? null,
        recipientType: i.recipient_type === 'group' ? 'group' : 'member',
        recipientName: i.recipient_name,
        jid: i.recipient_jid,
        text: i.rendered_message,
      }));
      const { key, progress, done } = await sendQueue.enqueueCampaign(
        client,
        {
          kind: 'task',
          title: retryBatch.title,
          templateSource: 'custom',
          targetType: 'members',
          createdByEmail: admin.email,
          media: loadedMedia,
          existingCampaignId: retryBatch.campaign_id,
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
      if (body.async === true && recipients.length > 3 && !config.dryRun) {
        return send(res, 200, { accepted: true, queued: true, campaignId, campaignKey: key, total: progress.total, status: progress.status }, origin);
      }
      const final = await done;
      return send(res, 200, {
        accepted: final.sent > 0,
        queued: false,
        campaignId,
        campaignKey: key,
        sent: final.sent,
        failed: final.failed,
        errors: final.errors,
        status: final.status,
      }, origin);
    }

    if (url.pathname === '/v1/reminders/run-now') {
      const body = await readBody(req);
      const client = adminClient(admin);
      const result = await runReminderSweep(client, {
        ignoreQuietHours: body.ignoreQuietHours === true,
        ignoreEnabled: body.ignoreEnabled === true,
        pushAuthHeader: req.headers.authorization,
      });
      return send(res, 200, result as unknown as JsonRecord, origin);
    }

    return send(res, 404, { error: 'المسار غير موجود.' }, origin);
  } catch (error) {
    if (error instanceof HttpError) {
      return send(res, error.status, { error: error.message }, origin);
    }
    const message = error instanceof Error ? error.message : 'تعذر تنفيذ طلب واتساب.';
    const status = message.includes('جلسة') || message.includes('مخوّل') || message.includes('تسجيل دخول') ? 401 : 400;
    return send(res, status, { error: message }, origin);
  }
}

setDryRun(config.dryRun);
createServer((req, res) => { void handle(req, res); }).listen(config.port, '0.0.0.0', () => {
  console.info(`WhatsApp QR bridge listening on port ${config.port}; dry-run=${config.dryRun}; configured=${isConfigured()}`);
  if (isConfigured()) {
    void bootAutoReconnect(config.autoReconnect).catch((err) => {
      console.error('Auto-reconnect boot error:', err instanceof Error ? err.message : err);
    });
  }
  startReminderScheduler();
});
