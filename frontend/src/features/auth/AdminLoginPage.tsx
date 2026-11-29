import { translate, localeDirection, useLocale } from '../../i18n';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Link, useNavigate, Navigate } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Eye, EyeOff, ShieldAlert } from 'lucide-react';
import { AuthShell } from '../../components/layout/AuthShell';
import { Button } from '../../components/ui/Button';
import { useAuthStore, getAdminRemember, setAdminRemember } from '../../store/auth';
import { signOutAdmin } from '../../lib/auth/adminSession';
import { supabase, syncAdminSessionStorage } from '../../lib/supabase/client';
import { isValidEmail } from '../../lib/validators';
import { useAdminAccess } from '../admin/access/api';
import { getPlatformSettings } from '../platform/store';
import { ownerContactLabel } from '../platform/settings';
import { useDocumentTitle } from './useAuthDocumentTitle';

type LoginErrorField = 'email' | 'password' | 'both' | null;

type AuthFailure = {
  code?: string;
  message?: string;
  status?: number;
};

function humanAuthError(cause: AuthFailure): string {
  const code = cause.code?.toLowerCase() ?? '';
  const message = cause.message?.toLowerCase() ?? '';
  if (code === 'invalid_credentials' || (cause.status === 400 && message.includes('invalid login credentials'))) {
    return translate('بيانات الدخول مش صحيحة. اتأكد من البريد وكلمة المرور.');
  }
  if (
    cause.status === 429
    || code.includes('rate_limit')
    || code === 'over_request_rate_limit'
    || message.includes('rate limit')
    || message.includes('too many')
  ) {
    return translate('محاولات الدخول كتير دلوقتي. استنى شوية وجرّب تاني.');
  }
  if (code === 'email_not_confirmed') {
    return translate('أكد البريد الإلكتروني المرتبط بالحساب الأول، وبعدها جرّب تسجيل الدخول.');
  }
  if (
    cause.status === 0
    || message.includes('failed to fetch')
    || message.includes('network')
    || message.includes('timeout')
    || message.includes('timed out')
  ) {
    return translate('معرفناش نتصل بالخادم. اتأكد من اتصالك بالإنترنت وجرّب تاني.');
  }
  if (code === 'invalid_api_key' || message.includes('invalid api key')) {
    return translate('إعداد اتصال Supabase غير صحيح. راجع إعدادات VITE_SUPABASE_URL و VITE_SUPABASE_ANON_KEY.');
  }
  return translate('معرفناش نتصل بالخادم. حاول تاني بعد شوية.');
}

