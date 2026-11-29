import { useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Check, Edit2, Mail, MapPin, Phone, UserRound } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { Skeleton } from '../../components/ui/Skeleton';
import { translate, useLocale } from '../../i18n';
import { LanguageToggle } from '../../i18n/LanguageToggle';
import { getDeviceToken, handleMemberSessionExpiration, isMemberDeviceSessionError, purgeMemberSessionAndQueries, useAuthStore } from '../../store/auth';
import { logoutMemberDevice } from '../members/api';
import { useMemberInternalTeams } from '../teams/api';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';
import { PortalHeader } from '../portal/PortalHeader';
import { PortalBottomNav, type PortalSection } from '../portal/shell/PortalBottomNav';
import { useMemberSelfProfile, useUpdateMemberSelfProfile } from './api';
import {
  buildMemberProfilePatch,
  formValueFromProfile,
  mergeSavedProfileIntoForm,
  safeProfileForSession,
  validateMemberProfile,
  type MemberSelfProfile,
  type ProfileCustomValue,
  type ProfileFormValue,
} from './profileUtils';
import type { MemberCustomField } from '../../types/db';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { formatCustomFieldValue } from '../members/customFieldsApi';

const DEVICE_OPTIONS = ['', 'لابتوب', 'كمبيوتر مكتبي (PC)', 'بدون جهاز', 'هاتف محمول', 'لابتوب، هاتف محمول', 'لابتوب، جهاز لوحي، هاتف محمول'];
const GENDER_OPTIONS = ['', 'ذكر', 'أنثى'];

