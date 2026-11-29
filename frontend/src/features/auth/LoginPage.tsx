import { translate, useLocale } from '../../i18n';
import { useState } from 'react';
import { useNavigate, Navigate, Link } from 'react-router-dom';
import { AlertCircle, ArrowLeft, Mail } from 'lucide-react';
import { AuthShell } from '../../components/layout/AuthShell';
import { useAuthStore, setDeviceToken, getMemberRemember, setMemberRemember } from '../../store/auth';
import { signOutAdmin } from '../../lib/auth/adminSession';
import { fetchMemberByEmail } from '../members/api';
import { isValidEmail } from '../../lib/validators';
import { platformDisplayName, useDocumentTitle } from './useAuthDocumentTitle';

export default function LoginPage() {
  useLocale();
  const currentMember = useAuthStore((state) => state.currentMember);
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState<'email' | null>(null);
  const [remember, setRemember] = useState<boolean>(() => getMemberRemember());
  const setMember = useAuthStore((state) => state.setMember);
  const navigate = useNavigate();
  useDocumentTitle(translate('دخول الأعضاء'));

  const clearError = () => {
    if (error) setError('');
    if (errorField) setErrorField(null);
  };

  // جلسة عضو محفوظة (تذكرني) — لا تعرض نموذج الدخول أصلاً
  if (currentMember) {
    return <Navigate to="/portal" replace />;
  }

  const handleMemberLogin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (loading) return;
    const cleanEmail = email.trim().toLowerCase();

    if (cleanEmail === 'admin') {
      navigate('/admin/login');
      return;
    }

    if (!cleanEmail) {
      setErrorField('email');
      setError(translate("اكتب بريدك الإلكتروني."));
      return;
    }
    if (!isValidEmail(cleanEmail)) {
      setErrorField('email');
      setError(translate("صيغة البريد الإلكتروني مش صحيحة. مثال: name@example.com"));
      return;
    }

    setLoading(true);
    setError('');
    setErrorField(null);
    // رمز جهاز غير متوقع (CSPRNG) — إثبات ملكية سجل العضو في RPCs اللاحقة
    const deviceBytes = new Uint8Array(16);
    crypto.getRandomValues(deviceBytes);
    const deviceToken = Array.from(deviceBytes, (b) => b.toString(36)).join('').replace(/[^a-z0-9]/gi, '').slice(0, 20) + Date.now().toString(36);

    // افصل جلسة الإدارة (إن وجدت) عن بوابة الأعضاء لمنع تسريب صلاحيات
    // جلسة الإدارة تتقفل تماماً (Supabase + كاش الاستعلامات + تخزين محلي)
    await signOutAdmin();

    try {
      const member = await fetchMemberByEmail(cleanEmail, deviceToken);
      if (!member) {
        setErrorField('email');
        setError(translate("البريد ده مش مسجل في {p0}. راجع الإدارة.", {p0: (platformDisplayName())}));
      } else {
        // لا نخزّن session_token في الواجهة لتقليل أثر سرقة الجلسة (يظل محفوظاً في قاعدة البيانات فقط).
        setMemberRemember(remember);
        setDeviceToken(deviceToken, remember);
        setMember(member, remember);
        navigate('/portal');
      }
    } catch (cause) {
      // خطأ شبكة/سيرفر لا يخص الحقل نفسه — لا نعلّم حقل البريد كخطأ
      setErrorField(null);
      setError(cause instanceof Error ? cause.message : translate("حصلت مشكلة وإحنا بنتصل. جرّب تاني."));
    } finally {
      setLoading(false);
    }
  };

  const showEmailFormatHint = Boolean(email.trim()) && !isValidEmail(email.trim().toLowerCase()) && !error;

  return (
    <AuthShell
      audience="member"
      badge={translate("مساحة العمل والتكليفات")}
      title={translate("دخول أعضاء {p0}", {p0: (platformDisplayName())})}
      description={translate("اكتب بريدك الإلكتروني المسجل في الفريق عشان تكمّل.")}
      footer={
        <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm text-[var(--text-2)]">
          <span>{translate("في مشكلة في الدخول؟ كلم مسؤول فريقك.")}</span>
          <Link to="/admin/login" className="auth-inline-link">
            <span>{translate("دخول الإدارة")}</span>
            <ArrowLeft size={16} aria-hidden="true" />
          </Link>
        </div>
      }
    >
      {error && <div id="member-email-error" className="auth-error" role="alert"><AlertCircle size={18} aria-hidden="true" /><span>{error}</span></div>}
      <form onSubmit={handleMemberLogin} method="post" className="auth-form" noValidate aria-busy={loading || undefined}>
        <label className="auth-field" htmlFor="member-email">{translate("البريد الإلكتروني للعضو")}<span className="auth-input-wrap"><Mail size={17} aria-hidden="true" /><input id="member-email" type="email" dir="ltr" autoComplete="email" required placeholder="name@example.com" value={email} disabled={loading} onChange={(event) => { setEmail(event.target.value); clearError(); }} aria-invalid={errorField === 'email' || undefined} aria-describedby={errorField === 'email' ? 'member-email-error' : undefined} /></span>
        </label>
        {showEmailFormatHint && <p className="text-xs font-bold text-amber-700 dark:text-amber-300" role="note">{translate("اتأكد من الصيغة: لازم يبقى فيه @ ونطاق صحيح.")}</p>}
        <label className="auth-remember" htmlFor="member-remember">
          <input
            id="member-remember"
            type="checkbox"
            checked={remember}
            disabled={loading}
            onChange={(event) => setRemember(event.target.checked)}
          />
          <span className="auth-remember-box" aria-hidden="true" />
          <span>{translate("احفظ تسجيل الدخول على الجهاز ده")}</span>
        </label>
        <button type="submit" className="auth-submit" disabled={loading} aria-busy={loading || undefined}>
          {loading ? translate("بنتأكد...") : translate("ادخل مساحة العمل")}
          {!loading && <ArrowLeft size={18} aria-hidden="true" />}
        </button>
      </form>
    </AuthShell>
  );
}
