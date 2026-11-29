import { useCallback, useEffect, useMemo, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { translate } from '../../i18n';
import { AuthShell } from '../../components/layout/AuthShell';
import { Button } from '../../components/ui/Button';
import { getMfaState, hasAdminSession, verifyTotp, type MfaState } from '../../lib/auth/mfa';
import { signOutAdmin } from '../../lib/auth/adminSession';
import { toAppError } from '../../lib/supabase/errors';

/**
 * شاشة الخطوة الثانية (TOTP) للحسابات الإدارية اللي فعّلت المصادقة الثنائية.
 * تُفتح تلقائياً من ProtectedAdminRoute لما الجلسة تكون aal1 والحساب عليه عامل مؤكد.
 */
export default function MfaChallengePage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [state, setState] = useState<MfaState | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const next = await getMfaState();
      setState(next);
      if (next.currentLevel === 'aal2') {
        const target = (location.state as { from?: string } | null)?.from || '/admin';
        navigate(target, { replace: true });
      }
    } catch (err) {
      // غالباً مفيش جلسة أصلاً (فتح الرابط على طول) — نرجّعه لصفحة الدخول.
      const signedIn = await hasAdminSession().catch(() => true);
      if (!signedIn) {
        navigate('/admin/login', { replace: true, state: location.state ?? undefined });
        return;
      }
      setError(toAppError(err, translate('معرفناش نقرأ حالة المصادقة الثنائية.')).message);
    }
  }, [location.state, navigate]);

  useEffect(() => {
    void load();
  }, [load]);

  const factor = useMemo(() => state?.verifiedFactors[0] ?? null, [state]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!factor || code.trim().length < 6) return;
    setBusy(true);
    setError('');
    try {
      await verifyTotp(factor.id, code);
      const target = (location.state as { from?: string } | null)?.from || '/admin';
      navigate(target, { replace: true });
    } catch (err) {
      setError(toAppError(err, translate('الكود غلط أو انتهت صلاحيته. جرّب كود جديد.')).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      audience="admin"
      badge={translate('خطوة أمان إضافية')}
      title={translate('المصادقة الثنائية')}
      description={translate('اكتب الكود المكوّن من 6 أرقام من تطبيق المصادقة عشان نكمل الدخول.')}
      footer={<Link to="/login" className="auth-inline-link"><span>{translate('بوابة الأعضاء')}</span><ArrowLeft size={16} /></Link>}
    >
      {error && (
        <div className="auth-error" role="alert">
          <AlertCircle size={18} aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {state && !factor && (
        <div className="auth-error" role="status">
          <ShieldCheck size={18} aria-hidden="true" />
          <span>{translate('مفيش عامل مصادقة مؤكد على الحساب ده. سجّل دخول تاني أو كلّم مالك النظام.')}</span>
        </div>
      )}
      <form onSubmit={(event) => void submit(event)} className="auth-form" noValidate aria-busy={busy || undefined}>
        <div className="auth-field">
          <label htmlFor="mfa-code">{translate('كود المصادقة')}</label>
          <span className="auth-input-wrap">
            <input
              id="mfa-code"
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,8}"
              dir="ltr"
              maxLength={8}
              required
              value={code}
              disabled={busy}
              onChange={(event) => {
                setCode(event.target.value.replace(/[^0-9 ]/g, ''));
                if (error) setError('');
              }}
              autoFocus
            />
          </span>
        </div>
        <Button type="submit" icon={<ShieldCheck size={17} />} isLoading={busy} loadingText={translate('بنراجع الكود...')} disabled={!factor} fullOnMobile>
          {translate('تأكيد وفتح لوحة الإدارة')}
        </Button>
      </form>
      <button type="button" className="auth-inline-link" onClick={() => void signOutAdmin()}>
        {translate('تسجيل الخروج')}
      </button>
    </AuthShell>
  );
}
