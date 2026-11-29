import { translate, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Contrast,
  Eye,
  Image as ImageIcon,
  Link2,
  Monitor,
  MessageCircle,
  Moon,
  Palette,
  RotateCcw,
  Save,
  Sparkles,
  Sun,
  Type,
  Undo2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { PageHeader } from '../../components/ui/PageHeader';
import { Badge } from '../../components/ui/Badge';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { useUnsavedChangesGuard } from '../../hooks/useUnsavedChangesGuard';
import { toast } from '../../store/toast';
import { generateTheme } from './palette';
import { FONT_OPTIONS, RADIUS_OPTIONS, THEME_PRESETS, fontStylesheetHref, presetById, previewTokens } from './designSystem';
import {
  DEFAULT_PLATFORM_SETTINGS,
  TEXT_RULES,
  diffPlatformSettings,
  toEditable,
  validatePlatformSettings,
  type DefaultThemeMode,
  type EditablePlatformSettings,
  type RadiusScale,
  type SurfaceStyle,
  type ValidationError,
  type ValidationErrors,
} from './settings';
import { isMissingPlatformMigration, usePlatformSettingsQuery, useUpdatePlatformSettings, useUploadPlatformLogo, validateLogoFile } from './api';
import { usePlatform } from './store';
import { ColorField, Field, Segmented, Switch, inputClass } from './controls';
import { PlatformPreview } from './PlatformPreview';
import { SettingsNavigation, sectionForSetting, type SettingsSection } from './SettingsNavigation';
import { LogoMark } from './BrandLogo';
import { MessageComposer } from '../messages/MessageComposer';
import { DEFAULT_TEMPLATES, type MessageKind } from '../messages/messageTemplate';
import { sampleAnnouncementValues, sampleTaskValues, messageBrandOf } from '../messages/preview';
import { baseTemplateOf, useMessageTemplates, useUpdateMessageTemplates } from '../messages/api';

type TextKey = keyof typeof TEXT_RULES | 'support_email';

interface TextFieldDef {
  key: TextKey;
  label: string;
  hint?: string;
  placeholder?: string;
  dir?: 'ltr' | 'rtl';
  type?: 'text' | 'email';
}

const IDENTITY_FIELDS: TextFieldDef[] = [
  { key: 'platform_name', label: 'اسم المنصة', hint: 'يظهر في عنوان المتصفح، الشريط الجانبي، صفحات الدخول والإشعارات.', placeholder: 'مثال: منصة النور' },
  { key: 'short_name', label: 'الاسم المختصر', hint: 'للأماكن الضيقة، والأيقونة البديلة لو مفيش شعار، ورسائل واتساب.', placeholder: 'مثال: النور' },
  { key: 'latin_name', label: 'الاسم باللاتيني', hint: 'سطر صغير تحت الاسم في صفحات الدخول (اختياري).', placeholder: 'AL NOUR TEAM', dir: 'ltr' },
  { key: 'tagline', label: 'وصف المنصة', hint: 'يظهر بعد الاسم في عنوان تبويب المتصفح (اختياري).', placeholder: 'نظام إدارة الفريق' },
];

const TEAM_FIELDS: TextFieldDef[] = [
  { key: 'team_name', label: 'اسم الفريق', hint: 'في رسائل الترحيب والدعوات: «أهلاً بك في …».', placeholder: 'مثال: فريق النور' },
  { key: 'admin_signature', label: 'توقيع الإدارة', hint: 'الاسم الافتراضي للمقيِّم وكاتب الملاحظات، وتوقيع رسائل واتساب.', placeholder: 'مثال: إدارة النور' },
  { key: 'admin_portal_label', label: 'وصف لوحة الإدارة', hint: 'السطر الصغير تحت الاسم في الشريط الجانبي.', placeholder: 'مركز العمليات' },
  { key: 'member_portal_label', label: 'اسم بوابة الأعضاء', hint: 'عنوان البوابة اللي بيدخل منها الأعضاء.', placeholder: 'بوابة الأعضاء' },
  { key: 'assistant_name', label: 'اسم المساعد الذكي', hint: 'يظهر في صفحة المساعد ورسائله وملاحظاته.', placeholder: 'مساعد النور الذكي' },
  { key: 'owner_contact', label: 'جهة التواصل مع المالك', hint: 'تظهر للحسابات غير المصرّح لها: «تواصل مع …» (اسم أو رقم، اختياري).', placeholder: 'مثال: أحمد — 010xxxxxxxx' },
  { key: 'support_email', label: 'بريد الدعم', hint: 'اختياري — يظهر للأعضاء كوسيلة تواصل.', placeholder: 'support@example.com', dir: 'ltr', type: 'email' },
  { key: 'footer_text', label: 'نص التذييل', hint: 'لو سبته فاضي هيظهر: «اسم المنصة © السنة».', placeholder: 'جميع الحقوق محفوظة لفريق النور' },
];

const SURFACE_OPTIONS = [
  { value: 'tinted' as SurfaceStyle, label: 'مُلوّنة بالهوية' },
  { value: 'neutral' as SurfaceStyle, label: 'محايدة' },
];

const MODE_OPTIONS = [
  { value: 'light' as DefaultThemeMode, label: 'فاتح', icon: <Sun size={16} aria-hidden="true" /> },
  { value: 'dark' as DefaultThemeMode, label: 'داكن', icon: <Moon size={16} aria-hidden="true" /> },
  { value: 'system' as DefaultThemeMode, label: 'تلقائي', icon: <Monitor size={16} aria-hidden="true" /> },
];

const FONT_SAMPLE = 'منصة فريقك ١٢٣ أبجد هوز';

/** تحميل خفيف لعينات الخطوط (حروف العينات فقط عبر text=) */
function useFontSamples() {
  useEffect(() => {
    const families = FONT_OPTIONS.map((f) => f.google).filter(Boolean).map((g) => `family=${g}`).join('&');
    const glyphs = encodeURIComponent(`${FONT_SAMPLE}${FONT_OPTIONS.map((f) => f.label).join('')}`);
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.id = 'platform-font-samples';
    link.href = `https://fonts.googleapis.com/css2?${families}&text=${glyphs}&display=swap`;
    document.head.appendChild(link);
    return () => link.remove();
  }, []);
}

/** تحميل الخط الكامل للمسودة حتى تظهر المعاينة بالخط المختار قبل الحفظ */
function useDraftFont(fontId: EditablePlatformSettings['font_family']) {
  useEffect(() => {
    const href = fontStylesheetHref(fontId);
    if (!href) return undefined;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.platformFontPreview = '';
    document.head.appendChild(link);
    return () => link.remove();
  }, [fontId]);
}

/** خطأ التحقق بيتخزن كمفتاح + معاملات، وهنا بيترجم باللغة الحالية */
function formatValidationError(error: ValidationError | undefined): string | undefined {
  if (!error) return undefined;
  const params = error.params
    ? Object.fromEntries(Object.entries(error.params).map(([key, value]) => [key, typeof value === 'string' ? translate(value) : value]))
    : undefined;
  return translate(error.key, params);
}

/** أسهم الكيبورد جوه أي radiogroup (ثيمات/خطوط) مع عكس الاتجاه في RTL */
function moveRadio(event: KeyboardEvent<HTMLButtonElement>, index: number, count: number, rtl: boolean, select: (index: number) => void) {
  let next: number | null = null;
  if (event.key === 'ArrowRight') next = index + (rtl ? -1 : 1);
  else if (event.key === 'ArrowLeft') next = index + (rtl ? 1 : -1);
  else if (event.key === 'ArrowDown') next = index + 1;
  else if (event.key === 'ArrowUp') next = index - 1;
  else if (event.key === 'Home') next = 0;
  else if (event.key === 'End') next = count - 1;
  if (next === null) return;
  event.preventDefault();
  const target = (next + count) % count;
  select(target);
  const radios = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="radio"]');
  radios?.[target]?.focus({ preventScroll: true });
}