export default function AdminLoginPage() {
  useLocale();
  const sessionUser = useAuthStore((state) => state.user);
  const sessionReady = useAuthStore((state) => state.ready);
  const access = useAdminAccess(sessionUser?.id ?? null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [capsLockOn, setCapsLockOn] = useState(false);
  const [remember, setRemember] = useState<boolean>(() => getAdminRemember());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<LoginErrorField>(null);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);
  const errorRef = useRef<HTMLDivElement>(null);
  const setSession = useAuthStore((state) => state.setSession);
  const navigate = useNavigate();
  const showEmailFormatHint = Boolean(email.trim())
    && !isValidEmail(email.trim().toLowerCase())
    && errorField !== 'email';
  const emailErrorId = 'admin-email-error';
  const passwordErrorId = 'admin-password-error';
  const globalErrorId = 'admin-login-error';
  const capsLockId = 'admin-password-caps-lock';
  useDocumentTitle(translate('دخول الإدارة'));

  // بعد فشل الدخول يفقد الزر المعطّل التركيز — نعيده للحقل المسؤول أو لبانر الخطأ
  useEffect(() => {
    if (!error) return;
    if (errorField === 'password' || errorField === 'both') passwordRef.current?.focus();
    else if (errorField === 'email') emailRef.current?.focus();
    else errorRef.current?.focus();
  }, [error, errorField]);

  if (!sessionReady) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]" dir={localeDirection()}>
        <span className="text-xs font-bold text-[var(--text-muted)] animate-pulse">{translate('بنتأكد من الجلسة...')}</span>
      </div>
    );
  }
  if (sessionUser) {
    if (access.isPending) {
      return <div className="min-h-screen flex items-center justify-center bg-[var(--bg)]" dir={localeDirection()}><span className="text-xs font-bold text-[var(--text-muted)] animate-pulse">{translate('بنتأكد من صلاحيات الإدارة...')}</span></div>;
    }
    if (access.data?.is_admin) return <Navigate to="/admin/dashboard" replace />;
    const signOutAndRetry = async () => {
      await signOutAdmin();
    };
    return (
      <AuthShell
        audience="admin"
        badge={translate('تأكيد الصلاحيات')}
        title={translate('الحساب مش إداري')}
        description={translate('الدخول للوحة الإدارة متاح للحسابات اللي أضافها مالك النظام.')}
        footer={<Link to="/login" className="auth-inline-link"><span>{translate('بوابة الأعضاء')}</span><ArrowLeft size={16} /></Link>}
      >
        <div className="grid gap-4" role="alert">
          <div className="flex items-start gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm leading-6">
            <ShieldAlert className="mt-0.5 shrink-0 text-amber-500" size={20} aria-hidden="true" />
            <p>{access.isError ? translate('معرفناش نتحقق من صلاحية الحساب. سجّل الخروج وجرّب تاني.') : translate('الحساب ده مش مضاف كحساب إداري. اطلب من {p0} إضافته.', { p0: ownerContactLabel(getPlatformSettings()) })}</p>
          </div>
          <Button variant="secondary" onClick={() => void signOutAndRetry()}>{translate('تسجيل الخروج والمحاولة بحساب آخر')}</Button>
        </div>
      </AuthShell>
    );
  }

  const handlePasswordKeyEvent = (event: KeyboardEvent<HTMLInputElement>) => {
    setCapsLockOn(event.getModifierState('CapsLock'));
  };

  const handleLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    const cleanEmail = email.trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) {
      setError(translate('صيغة البريد الإلكتروني مش صحيحة. مثال: admin@example.com'));
      setErrorField('email');
      return;
    }
    if (password.length < 6) {
      setError(translate('كلمة المرور قصيرة قوي — لازم تكون 6 أحرف على الأقل.'));
      setErrorField('password');
      return;
    }
    setLoading(true);
    setError('');
    setErrorField(null);
    setAdminRemember(remember);
    try {
      const { data, error: loginError } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });
      if (loginError) {
        setError(humanAuthError(loginError));
        if (loginError.code?.toLowerCase() === 'email_not_confirmed') setErrorField('email');
        else if (loginError.code?.toLowerCase() === 'invalid_credentials' || loginError.status === 400) setErrorField('both');
        else setErrorField(null);
      } else if (data.session) {
        const { data: accessData, error: accessError } = await supabase.rpc('get_admin_access');
        if (accessError || !accessData?.is_admin) {
          await signOutAdmin();
          setError(accessError
            ? translate('معرفناش نتحقق من صلاحيات الحساب. جرّب تاني بعد شوية.')
            : translate('الحساب ده مش مضاف للإدارة. اطلب من {p0} إضافته.', { p0: ownerContactLabel(getPlatformSettings()) }));
          setErrorField(null);
          return;
        }
        syncAdminSessionStorage(remember);
        setSession(data.session);
        navigate('/admin/dashboard');
      }
    } catch (cause) {
      setError(humanAuthError(cause as AuthFailure));
      setErrorField(null);
    } finally {
      setLoading(false);
    }
  };

  const emailDescribedBy = errorField === 'email' ? emailErrorId : errorField === 'both' ? globalErrorId : showEmailFormatHint ? 'admin-email-hint' : undefined;
  const passwordDescribedBy = [
    errorField === 'password' ? passwordErrorId : errorField === 'both' ? globalErrorId : '',
    capsLockOn ? capsLockId : '',
  ].filter(Boolean).join(' ') || undefined;

  return (
    <AuthShell
      audience="admin"
      badge={translate('مساحة المسؤولين المعتمدين')}
      title={translate('دخول الإدارة')}
      description={translate('اكتب بياناتك عشان تدخل مركز إدارة الفريق.')}
      footer={<Link to="/login" className="auth-inline-link"><span>{translate('بوابة الأعضاء')}</span><ArrowLeft size={16} /></Link>}
    >
      {error && (errorField === null || errorField === 'both') && <div id={globalErrorId} ref={errorRef} tabIndex={-1} className="auth-error" role="alert"><AlertCircle size={18} aria-hidden="true" /><span>{error}</span></div>}
      <form onSubmit={handleLogin} method="post" className="auth-form" noValidate aria-busy={loading || undefined}>
        <label className="auth-field" htmlFor="admin-email">{translate('البريد الإلكتروني')}<span className="auth-input-wrap"><input id="admin-email" ref={emailRef} type="email" dir="ltr" autoComplete="username" required placeholder="admin@example.com" value={email} disabled={loading} onChange={(event) => { setEmail(event.target.value); if (error) { setError(''); setErrorField(null); } }} aria-invalid={errorField === 'email' || errorField === 'both' || undefined} aria-describedby={emailDescribedBy} /></span>
        </label>
        {error && errorField === 'email' && <p id={emailErrorId} className="auth-field-error" role="alert"><AlertCircle size={16} aria-hidden="true" />{error}</p>}
        {showEmailFormatHint && <p id="admin-email-hint" className="text-xs font-bold text-amber-700 dark:text-amber-300" role="note">{translate('اتأكد من الصيغة: لازم يبقى فيه @ ونطاق صحيح.')}</p>}
        <div className="auth-field">
          <label htmlFor="admin-password">{translate('كلمة المرور')}</label>
          <span className="auth-input-wrap">
            <input id="admin-password" ref={passwordRef} type={showPassword ? 'text' : 'password'} dir="ltr" autoComplete="current-password" required minLength={6} placeholder={translate('اكتب كلمة المرور')} value={password} disabled={loading} onKeyDown={handlePasswordKeyEvent} onKeyUp={handlePasswordKeyEvent} onBlur={() => setCapsLockOn(false)} onChange={(event) => { setPassword(event.target.value); if (error) { setError(''); setErrorField(null); } }} aria-invalid={errorField === 'password' || errorField === 'both' || undefined} aria-describedby={passwordDescribedBy} />
            <button type="button" className="auth-password-toggle" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? `${translate('خبّي كلمة المرور')} — ${translate('كلمة المرور')}` : `${translate('ورّي كلمة المرور')} — ${translate('كلمة المرور')}`} aria-pressed={showPassword} disabled={loading}>
              {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
            </button>
          </span>
        </div>
        {error && errorField === 'password' && <p id={passwordErrorId} className="auth-field-error" role="alert"><AlertCircle size={16} aria-hidden="true" />{error}</p>}
        {capsLockOn && <p id={capsLockId} className="auth-field-error" role="status">{translate('زر Caps Lock شغال. اتأكد من حالة الحروف قبل ما تكتب كلمة المرور.')}</p>}
        <label className="auth-remember" htmlFor="admin-remember">
          <input id="admin-remember" type="checkbox" checked={remember} disabled={loading} onChange={(event) => { const next = event.target.checked; setRemember(next); setAdminRemember(next); }} />
          <span className="auth-remember-box" aria-hidden="true" />
          <span>{translate('احفظ تسجيل الدخول على الجهاز ده')}</span>
        </label>
        <button type="submit" className="auth-submit" disabled={loading} aria-busy={loading || undefined}>
          {loading ? translate('جارٍ تسجيل الدخول...') : translate('ادخل مركز الإدارة')}
          {!loading && <ArrowLeft size={18} aria-hidden="true" />}
        </button>
      </form>
    </AuthShell>
  );
}
