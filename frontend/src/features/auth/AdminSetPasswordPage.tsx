import { translate, localeDirection, useLocale } from '../../i18n';
import { useState } from 'react';
import { AlertCircle, ArrowLeft, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { AuthShell } from '../../components/layout/AuthShell';
import { Button } from '../../components/ui/Button';
import { useAuthStore } from '../../store/auth';
import { supabase } from '../../lib/supabase/client';
import { checkPasswordStrength } from '../../lib/validators';
import { useAdminAccess } from '../admin/access/api';
import { getPlatformSettings } from '../platform/store';

type PasswordErrorField = 'password' | 'confirm' | 'both' | null;

export default function AdminSetPasswordPage() {
  useLocale();
  const user = useAuthStore((state) => state.user);
  const ready = useAuthStore((state) => state.ready);
  const access = useAdminAccess(user?.id ?? null);
  const navigate = useNavigate();
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<PasswordErrorField>(null);
  const [saving, setSaving] = useState(false);
  const strength = checkPasswordStrength(password);
  const requirementsId = 'admin-set-password-requirements';

  if (!ready || (user && access.isPending)) {
    return <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]" dir={localeDirection()}><span className="text-xs font-bold text-[var(--text-muted)] animate-pulse">{translate('بنتأكد من رابط الدعوة...')}</span></div>;
  }
  if (!user) return <Navigate to="/admin/login" replace />;
  if (access.isError || !access.data?.is_admin) {
    return (
      <AuthShell audience="admin" badge={translate('رابط دعوة الإدارة')} title={translate('الرابط غير صالح')} description={translate('لا توجد جلسة دعوة إدارية صالحة على الجهاز ده. اطلب من مالك النظام إرسال دعوة جديدة.')} footer={<Link to="/admin/login" className="auth-inline-link"><span>{translate('دخول الإدارة')}</span><ArrowLeft size={16} /></Link>}>
        <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6" role="alert"><ShieldCheck size={20} className="mt-0.5 shrink-0 text-amber-500" aria-hidden="true" /><p>{translate('صلاحية الإدارة لم تُثبت لهذا الرابط، لذلك لم نفتح لوحة التحكم.')}</p></div>
      </AuthShell>
    );
  }

  const savePassword = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setError('');
    setErrorField(null);
    if (password.length < 8) {
      setError(translate('كلمة المرور لازم تكون 8 أحرف على الأقل.'));
      setErrorField('password');
      return;
    }
    if (password !== confirmPassword) {
      setError(translate('تأكيد كلمة المرور مش مطابق.'));
      setErrorField('confirm');
      return;
    }
    setSaving(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) throw updateError;
      navigate('/admin/dashboard', { replace: true });
    } catch {
      setError(translate('معرفناش نحفظ كلمة المرور. جرّب تاني.'));
      setErrorField('both');
    } finally {
      setSaving(false);
    }
  };

  const requirementItems = [
    { label: translate('8 أحرف على الأقل'), valid: password.length >= 8 },
    { label: translate('حروف كبيرة وصغيرة'), valid: /[a-z]/.test(password) && /[A-Z]/.test(password) },
    { label: translate('أرقام'), valid: /\d/.test(password) },
    { label: translate('رموز خاصة'), valid: /[!@#$%^&*(),.?":{}|<>]/.test(password) },
  ];
  const strengthLabel = !password ? translate('اكتب كلمة المرور عشان نراجع قوتها') : strength.score >= 4 ? translate('قوية') : strength.score >= 2 ? translate('متوسطة') : translate('ضعيفة');
  const passwordDescribedBy = [
    requirementsId,
    error && (errorField === 'password' || errorField === 'both') ? 'admin-set-password-error' : '',
  ].filter(Boolean).join(' ');
  const confirmDescribedBy = error && (errorField === 'confirm' || errorField === 'both') ? 'admin-set-password-error' : undefined;

  return (
    <AuthShell audience="admin" badge={translate('دعوة {p0}', { p0: getPlatformSettings().admin_signature })} title={translate('أنشئ كلمة المرور')} description={translate('اختار كلمة مرور لحساب الإدارة {p0}.', { p0: user.email ?? '' })} footer={<Link to="/login" className="auth-inline-link"><span>{translate('بوابة الأعضاء')}</span><ArrowLeft size={16} /></Link>}>
      {error && <div id="admin-set-password-error" className="auth-error" role="alert"><AlertCircle size={18} aria-hidden="true" /><span>{error}</span></div>}
      <form onSubmit={(event) => void savePassword(event)} className="auth-form" noValidate aria-busy={saving || undefined}>
        <div id={requirementsId} className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--background)]/60 p-3" aria-live="polite">
          <div className="flex items-center justify-between gap-3 text-xs font-bold">
            <span>{translate('متطلبات كلمة المرور')}</span>
            <span className="text-[var(--muted-foreground)]">{translate('قوة كلمة المرور: {p0} من 5', { p0: strength.score })} — {strengthLabel}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-[var(--muted)]" role="progressbar" aria-valuemin={0} aria-valuemax={5} aria-valuenow={strength.score} aria-label={translate('قوة كلمة المرور')}>
            <span className={`block h-full rounded-full transition-all ${strength.score >= 4 ? 'bg-emerald-500' : strength.score >= 2 ? 'bg-amber-500' : 'bg-red-500'}`} style={{ inlineSize: `${Math.min(100, strength.score * 20)}%` }} />
          </div>
          <ul className="grid gap-1 text-xs text-[var(--muted-foreground)]">
            {requirementItems.map((item) => <li key={item.label} className={item.valid ? 'text-emerald-700 dark:text-emerald-300' : undefined}>{item.valid ? '✓ ' : '○ '}{item.label}</li>)}
          </ul>
        </div>
        <div className="auth-field">
          <label htmlFor="invite-password">{translate('كلمة المرور الجديدة')}</label>
          <span className="auth-input-wrap">
            <input id="invite-password" type={showPassword ? 'text' : 'password'} dir="ltr" autoComplete="new-password" minLength={8} required value={password} disabled={saving} onChange={(event) => { setPassword(event.target.value); if (error) { setError(''); setErrorField(null); } }} aria-invalid={errorField === 'password' || errorField === 'both' || undefined} aria-describedby={passwordDescribedBy} />
            <button type="button" className="auth-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? `${translate('خبّي كلمة المرور')} — ${translate('كلمة المرور الجديدة')}` : `${translate('ورّي كلمة المرور')} — ${translate('كلمة المرور الجديدة')}`} aria-pressed={showPassword} disabled={saving}>{showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
          </span>
        </div>
        <div className="auth-field">
          <label htmlFor="invite-password-confirm">{translate('تأكيد كلمة المرور')}</label>
          <span className="auth-input-wrap">
            <input id="invite-password-confirm" type={showConfirmPassword ? 'text' : 'password'} dir="ltr" autoComplete="new-password" minLength={8} required value={confirmPassword} disabled={saving} onChange={(event) => { setConfirmPassword(event.target.value); if (error) { setError(''); setErrorField(null); } }} aria-invalid={errorField === 'confirm' || errorField === 'both' || undefined} aria-describedby={confirmDescribedBy} />
            <button type="button" className="auth-password-toggle" onClick={() => setShowConfirmPassword((value) => !value)} aria-label={showConfirmPassword ? `${translate('خبّي كلمة المرور')} — ${translate('تأكيد كلمة المرور')}` : `${translate('ورّي كلمة المرور')} — ${translate('تأكيد كلمة المرور')}`} aria-pressed={showConfirmPassword} disabled={saving}>{showConfirmPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}</button>
          </span>
        </div>
        <Button type="submit" icon={<KeyRound size={17} />} isLoading={saving} loadingText={translate('بنحفظ...')} fullOnMobile>{translate('حفظ وفتح لوحة الإدارة')}</Button>
      </form>
    </AuthShell>
  );
}