function SectionCard({ id, icon, title, description, children }: { id: string; icon: ReactNode; title: string; description: string; children: ReactNode }) {
  useLocale();
  return (
    <Card className="grid min-w-0 grid-cols-1 gap-5" aria-labelledby={`${id}-title`} id={id}>
      <div className="flex items-start gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-border bg-accent text-accent-foreground" aria-hidden="true">{icon}</span>
        <div className="min-w-0">
          <h2 id={`${id}-title`} className="text-base font-extrabold text-foreground sm:text-lg">{title}</h2>
          <p className="mt-0.5 text-sm leading-6 text-muted-foreground">{description}</p>
        </div>
      </div>
      {children}
    </Card>
  );
}

function LogoSlot({ id, title, description, value, fallbackName, fallbackSrc = '', dark, tokens, onChange, error }: {
  id: string;
  title: string;
  description: string;
  value: string;
  fallbackName: string;
  /** الشعار اللي هيظهر فعلياً لو الخانة دي فاضية (للداكن: الشعار الأساسي) */
  fallbackSrc?: string;
  dark: boolean;
  /** توكنز المسودة الحالية علشان الحرف البديل يتلوّن بلون الهوية الجديد */
  tokens: CSSProperties;
  onChange: (url: string) => void;
  error?: string;
}) {
  useLocale();
  const upload = useUploadPlatformLogo();
  const fileRef = useRef<HTMLInputElement>(null);
  const [showUrl, setShowUrl] = useState(false);

  const onFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    const invalid = validateLogoFile(file);
    if (invalid) {
      toast.error(invalid);
      return;
    }
    try {
      const url = await upload.mutateAsync({ file, variant: dark ? 'dark' : 'light' });
      onChange(url);
      toast.success(translate("اترفع الشعار. اضغط «حفظ التغييرات» عشان يتطبق."));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("معرفناش نرفع الشعار."));
    }
  };

  return (
    <div className="grid content-start gap-3 rounded-2xl border border-border bg-[var(--surface-2)] p-4" data-field={id}>
      <div>
        <h3 className="text-sm font-extrabold text-foreground">{title}</h3>
        <p className="mt-0.5 text-xs leading-5 text-muted-foreground">{description}</p>
      </div>
      <div
        className={`${dark ? 'dark' : 'theme-light-scope'} grid min-h-28 place-items-center rounded-xl border border-border`}
        style={{ ...tokens, background: 'var(--card)' }}
      >
        <div className="flex items-center gap-3">
          <LogoMark key={value || fallbackSrc} src={value || fallbackSrc} name={fallbackName} size={56} />
          {!value && (
            <span className="text-xs font-bold text-muted-foreground">
              {fallbackSrc ? translate("بيستخدم الشعار الأساسي") : translate("حرف أول تلقائي")}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => void onFile(e)} />
        <Button type="button" variant="secondary" icon={<Upload size={16} />} isLoading={upload.isPending} loadingText={translate("بنرفع...")} onClick={() => fileRef.current?.click()}>{translate("رفع صورة")}</Button>
        <Button type="button" variant="ghost" icon={<Link2 size={16} />} onClick={() => setShowUrl((v) => !v)} aria-expanded={showUrl}>{translate("رابط مباشر")}</Button>
        {value && (
          <Button type="button" variant="ghost" icon={<X size={16} />} onClick={() => onChange('')}>
            {dark ? translate("إزالة") : translate("بدون شعار")}
          </Button>
        )}
      </div>
      {(showUrl || error) && (
        <Field id={id} label={translate("رابط الشعار")} hint={translate("https://… أو مسار داخلي يبدأ بـ / (مثل /logo.png).")} error={error}>
          <input
            id={id}
            dir="ltr"
            className={inputClass}
            value={value}
            placeholder="https://example.com/logo.png"
            aria-invalid={Boolean(error) || undefined}
            onChange={(e) => onChange(e.target.value)}
          />
        </Field>
      )}
      <p className="text-[11px] leading-5 text-[var(--text-muted)]">{translate("PNG أو JPG أو WEBP بحد أقصى 1 ميجا — يفضّل صورة مربعة بخلفية شفافة (512×512).")}</p>
    </div>
  );
}