function ProfileSkeleton() {
  return (
    <div className="grid gap-5" role="status" aria-label={translate('جاري تحميل الملف الشخصي')}>
      <Skeleton className="h-28 w-full rounded-[var(--radius-lg)]" />
      <div className="grid gap-4 rounded-[var(--radius-lg)] border border-border bg-card p-5 sm:p-6">
        <Skeleton className="h-6 w-40" />
        <div className="grid gap-4 sm:grid-cols-2">
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
          <Skeleton className="h-12 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}

function fieldInputClass(hasError = false) {
  return `min-h-11 w-full rounded-xl border bg-background px-3 text-base text-foreground outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15 ${hasError ? 'border-destructive' : 'border-border'}`;
}

function profileFromResult(profile: MemberSelfProfile, fields: MemberCustomField[]) {
  return { form: formValueFromProfile(profile), fields };
}

function ProfileIntro({ children }: { children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="flex min-w-0 items-start gap-3">
        <UserRound className="mt-1 size-6 shrink-0 text-primary dark:text-link" aria-hidden="true" />
        <div className="min-w-0">
          <p className="eyebrow">{translate('بياناتك')}</p>
          <h1 className="mt-1 text-2xl font-black tracking-tight text-foreground sm:text-3xl">{translate('الملف الشخصي')}</h1>
          <p className="mt-1 max-w-2xl text-sm leading-7 text-muted-foreground">{translate('راجع بياناتك وعدّل المعلومات الشخصية التي تظهر للفريق.')}</p>
        </div>
      </div>
      {children}
    </div>
  );
}

function ProfileValue({ icon: Icon, label, value, dir }: { icon?: typeof Mail; label: string; value: string; dir?: 'ltr' | 'rtl' }) {
  return (
    <div className="flex min-w-0 items-start gap-3 rounded-xl border border-border bg-background/55 p-3.5">
      {Icon && <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-accent text-primary dark:text-link"><Icon size={17} aria-hidden="true" /></span>}
      <div className="min-w-0">
        <span className="block text-xs font-bold text-muted-foreground">{label}</span>
        <span className="mt-0.5 block break-words text-sm font-semibold text-foreground" dir={dir}>{value}</span>
      </div>
    </div>
  );
}

export default function MemberSelfProfilePage() {
  const member = useAuthStore((state) => state.currentMember);
  const navigate = useNavigate();
  const { t, dir } = useLocale();
  const queryClient = useQueryClient();
  const memberId = member?.id ?? null;
  const profileQuery = useMemberSelfProfile(memberId);
  const updateProfile = useUpdateMemberSelfProfile();
  const myTeamsQuery = useMemberInternalTeams(memberId ?? undefined);
  const isTeamLead = Boolean(myTeamsQuery.data?.some((team) => team.is_lead));
  const [form, setForm] = useState<ProfileFormValue | null>(null);
  const [customFields, setCustomFields] = useState<MemberCustomField[]>([]);
  const [dirtyFields, setDirtyFields] = useState<Set<string>>(() => new Set());
  const [validationErrors, setValidationErrors] = useState<Record<string, string>>({});
  const [isEditOpen, setIsEditOpen] = useState(false);
  const [showDiscardDialog, setShowDiscardDialog] = useState(false);
  const hydratedMemberRef = useRef<number | null>(null);
  const submitStartedRef = useRef(false);
  const isDirty = isEditOpen && dirtyFields.size > 0;
  const navigationGuard = useUnsavedChangesGuard(isDirty);

  useEffect(() => {
    if (memberId === null) {
      hydratedMemberRef.current = null;
      setForm(null);
      setCustomFields([]);
      setDirtyFields(new Set());
      setValidationErrors({});
      setIsEditOpen(false);
      return;
    }
    if (hydratedMemberRef.current !== memberId) {
      hydratedMemberRef.current = null;
      setForm(null);
      setCustomFields([]);
      setDirtyFields(new Set());
      setValidationErrors({});
      if (!profileQuery.data || profileQuery.data.profile.id !== memberId) return;
    }
    if (!profileQuery.data || profileQuery.data.profile.id !== memberId || hydratedMemberRef.current === memberId) return;
    const next = profileFromResult(profileQuery.data.profile, profileQuery.data.custom_fields);
    hydratedMemberRef.current = memberId;
    setForm(next.form);
    setCustomFields(next.fields);
    setDirtyFields(new Set());
    setValidationErrors({});
  }, [memberId, profileQuery.data]);

  const activeCustomFields = useMemo(
    () => customFields.filter((field) => field.is_active !== false),
    [customFields],
  );
  const deviceOptions = useMemo(
    () => form?.device && !DEVICE_OPTIONS.includes(form.device) ? [form.device, ...DEVICE_OPTIONS] : DEVICE_OPTIONS,
    [form?.device],
  );
  const genderOptions = useMemo(
    () => form?.gender && !GENDER_OPTIONS.includes(form.gender) ? [form.gender, ...GENDER_OPTIONS] : GENDER_OPTIONS,
    [form?.gender],
  );

  const setDirty = (key: string) => {
    setDirtyFields((current) => {
      const next = new Set(current);
      next.add(key);
      return next;
    });
  };
  const updateText = (key: Exclude<keyof ProfileFormValue, 'can_go_alexandria' | 'custom_fields'>, value: string) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
    setDirty(key);
    setValidationErrors((current) => {
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };
  const updateCustomField = (field: MemberCustomField, value: ProfileCustomValue) => {
    setForm((current) => (current ? { ...current, custom_fields: { ...current.custom_fields, [String(field.id)]: value } } : current));
    setDirty(`custom_fields.${field.id}`);
    setValidationErrors((current) => {
      const key = `custom_fields.${field.id}`;
      if (!current[key]) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  };

  const logout = async () => {
    const sessionMember = useAuthStore.getState().currentMember;
    const deviceToken = getDeviceToken();
    try {
      if (sessionMember && deviceToken) await logoutMemberDevice(sessionMember.id, deviceToken);
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message || t('حصلت مشكلة وإحنا بنسجّل خروج الجهاز.'));
    } finally {
      purgeMemberSessionAndQueries();
      navigate('/login', { replace: true });
    }
  };

  const discardEdits = () => {
    if (profileQuery.data?.profile) setForm(formValueFromProfile(profileQuery.data.profile));
    setDirtyFields(new Set());
    setValidationErrors({});
    setShowDiscardDialog(false);
    setIsEditOpen(false);
  };
  const closeEdit = () => {
    if (isDirty) {
      setShowDiscardDialog(true);
      return;
    }
    setIsEditOpen(false);
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!form || memberId === null || updateProfile.isPending || submitStartedRef.current) return;
    const errors = validateMemberProfile(form, activeCustomFields, dirtyFields);
    setValidationErrors(errors);
    if (Object.keys(errors).length > 0) return;
    const patch = buildMemberProfilePatch(form, dirtyFields, activeCustomFields);
    if (Object.keys(patch).length === 0) {
      toast.success(t('مفيش تعديلات جديدة للحفظ.'));
      return;
    }
    const submittedMemberId = memberId;
    const submittedDeviceToken = getDeviceToken();
    submitStartedRef.current = true;
    try {
      const savedProfile = await updateProfile.mutateAsync({ memberId: submittedMemberId, patch });
      const currentSession = useAuthStore.getState().currentMember;
      if (
        !currentSession
        || currentSession.id !== submittedMemberId
        || savedProfile.id !== submittedMemberId
        || !submittedDeviceToken
        || getDeviceToken() !== submittedDeviceToken
      ) return;
      useAuthStore.getState().setMember({
        ...currentSession,
        ...safeProfileForSession(savedProfile),
        session_token: null,
      });
      setForm((current) => current ? mergeSavedProfileIntoForm(current, savedProfile, patch) : current);
      setDirtyFields(new Set());
      setValidationErrors({});
      setIsEditOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['members'] });
      void queryClient.invalidateQueries({ queryKey: ['member-readiness'] });
      toast.success(t('اتحفظت تعديلات ملفك الشخصي.'));
    } catch (cause) {
      if (isMemberDeviceSessionError(cause)) {
        handleMemberSessionExpiration();
        return;
      }
      toast.error(handleSupabaseError(cause).message || t('معرفناش نحفظ التعديلات — جرّب تاني.'));
    } finally {
      submitStartedRef.current = false;
    }
  };

  const retry = () => {
    hydratedMemberRef.current = null;
    setForm(null);
    setDirtyFields(new Set());
    void profileQuery.refetch();
  };
  // All hooks are above the route/session early returns.
  const hasCurrentMemberForm = Boolean(form && hydratedMemberRef.current === memberId);
  const pageShell = (content: ReactNode) => (
    <div className="min-h-dvh bg-[var(--bg)] text-foreground" dir={dir}>
      <PortalHeader memberName={member?.full_name} onLogout={() => { void logout(); }} />
      <main className="mx-auto grid w-full max-w-[var(--content-max)] gap-5 px-4 pb-28 pt-5 sm:px-6 sm:pt-7 lg:pb-8">
        <ProfileIntro>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to="/portal?section=today"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-bold text-foreground transition-colors hover:border-primary/45 hover:bg-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowRight size={17} aria-hidden="true" />
              {t('ارجع للبوابة')}
            </Link>
            <LanguageToggle />
          </div>
        </ProfileIntro>
        {content}
      </main>
      <PortalBottomNav
        activeSection="PROFILE"
        isTeamLead={isTeamLead}
        onSelect={(section: PortalSection) => navigate(`/portal?section=${section.toLowerCase()}`)}
        onProfile={() => navigate('/portal?section=today')}
      />
    </div>
  );
  if (profileQuery.isError && !hasCurrentMemberForm) {
    return pageShell(<ErrorState message={handleSupabaseError(profileQuery.error).message || t('معرفناش نحمّل بيانات ملفك الشخصي.')} onRetry={retry} />);
  }
  if (!hasCurrentMemberForm || !form || !profileQuery.data) {
    return pageShell(<ProfileSkeleton />);
  }

  const renderCustomInput = (field: MemberCustomField) => {
    const key = String(field.id);
    const value = form.custom_fields[key];
    const error = validationErrors[`custom_fields.${field.id}`];
    if (field.field_type === 'select') {
      return (
        <select aria-invalid={Boolean(error) || undefined} className={fieldInputClass(Boolean(error))} value={value == null ? '' : String(value)} onChange={(event) => updateCustomField(field, event.target.value || null)}>
          <option value="">{t('— اختر —')}</option>
          {field.options.map((option) => <option key={option} value={option}>{option}</option>)}
        </select>
      );
    }
    if (field.field_type === 'yes_no') {
      const selected = value === true ? 'true' : value === false ? 'false' : '';
      return (
        <select aria-invalid={Boolean(error) || undefined} className={fieldInputClass(Boolean(error))} value={selected} onChange={(event) => updateCustomField(field, event.target.value === '' ? null : event.target.value === 'true')}>
          <option value="">{t('— غير محدد —')}</option>
          <option value="true">{t('نعم')}</option>
          <option value="false">{t('لا')}</option>
        </select>
      );
    }
    if (field.field_type === 'long_text') {
      return <textarea aria-invalid={Boolean(error) || undefined} rows={3} className={`${fieldInputClass(Boolean(error))} py-2.5`} placeholder={field.placeholder || undefined} value={value == null ? '' : String(value)} onChange={(event) => updateCustomField(field, event.target.value)} />;
    }
    const type = field.field_type === 'number' ? 'number' : field.field_type === 'date' ? 'date' : 'text';
    return <input aria-invalid={Boolean(error) || undefined} type={type} className={fieldInputClass(Boolean(error))} placeholder={field.placeholder || undefined} value={value == null ? '' : String(value)} onChange={(event) => updateCustomField(field, field.field_type === 'number' ? (event.target.value === '' ? null : Number(event.target.value)) : event.target.value)} />;
  };

  const profile = profileQuery.data.profile;
  const profileItems = [
    { icon: Mail, label: t('البريد الإلكتروني'), value: profile.email, dir: 'ltr' as const },
    { icon: Phone, label: t('رقم الهاتف'), value: profile.phone || t('مش متسجل'), dir: 'ltr' as const },
    { icon: MapPin, label: t('محل الإقامة'), value: profile.residence || t('مش محدد') },
  ];
  const openEditor = () => {
    setValidationErrors({});
    setIsEditOpen(true);
  };
  const formId = 'member-self-profile-form';
  return (
    <>
      {pageShell(
        <>
          <section className="grid gap-5 rounded-[var(--radius-lg)] border border-border bg-card p-5 shadow-[var(--shadow-sm)] sm:p-6" aria-labelledby="profile-summary-title">
            <div className="flex flex-col gap-4 border-b border-border pb-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-3">
                <div className="grid size-14 shrink-0 place-items-center rounded-2xl bg-primary text-xl font-black text-primary-foreground">{profile.full_name.trim().charAt(0)}</div>
                <div className="min-w-0">
                  <h2 id="profile-summary-title" className="break-words text-xl font-black">{profile.full_name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">{t('البريد الإلكتروني هو معرّف تسجيل الدخول ولا يمكن تعديله من هنا.')}</p>
                </div>
              </div>
              <Button type="button" icon={<Edit2 size={17} aria-hidden="true" />} onClick={openEditor} fullOnMobile>{t('تعديل بياناتي')}</Button>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {profileItems.map((item) => <ProfileValue key={item.label} {...item} />)}
              <ProfileValue label={t('ظروف العمل')} value={profile.work_conditions || t('مفيش تفاصيل')} />
              <ProfileValue label={t('الجهاز المتوفر')} value={profile.device || t('بدون جهاز')} />
              <ProfileValue label={t('الجنس')} value={profile.gender || t('مش محدد')} />
            </div>
            {profile.bio && <div className="rounded-xl border border-border bg-background/55 p-4"><h3 className="text-sm font-black">{t('نبذة عنك')}</h3><p className="mt-1 break-words text-sm leading-7 text-muted-foreground">{profile.bio}</p></div>}
          </section>
          <section className="grid gap-3 rounded-[var(--radius-lg)] border border-border bg-card p-5 shadow-[var(--shadow-sm)] sm:p-6" aria-labelledby="profile-readiness-title">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 id="profile-readiness-title" className="text-lg font-black">{t('الجاهزية')}</h2><p className="mt-1 text-sm text-muted-foreground">{t('هذه البيانات تساعد الفريق في توزيع المهام المناسبة.')}</p></div><span className={`rounded-full px-3 py-1 text-xs font-bold ${profile.can_go_alexandria ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-muted text-muted-foreground'}`}>{profile.can_go_alexandria ? t('جاهز للنزول الميداني') : t('مش متاح دلوقتي')}</span></div>
            {activeCustomFields.length > 0 && <div className="grid gap-3 sm:grid-cols-2">{activeCustomFields.map((field) => <ProfileValue key={field.id} label={field.label} value={formatCustomFieldValue(field, profile.custom_fields?.[String(field.id)]) || t('مش محدد')} />)}</div>}
          </section>
        </>,
      )}
      <Modal
        isOpen={isEditOpen}
        onClose={closeEdit}
        title={t('تعديل بياناتي')}
        subtitle={t('عدّل المعلومات الشخصية التي تظهر للفريق.')}
        icon={<Edit2 size={19} />}
        maxWidth="2xl"
        dirty={isDirty}
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={closeEdit} disabled={updateProfile.isPending} fullOnMobile>{t('إلغاء')}</Button>
            <Button type="submit" form={formId} isLoading={updateProfile.isPending} loadingText={t('بنحفظ...')} icon={!updateProfile.isPending ? <Check size={17} aria-hidden="true" /> : undefined} fullOnMobile>{t('حفظ التعديلات')}</Button>
          </div>
        )}
      >
        <form id={formId} onSubmit={(event) => { void submit(event); }} className="grid gap-5" noValidate aria-busy={updateProfile.isPending || undefined}>
          <fieldset disabled={updateProfile.isPending} className="grid gap-5 border-0 p-0">
            {Object.keys(validationErrors).some((key) => key !== 'full_name' && !key.startsWith('custom_fields.')) && <div role="alert" aria-live="assertive" className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm text-destructive"><ul className="grid gap-1">{Object.entries(validationErrors).filter(([key]) => key !== 'full_name' && !key.startsWith('custom_fields.')).map(([key, message]) => <li key={key}>{t(message)}</li>)}</ul></div>}
            <section className="grid gap-4" aria-labelledby="profile-form-basics">
              <div className="border-b border-border pb-4"><h2 id="profile-form-basics" className="text-lg font-black">{t('المعلومات الأساسية')}</h2></div>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1.5 text-sm font-bold">{t('البريد الإلكتروني')}<input readOnly disabled type="email" dir="ltr" value={profile.email} className={`${fieldInputClass()} cursor-not-allowed bg-muted text-muted-foreground`} /></label>
                <label className="grid gap-1.5 text-sm font-bold">{t('الاسم الكامل')}<input data-autofocus required value={form.full_name} onChange={(event) => updateText('full_name', event.target.value)} className={fieldInputClass(Boolean(validationErrors.full_name))} aria-invalid={Boolean(validationErrors.full_name) || undefined} />{validationErrors.full_name && <span className="text-xs text-destructive" role="alert">{t(validationErrors.full_name)}</span>}</label>
                <label className="grid gap-1.5 text-sm font-bold">{t('رقم الهاتف')}<input type="tel" dir="ltr" value={form.phone} onChange={(event) => updateText('phone', event.target.value)} className={fieldInputClass(Boolean(validationErrors.phone))} aria-invalid={Boolean(validationErrors.phone) || undefined} /></label>
                <label className="grid gap-1.5 text-sm font-bold">{t('محل الإقامة')}<input value={form.residence} onChange={(event) => updateText('residence', event.target.value)} className={fieldInputClass(Boolean(validationErrors.residence))} aria-invalid={Boolean(validationErrors.residence) || undefined} /></label>
                <label className="grid gap-1.5 text-sm font-bold">{t('ظروف العمل')}<input value={form.work_conditions} onChange={(event) => updateText('work_conditions', event.target.value)} className={fieldInputClass(Boolean(validationErrors.work_conditions))} aria-invalid={Boolean(validationErrors.work_conditions) || undefined} /></label>
                <label className="grid gap-1.5 text-sm font-bold">{t('الجهاز المتوفر')}<select value={form.device} onChange={(event) => updateText('device', event.target.value)} className={fieldInputClass(Boolean(validationErrors.device))} aria-invalid={Boolean(validationErrors.device) || undefined}>{deviceOptions.map((option) => <option key={option} value={option}>{option ? (DEVICE_OPTIONS.includes(option) ? t(option) : option) : t('— غير محدد —')}</option>)}</select></label>
                <label className="grid gap-1.5 text-sm font-bold">{t('الجنس')}<select value={form.gender} onChange={(event) => updateText('gender', event.target.value)} className={fieldInputClass(Boolean(validationErrors.gender))} aria-invalid={Boolean(validationErrors.gender) || undefined}>{genderOptions.map((option) => <option key={option} value={option}>{option ? (GENDER_OPTIONS.includes(option) ? t(option) : option) : t('— غير محدد —')}</option>)}</select></label>
                <label className="grid gap-1.5 text-sm font-bold sm:col-span-2">{t('نبذة عنك')}<textarea rows={3} value={form.bio} onChange={(event) => updateText('bio', event.target.value)} className={`${fieldInputClass(Boolean(validationErrors.bio))} py-2.5`} aria-invalid={Boolean(validationErrors.bio) || undefined} /></label>
              </div>
              <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-border p-3 text-sm font-bold"><input type="checkbox" className="size-4 accent-[var(--primary)]" checked={form.can_go_alexandria} onChange={(event) => { setForm((current) => current ? { ...current, can_go_alexandria: event.target.checked } : current); setDirty('can_go_alexandria'); }} />{t('متاح للنزول الميداني في الإسكندرية')}</label>
            </section>
            {activeCustomFields.length > 0 && <section className="grid gap-4" aria-labelledby="profile-form-custom"><div><h2 id="profile-form-custom" className="text-lg font-black">{t('بيانات إضافية')}</h2><p className="mt-1 text-sm text-muted-foreground">{t('هذه الحقول يحددها الفريق وتظهر هنا حسب إعدادات حسابك.')}</p></div><div className="grid gap-4 sm:grid-cols-2">{activeCustomFields.map((field) => <label key={field.id} className={`grid gap-1.5 text-sm font-bold ${field.field_type === 'long_text' ? 'sm:col-span-2' : ''}`}><span>{field.label}{field.is_required && <span className="ms-1 text-destructive" aria-label={t('مطلوب')}>*</span>}</span>{renderCustomInput(field)}{validationErrors[`custom_fields.${field.id}`] && <span className="text-xs text-destructive" role="alert">{t(validationErrors[`custom_fields.${field.id}`])}</span>}</label>)}</div></section>}
          </fieldset>
        </form>
      </Modal>
      <ConfirmDialog
        isOpen={navigationGuard.isBlocked}
        onClose={navigationGuard.reset}
        onConfirm={() => { discardEdits(); navigationGuard.proceed(); }}
        title={t('عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟')}
        description={t('لو خرجت دلوقتي، التعديلات اللي كتبتها هتضيع.')}
        confirmLabel={t('اقفل من غير حفظ')}
        cancelLabel={t('كمّل التعديل')}
      />
      <ConfirmDialog
        isOpen={showDiscardDialog}
        onClose={() => setShowDiscardDialog(false)}
        onConfirm={discardEdits}
        title={t('عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟')}
        description={t('لو خرجت دلوقتي، التعديلات اللي كتبتها هتضيع.')}
        confirmLabel={t('اقفل من غير حفظ')}
        cancelLabel={t('كمّل التعديل')}
      />
    </>
  );
}
