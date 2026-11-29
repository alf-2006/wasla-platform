import makeWASocket, { DisconnectReason, fetchLatestBaileysVersion } from '@whiskeysockets/baileys';
import { createEncryptedAuthState, persistAutoConnectFlag, shouldAutoReconnectOnBoot } from './sessionStore.js';
import type { LoadedMedia } from './mediaLoader.js';

export type BridgeStatus = {
  enabled: boolean;
  connected: boolean;
  qr: string | null;
  qrExpiresAt: string | null;
  phone: string | null;
  dryRun: boolean;
};

export type WhatsAppGroupSummary = {
  jid: string;
  subject: string;
  participantsCount: number;
  announceOnly: boolean;
};

export type OutboundPayload = {
  text: string;
  media?: LoadedMedia | null;
};

const GROUP_JID_RE = /^\d{10,22}(?:-\d{1,12})?@g\.us$/;
const USER_JID_RE = /^[1-9]\d{7,14}@s\.whatsapp\.net$/;

/** Quiet pino-compatible logger passed to Baileys to suppress info/debug noise */
function createQuietLogger() {
  const noop = () => {};
  const logger = {
    level: 'error',
    trace: noop,
    debug: noop,
    info: noop,
    warn: noop,
    error: (...args: unknown[]) => {
      const first = typeof args[0] === 'string' ? args[0] : '';
      if (first.includes('Closing open session') || first.includes('SessionEntry')) return;
      console.error('[baileys]', ...args);
    },
    fatal: (...args: unknown[]) => console.error('[baileys:fatal]', ...args),
    child: () => logger,
  };
  return logger;
}

const quietLogger = createQuietLogger();

let socket: ReturnType<typeof makeWASocket> | null = null;
let enabled = false;
let connected = false;
let qr: string | null = null;
let qrExpiresAt: number | null = null;
let reconnectTimer: NodeJS.Timeout | null = null;
let connectWatchdog: NodeJS.Timeout | null = null;
let reconnectAttempts = 0;
let dryRun = false;
let groupsCache: { fetchedAt: number; groups: WhatsAppGroupSummary[] } | null = null;
let waVersionCache: { fetchedAt: number; version: [number, number, number] } | null = null;
const GROUPS_CACHE_TTL_MS = 60_000;
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60_000;
const CONNECT_WATCHDOG_MS = 25_000;

async function resolveWaVersion(): Promise<[number, number, number] | undefined> {
  if (waVersionCache && Date.now() - waVersionCache.fetchedAt < WA_VERSION_CACHE_TTL_MS) {
    return waVersionCache.version;
  }
  try {
    const result = await Promise.race([
      fetchLatestBaileysVersion(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 4_000)),
    ]);
    if (result?.version && Array.isArray(result.version) && result.version.length === 3) {
      waVersionCache = { fetchedAt: Date.now(), version: result.version };
      return result.version;
    }
  } catch {
    // Fall back to Baileys bundled version
  }
  return waVersionCache?.version;
}

function clearTimers() {
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
}

function scheduleReconnect(delayMs?: number) {
  if (!enabled || reconnectTimer) return;
  const wait = delayMs ?? Math.min(30_000, 2_000 * Math.pow(2, Math.min(reconnectAttempts, 4)));
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (enabled && !connected) void openSocket();
  }, wait);
}

export function setDryRun(value: boolean) {
  dryRun = value;
}

export function getStatus(): BridgeStatus {
  if (qrExpiresAt && qrExpiresAt < Date.now()) { qr = null; qrExpiresAt = null; }
  const phone = socket?.user?.id?.split(':')[0] ?? null;
  return { enabled, connected, qr, qrExpiresAt: qrExpiresAt ? new Date(qrExpiresAt).toISOString() : null, phone: phone ? `••••${phone.slice(-4)}` : null, dryRun };
}

export function isValidGroupJid(jid: string): boolean {
  return GROUP_JID_RE.test(jid.trim());
}

export function isValidOutboundJid(jid: string): boolean {
  const trimmed = jid.trim();
  return USER_JID_RE.test(trimmed) || GROUP_JID_RE.test(trimmed);
}

export function phoneToJid(phone: string): string {
  return `${phone.replace(/\D/g, '')}@s.whatsapp.net`;
}