function ContrastReportList({ draft }: { draft: EditablePlatformSettings }) {
  useLocale();
  const report = useMemo(() => generateTheme(draft.primary_color, draft.accent_color, draft.surface_style).report, [draft.primary_color, draft.accent_color, draft.surface_style]);
  return (
    <div className="grid gap-2 rounded-2xl border border-border bg-[var(--surface-2)] p-4" aria-live="polite">
      <div className="flex items-center gap-2 text-sm font-extrabold text-foreground">
        <Contrast size={16} aria-hidden="true" />{translate(" فحص سهولة القراءة (WCAG)")}</div>
      <ul className="grid gap-1.5 sm:grid-cols-2">
        {report.checks.map((check) => (
          <li key={check.label} className="flex items-center justify-between gap-2 rounded-lg bg-card px-2.5 py-1.5 text-xs">
            <span className="flex min-w-0 items-center gap-1.5 text-foreground">
              {check.pass
                ? <CheckCircle2 size={14} className="shrink-0 text-[var(--success)]" aria-hidden="true" />
                : <AlertTriangle size={14} className="shrink-0 text-[var(--warning)]" aria-hidden="true" />}
              <span className="truncate">{translate(check.label)}</span>
            </span>
            <span className="shrink-0 font-mono tabular-nums text-muted-foreground" dir="ltr">{check.ratio.toFixed(2)}:1</span>
          </li>
        ))}
      </ul>
      {(report.primaryAdjustedLight || report.primaryAdjustedDark) && (
        <p className="text-xs leading-5 text-muted-foreground">{translate("اللون المختار ")}{report.primaryAdjustedLight ? translate("فاتح على الخلفية البيضاء") : translate("غامق على الخلفية الداكنة")}{translate("، فالمنصة بتستخدم درجة معدّلة منه تلقائياً عشان الأزرار والنصوص تفضل مقروءة — شوف المعاينة.")}</p>
      )}
    </div>
  );
}

