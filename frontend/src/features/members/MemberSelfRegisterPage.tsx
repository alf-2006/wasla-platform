import { translate, useLocale } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Lock, Moon, ShieldAlert, ShieldCheck, Sun, UserCheck } from 'lucide-react';
import type { MemberCustomField } from '../../types/db';
import {
  fetchMemberInviteContext,
  submitMemberRegistrationInvite,
} from './memberInviteApi';
import type { MemberInviteContext, MemberSelfRegistrationPayload } from './memberInviteApi';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { LanguageToggle } from '../../components/LanguageToggle';
import { BrandLogo } from '../platform/BrandLogo';
import { useThemeStore } from '../../store/theme';
import { useDocumentTitle, platformDisplayName } from '../auth/useAuthDocumentTitle';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { isValidEgyptianPhone, isValidEmail, sanitizeText, normalizeArabicDigits } from '../../lib/validators';
import { handleSupabaseError } from '../../lib/errorHandler';

const DEVICE_OPTIONS = [
  'لابتوب',
  'كمبيوتر مكتبي (PC)',
  'لابتوب، هاتف محمول',
  'لابتوب، جهاز لوحي، هاتف محمول',
  'هاتف محمول',
  'بدون جهاز',
] as const;

const BASE_FIELD_IDS = {
  full_name: 'member-reg-full-name',
  email: 'member-reg-email',
  phone: 'member-reg-phone',
  gender: 'member-reg-gender',
  residence: 'member-reg-residence',
} as const;

type BaseFieldKey = keyof typeof BASE_FIELD_IDS;
type FieldErrorKey = BaseFieldKey | `custom:${number}`;

function fieldId(key: FieldErrorKey): string {
  if (key.startsWith('custom:')) return `member-reg-custom-${key.slice('custom:'.length)}`;
  return BASE_FIELD_IDS[key as BaseFieldKey];
}

function inputClass(hasError: boolean): string {
  return `min-h-11 min-w-0 w-full rounded-xl border bg-[var(--bg)] px-3 text-base font-normal text-[var(--text)] transition focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${hasError ? 'border-[var(--danger)]' : 'border-[var(--border)]'}`;
}

/** غلاف أعلى للصفحة العامة: هوية المنصة + مبدّل اللغة + مبدّل الوضع، دون تقييد عرض الاستمارة. */
function PublicInviteShell({ children }: { children: ReactNode }) {
  const { dir, t } = useLocale();
  const theme = useThemeStore((state) => state.theme);
  const toggle = useThemeStore((state) => state.toggle);
  return (
    <div className="auth-shell" dir={dir}>
      <header className="auth-topbar">
        <Link className="auth-brand" to="/login">
          <BrandLogo size={38} />
          <span><strong>{platformDisplayName()}</strong><small dir="ltr">WASLA</small></span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          <LanguageToggle />
          <button
            type="button"
            onClick={toggle}
            className="grid size-11 place-items-center rounded-full border border-[var(--border)] bg-[var(--surface)] text-[var(--primary-text)] transition hover:border-[var(--primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            aria-label={theme === 'dark' ? t('شغّل الوضع الفاتح') : t('شغّل الوضع الداكن')}
          >
            {theme === 'dark' ? <Sun size={19} aria-hidden="true" /> : <Moon size={19} aria-hidden="true" />}
          </button>
        </div>
      </header>
      <main className="grid flex-1 place-items-center px-4 py-8 sm:py-12">{children}</main>
    </div>
  );
}

