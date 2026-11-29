import { translate } from '../../i18n';
import { supabase } from '../../lib/supabase/client';
import { TEMPLATE_MAX_LENGTH } from '../messages/messageTemplate';

const RAW_BRIDGE_URL = ((import.meta.env.VITE_WHATSAPP_BRIDGE_URL as string | undefined) ?? 'http://localhost:3030').trim();

/**
 * عنوان جسر واتساب — يُحلّ مرة واحدة لكن بلا رمي إطلاقاً على مستوى الموديول
 * (الرمي أثناء التحميل يُسقط الصفحة كلها). القيمة null تعني "غير مضبوط"،
 * وكل استدعاء فعلي يرفض بخطأ عادي تلتقطه مكونات الواجهة كبطاقة خطأ.
 */
function resolveBridgeUrl(): string | null {
  const fallback = 'http://localhost:3030';
  const raw = RAW_BRIDGE_URL || fallback;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }
  const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (import.meta.env.PROD && parsed.protocol !== 'https:' && !isLocal) return null;
  return parsed.origin;
}

const bridgeUrl = resolveBridgeUrl();

export const BRIDGE_MISCONFIGURED_MESSAGE =
  'رابط خدمة واتساب مش مضبوط — ظبّط VITE_WHATSAPP_BRIDGE_URL برابط https للجسر وبعدين انشر تاني.';

const ALLOWED_BRIDGE_PATHS = new Set([
  '/v1/status',
  '/qr',
  '/v1/connect',
  '/v1/disconnect',
  '/v1/revoke',
  '/v1/send-task',
  '/v1/send-announcement',
  '/v1/send-media',
  '/v1/send-poll-reminder',
  '/v1/groups',
  '/v1/retry-campaign',
  '/v1/reminders/run-now',
  '/v1/diagnostics',
]);

const CAMPAIGN_STATUS_PATH_RE = /^\/v1\/campaigns\/[A-Za-z0-9_-]{1,64}$/;
const GROUPS_REFRESH_PATH = '/v1/groups?refresh=1';

function isAllowedBridgePath(path: string): boolean {
  return ALLOWED_BRIDGE_PATHS.has(path) || path === GROUPS_REFRESH_PATH || CAMPAIGN_STATUS_PATH_RE.test(path);
}

export type ConnectionState = 'disconnected' | 'qr_ready' | 'connecting' | 'connected';

export type WhatsAppStatus = {
  configured: boolean;
  enabled: boolean;
  connected: boolean;
  qr: string | null;
  qrExpiresAt: string | null;
  phone: string | null;
  dryRun: boolean;
  state?: ConnectionState;
  isMock?: boolean;
  disclaimer?: string;
  reminderSchedulerReady?: boolean;
  /** مميزات نسخة الخدمة — 'message-templates' | 'delivery-queue' | 'groups' | 'media-attachments' | 'auto-reconnect' | 'reminders' */
  features?: string[];
};

export function bridgeSupportsTemplates(status: WhatsAppStatus | undefined): boolean | undefined {
  if (!status) return undefined;
  return Array.isArray(status.features) && status.features.includes('message-templates');
}

export function bridgeSupportsFeature(status: WhatsAppStatus | undefined, feature: string): boolean {
  return Boolean(status && Array.isArray(status.features) && status.features.includes(feature));
}

export const BRIDGE_OUTDATED_MESSAGE =
  'خدمة واتساب لسه شغالة بالنسخة القديمة، فالرسالة هتتبعت بالقالب الثابت القديم (من غير تفاصيل المهمة أو تعديلاتك) لحد ما تعمل Redeploy لخدمة whatsapp-bridge على Railway.';

/** النص جاهز للعرض بعد الترجمة حسب اللغة الحالية */
export const bridgeOutdatedText = () => translate(BRIDGE_OUTDATED_MESSAGE);

export type QRResponse = {
  qr: string;
  expiresAt: string;
  secondsRemaining: number;
  state: ConnectionState;
};

export type WhatsAppGroup = {
  jid: string;
  subject: string;
  participantsCount: number;
  announceOnly: boolean;
};

export type WhatsAppMediaRef = {
  bucket: 'whatsapp-media';
  path: string;
  mimeType: string;
  fileName: string;
};

