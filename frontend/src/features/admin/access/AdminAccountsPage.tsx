import { getLocale, translatePlural, translate, localeDirection, useLocale } from '../../../i18n';
import { useState } from 'react';
import { AlertTriangle, Copy, Eye, EyeOff, KeyRound, LayoutGrid, Mail, Pencil, Save, ShieldCheck, ShieldPlus, Sparkles, Trash2, UserCog, Users } from 'lucide-react';
import { useAuthStore } from '../../../store/auth';
import { toast } from '../../../store/toast';
import { toAppError } from '../../../lib/supabase/errors';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ErrorState } from '../../../components/ui/ErrorState';
import { PageHeader } from '../../../components/ui/PageHeader';
import { CardSkeletons } from '../../../components/ui/Skeleton';
import { Modal } from '../../../components/ui/Modal';
import { useUnsavedChangesGuard } from '../../../hooks/useUnsavedChangesGuard';
import { useAdminAccess, useAdminAccounts, useAddAdminAccount, useRemoveAdminAccount, useUpdateAdminPermissions } from './api';
import type { AdminAccount, AdminPermission, AdminPermissions } from '../../../types/db';
import { ADMIN_PERMISSION_OPTIONS, FULL_ADMIN_PERMISSIONS, normalizeAdminPermissions } from './permissions';
import './AdminAccountsPage.css';

function formatDate(value: string) {
  return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG', { dateStyle: 'medium' }).format(new Date(value));
}

function formatAccountsCount(count: number) {
  return translatePlural(count, {
    ar: {
      zero: 'لا توجد حسابات إدارية',
      one: 'حساب إداري واحد',
      two: 'حسابان إداريان',
      few: '{count} حسابات إدارية',
      many: '{count} حساباً إدارياً',
      other: '{count} حساب إداري',
    },
    en: { zero: 'No administrator accounts', one: '{count} administrator account', other: '{count} administrator accounts' },
  });
}

const PASSWORD_LENGTH = 16;
const PASSWORD_MIN = 8;

/** كلمة مرور عشوائية آمنة (crypto.getRandomValues + rejection sampling لتوزيع متساوي) */
function securePassword(chars: string, length: number): string {
  const out: string[] = [];
  const limit = 256 - (256 % chars.length);
  while (out.length < length) {
    const buffer = new Uint8Array(length * 2);
    crypto.getRandomValues(buffer);
    for (const byte of buffer) {
      if (byte >= limit) continue;
      out.push(chars[byte % chars.length]);
      if (out.length === length) break;
    }
  }
  return out.join('');
}

const PERMISSION_GROUPS: ReadonlyArray<{
  title: string;
  description: string;
  keys: ReadonlyArray<AdminPermission>;
}> = [
  {
    title: 'التشغيل اليومي',
    description: 'الأقسام التي يعتمد عليها المشرف في متابعة العمل وإدارة الفريق.',
    keys: ['dashboard', 'members', 'tasks', 'evaluations'],
  },
  {
    title: 'المتابعة والتواصل',
    description: 'أدوات الترتيب والملاحظات والإعلانات وقنوات التواصل والمساعدة.',
    keys: ['ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant'],
  },
];