export default function MemberSelfRegisterPage() {
  useLocale();
  const { token = '' } = useParams<{ token: string }>();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [context, setContext] = useState<MemberInviteContext | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<FieldErrorKey, string>>>({});
  const initialFormRef = useRef('');
  useDocumentTitle(translate('استمارة تسجيل عضو جديد'));

  const [form, setForm] = useState<MemberSelfRegistrationPayload>({
    full_name: '',
    email: '',
    phone: '',
    residence: '',
    work_conditions: '',
    device: 'لابتوب',
    gender: '',
    bio: '',
    can_go_alexandria: false,
    custom_fields: {},
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchMemberInviteContext(token)
      .then((res) => {
        if (active) {
          setContext(res);
          setLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setContext({ valid: false, reason: 'INVALID_TOKEN', custom_fields: [] });
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [token]);

  const updateField = <K extends keyof MemberSelfRegistrationPayload>(key: K, value: MemberSelfRegistrationPayload[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (key in BASE_FIELD_IDS) {
      setFieldErrors((current) => {
        if (!current[key as BaseFieldKey]) return current;
        const next = { ...current };
        delete next[key as BaseFieldKey];
        return next;
      });
    }
  };

  const updateCustomField = (field: MemberCustomField, val: string | number | boolean | null) => {
    setForm((prev) => {
      const nextCustom = { ...prev.custom_fields };
      if (val === null || val === '') {
        delete nextCustom[String(field.id)];
      } else {
        nextCustom[String(field.id)] = val;
      }
      return { ...prev, custom_fields: nextCustom };
    });
    const key = `custom:${field.id}` as FieldErrorKey;
    setFieldErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  if (!initialFormRef.current) initialFormRef.current = JSON.stringify(form);
  const formDirty = !submitted && !loading && Boolean(context?.valid) && JSON.stringify(form) !== initialFormRef.current;
  const navigationGuard = useUnsavedChangesGuard(formDirty);

  const focusField = (key: FieldErrorKey) => {
    const element = document.getElementById(fieldId(key));
    if (!element) return;
    element.scrollIntoView({ block: 'center', behavior: 'smooth' });
    element.focus({ preventScroll: true });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    const cleanName = sanitizeText(form.full_name.trim());
    const cleanEmail = form.email.trim().toLowerCase();
    const cleanPhone = normalizeArabicDigits(form.phone.trim()).replace(/[\s\-()]/g, '');
    const cleanResidence = sanitizeText(form.residence.trim());

    const errors: Partial<Record<FieldErrorKey, string>> = {};
    if (!cleanName || cleanName.length < 3) {
      errors.full_name = translate("اكتب الاسم الكامل بشكل صحيح (ثلاثي أو ثنائي على الأقل).");
    }
    if (!cleanEmail || !isValidEmail(cleanEmail)) {
      errors.email = translate("اكتب بريد إلكتروني صحيح عشان هتستخدمه في تسجيل الدخول بعد كده.");
    }
    if (!cleanPhone || !isValidEgyptianPhone(cleanPhone)) {
      errors.phone = translate("اكتب رقم هاتف مصري صحيح يبدأ بـ 01 أو +20.");
    }
    if (!form.gender) {
      errors.gender = translate("اختر الجنس من القائمة.");
    }
    if (!cleanResidence) {
      errors.residence = translate("اكتب محل الإقامة / المحافظة.");
    }
    for (const field of context?.custom_fields ?? []) {
      if (!field.is_required) continue;
      const value = form.custom_fields[String(field.id)];
      if (value === undefined || value === null || String(value).trim() === '') {
        errors[`custom:${field.id}`] = translate("يرجى استكمال حقل «{p0}».", { p0: (field.label) });
      }
    }

    const firstInvalid = Object.keys(errors)[0] as FieldErrorKey | undefined;
    setFieldErrors(errors);
    if (firstInvalid) {
      setError(translate("في {p0} حقل محتاج مراجعة. راجع الحقول المعلّمة بالأحمر.", { p0: (Object.keys(errors).length) }));
      window.setTimeout(() => focusField(firstInvalid), 0);
      return;
    }

    setSubmitting(true);
    try {
      await submitMemberRegistrationInvite(token, {
        ...form,
        full_name: cleanName,
        email: cleanEmail,
        phone: cleanPhone,
        residence: cleanResidence,
        work_conditions: sanitizeText(form.work_conditions.trim()),
        bio: sanitizeText(form.bio.trim()),
      });
      setSubmitted(true);
    } catch (cause) {
      setError(handleSupabaseError(cause).message);
    } finally {
      setSubmitting(false);
    }
  };

  const renderCustomFieldInput = (field: MemberCustomField) => {
    const currentVal = form.custom_fields[String(field.id)];
    const key = `custom:${field.id}` as FieldErrorKey;
    const hasError = Boolean(fieldErrors[key]);
    const describedBy = hasError ? `${fieldId(key)}-error` : undefined;

    if (field.field_type === 'select') {
      return (
        <select
          id={fieldId(key)}
          required={field.is_required}
          value={currentVal !== undefined && currentVal !== null ? String(currentVal) : ''}
          onChange={(e) => updateCustomField(field, e.target.value || null)}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={inputClass(hasError)}
        >
          <option value="">{translate("— اختر —")}</option>
          {field.options.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>
      );
    }

    if (field.field_type === 'yes_no') {
      const strVal =
        currentVal === true ? 'true' : currentVal === false ? 'false' : '';
      return (
        <select
          id={fieldId(key)}
          required={field.is_required}
          value={strVal}
          onChange={(e) => {
            const v = e.target.value;
            updateCustomField(field, v === 'true' ? true : v === 'false' ? false : null);
          }}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={inputClass(hasError)}
        >
          <option value="">{translate("— اختر —")}</option>
          <option value="true">{translate("نعم")}</option>
          <option value="false">{translate("لا")}</option>
        </select>
      );
    }

    if (field.field_type === 'long_text') {
      return (
        <textarea
          id={fieldId(key)}
          rows={3}
          required={field.is_required}
          placeholder={field.placeholder || undefined}
          value={currentVal !== undefined && currentVal !== null ? String(currentVal) : ''}
          onChange={(e) => updateCustomField(field, e.target.value)}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={`${inputClass(hasError)} py-2.5`}
        />
      );
    }

    if (field.field_type === 'date') {
      // حقل تاريخ أصلي بسيط في النماذج العامة بدل منتقي الإدارة السريع (بدون عنوان مكرر ولا زر «تاريخ تاني»)
      const dateValue = currentVal !== undefined && currentVal !== null ? String(currentVal).slice(0, 10) : '';
      const today = new Date().toISOString().slice(0, 10);
      return (
        <input
          id={fieldId(key)}
          type="date"
          min="1900-01-01"
          max={today}
          required={field.is_required}
          value={dateValue}
          onChange={(e) => updateCustomField(field, e.target.value || null)}
          aria-invalid={hasError || undefined}
          aria-describedby={describedBy}
          className={inputClass(hasError)}
        />
      );
    }

    const inputType = field.field_type === 'number' ? 'number' : 'text';

    return (
      <input
        id={fieldId(key)}
        type={inputType}
        required={field.is_required}
        placeholder={field.placeholder || undefined}
        value={currentVal !== undefined && currentVal !== null ? String(currentVal) : ''}
        onChange={(e) => {
          const raw = e.target.value;
          if (field.field_type === 'number') {
            updateCustomField(field, raw === '' ? null : Number(raw));
          } else {
            updateCustomField(field, raw);
          }
        }}
        aria-invalid={hasError || undefined}
        aria-describedby={describedBy}
        className={inputClass(hasError)}
      />
    );
  };

  if (loading) {
    return (
      <PublicInviteShell>
        <div className="grid place-items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-8 text-center shadow-[var(--shadow-sm)]">
          <span className="size-10 animate-pulse rounded-full bg-[var(--primary-soft)]" />
          <p className="text-sm font-bold text-[var(--text-muted)]" role="status" aria-live="polite">{translate("بنراجع صلاحية رابط الدعوة...")}</p>
        </div>
      </PublicInviteShell>
    );
  }

  if (submitted) {
    return (
      <PublicInviteShell>
        <div className="grid w-full max-w-lg gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-start shadow-[var(--shadow-sm)] sm:p-8">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
              <CheckCircle2 size={26} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-black text-[var(--text)]">{translate("تم تسجيل بياناتك بنجاح")}</h1>
              <p className="text-xs text-[var(--text-muted)]">{translate("أهلاً بك في ")}{platformDisplayName()}{translate(" — بياناتك وصلت للإدارة واتحفظت بالكامل.")}</p>
            </div>
          </div>

          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-xs leading-6 text-[var(--text-2)]">
            <p className="flex items-center gap-1.5 font-bold text-[var(--text)]">
              <Lock size={14} aria-hidden="true" />{translate("تم إغلاق رابط التسجيل تلقائياً")}</p>
            <p className="mt-1">{translate("لأسباب أمنية، هذا الرابط مخصص للاستخدام مرة واحدة فقط وقد تم إبطاله الآن بعد حفظ بياناتك. تقدر تسجّل دخولك لبوابة الأعضاء باستخدام بريدك الإلكتروني (")}{form.email}).
            </p>
          </div>

          <div className="flex flex-col pt-2 sm:flex-row sm:justify-start">
            <Button type="button" onClick={() => navigate('/login')} fullOnMobile>{translate("الانتقال إلى صفحة تسجيل الدخول")}</Button>
          </div>
        </div>
      </PublicInviteShell>
    );
  }

  if (!context?.valid) {
    const reason = context?.reason ?? 'INVALID_TOKEN';
    const reasonText =
      reason === 'ALREADY_USED'
        ? 'الرابط ده تم استخدامه بالفعل لتسجيل عضو، واتقفل تلقائياً لأن كل رابط صالح لمرة واحدة فقط.'
        : reason === 'EXPIRED'
        ? 'انتهت المهلة الزمنية المحددة لهذا الرابط. تواصل مع إدارة الفريق لإرسال رابط جديد.'
        : reason === 'EXPIRED_OR_USED'
        ? 'الرابط ده تم استخدامه بالفعل أو انتهت صلاحيته. تواصل مع إدارة الفريق لإرسال رابط جديد.'
        : 'رابط التسجيل غير صحيح أو تم إلغاؤه من الإدارة.';

    return (
      <PublicInviteShell>
        <div className="grid w-full max-w-lg gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 text-start shadow-[var(--shadow-sm)] sm:p-8">
          <div className="flex items-center gap-3">
            <span className="grid size-12 shrink-0 place-items-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300">
              <ShieldAlert size={26} aria-hidden="true" />
            </span>
            <div>
              <h1 className="text-lg font-black text-[var(--text)]">{translate("الرابط غير متاح للاستخدام")}</h1>
              <p className="text-xs text-[var(--text-muted)]">{translate("حماية روابط الدعوة في نظام ")}{platformDisplayName()}</p>
            </div>
          </div>

          <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm leading-7 text-[var(--text-2)]">
            {translate(reasonText)}
          </p>

          <div className="flex flex-col sm:flex-row sm:justify-start">
            <Button type="button" variant="secondary" onClick={() => navigate('/login')} fullOnMobile>{translate("الذهاب إلى بوابة الدخول")}</Button>
          </div>
        </div>
      </PublicInviteShell>
    );
  }

  const customFields = context.custom_fields ?? [];
  const errorEntries = Object.entries(fieldErrors) as Array<[FieldErrorKey, string]>;
  const labelForError = (key: FieldErrorKey): string => {
    if (key.startsWith('custom:')) {
      const id = Number(key.slice('custom:'.length));
      return customFields.find((field) => field.id === id)?.label ?? translate('بيانات إضافية');
    }
    switch (key) {
      case 'full_name': return translate('الاسم الكامل');
      case 'email': return translate('البريد الإلكتروني');
      case 'phone': return translate('رقم الهاتف');
      case 'gender': return translate('الجنس');
      case 'residence': return translate('محل الإقامة');
      default: return translate('بيانات إضافية');
    }
  };

  return (
    <>
      <PublicInviteShell>
        <div className="mx-auto grid min-w-0 w-full max-w-2xl gap-5">
          {/* Header Card */}
          <header className="grid min-w-0 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-3 py-1 text-xs font-bold text-primary dark:text-link">
                <ShieldCheck size={15} aria-hidden="true" />{translate("رابط دعوة مشفر صالح لمرة واحدة فقط")}</span>
              {context.note && (
                <span className="max-w-full min-w-0 break-words rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs font-bold leading-5 text-[var(--text-2)]">
                  {context.note}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <h1 id="member-registration-title" className="break-words text-xl font-black text-[var(--text)] sm:text-2xl">{translate("استمارة تسجيل عضو جديد — ")}{platformDisplayName()}
              </h1>
              <p className="mt-1 break-words text-sm leading-6 text-[var(--text-muted)]">{translate("املا بياناتك الكاملة بدقة. بمجرد الضغط على «تأكيد وتسجيل بياناتي» هيتسجّل حسابك في الفريق ويتقفل الرابط ده نهائياً.")}</p>
            </div>
          </header>

          {/* Form Card */}
          <form
            onSubmit={handleSubmit}
            aria-labelledby="member-registration-title"
            aria-busy={submitting}
            className="grid min-w-0 gap-5 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 shadow-[var(--shadow-sm)] sm:p-6"
            noValidate
          >
            {error && (
              <div
                id="member-registration-error"
                className="grid gap-2 break-words rounded-xl border border-red-300 bg-red-50 p-3.5 text-sm font-bold leading-6 text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
                role="alert"
              >
                <p className="flex items-start gap-2"><AlertCircle size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{error}</p>
                {errorEntries.length > 0 && (
                  <ul className="grid list-disc gap-1 pe-5 text-xs font-bold">
                    {errorEntries.map(([key, message]) => (
                      <li key={key}>
                        <a
                          href={`#${fieldId(key)}`}
                          onClick={(clickEvent) => { clickEvent.preventDefault(); focusField(key); }}
                          className="underline underline-offset-2 hover:no-underline"
                        >
                          {labelForError(key)}: {message}
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="grid min-w-0 gap-4 sm:grid-cols-2">
              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor={BASE_FIELD_IDS.full_name} className="break-words">{translate("الاسم الكامل")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <input
                  id={BASE_FIELD_IDS.full_name}
                  type="text"
                  required
                  placeholder={translate("اكتب اسمك الثلاثي")}
                  value={form.full_name}
                  onChange={(e) => updateField('full_name', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.full_name) || undefined}
                  aria-describedby={fieldErrors.full_name ? `${BASE_FIELD_IDS.full_name}-error` : undefined}
                  className={inputClass(Boolean(fieldErrors.full_name))}
                />
                {fieldErrors.full_name && <p id={`${BASE_FIELD_IDS.full_name}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors.full_name}</p>}
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor={BASE_FIELD_IDS.email} className="break-words">{translate("البريد الإلكتروني (لتسجيل الدخول)")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <input
                  id={BASE_FIELD_IDS.email}
                  type="email"
                  dir="ltr"
                  required
                  placeholder="example@gmail.com"
                  value={form.email}
                  onChange={(e) => updateField('email', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.email) || undefined}
                  aria-describedby={fieldErrors.email ? `${BASE_FIELD_IDS.email}-error` : undefined}
                  className={inputClass(Boolean(fieldErrors.email))}
                />
                {fieldErrors.email && <p id={`${BASE_FIELD_IDS.email}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors.email}</p>}
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor={BASE_FIELD_IDS.phone} className="break-words">{translate("رقم الهاتف / واتساب (01xxxxxxxxx)")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <input
                  id={BASE_FIELD_IDS.phone}
                  type="tel"
                  dir="ltr"
                  required
                  placeholder="01xxxxxxxxx"
                  value={form.phone}
                  onChange={(e) => updateField('phone', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.phone) || undefined}
                  aria-describedby={fieldErrors.phone ? `${BASE_FIELD_IDS.phone}-error` : undefined}
                  className={inputClass(Boolean(fieldErrors.phone))}
                />
                {fieldErrors.phone && <p id={`${BASE_FIELD_IDS.phone}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors.phone}</p>}
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor={BASE_FIELD_IDS.gender} className="break-words">{translate("الجنس")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <select
                  id={BASE_FIELD_IDS.gender}
                  required
                  value={form.gender}
                  onChange={(e) => updateField('gender', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.gender) || undefined}
                  aria-describedby={fieldErrors.gender ? `${BASE_FIELD_IDS.gender}-error` : undefined}
                  className={inputClass(Boolean(fieldErrors.gender))}
                >
                  <option value="">{translate("— اختر —")}</option>
                  <option value="ذكر">{translate("ذكر")}</option>
                  <option value="أنثى">{translate("أنثى")}</option>
                </select>
                {fieldErrors.gender && <p id={`${BASE_FIELD_IDS.gender}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors.gender}</p>}
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor={BASE_FIELD_IDS.residence} className="break-words">{translate("محل الإقامة / المدينة")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <input
                  id={BASE_FIELD_IDS.residence}
                  type="text"
                  required
                  placeholder={translate("مثال: الإسكندرية - سموحة")}
                  value={form.residence}
                  onChange={(e) => updateField('residence', e.target.value)}
                  aria-invalid={Boolean(fieldErrors.residence) || undefined}
                  aria-describedby={fieldErrors.residence ? `${BASE_FIELD_IDS.residence}-error` : undefined}
                  className={inputClass(Boolean(fieldErrors.residence))}
                />
                {fieldErrors.residence && <p id={`${BASE_FIELD_IDS.residence}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors.residence}</p>}
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)]">
                <label htmlFor="member-reg-device" className="break-words">{translate("الجهاز المتوفر للشغل")}<span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span></label>
                <select
                  id="member-reg-device"
                  value={form.device}
                  onChange={(e) => updateField('device', e.target.value)}
                  className={inputClass(false)}
                >
                  {DEVICE_OPTIONS.map((opt) => (
                    <option key={opt} value={opt}>
                      {translate(opt)}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)] sm:col-span-2">
                <label htmlFor="member-reg-work" className="break-words">{translate("ظروف العمل أو الدراسة والتفرغ")}</label>
                <input
                  id="member-reg-work"
                  type="text"
                  placeholder={translate("مثال: طالب متفرغ / شغال بدوام جزئي")}
                  value={form.work_conditions}
                  onChange={(e) => updateField('work_conditions', e.target.value)}
                  className={inputClass(false)}
                />
              </div>

              <div className="grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)] sm:col-span-2">
                <label htmlFor="member-reg-bio" className="break-words">{translate("نبذة عن تخصصك أو دورك ومهاراتك")}</label>
                <textarea
                  id="member-reg-bio"
                  rows={3}
                  placeholder={translate("اكتب تخصصك ومهاراتك باختصار...")}
                  value={form.bio}
                  onChange={(e) => updateField('bio', e.target.value)}
                  className={`${inputClass(false)} py-2.5`}
                />
              </div>
            </div>

            {customFields.length > 0 && (
              <div className="grid min-w-0 gap-4 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <div>
                  <h2 className="text-sm font-black text-[var(--text)]">{translate("بيانات إضافية مطلوبة")}</h2>
                  <p className="text-xs text-[var(--text-muted)]">{translate("يرجى استكمال البيانات الإضافية الخاصة بملف العضوية")}</p>
                </div>
                <div className="grid min-w-0 gap-4 sm:grid-cols-2">
                  {customFields.map((field) => {
                    const key = `custom:${field.id}` as FieldErrorKey;
                    return (
                      <div
                        key={field.id}
                        className={`grid min-w-0 gap-1.5 text-sm font-bold leading-6 text-[var(--text-2)] ${field.field_type === 'long_text' ? 'sm:col-span-2' : ''}`}
                      >
                        <label htmlFor={fieldId(key)} className="break-words">
                          {field.label}
                          {field.is_required && <span className="ms-1 text-[var(--danger)]" aria-label={translate("مطلوب")}>*</span>}
                        </label>
                        {renderCustomFieldInput(field)}
                        {fieldErrors[key] && <p id={`${fieldId(key)}-error`} className="text-xs font-bold text-[var(--danger)]" role="alert">{fieldErrors[key]}</p>}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <label className="flex min-h-12 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5 text-sm font-bold text-[var(--text)]">
              <input
                type="checkbox"
                checked={form.can_go_alexandria}
                onChange={(e) => updateField('can_go_alexandria', e.target.checked)}
                className="size-4"
              />
              <span>{translate("جاهز للنزول الميداني وحضور اجتماعات الإسكندرية عند الحاجة")}</span>
            </label>

            <div className="flex flex-col-reverse items-stretch gap-3 border-t border-[var(--border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-xs text-[var(--text-muted)]">{translate("بمجرد الحفظ يتم قفل الرابط تلقائياً ولا يمكن تعديله إلا عبر الإدارة.")}</p>
              <Button
                type="submit"
                isLoading={submitting}
                loadingText={translate("بنسجّل بياناتك...")}
                icon={<UserCheck size={18} aria-hidden="true" />}
                fullOnMobile
              >{translate("تأكيد وتسجيل بياناتي")}</Button>
            </div>

            <p className="border-t border-[var(--border)] pt-4 text-center text-sm text-[var(--text-muted)]">
              {translate("عندك حساب بالفعل؟")}{' '}
              <Link to="/login" className="auth-inline-link">{translate("ادخل من هنا")}</Link>
            </p>
          </form>
        </div>
      </PublicInviteShell>
      <ConfirmDialog
        isOpen={navigationGuard.isBlocked}
        onClose={navigationGuard.reset}
        onConfirm={navigationGuard.proceed}
        title={translate("عندك بيانات لسه مش محفوظة")}
        description={translate("لو خرجت دلوقتي هتضيع البيانات اللي كتبتها. تحب تكمل التعديل ولا تخرج؟")}
        confirmLabel={translate("اخرج من غير حفظ")}
        cancelLabel={translate("كمّل التعديل")}
        destructive={false}
      />
    </>
  );
}