export type WhatsAppSendResult = {
  accepted: boolean;
  simulated: boolean;
  queued?: boolean;
  campaignId?: number | null;
  campaignKey?: string;
  status?: 'queued' | 'running' | 'completed' | 'partial' | 'failed';
  total?: number;
  memberName?: string;
  taskTitle?: string;
  announcementTitle?: string;
  sent: number;
  failed: number;
  errors: string[];
  templateSource?: 'custom' | 'saved' | 'default';
};

export type WhatsAppCampaign = {
  id: number;
  kind: 'task' | 'announcement' | 'reminder' | 'group' | 'certificate';
  source_task_id: number | null;
  source_announcement_id: number | null;
  title: string;
  template_source: 'custom' | 'saved' | 'default';
  media_filename: string | null;
  media_mime: string | null;
  target_type: 'members' | 'group' | 'mixed';
  total_count: number;
  sent_count: number;
  failed_count: number;
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed';
  simulated: boolean;
  created_by_email: string | null;
  created_at: string;
  completed_at: string | null;
};

export type WhatsAppDeliveryItem = {
  id: number;
  campaign_id: number;
  member_id: number | null;
  recipient_type: 'member' | 'group';
  recipient_name: string;
  recipient_phone_masked: string | null;
  status: 'queued' | 'sent' | 'failed';
  error_message: string | null;
  attempts: number;
  sent_at: string | null;
  updated_at: string;
};

export type ReminderSettings = {
  enabled: boolean;
  hours_before: number[];
  send_whatsapp: boolean;
  send_push: boolean;
  quiet_hours_start: number;
  quiet_hours_end: number;
  reminder_template: string;
  updated_at: string | null;
  updated_by?: string | null;
};

export type ReminderSweepResult = {
  skippedReason?: string;
  tasksScanned: number;
  whatsappQueued: number;
  pushSent: number;
  errors: string[];
};

// --- تشخيص الجسر: فحوصات دقيقة بلا أي قيم سرية ---
export type DiagStatus = 'ok' | 'warn' | 'fail';
export interface DiagCheck {
  id: string;
  category: 'env' | 'network' | 'auth' | 'service' | 'cloud';
  label: string;
  status: DiagStatus;
  detail: string;
  fix?: string;
}
export interface BridgeDiagnostics {
  generatedAt: string;
  mode: string;
  summary: { total: number; fails: number; warns: number };
  checks: DiagCheck[];
}

export const WHATSAPP_MEDIA_MAX_BYTES = 10 * 1024 * 1024;
export const WHATSAPP_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export const getBridgeUrl = () => bridgeUrl;

export const getBridgeDiagnostics = () => request<BridgeDiagnostics>('/v1/diagnostics');

