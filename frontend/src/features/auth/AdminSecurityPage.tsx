import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Copy, KeyRound, ShieldCheck, ShieldOff } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { localeDirection, translate, useLocale } from '../../i18n';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { toast } from '../../store/toast';
import { toAppError } from '../../lib/supabase/errors';
import {
  enrollTotp,
  getMfaState,
  unenrollTotp,
  verifyTotp,
  type EnrollResult,
} from '../../lib/auth/mfa';

export default function AdminSecurityPage() {
  useLocale();
  const queryClient = useQueryClient();
  const state = useQuery({ queryKey: ['mfa-state'], queryFn: getMfaState, staleTime: 0 });
  const [enrollment, setEnrollment] = useState<EnrollResult | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState<'enroll' | 'verify' | 'remove' | null>(null);
  const [pendingRemoval, setPendingRemoval] = useState<string | null>(null);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['mfa-state'] });
  };

  const startEnroll = async () => {
    setBusy('enroll');
    try {
      const result = await enrollTotp('Wasla admin');
      setEnrollment(result);
      setCode('');
    } catch (error) {
      toast.error(toAppError(error, translate('معرفناش نبدأ تسجيل المصادقة الثنائية.')).message);
    } finally {
      setBusy(null);
    }
  };

  const confirmEnroll = async () => {
    if (!enrollment) return;
    setBusy('verify');
    try {
      await verifyTotp(enrollment.factorId, code);
      toast.success(translate('المصادقة الثنائية اتفعّلت على حسابك.'));
      setEnrollment(null);
      setCode('');
      refresh();
    } catch (error) {
      toast.error(toAppError(error, translate('الكود غلط أو انتهت صلاحيته. جرّب كود جديد.')).message);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (factorId: string) => {
    setBusy('remove');
    try {
      await unenrollTotp(factorId);
      setPendingRemoval(null);
      toast.success(translate('المصادقة الثنائية اتقفلت لحسابك.'));
      refresh();
    } catch (error) {
      toast.error(toAppError(error, translate('معرفناش نقفل المصادقة الثنائية.')).message);
    } finally {
      setBusy(null);
    }
  };

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(translate('اتنسخ {p0}.', { p0: label }));
    } catch {
      toast.error(translate('المتصفح منع النسخ — انسخ القيمة يدوياً.'));
    }
  };

  const verified = state.data?.verifiedFactors ?? [];
  const enabled = verified.length > 0;

  return (
    <div className="grid gap-5" dir={localeDirection()}>
      <PageHeader
        icon={<ShieldCheck size={24} />}
        title={translate('أمان الحساب')}
        description={translate('حماية إضافية لحسابك الإداري بخطوة تحقق ثانية من تطبيق المصادقة (TOTP).')}
      />
      <Card className="grid gap-4 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary)]/10 text-[var(--primary-text)]" aria-hidden="true">
              <KeyRound size={20} />
            </span>
            <div>
              <h2 className="text-base font-extrabold">{translate('المصادقة الثنائية (2FA)')}</h2>
              <p className="mt-1 max-w-prose text-sm text-[var(--text-muted)]">
                {translate('لما تتفعّل، كل دخول جديد هيتطلب كود من 6 أرقام من تطبيق زي Google Authenticator أو Microsoft Authenticator.')}
              </p>
            </div>
          </div>
          <Badge variant={enabled ? 'success' : 'neutral'}>
            {enabled ? translate('مفعّلة') : translate('غير مفعّلة')}
          </Badge>
        </div>

        {state.isPending && <p className="text-sm text-[var(--text-muted)]">{translate('بنقرأ حالة المصادقة...')}</p>}

        {state.isError && (
          <p className="text-sm text-red-600 dark:text-red-400">
            {toAppError(state.error, translate('معرفناش نقرأ حالة المصادقة الثنائية.')).message}
          </p>
        )}

        {!enrollment && enabled && (
          <ul className="grid gap-2">
            {verified.map((factor) => (
              <li key={factor.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] p-3 text-sm">
                <span className="flex items-center gap-2">
                  <CheckCircle2 size={17} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                  {factor.friendlyName || translate('عامل مصادقة')}
                </span>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<ShieldOff size={16} />}
                  isLoading={busy === 'remove' && pendingRemoval === factor.id}
                  onClick={() => setPendingRemoval(factor.id)}
                >
                  {translate('إيقاف المصادقة الثنائية')}
                </Button>
              </li>
            ))}
          </ul>
        )}

        {!enrollment && !enabled && !state.isPending && (
          <div>
            <Button icon={<ShieldCheck size={17} />} isLoading={busy === 'enroll'} onClick={() => void startEnroll()}>
              {translate('فعّل المصادقة الثنائية')}
            </Button>
          </div>
        )}

        {enrollment && (
          <div className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 p-4">
            <p className="text-sm font-bold">{translate('1) افتح تطبيق المصادقة وأضف حساب جديد بكود الدخول ده:')}</p>
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
              <div className="grid shrink-0 place-items-center rounded-2xl bg-white p-3 shadow-sm ring-1 ring-[var(--border)]">
                <QRCodeSVG value={enrollment.uri} size={148} level="M" marginSize={0} aria-label={translate('كود QR لتطبيق المصادقة')} role="img" />
              </div>
              <div className="grid gap-2">
                <span className="text-xs text-[var(--text-muted)]">{translate('امسح الكود بتطبيق المصادقة، أو انسخ السر ده يدوياً:')}</span>
                <div className="flex flex-wrap items-center gap-2">
                  <code dir="ltr" className="rounded-lg bg-[var(--muted)] px-3 py-2 font-mono text-sm tracking-wider break-all">{enrollment.secret}</code>
                  <Button variant="secondary" size="sm" icon={<Copy size={15} />} onClick={() => void copy(enrollment.secret, translate('السر'))}>
                    {translate('انسخ')}
                  </Button>
                </div>
              </div>
            </div>
            <p className="text-sm font-bold">{translate('2) اكتب الكود اللي ظهر في التطبيق لتأكيد التفعيل:')}</p>
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor="mfa-enroll-code" className="sr-only">{translate('كود المصادقة')}</label>
              <input
                id="mfa-enroll-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                dir="ltr"
                maxLength={8}
                value={code}
                onChange={(event) => setCode(event.target.value.replace(/[^0-9 ]/g, ''))}
                className="min-h-11 w-40 rounded-xl border border-[var(--border)] bg-[var(--background)] px-3 font-mono text-lg tracking-widest"
                placeholder="123 456"
              />
              <Button isLoading={busy === 'verify'} disabled={code.trim().length < 6} onClick={() => void confirmEnroll()}>
                {translate('تأكيد التفعيل')}
              </Button>
              <Button variant="ghost" onClick={() => { setEnrollment(null); setCode(''); }}>
                {translate('إلغاء')}
              </Button>
            </div>
          </div>
        )}
      </Card>
      <ConfirmDialog
        isOpen={pendingRemoval !== null}
        onClose={() => setPendingRemoval(null)}
        onConfirm={() => { if (pendingRemoval) void remove(pendingRemoval); }}
        title={translate('إيقاف المصادقة الثنائية؟')}
        description={translate('لو أوقفتها، الدخول لحسابك هيرجع بكلمة المرور بس من غير خطوة تحقق تانية. تقدر تفعّلها تاني في أي وقت.')}
        confirmLabel={translate('أيوه، أوقفها')}
        isPending={busy === 'remove'}
      />
    </div>
  );
}