export default function PlatformSettingsPage() {
  const { dir } = useLocale();
  const [activeSection, setActiveSection] = useState<SettingsSection>('identity');
  const [focusField, setFocusField] = useState<string | null>(null);
  const [templateKind, setTemplateKind] = useState<MessageKind>('task');
  const templates = useMessageTemplates(true);
  const updateTemplates = useUpdateMessageTemplates();
  const [templateDraft, setTemplateDraft] = useState<string | null>(null);
  const templateBase = baseTemplateOf(templates.data, templateKind);
  const templateValue = templateDraft ?? templateBase;
  const templateBrand = messageBrandOf(usePlatform());
  const templatePreview = templateKind === 'task' ? sampleTaskValues(templateBrand) : sampleAnnouncementValues(templateBrand);
  const saveMessageTemplate = () => updateTemplates.mutate({ [templateKind]: templateValue }, { onSuccess: () => { setTemplateDraft(null); toast.success(translate("اتحفظ قالب رسالة واتساب.")); }, onError: (e) => toast.error(e instanceof Error ? e.message : translate("معرفناش نحفظ القالب.")) });

  const query = usePlatformSettingsQuery();
  const current = usePlatform();
  const saved = query.data ?? current;
  const base = useMemo(() => toEditable(saved), [saved]);
  const [draft, setDraft] = useState<EditablePlatformSettings>(base);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showErrors, setShowErrors] = useState(false);
  /** خطأ الحفظ بيظهر جوه شريط الحفظ بدل توست بيغطيه */
  const [saveError, setSaveError] = useState<string | null>(null);
  const update = useUpdatePlatformSettings();
  const migrationMissing = query.isError && isMissingPlatformMigration(query.error);

  useFontSamples();
  useDraftFont(draft.font_family);

  const patch = useMemo(() => diffPlatformSettings(base, draft), [base, draft]);
  const dirty = Object.keys(patch).length > 0;
  // تعديل القالب بيتعدّي على حارس المسودة كمان، وإلا بيضيع لو المستخدم نط من الصفحة
  const templateDirty = templateValue.trim() !== templateBase.trim();
  const guardDirty = dirty || templateDirty;
  const unsavedGuard = useUnsavedChangesGuard(guardDirty);
  const errors = useMemo(() => validatePlatformSettings(draft), [draft]);
  const hasErrors = Object.keys(errors).length > 0;
  const visibleErrors: ValidationErrors = showErrors ? errors : {};
  const dirtySections = new Set<SettingsSection>(Object.keys(patch).map(sectionForSetting));
  if (templateDirty) dirtySections.add('messages');

  // Panels stay mounted, so switching sections never discards editor drafts.
  useEffect(() => {
    if (!focusField) return;
    const control = document.getElementById(focusField);
    control?.focus({ preventScroll: true });
    const field = document.querySelector<HTMLElement>(`[data-field="${focusField}"]`);
    if (field) {
      const top = field.getBoundingClientRect().top + window.scrollY - 112;
      window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
    }
    setFocusField(null);
  }, [activeSection, focusField]);

  // لما الإعدادات المحفوظة تتحدّث (حفظ/تحميل) والمستخدم مش بيعدّل — نزامن المسودة
  const lastBase = useRef(base);
  useEffect(() => {
    if (lastBase.current === base) return;
    const wasPristine = Object.keys(diffPlatformSettings(lastBase.current, draft)).length === 0;
    lastBase.current = base;
    if (wasPristine) setDraft(base);
  }, [base, draft]);

  const set = <K extends keyof EditablePlatformSettings>(key: K, value: EditablePlatformSettings[K]) => {
    setSaveError(null);
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setColor = (key: 'primary_color' | 'accent_color', hex: string) => {
    setDraft((prev) => {
      const next = { ...prev, [key]: hex };
      const match = THEME_PRESETS.find((p) => p.primary === next.primary_color && p.accent === next.accent_color && p.surface === next.surface_style);
      return { ...next, theme_preset: match ? match.id : 'custom' };
    });
  };

  const applyPreset = (id: (typeof THEME_PRESETS)[number]['id']) => {
    const preset = presetById(id);
    if (!preset) return;
    setDraft((prev) => ({ ...prev, theme_preset: preset.id, primary_color: preset.primary, accent_color: preset.accent, surface_style: preset.surface }));
  };

  const save = async () => {
    if (hasErrors) {
      setShowErrors(true);
      const first = Object.keys(errors)[0];
      setActiveSection(sectionForSetting(first));
      setFocusField(first);
      setSaveError(translate("في حقول محتاجة مراجعة — صلّحها وجرّب تاني."));
      return;
    }
    setSaveError(null);
    try {
      const result = await update.mutateAsync(patch);
      lastBase.current = toEditable(result);
      setDraft(toEditable(result));
      setShowErrors(false);
      toast.success(translate("اتحفظت إعدادات المنصة واتطبقت على كل المستخدمين."));
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : translate("معرفناش نحفظ الإعدادات."));
    }
  };

  const textInput = (field: TextFieldDef) => {
    const rule = TEXT_RULES[field.key];
    const value = String(draft[field.key as keyof EditablePlatformSettings] ?? '');
    const id = field.key;
    const error = formatValidationError(visibleErrors[field.key as keyof EditablePlatformSettings]);
    return (
      <Field
        key={id}
        id={id}
        label={translate(field.label)}
        hint={translate(field.hint)}
        error={error}
        required={Boolean(rule && rule.min > 0)}
        counter={rule ? { value: value.trim().length, max: rule.max } : undefined}
      >
        <input
          id={id}
          type={field.type ?? 'text'}
          dir={field.dir ?? 'auto'}
          className={inputClass}
          value={value}
          placeholder={translate(field.placeholder)}
          maxLength={rule?.max ?? 120}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-error` : field.hint ? `${id}-hint` : undefined}
          onChange={(e) => set(field.key as keyof EditablePlatformSettings, e.target.value as never)}
        />
      </Field>
    );
  };

  if (query.isPending && !query.data && !migrationMissing) {
    return <CardSkeletons count={3} />;
  }

  return (
    <div className="mx-auto grid w-full min-w-0 max-w-6xl grid-cols-1 gap-6 pb-8" dir={localeDirection()} data-testid="platform-settings">
      <PageHeader
        icon={<Palette size={24} />}
        title={translate("إعدادات المنصة")}
        description={translate('إدارة هوية المنصة ومظهرها ورسائلها من مكان واحد.')}
        actions={(
          <>
            <Badge variant="primary">{translate("للمالك فقط")}</Badge>
            <Button type="button" variant="secondary" icon={<Eye size={16} />} onClick={() => setActiveSection('preview')}>{translate("معاينة مباشرة")}</Button>
            <Button type="button" variant="secondary" icon={<RotateCcw size={16} />} onClick={() => setConfirmReset(true)}>{translate("القيم الافتراضية")}</Button>
          </>
        )}
      />

      {migrationMissing && (
        <div className="flex items-start gap-3 rounded-2xl border border-[var(--warning)] bg-[var(--attention-soft)] p-4 text-sm text-[var(--attention-soft-foreground)]" role="alert">
          <AlertTriangle size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <div className="grid gap-1">
            <strong>{translate("جدول إعدادات المنصة مش موجود في قاعدة البيانات لسه.")}</strong>
            <span className="leading-6">{translate("طبّق الهجرة ")}<code dir="ltr" className="font-mono">backend/migrations/0024_platform_customization.sql</code>{translate(" من Supabase SQL Editor، وبعدها ارجع هنا. لحد ما تتطبق، المنصة شغالة بالهوية الافتراضية.")}</span>
          </div>
        </div>
      )}
      {query.isError && !migrationMissing && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4 text-sm" role="alert">
          <span className="text-foreground">{translate("معرفناش نحمّل آخر إعدادات من الخادم — المعروض هو آخر نسخة محفوظة على الجهاز.")}</span>
          <Button type="button" variant="secondary" onClick={() => void query.refetch()}>{translate("إعادة المحاولة")}</Button>
        </div>
      )}
      {!saved.is_configured && !migrationMissing && (
        <div className="flex items-start gap-3 rounded-2xl border border-primary/30 bg-accent p-4 text-sm text-accent-foreground">
          <Sparkles size={20} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="leading-6">{translate("المنصة لسه بالهوية الافتراضية. غيّر الاسم واللوجو والألوان براحتك، وتابع النتيجة في المعاينة الحية قبل الحفظ.")}</span>
        </div>
      )}

      <SettingsNavigation active={activeSection} onChange={setActiveSection} dirtySections={dirtySections} />
      <p className="px-1 text-sm leading-6 text-muted-foreground">{translate('اختار القسم اللي عايز تعدّله. المسودة بتفضل محفوظة وأنت بتتنقل.')}</p>

      <div id="settings-panel-identity" role="tabpanel" aria-labelledby="settings-tab-identity" hidden={activeSection !== 'identity'} className="min-w-0" data-settings-panel="identity">
        <div id="settings-m-panel-identity" className="grid min-w-0 gap-6">
          <SectionCard id="identity" icon={<Type size={20} />} title={translate("هوية المنصة")} description={translate("الاسم اللي بيظهر في كل مكان في النظام.")}>
            <div className="grid gap-4 sm:grid-cols-2">{IDENTITY_FIELDS.map(textInput)}</div>
          </SectionCard>

          <SectionCard id="team" icon={<Users size={20} />} title={translate("الفريق والنصوص")} description={translate("الفريق اللي بيدير المنصة، والتوقيعات والمسميات اللي بتظهر للأعضاء.")}>
            <div className="grid gap-4 sm:grid-cols-2">{TEAM_FIELDS.map(textInput)}</div>
          </SectionCard>
        </div>
      </div>

      <div id="settings-panel-logo" role="tabpanel" aria-labelledby="settings-tab-logo" hidden={activeSection !== 'logo'} className="min-w-0" data-settings-panel="logo">
        <div id="settings-m-panel-logo" className="grid min-w-0 gap-6">
          <SectionCard id="logo" icon={<ImageIcon size={20} />} title={translate("الشعار")} description={translate("ارفع لوجو فريقك أو الصق رابط. لو مفيش شعار، بيظهر أول حرف من الاسم المختصر بلون الهوية.")}>
            <div className="grid gap-4 md:grid-cols-2">
              <LogoSlot
                id="logo_url"
                title={translate("الشعار الأساسي")}
                description={translate("بيظهر في الوضع الفاتح، وفي الداكن لو مفيش شعار خاص بيه. بيستخدم كأيقونة للموقع كمان.")}
                value={draft.logo_url}
                fallbackName={draft.short_name || draft.platform_name}
                dark={false}
                tokens={previewTokens(draft, 'light') as CSSProperties}
                onChange={(url) => set('logo_url', url)}
                error={formatValidationError(visibleErrors.logo_url)}
              />
              <LogoSlot
                id="logo_dark_url"
                title={translate("شعار الوضع الداكن")}
                description={translate("اختياري — لو اللوجو غامق ومش واضح على الخلفية الداكنة.")}
                value={draft.logo_dark_url}
                fallbackName={draft.short_name || draft.platform_name}
                fallbackSrc={draft.logo_url}
                dark
                tokens={previewTokens(draft, 'dark') as CSSProperties}
                onChange={(url) => set('logo_dark_url', url)}
                error={formatValidationError(visibleErrors.logo_dark_url)}
              />
            </div>
          </SectionCard>
        </div>
      </div>

      <div id="settings-panel-design" role="tabpanel" aria-labelledby="settings-tab-design" hidden={activeSection !== 'design'} className="min-w-0" data-settings-panel="design">
        <div id="settings-m-panel-design" className="grid min-w-0 gap-6">
          <SectionCard id="design" icon={<Palette size={20} />} title={translate("نظام التصميم")} description={translate("الألوان والأسطح والزوايا والخط. كل الدرجات (فاتح وداكن) بتتولّد تلقائياً من لون الهوية مع ضمان التباين.")}>
            <div className="grid gap-2">
              <span className="text-sm font-bold text-[var(--text)]" id="preset-label">{translate("ثيمات جاهزة")}</span>
              <div role="radiogroup" aria-labelledby="preset-label" className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                {THEME_PRESETS.map((preset, index) => {
                  const active = draft.theme_preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => applyPreset(preset.id)}
                      onKeyDown={(event) => moveRadio(event, index, THEME_PRESETS.length, dir === 'rtl', (target) => {
                        const next = THEME_PRESETS[target];
                        if (next) applyPreset(next.id);
                      })}
                      className={`flex min-h-12 min-w-0 items-center gap-2 rounded-xl border px-2.5 py-1.5 text-start text-xs font-bold leading-snug transition-colors sm:text-sm ${
                        active ? 'border-primary bg-accent text-accent-foreground shadow-xs' : 'border-border bg-card text-foreground hover:border-primary/40'
                      }`}
                    >
                      <span className="flex shrink-0 -space-x-1.5 rtl:space-x-reverse" aria-hidden="true">
                        <span className="size-5 rounded-full border-2 border-[var(--card)]" style={{ background: preset.primary }} />
                        <span className="size-5 rounded-full border-2 border-[var(--card)]" style={{ background: preset.accent }} />
                      </span>
                      <span className="line-clamp-2 min-w-0 break-words" title={translate(preset.label)}>{translate(preset.label)}</span>
                    </button>
                  );
                })}
              </div>
              {draft.theme_preset === 'custom' && <p className="text-xs text-muted-foreground">{translate("ألوان مخصّصة من اختيارك.")}</p>}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <ColorField id="primary_color" label={translate("اللون الأساسي")} hint={translate("الأزرار، العناصر النشطة، الروابط والتمييز.")} value={draft.primary_color} onChange={(hex) => setColor('primary_color', hex)} error={formatValidationError(visibleErrors.primary_color)} />
              <ColorField id="accent_color" label={translate("لون التمييز")} hint={translate("التوهج، حلقات التركيز، التدرجات والرسوم.")} value={draft.accent_color} onChange={(hex) => setColor('accent_color', hex)} error={formatValidationError(visibleErrors.accent_color)} />
            </div>

            <ContrastReportList draft={draft} />

            <div className="grid gap-4 lg:grid-cols-2">
              <Segmented label={translate("الأسطح والخلفيات")} value={draft.surface_style} options={SURFACE_OPTIONS} onChange={(v) => {
                setDraft((prev) => {
                  const match = THEME_PRESETS.find((p) => p.primary === prev.primary_color && p.accent === prev.accent_color && p.surface === v);
                  return { ...prev, surface_style: v, theme_preset: match ? match.id : 'custom' };
                });
              }} />
              <Segmented label={translate("الوضع الافتراضي للزوار")} hint={translate("«تلقائي» بيتبع إعداد جهاز الزائر. اللي اختار وضع بنفسه بيفضل على اختياره.")} value={draft.default_theme_mode} options={MODE_OPTIONS} onChange={(v) => set('default_theme_mode', v)} />
            </div>

            <Segmented<RadiusScale>
              label={translate("استدارة الزوايا")}
              value={draft.radius_scale}
              columnsClassName="grid-cols-2 sm:grid-cols-4"
              options={RADIUS_OPTIONS.map((r) => ({
                value: r.id,
                label: r.label,
                icon: <span aria-hidden="true" className="inline-block size-4 border-2 border-current" style={{ borderRadius: r.values['--radius-xs'] / 1.6 }} />,
              }))}
              onChange={(v) => set('radius_scale', v)}
            />

            <div className="grid gap-1.5">
              <span className="text-sm font-bold text-[var(--text)]" id="font-label">{translate("خط الواجهة")}</span>
              <div role="radiogroup" aria-labelledby="font-label" className="grid gap-2 sm:grid-cols-2">
                {FONT_OPTIONS.map((font, index) => {
                  const active = draft.font_family === font.id;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => set('font_family', font.id)}
                      onKeyDown={(event) => moveRadio(event, index, FONT_OPTIONS.length, dir === 'rtl', (target) => {
                        const next = FONT_OPTIONS[target];
                        if (next) set('font_family', next.id);
                      })}
                      className={`grid min-h-14 min-w-0 gap-0.5 rounded-xl border px-3 py-2 text-start transition-colors ${
                        active ? 'border-primary bg-accent text-accent-foreground shadow-xs' : 'border-border bg-card text-foreground hover:border-primary/40'
                      }`}
                      style={{ fontFamily: `${font.stack}, system-ui, sans-serif` }}
                    >
                      <span className="truncate text-sm font-bold">{font.label}</span>
                      <span className="truncate text-xs opacity-80">{FONT_SAMPLE}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <Switch
              id="ambient_effects"
              label={translate("التوهج والتأثيرات الخلفية")}
              description={translate("هالات لونية خفيفة حوالين الشعار والعناصر المميزة. اقفلها لو عايز شكل أهدى.")}
              checked={draft.ambient_effects}
              onChange={(v) => set('ambient_effects', v)}
            />
          </SectionCard>
        </div>
      </div>

      <div id="settings-panel-messages" role="tabpanel" aria-labelledby="settings-tab-messages" hidden={activeSection !== 'messages'} className="min-w-0" data-settings-panel="messages">
        <div id="settings-m-panel-messages" className="grid min-w-0 gap-6">
          <SectionCard id="messages" icon={<MessageCircle size={20} />} title={translate("قوالب رسائل واتساب")} description={translate("عدّل القالب الأساسي اللي بيظهر تلقائيًا عند إرسال المهام والإعلانات.")}>
            {!templates.data?.available ? <p className="rounded-xl border border-[var(--border)] p-3 text-sm leading-6 text-[var(--text-muted)]">{translate("طبّق الهجرة ")}<code dir="ltr">0027_message_templates.sql</code>{translate(" لتفعيل قوالب الرسائل.")}</p> : <div className="grid gap-4">
              <Segmented label={translate("نوع الرسالة")} value={templateKind} onChange={(value) => { setTemplateKind(value as MessageKind); setTemplateDraft(null); }} options={[{ value: 'task', label: 'المهمة' }, { value: 'announcement', label: 'الإعلان' }]} />
              <MessageComposer kind={templateKind} value={templateValue} onChange={setTemplateDraft} resetTo={DEFAULT_TEMPLATES[templateKind]} resetLabel={translate("رجّع للقالب الافتراضي")} layout="split" initialView="edit" previewValues={templatePreview} title={translate("القالب الأساسي")} />
              <div className="flex justify-end"><Button type="button" icon={<Save size={16} />} onClick={saveMessageTemplate} isLoading={updateTemplates.isPending} loadingText={translate("بنحفظ...")} disabled={templateValue.trim() === templateBase.trim()}>{translate("حفظ القالب الأساسي")}</Button></div>
            </div>}
          </SectionCard>
        </div>
      </div>

      <div id="settings-panel-preview" role="tabpanel" aria-labelledby="settings-tab-preview" hidden={activeSection !== 'preview'} className="min-w-0" data-settings-panel="preview">
        <div id="settings-m-panel-preview" className="grid min-w-0 gap-6">
          <SectionCard id="preview" icon={<Eye size={20} />} title={translate("معاينة مباشرة")} description={translate('راجع شكل المنصة بالوضع الفاتح والداكن قبل حفظ التعديلات.')}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <Badge variant={dirty ? 'warning' : 'success'}>{dirty ? translate("قبل الحفظ") : translate("مطابقة للمحفوظ")}</Badge>
              <Button type="button" variant="ghost" onClick={() => setActiveSection('design')}>{translate('تعديل المظهر')}</Button>
            </div>
            <PlatformPreview draft={draft} className="lg:grid-cols-2" />
          </SectionCard>
        </div>
      </div>

      {guardDirty && (
        <div className="sticky bottom-[calc(var(--bottom-nav-h)+env(safe-area-inset-bottom)+0.75rem)] z-[var(--z-sticky)] grid w-full gap-3 rounded-2xl border border-primary/30 bg-card p-3 shadow-lg lg:bottom-[calc(env(safe-area-inset-bottom)+0.75rem)]" role="region" aria-label={translate("حفظ التغييرات")}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-sm font-bold leading-6 text-foreground">{translate("عندك تعديلات مش محفوظة")}</p>
              <p className="text-xs leading-5 text-muted-foreground">
                {dirty && templateDirty
                  ? translate("تعديلات في إعدادات المنصة وقالب الرسائل — كل واحد ليه زر حفظ منفصل.")
                  : templateDirty
                    ? translate("التعديل الحالي على قالب رسالة واتساب.")
                    : translate("التعديلات دي لسه في المسودة على جهازك، وبتضيع لو خرجت من غير حفظ.")}
                {showErrors && hasErrors && <span className="ms-2 font-bold text-[var(--destructive)]">{translate("— في حقول محتاجة مراجعة")}</span>}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {dirty && (
                <Button type="button" variant="ghost" icon={<Undo2 size={16} />} onClick={() => { setDraft(base); setShowErrors(false); setSaveError(null); }} disabled={update.isPending}>{translate("تراجع")}</Button>
              )}
              {templateDirty && (
                <Button type="button" variant="secondary" icon={<Save size={16} />} onClick={saveMessageTemplate} isLoading={updateTemplates.isPending} loadingText={translate("بنحفظ...")}>{translate("حفظ القالب")}</Button>
              )}
              {dirty && (
                <Button type="button" icon={<Save size={16} />} onClick={() => void save()} isLoading={update.isPending} loadingText={translate("بنحفظ...")} disabled={migrationMissing}>{translate("حفظ التغييرات")}</Button>
              )}
            </div>
          </div>
          {saveError && (
            <p role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--destructive)] bg-[color-mix(in_srgb,var(--destructive)_8%,transparent)] px-3 py-2 text-xs font-bold leading-5 text-[var(--destructive)]">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />{saveError}
            </p>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={unsavedGuard.isBlocked}
        onClose={unsavedGuard.reset}
        onConfirm={unsavedGuard.proceed}
        title={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
        confirmLabel={translate("اقفل من غير حفظ")}
        cancelLabel={translate("كمّل التعديل")}
        destructive
      />

      <ConfirmDialog
        isOpen={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          setDraft(toEditable(DEFAULT_PLATFORM_SETTINGS));
          setConfirmReset(false);
          toast.info(translate("اترجعت القيم الافتراضية في المسودة — اضغط «حفظ التغييرات» لتطبيقها."));
        }}
        title={translate("ترجع للقيم الافتراضية؟")}
        description={translate("هترجع كل الحقول (الاسم، الشعار، الألوان، الخط...) لهوية المشروع الأصلية في المسودة. مفيش حاجة هتتحفظ غير لما تضغط حفظ.")}
        confirmLabel={translate("رجّع الافتراضي")}
      />
    </div>
  );
}