async function request<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  if (!bridgeUrl) throw new Error(BRIDGE_MISCONFIGURED_MESSAGE);
  if (!isAllowedBridgePath(path)) throw new Error(translate("مسار خدمة واتساب مش مسموح."));
  if (body) {
    const taskId = (body as { taskId?: unknown }).taskId;
    const announcementId = (body as { announcementId?: unknown }).announcementId;
    const memberIds = (body as { memberIds?: unknown }).memberIds;
    const groups = (body as { groups?: unknown }).groups;
    if (taskId !== undefined && (!Number.isInteger(taskId) || (taskId as number) <= 0)) {
      throw new Error(translate("معرّف المهمة مش صالح."));
    }
    if (announcementId !== undefined && (!Number.isInteger(announcementId) || (announcementId as number) <= 0)) {
      throw new Error(translate("معرّف الإعلان مش صالح."));
    }
    const hasGroups = Array.isArray(groups) && groups.length > 0;
    if (memberIds !== undefined) {
      if (!Array.isArray(memberIds) || (memberIds.length < 1 && !hasGroups) || memberIds.length > 1000) {
        throw new Error(translate("قائمة الأعضاء مش صالحة (1-1000)."));
      }
      const ids = memberIds as unknown[];
      if (!ids.every((id) => Number.isInteger(id) && (id as number) > 0) || new Set(ids).size !== ids.length) {
        throw new Error(translate("قائمة الأعضاء فيها قيم مش صالحة أو مكررة."));
      }
      if ('consentConfirmed' in body && (body as { consentConfirmed?: unknown }).consentConfirmed !== true) {
        throw new Error(translate("لازم تأكد موافقة الأعضاء قبل البعت."));
      }
    }
    const message = (body as { message?: unknown }).message;
    if (message !== undefined && (typeof message !== 'string' || Array.from(message).length > TEMPLATE_MAX_LENGTH)) {
      throw new Error(translate("نص الرسالة لازم يكون نص ميزيدش عن {p0} حرف.", { p0: TEMPLATE_MAX_LENGTH }));
    }
  }
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error(translate("سجّل دخول الإدارة الأول عشان تفتح إعدادات واتساب."));
  const response = await fetch(`${bridgeUrl}${path}`, {
    method: body ? 'POST' : 'GET',
    cache: 'no-store',
    headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(result.error ?? translate('منقدرناش نتصل بخدمة واتساب.'));
  return result;
}

export const getWhatsAppStatus = () => request<WhatsAppStatus>('/v1/status');
export const getWhatsAppQR = () => request<QRResponse>('/qr');
export const connectWhatsApp = () => request<WhatsAppStatus>('/v1/connect', {});
export const simulatePairWhatsApp = () => request<WhatsAppStatus>('/v1/connect', { simulate: true });
export const disconnectWhatsApp = () => request<WhatsAppStatus>('/v1/disconnect', {});
export const revokeWhatsAppSession = () => request<WhatsAppStatus>('/v1/revoke', {});

export const getWhatsAppGroups = async (refresh = false): Promise<WhatsAppGroup[]> => {
  const res = await request<{ groups?: WhatsAppGroup[] }>(refresh ? GROUPS_REFRESH_PATH : '/v1/groups');
  return Array.isArray(res.groups) ? res.groups : [];
};

export async function uploadWhatsAppMedia(file: File): Promise<WhatsAppMediaRef> {
  const mimeType = (file.type || '').toLowerCase();
  if (!WHATSAPP_MEDIA_MIMES.has(mimeType)) {
    throw new Error(translate("نوع الملف غير مدعوم. المسموح: صور PNG/JPG/WEBP أو PDF أو Word/Excel."));
  }
  if (file.size === 0 || file.size > WHATSAPP_MEDIA_MAX_BYTES) {
    throw new Error(translate("حجم الملف لازم يكون أقل من 10 ميجابايت."));
  }
  const ext = (file.name.split('.').pop() || 'bin').replace(/[^a-zA-Z0-9]/g, '').slice(0, 10) || 'bin';
  const id = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
  const path = `campaigns/${id}.${ext}`;
  const { error } = await supabase.storage.from('whatsapp-media').upload(path, file, {
    contentType: mimeType,
    upsert: false,
  });
  if (error) {
    throw new Error(translate("تعذر رفع المرفق للتخزين. تأكد من تطبيق هجرة 0029 وصلاحية واتساب."));
  }
  return {
    bucket: 'whatsapp-media',
    path,
    mimeType,
    fileName: file.name.slice(0, 180),
  };
}

export type SendDispatchOptions = {
  groups?: Array<{ jid: string; name: string }>;
  media?: WhatsAppMediaRef | null;
  async?: boolean;
};

/** message = القالب اللي المسؤول راجعه/عدّله (بالمتغيرات)؛ الخدمة بتملاه لكل عضو أو مجموعة. */
export const sendWhatsAppTask = (
  taskId: number,
  memberIds: number[],
  consentConfirmed: boolean,
  message?: string,
  options?: SendDispatchOptions,
) =>
  request<WhatsAppSendResult>('/v1/send-task', {
    taskId,
    memberIds,
    consentConfirmed,
    ...(message?.trim() ? { message } : {}),
    ...(options?.groups && options.groups.length > 0 ? { groups: options.groups } : {}),
    ...(options?.media ? { media: options.media } : {}),
    ...(options?.async ? { async: true } : {}),
  });

export const sendWhatsAppAnnouncement = (
  announcementId: number,
  memberIds: number[],
  message?: string,
  options?: SendDispatchOptions,
) =>
  request<WhatsAppSendResult>('/v1/send-announcement', {
    announcementId,
    memberIds,
    ...(message?.trim() ? { message } : {}),
    ...(options?.groups && options.groups.length > 0 ? { groups: options.groups } : {}),
    ...(options?.media ? { media: options.media } : {}),
    ...(options?.async ? { async: true } : {}),
  });

export const sendWhatsAppMediaToMember = (
  memberId: number,
  media: WhatsAppMediaRef,
  caption: string,
  title?: string,
) =>
  request<WhatsAppSendResult>('/v1/send-media', {
    memberId,
    media,
    caption,
    ...(title ? { title } : {}),
  });

export const sendWhatsAppPollReminder = (
  pollId: number,
  memberIds: number[],
  message?: string,
) =>
  request<WhatsAppSendResult>('/v1/send-poll-reminder', {
    pollId,
    memberIds,
    ...(message?.trim() ? { message: message.trim() } : {}),
  });

export const getWhatsAppCampaignProgress = (campaignKey: string) =>
  request<WhatsAppSendResult>(`/v1/campaigns/${encodeURIComponent(campaignKey)}`);

export const retryWhatsAppCampaign = (campaignId: number, asyncMode = false) =>
  request<WhatsAppSendResult>('/v1/retry-campaign', { campaignId, ...(asyncMode ? { async: true } : {}) });

export const runWhatsAppRemindersNow = (opts?: { ignoreQuietHours?: boolean; ignoreEnabled?: boolean }) =>
  request<ReminderSweepResult>('/v1/reminders/run-now', {
    ignoreQuietHours: Boolean(opts?.ignoreQuietHours),
    ignoreEnabled: Boolean(opts?.ignoreEnabled),
  });

// --- سجل الحملات وإعدادات التذكيرات من قاعدة البيانات (Migration 0029) ---
export async function fetchWhatsAppCampaigns(limit = 25, offset = 0): Promise<WhatsAppCampaign[]> {
  const { data, error } = await supabase.rpc('get_whatsapp_campaigns', { p_limit: limit, p_offset: offset });
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as WhatsAppCampaign[]) : [];
}

