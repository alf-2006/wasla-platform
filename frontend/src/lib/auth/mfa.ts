import { supabase } from '../supabase/client';

export interface MfaFactor {
  id: string;
  friendlyName: string | null;
  factorType: string;
  status: string;
  createdAt: string;
}

export interface MfaState {
  currentLevel: string | null;
  nextLevel: string | null;
  verifiedFactors: MfaFactor[];
  unverifiedFactors: MfaFactor[];
}

interface AssuranceData {
  currentLevel?: string | null;
  nextLevel?: string | null;
  currentAuthenticationMethods?: { method?: string; timestamp?: number }[];
}

function mapFactor(factor: {
  id: string;
  friendly_name?: string | null;
  factor_type: string;
  status: string;
  created_at: string;
}): MfaFactor {
  return {
    id: factor.id,
    friendlyName: factor.friendly_name ?? null,
    factorType: factor.factor_type,
    status: factor.status,
    createdAt: factor.created_at,
  };
}

/** هل في جلسة مسجّلة أصلاً؟ (لازم قبل أي استعلام MFA). */
export async function hasAdminSession(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return Boolean(data.session);
}

/** يقرأ مستوى التحقق الحالي وهل الحساب يحتاج خطوة ثانية (TOTP). */
export async function getMfaState(): Promise<MfaState> {
  const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  if (error) throw error;
  const assurance = (data ?? {}) as AssuranceData;
  const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
  if (factorsError) throw factorsError;
  const totp = (factorsData?.totp ?? []) as Parameters<typeof mapFactor>[0][];
  const all = (factorsData?.all ?? []) as Parameters<typeof mapFactor>[0][];
  const totpAll = all.length ? all.filter((f) => f.factor_type === 'totp') : totp;
  return {
    currentLevel: assurance.currentLevel ?? null,
    nextLevel: assurance.nextLevel ?? null,
    verifiedFactors: totpAll.filter((f) => f.status === 'verified').map(mapFactor),
    unverifiedFactors: totpAll.filter((f) => f.status !== 'verified').map(mapFactor),
  };
}

/** هل الحساب مسجّل لـ TOTP لكن الجلسة الحالية لم تتجاوز الخطوة الثانية؟ */
export function needsMfaChallenge(state: MfaState | null | undefined): boolean {
  if (!state) return false;
  return state.nextLevel === 'aal2' && state.currentLevel !== 'aal2';
}

export interface EnrollResult {
  factorId: string;
  secret: string;
  uri: string;
}

/** يبدأ تسجيل عامل TOTP جديد ويعيد السر ورابط otpauth للتطبيق. */
export async function enrollTotp(friendlyName: string): Promise<EnrollResult> {
  // حذف أي عوامل غير مؤكدة قديمة لتفادي تكرار التسجيل
  const existing = await supabase.auth.mfa.listFactors();
  const stale = (existing.data?.totp ?? []).filter((f) => f.status !== 'verified');
  for (const factor of stale) {
    await supabase.auth.mfa.unenroll({ factorId: factor.id }).catch(() => undefined);
  }
  const { data, error } = await supabase.auth.mfa.enroll({
    factorType: 'totp',
    friendlyName: friendlyName.slice(0, 40) || undefined,
  });
  if (error) throw error;
  return {
    factorId: data.id,
    secret: data.totp.secret,
    uri: data.totp.uri,
  };
}

/** يتحقق من كود TOTP ويرفع الجلسة إلى aal2. */
export async function verifyTotp(factorId: string, code: string): Promise<void> {
  const challenge = await supabase.auth.mfa.challenge({ factorId });
  if (challenge.error) throw challenge.error;
  const verify = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.data.id,
    code: code.replace(/\s+/g, ''),
  });
  if (verify.error) throw verify.error;
}

export async function unenrollTotp(factorId: string): Promise<void> {
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) throw error;
}