async function openSocket() {
  clearTimers();
  if (socket) {
    try { socket.end(undefined); } catch { /* ignore */ }
    socket = null;
  }
  const [auth, version] = await Promise.all([createEncryptedAuthState(), resolveWaVersion()]);
  const current = makeWASocket({
    ...(version ? { version } : {}),
    auth: auth.state,
    printQRInTerminal: false,
    markOnlineOnConnect: false,
    logger: quietLogger as never,
  });
  socket = current;

  // Watchdog: if Baileys stalls in connecting without emitting open or qr, recycle the socket
  connectWatchdog = setTimeout(() => {
    connectWatchdog = null;
    if (socket !== current || !enabled || connected || qr) return;
    console.warn('WhatsApp QR bridge: connection handshake timed out, recycling socket...');
    try { current.end(undefined); } catch { /* ignore */ }
    if (socket === current) socket = null;
    scheduleReconnect(2_000);
  }, CONNECT_WATCHDOG_MS);

  current.ev.on('creds.update', () => {
    if (socket !== current) return;
    void auth.saveCreds();
  });
  current.ev.on('connection.update', ({ connection, lastDisconnect, qr: nextQr }) => {
    if (socket !== current) return;
    if (nextQr) {
      if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
      qr = nextQr;
      qrExpiresAt = Date.now() + 60_000;
    }
    if (connection === 'open') {
      clearTimers();
      reconnectAttempts = 0;
      connected = true;
      qr = null;
      qrExpiresAt = null;
      groupsCache = null;
      console.info('WhatsApp QR bridge: connected.');
      void auth.setAutoConnect(true);
    }
    if (connection === 'close') {
      if (connectWatchdog) { clearTimeout(connectWatchdog); connectWatchdog = null; }
      connected = false;
      groupsCache = null;
      socket = null;
      const code = (lastDisconnect?.error as { output?: { statusCode?: number } } | undefined)?.output?.statusCode;
      console.warn(`WhatsApp QR bridge: socket closed (code=${code ?? 'unknown'}).`);
      if (code === DisconnectReason.loggedOut || code === DisconnectReason.badSession) {
        qr = null;
        qrExpiresAt = null;
        enabled = false;
        reconnectAttempts = 0;
        void auth.clear();
      } else if (enabled) {
        scheduleReconnect();
      }
    }
  });
}

export async function bootAutoReconnect(autoReconnectEnabled: boolean): Promise<boolean> {
  if (!autoReconnectEnabled || dryRun) return false;
  const shouldReconnect = await shouldAutoReconnectOnBoot();
  if (!shouldReconnect) return false;
  console.info('WhatsApp QR bridge: saved session detected, auto-reconnecting...');
  await enableBridge();
  return true;
}

export async function enableBridge() {
  enabled = true;
  reconnectAttempts = 0;
  await persistAutoConnectFlag(true);
  if (!dryRun && !connected) await openSocket();
  return getStatus();
}

export async function disableBridge() {
  enabled = false;
  reconnectAttempts = 0;
  clearTimers();
  qr = null;
  qrExpiresAt = null;
  connected = false;
  groupsCache = null;
  const old = socket;
  socket = null;
  try { old?.end(undefined); } catch { /* ignore */ }
  await persistAutoConnectFlag(false);
  return getStatus();
}

export async function revokeSession() {
  enabled = false;
  reconnectAttempts = 0;
  clearTimers();
  const old = socket;
  socket = null;
  if (old) {
    try { await old.logout(); } catch { /* ignore if already closed */ }
    try { old.end(undefined); } catch { /* ignore */ }
  }
  connected = false;
  qr = null;
  qrExpiresAt = null;
  groupsCache = null;
  const auth = await createEncryptedAuthState();
  await auth.clear();
  return getStatus();
}

export async function listGroups(forceRefresh = false): Promise<WhatsAppGroupSummary[]> {
  if (!enabled) throw new Error('البوت واقف. شغّله من لوحة الإدارة الأول.');
  if (dryRun) {
    return [
      { jid: '120363000000000001@g.us', subject: 'مجموعة تجريبية — الفريق العام', participantsCount: 12, announceOnly: false },
    ];
  }
  if (!connected || !socket) throw new Error('اربط رقم واتساب الأول عن طريق QR.');
  if (!forceRefresh && groupsCache && Date.now() - groupsCache.fetchedAt < GROUPS_CACHE_TTL_MS) {
    return groupsCache.groups;
  }
  const map = await socket.groupFetchAllParticipating();
  const groups: WhatsAppGroupSummary[] = Object.values(map ?? {})
    .map((g) => ({
      jid: String(g.id ?? ''),
      subject: String(g.subject ?? '').trim() || 'مجموعة بدون اسم',
      participantsCount: Array.isArray(g.participants) ? g.participants.length : 0,
      announceOnly: Boolean(g.announce),
    }))
    .filter((g) => isValidGroupJid(g.jid))
    .sort((a, b) => a.subject.localeCompare(b.subject, 'ar'));
  groupsCache = { fetchedAt: Date.now(), groups };
  return groups;
}

export async function sendPayload(jid: string, payload: OutboundPayload) {
  if (!enabled) throw new Error('البوت واقف. شغّله من لوحة الإدارة الأول.');
  if (!isValidOutboundJid(jid)) throw new Error('معرّف مستلم واتساب غير صالح.');
  if (dryRun) return { accepted: true, simulated: true };
  if (!connected || !socket) throw new Error('اربط رقم واتساب الأول عن طريق QR.');

  if (payload.media) {
    if (payload.media.kind === 'image') {
      await socket.sendMessage(jid, {
        image: payload.media.buffer,
        mimetype: payload.media.mimeType,
        caption: payload.text || undefined,
      });
    } else {
      await socket.sendMessage(jid, {
        document: payload.media.buffer,
        mimetype: payload.media.mimeType,
        fileName: payload.media.fileName,
        caption: payload.text || undefined,
      });
    }
  } else {
    await socket.sendMessage(jid, { text: payload.text });
  }
  return { accepted: true, simulated: false };
}

export async function sendText(phone: string, text: string) {
  return sendPayload(phoneToJid(phone), { text });
}