export async function fetchWhatsAppCampaignItems(campaignId: number): Promise<WhatsAppDeliveryItem[]> {
  const { data, error } = await supabase.rpc('get_whatsapp_campaign_items', { p_campaign_id: campaignId });
  if (error) throw error;
  return Array.isArray(data) ? (data as unknown as WhatsAppDeliveryItem[]) : [];
}

export async function fetchReminderSettings(): Promise<ReminderSettings> {
  const { data, error } = await supabase.rpc('get_reminder_settings');
  if (error) throw error;
  return data as unknown as ReminderSettings;
}

export async function saveReminderSettings(patch: Partial<ReminderSettings>): Promise<ReminderSettings> {
  const { data, error } = await supabase.rpc('update_reminder_settings', { p_patch: patch });
  if (error) throw error;
  return data as unknown as ReminderSettings;
}

// --- واجهة Meta WhatsApp Cloud API (Edge Function: whatsapp-tasks) ---
export type CloudStatus = {
  configured: boolean;
  enabled: boolean;
  templateName: string;
  templateLanguage: string;
  updatedAt?: string | null;
  updatedBy?: string | null;
};

export type CloudSendResult = {
  sent: number;
  failed: number;
  errors: string[];
};

async function invokeCloud<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T & { error?: string }>('whatsapp-tasks', { body });
  if (error) throw new Error(error.message || translate("تعذر الاتصال بخدمة Meta Cloud."));
  if (data && typeof data === 'object' && 'error' in data && data.error) {
    throw new Error(String(data.error));
  }
  return data as T;
}

export const getCloudStatus = () => invokeCloud<CloudStatus>({ action: 'status' });
export const setCloudEnabled = (enabled: boolean) =>
  invokeCloud<CloudStatus>({ action: 'set-enabled', enabled });
export const sendCloudTasks = (taskId: number, memberIds: number[], consentConfirmed: boolean) =>
  invokeCloud<CloudSendResult>({ action: 'send', taskId, memberIds, consentConfirmed });
