const splitList = (value: string | undefined) => (value ?? '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean);

const positiveInt = (value: string | undefined, fallback: number, min = 0) => {
  const n = Number(value);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
};

export const config = {
  port: positiveInt(process.env.PORT, 3030, 1),
  supabaseUrl: (process.env.SUPABASE_URL ?? '').trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY ?? '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY ?? '').trim(),
  encryptionKey: process.env.WHATSAPP_SESSION_ENCRYPTION_KEY ?? '',
  sessionFile: process.env.WHATSAPP_SESSION_FILE ?? './data/session.enc',
  origins: splitList(process.env.WHATSAPP_BRIDGE_ORIGINS),
  dryRun: process.env.WHATSAPP_BRIDGE_DRY_RUN === 'true',
  autoReconnect: process.env.WHATSAPP_AUTO_RECONNECT !== 'false',
  minDelayMs: positiveInt(process.env.WHATSAPP_MIN_DELAY_MS, 1800, 0),
  maxDelayMs: positiveInt(process.env.WHATSAPP_MAX_DELAY_MS, 3500, 0),
  cooldownEvery: positiveInt(process.env.WHATSAPP_COOLDOWN_EVERY, 15, 1),
  cooldownMs: positiveInt(process.env.WHATSAPP_COOLDOWN_MS, 9000, 0),
  reminderPollMs: positiveInt(process.env.REMINDER_POLL_INTERVAL_MS, 600_000, 60_000),
  publicWebUrl: (process.env.PUBLIC_WEB_URL ?? 'https://admin-wasla.vercel.app').trim(),
  reminderCronSecret: (process.env.REMINDER_CRON_SECRET ?? '').trim(),
};

export function isConfigured() {
  return Boolean(config.supabaseUrl && config.supabaseAnonKey && isEncryptionKeyValid());
}

export function isEncryptionKeyValid() {
  try {
    return Buffer.from(config.encryptionKey, 'base64').length === 32;
  } catch {
    return false;
  }
}

export function resolvePublicPortalOrigin(requestOrigin: string, fallbackPublicUrl: string = config.publicWebUrl): string {
  const cleanFallback = fallbackPublicUrl.trim().replace(/\/+$/, '');
  const trimmed = requestOrigin.trim().replace(/\/+$/, '');
  if (!trimmed) return cleanFallback;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    const isLocalContainer =
      host === 'localhost' ||
      host === '127.0.0.1' ||
      parsed.protocol === 'capacitor:' ||
      parsed.protocol === 'ionic:';
    return isLocalContainer ? cleanFallback : trimmed;
  } catch {
    return cleanFallback;
  }
}