export default function AdminAccountsPage() {
  useLocale();
  const user = useAuthStore((state) => state.user);
  const access = useAdminAccess(user?.id ?? null);
  const accounts = useAdminAccounts();
  const addAccount = useAddAdminAccount();
  const removeAccount = useRemoveAdminAccount();
  const updatePermissions = useUpdateAdminPermissions();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<AdminAccount | null>(null);
  const [editingAccount, setEditingAccount] = useState<AdminAccount | null>(null);
  const [permissionDraft, setPermissionDraft] = useState<AdminPermissions>(FULL_ADMIN_PERMISSIONS);
  const [savedPermissionDraft, setSavedPermissionDraft] = useState<AdminPermissions>(FULL_ADMIN_PERMISSIONS);
  const inviteGuard = useUnsavedChangesGuard(Boolean(email.trim() || password));
  const permissionsDirty = editingAccount !== null && JSON.stringify(permissionDraft) !== JSON.stringify(savedPermissionDraft);
  const selectedPermissionCount = ADMIN_PERMISSION_OPTIONS.filter(({ key }) => permissionDraft[key]).length;

  // كلمة المرور بتتولد بـ crypto.getRandomValues (مصدر عشوائي آمن) وطول 16 حرف
  const generatePassword = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
    const pwd = securePassword(chars, PASSWORD_LENGTH);
    setPassword(pwd);
    setShowPassword(true);
    toast.success(translate("تم توليد كلمة مرور قوية ({p0} حرف). انسخها وابعتا للمشرف في قناة آمنة.", { p0: PASSWORD_LENGTH }));
  };

  const copyPassword = async () => {
    if (!password) return;
    try {
      await navigator.clipboard.writeText(password);
      toast.success(translate("اتنقلت كلمة المرور للحافظة."));
    } catch {
      toast.error(translate("مقدرناش ننسخ كلمة المرور — حددها وانسخها يدويًا."));
    }
  };

  const addAdmin = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const domEmail = (form.elements.namedItem('email') as HTMLInputElement | null)?.value ?? email;
    const domPassword = (form.elements.namedItem('password') as HTMLInputElement | null)?.value ?? password;
    const cleanEmail = domEmail.trim().toLowerCase();
    const cleanPassword = domPassword.trim();
    if (!cleanEmail) return;
    if (!cleanPassword || cleanPassword.length < 8) {
      toast.error(translate("كلمة المرور مطلوبة ويجب أن تكون 8 أحرف على الأقل لتفعيل الحساب مباشرة."));
      return;
    }
    try {
      const result = await addAccount.mutateAsync({
        email: cleanEmail,
        password: cleanPassword,
      });
      setEmail('');
      setPassword('');
      setShowPassword(false);
      // invited=false معناه الحساب اتعمل بكلمة المرور اللي كتبتها من غير أي بريد
      toast.success(result.invited
        ? translate("تمت إضافة المشرف وتم إرسال دعوة التفعيل على بريده.")
        : translate("تمت إضافة المشرف بكلمة المرور اللي كتبتها. ابعتهاله في قناة آمنة."));
    } catch (cause) {
      toast.error(toAppError(cause, translate("معرفناش نضيف المشرف.")).message);
    }
  };

  const removeAdmin = async () => {
    if (!pendingRemoval) return;
    try {
      await removeAccount.mutateAsync(pendingRemoval.user_id);
      toast.success(translate("اتحذف حساب الدخول وكلمة المرور، واتشال من الإدارة."));
      setPendingRemoval(null);
    } catch (cause) {
      toast.error(toAppError(cause, translate("معرفناش نحذف المشرف.")).message);
    }
  };

  const openPermissions = (account: AdminAccount) => {
    setEditingAccount(account);
    const normalized = normalizeAdminPermissions(account.permissions);
    setPermissionDraft(normalized);
    setSavedPermissionDraft(normalized);
  };

  const closePermissions = () => {
    if (updatePermissions.isPending) return;
    setEditingAccount(null);
  };

  const togglePermission = (permission: AdminPermission) => {
    setPermissionDraft((current) => {
      const next = { ...current, [permission]: !current[permission] };
      if (permission === 'members') {
        next.member_info = next.members;
      }
      return next;
    });
  };

  const selectAllPermissions = () => {
    setPermissionDraft({ ...FULL_ADMIN_PERMISSIONS, member_info: true });
  };

  const deselectAllPermissions = () => {
    const cleared = Object.fromEntries(
      ADMIN_PERMISSION_OPTIONS.map(({ key }) => [key, false]),
    ) as AdminPermissions;
    cleared.member_info = false;
    setPermissionDraft(cleared);
  };

  const savePermissions = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!editingAccount) return;
    try {
      await updatePermissions.mutateAsync({ userId: editingAccount.user_id, permissions: permissionDraft });
      toast.success(translate("اتحفظت صلاحيات المشرف."));
      setSavedPermissionDraft(permissionDraft);
      setEditingAccount(null);
    } catch (cause) {
      toast.error(toAppError(cause, translate("معرفناش نحفظ الصلاحيات.")).message);
    }
  };

  if (access.isPending || (access.isFetching && !access.data)) {
    return <CardSkeletons count={2} />;
  }
  if (access.isError) {
    return <ErrorState message={translate("معرفناش نتحقق من صلاحياتك. أعد المحاولة قبل إدارة الحسابات.")} onRetry={() => { void access.refetch(); }} />;
  }
  const accountCount = accounts.data?.length;
  const ownerAccount = accounts.data?.find((account) => account.role === 'owner');

  return (
    <div className="admins-page" dir={localeDirection()}>
      <PageHeader
        icon={<ShieldCheck size={24} />}
        title={translate("إدارة المشرفين")}
        description={translate("مساحة المالك لإضافة حسابات الإدارة وضبط الأقسام المتاحة لكل مشرف، مع إبقاء حساب المالك محمياً من التعديل والحذف.")}
        actions={<Badge variant="primary">{translate("للمالك فقط")}</Badge>}
      />

      <div className="admins-page__overview">
        <div className="admins-page__summary-card admins-page__summary-card--accent">
          <span className="admins-page__summary-icon" aria-hidden="true"><Users size={20} /></span>
          <div className="admins-page__summary-copy">
            <span className="admins-page__summary-label">{translate("الحسابات الحالية")}</span>
            <strong className="admins-page__summary-value">{accountCount ?? '—'}</strong>
            <span className="admins-page__summary-detail">{accountCount === undefined ? translate("بانتظار تحميل القائمة") : formatAccountsCount(accountCount)}</span>
          </div>
        </div>
        <div className="admins-page__summary-card">
          <span className="admins-page__summary-icon" aria-hidden="true"><LayoutGrid size={20} /></span>
          <div className="admins-page__summary-copy">
            <span className="admins-page__summary-label">{translate("أقسام قابلة للتخصيص")}</span>
            <strong className="admins-page__summary-value">{ADMIN_PERMISSION_OPTIONS.length}</strong>
            <span className="admins-page__summary-detail">{translate("تتغير من محرر الصلاحيات")}</span>
          </div>
        </div>
        <div className="admins-page__summary-card">
          <span className="admins-page__summary-icon" aria-hidden="true"><ShieldCheck size={20} /></span>
          <div className="admins-page__summary-copy">
            <span className="admins-page__summary-label">{translate("حساب المالك")}</span>
            <strong className="admins-page__summary-value">{ownerAccount ? translate("محمي") : '—'}</strong>
            <span className="admins-page__summary-detail">{translate("لا يمكن حذفه أو خفض صلاحياته")}</span>
          </div>
        </div>
      </div>

      <Card className="admins-page__card">
        <form id="admin-account-form" onSubmit={(event) => void addAdmin(event)} className="grid gap-4">
          <div className="admins-page__section-heading">
            <span className="admins-page__section-icon" aria-hidden="true"><ShieldPlus size={20} /></span>
            <div>
              <h2>{translate("إضافة مشرف جديد")}</h2>
              <p>{translate("أنشئ حساب دخول بكلمة مرور ابتدائية. يحصل الحساب على كامل الصلاحيات تلقائياً ويمكن تخصيصها بعد الإضافة.")}</p>
            </div>
          </div>

          <div className="admins-page__fields">
            <div className="admins-page__field">
              <div className="admins-page__field-header">
                <label htmlFor="admin-account-email" className="admins-page__field-label">{translate("البريد الإلكتروني")}<span className="text-red-500" aria-hidden="true">*</span>
                </label>
              </div>
              <div className="admins-page__input-wrap">
                <Mail size={17} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="admin-account-email"
                  name="email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                  placeholder={translate("admin@example.com")}
                  className="admins-page__input w-full ps-10 pe-4 text-left focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
                />
              </div>
              <p className="admins-page__field-help">{translate("البريد المعتمد للمشرف لتسجيل الدخول واستلام الإشعارات.")}</p>
            </div>

            <div className="admins-page__field">
              <div className="admins-page__field-header">
                <label htmlFor="admin-account-password" className="admins-page__field-label">{translate("كلمة المرور الافتراضية")}<span className="text-red-500" aria-hidden="true">*</span>
                </label>
                <button
                  type="button"
                  onClick={generatePassword}
                  className="admins-page__generate-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                >
                  <Sparkles size={14} aria-hidden="true" />{translate("توليد كلمة مرور")}</button>
              </div>
              <div className="admins-page__input-wrap admins-page__password-wrap">
                <KeyRound size={17} aria-hidden="true" className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  id="admin-account-password"
                  name="password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="new-password"
                  required
                  minLength={PASSWORD_MIN}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder={translate("8 أحرف على الأقل")}
                  className={`admins-page__input w-full ps-10 text-left focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] ${password ? 'pe-24' : 'pe-14'}`}
                />
                {password && (
                  <button
                    type="button"
                    onClick={() => void copyPassword()}
                    className="admins-page__password-toggle admins-page__password-copy focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                    aria-label={translate("نسخ كلمة المرور")}
                    title={translate("نسخ كلمة المرور")}
                  >
                    <Copy size={17} aria-hidden="true" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="admins-page__password-toggle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                  aria-label={showPassword ? translate("إخفاء كلمة المرور") : translate("إظهار كلمة المرور")}
                >
                  {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                </button>
              </div>
              <p className="admins-page__field-help">{translate("8 خانات على الأقل، تتيح الدخول المباشر فوراً دون انتظار بريد تفعيل. زر التوليد بينشئ {p0} حرف عشوائي آمن.", { p0: PASSWORD_LENGTH })}</p>
            </div>
          </div>

          <div className="admins-page__form-footer">
            <p className="admins-page__form-note">{translate("بعد الإضافة، افتح محرر الصلاحيات لتقليل الأقسام المتاحة حسب مسؤولية المشرف.")}</p>
            <Button
              type="submit"
              icon={<ShieldPlus size={18} />}
              isLoading={addAccount.isPending}
              loadingText={translate("بنضيف المشرف...")}
              fullOnMobile
            >{translate("إضافة المشرف")}</Button>
          </div>
        </form>
      </Card>

      <Card className="admins-page__card">
        <div className="admins-page__list-heading">
          <div>
            <h3><Users size={20} aria-hidden="true" />{translate(" حسابات الإدارة")}</h3>
            <p>{accountCount === undefined ? translate("جاري تحميل الحسابات والصلاحيات الحالية.") : translate("{p0} — راجع كل حساب قبل تعديل صلاحياته.", {p0: (formatAccountsCount(accountCount))})}</p>
          </div>
          <div className="flex items-center gap-2">
            {accounts.isFetching && !accounts.isPending && <span className="admins-page__refreshing">{translate("جاري التحديث…")}</span>}
            <Badge variant="success">{translate("الصلاحيات تحت سيطرتك")}</Badge>
          </div>
        </div>

        {accounts.isPending && <CardSkeletons count={2} />}
        {accounts.isError && <ErrorState message={translate("معرفناش نحمّل حسابات الإدارة.")} onRetry={() => { void accounts.refetch(); }} />}
        {accounts.data?.length === 0 && <EmptyState title={translate("مفيش حسابات إدارة")} description={translate("حساب المالك يظهر هنا تلقائياً بعد تسجيل الدخول.")} />}
        {accounts.data && accounts.data.length > 0 && (
          <div className="admins-page__account-list">
            {accounts.data.map((account) => {
              const isOwner = account.role === 'owner';
              const enabledCount = ADMIN_PERMISSION_OPTIONS.filter(({ key }) => account.permissions?.[key] === true).length;
              return (
                <article key={account.user_id} className="admins-page__account">
                  <div className="admins-page__account-main">
                    <span className={`admins-page__account-icon ${isOwner ? 'admins-page__account-icon--owner' : ''}`} aria-hidden="true">
                      {isOwner ? <ShieldCheck size={21} /> : <UserCog size={21} />}
                    </span>
                    <div className="admins-page__account-copy">
                      <p className="admins-page__account-email" dir="ltr">{account.email}</p>
                      <p className="admins-page__account-meta">
                        {isOwner ? translate("المالك الأساسي · لا يمكن حذفه أو تخفيض صلاحياته") : translate("له {p0} من {p1} أقسام · أُضيف {p2}", {p0: (enabledCount), p1: (ADMIN_PERMISSION_OPTIONS.length), p2: (formatDate(account.created_at))})}
                      </p>
                    </div>
                  </div>
                  <div className="admins-page__account-side">
                    <Badge variant={isOwner ? 'warning' : 'primary'}>{isOwner ? translate("مالك النظام") : enabledCount === ADMIN_PERMISSION_OPTIONS.length ? translate("مشرف كامل") : translate("صلاحيات مخصصة · {p0}", {p0: (enabledCount)})}</Badge>
                    {!isOwner && (
                      <div className="admins-page__account-actions">
                        <Button type="button" variant="secondary" icon={<Pencil size={16} />} onClick={() => openPermissions(account)} className="admins-page__account-action">{translate("تعديل الصلاحيات")}</Button>
                        <Button type="button" variant="secondary" icon={<Trash2 size={16} />} onClick={() => setPendingRemoval(account)} className="admins-page__account-action admins-page__account-action--danger">{translate("حذف الحساب")}</Button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </Card>

      <ConfirmDialog
        isOpen={pendingRemoval !== null}
        onClose={() => setPendingRemoval(null)}
        onConfirm={() => void removeAdmin()}
        title={translate("حذف حساب المشرف نهائياً؟")}
        itemName={pendingRemoval?.email}
        description={translate("هيتحذف حساب الدخول من Supabase Auth بما فيه بيانات كلمة المرور ووسائل الدخول، وهتتشال صلاحياته فوراً. مش هيقدر يسجل دخول تاني. الحذف نهائي.")}
        confirmLabel={translate("حذف الحساب نهائياً")}
        isPending={removeAccount.isPending}
        pendingLabel={translate("بنحذف الحساب...")}
      />

      <ConfirmDialog
        isOpen={inviteGuard.isBlocked}
        onClose={inviteGuard.reset}
        onConfirm={inviteGuard.proceed}
        title={translate("عندك بيانات مش محفوظة")}
        description={translate("لو خرجت دلوقتي هتضيع بيانات دعوة المشرف. تقدر ترجع وتكملها أو تخرج من غير حفظ.")}
        confirmLabel={translate("اخرج من غير حفظ")}
        cancelLabel={translate("كمّل التعديل")}
        destructive={false}
      />

      <Modal
        isOpen={editingAccount !== null}
        onClose={closePermissions}
        title={translate("تعديل صلاحيات المشرف")}
        subtitle={editingAccount?.email}
        icon={<ShieldCheck size={20} />}
        maxWidth="xl"
        dirty={permissionsDirty}
        dirtyMessage={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={closePermissions} disabled={updatePermissions.isPending} fullOnMobile>{translate("إلغاء")}</Button>
            <Button type="submit" form="admin-permissions-form" icon={<Save size={17} />} isLoading={updatePermissions.isPending} loadingText={translate("بنحفظ...")} disabled={selectedPermissionCount === 0} fullOnMobile>{translate("حفظ الصلاحيات")}</Button>
          </div>
        )}
      >
        <form id="admin-permissions-form" onSubmit={(event) => void savePermissions(event)} className="grid gap-4">
          <div className="admins-page__permission-toolbar">
            <p className="admins-page__permission-count" aria-live="polite">{translate("الأقسام المحددة: {p0} من {p1}", { p0: selectedPermissionCount, p1: ADMIN_PERMISSION_OPTIONS.length })}
            </p>
            <div className="admins-page__permission-actions">
              <button type="button" onClick={selectAllPermissions} className="admins-page__text-button focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{translate("تحديد كل الأقسام")}</button>
              <span className="text-[var(--text-muted)]" aria-hidden="true">·</span>
              <button type="button" onClick={deselectAllPermissions} className="admins-page__text-button admins-page__text-button--muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]">{translate("إلغاء التحديد")}</button>
            </div>
          </div>

          {selectedPermissionCount === 0 && (
            <p role="alert" className="admins-page__permission-warning">
              <AlertTriangle size={17} aria-hidden="true" />
              <span>{translate("من غير أي قسم، المشرف مش هيقدر يدخل أي صفحة. اختار قسم واحد على الأقل عشان تقدر تحفظ.")}</span>
            </p>
          )}

          <div className="admins-page__permission-groups">
            {PERMISSION_GROUPS.map((group) => (
              <fieldset key={group.title} className="admins-page__permission-group">
                <legend className="admins-page__permission-group-heading">
                  <span>{translate(group.title)}</span>
                  <span className="admins-page__permission-group-description">{translate(group.description)}</span>
                </legend>
                <div className="admins-page__permission-grid">
                  {group.keys.map((permission) => {
                    const option = ADMIN_PERMISSION_OPTIONS.find(({ key }) => key === permission);
                    if (!option) return null;
                    return (
                      <label key={option.key} className="admins-page__permission-option">
                        <input
                          id={`permission-${option.key}`}
                          type="checkbox"
                          checked={permissionDraft[option.key]}
                          onChange={() => togglePermission(option.key)}
                          aria-describedby={`permission-${option.key}-description`}
                        />
                        <span className="admins-page__permission-option-copy">
                          <span className="admins-page__permission-option-title">{translate(option.label)}</span>
                          <span id={`permission-${option.key}-description`} className="admins-page__permission-option-description">{translate(option.description)}</span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ))}
          </div>

          <div className="admins-page__permission-note">
            <p><strong>{translate("معلومات حول الأقسام المحمية:")}</strong></p>
            <ul className="list-disc list-inside space-y-0.5">
              <li><strong>{translate("إدارة المشرفين:")}</strong>{translate(" محصورة حصرياً بمالك النظام الأساسي لحماية الحسابات ومنع المشرفين من تعديل أو حذف بعضهم البعض.")}</li>
              <li><strong>{translate("بوابة الأعضاء:")}</strong>{translate(" رابط شخصي عام لكل عضو (")}<code className="font-mono text-[11px]">/portal</code>{translate(") ومتاحة تلقائياً دون صلاحية إدارية.")}</li>
            </ul>
          </div>
        </form>
      </Modal>
    </div>
  );
}
