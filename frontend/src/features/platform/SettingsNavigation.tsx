import { useRef } from 'react';
import type { KeyboardEvent } from 'react';
import { Eye, Image as ImageIcon, MessageCircle, Palette, Type } from 'lucide-react';
import { translate, useLocale } from '../../i18n';
import { ScrollTabs } from '../../components/ui/ScrollTabs';
import type { EditablePlatformSettings } from './settings';

export const SETTINGS_SECTIONS = [
  { id: 'identity', title: 'الهوية والنصوص', icon: Type },
  { id: 'logo', title: 'الشعارات', icon: ImageIcon },
  { id: 'design', title: 'المظهر', icon: Palette },
  { id: 'messages', title: 'قوالب الرسائل', icon: MessageCircle },
  { id: 'preview', title: 'المعاينة', icon: Eye },
] as const;

export type SettingsSection = (typeof SETTINGS_SECTIONS)[number]['id'];

/** نسخة الموبايل (ScrollTabs) ليها بادئة مختلفة عشان الـ ids ما تتكررش مع نسخة الديسكتوب */
const MOBILE_TAB_ID_PREFIX = 'settings-m';
/** اللوحات مرتبطة بتابات الديسكتوب، ودي البادئة اللي بتتشارك مع PlatformSettingsPage */
export const DESKTOP_TAB_ID_PREFIX = 'settings';

const DESIGN_FIELDS = new Set<keyof EditablePlatformSettings>([
  'theme_preset', 'primary_color', 'accent_color', 'surface_style',
  'default_theme_mode', 'radius_scale', 'font_family', 'ambient_effects',
]);

/** Used by validation and dirty markers; settings values never change here. */
export function sectionForSetting(key: string): SettingsSection {
  if (key === 'logo_url' || key === 'logo_dark_url') return 'logo';
  if (DESIGN_FIELDS.has(key as keyof EditablePlatformSettings)) return 'design';
  return 'identity';
}

export function SettingsNavigation({ active, onChange, dirtySections }: {
  active: SettingsSection;
  onChange: (section: SettingsSection) => void;
  dirtySections: ReadonlySet<SettingsSection>;
}) {
  const { dir } = useLocale();
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

  const scrollTabs = SETTINGS_SECTIONS.map(({ id, title, icon: Icon }) => ({
    id,
    label: title,
    icon: Icon,
    badge: dirtySections.has(id) ? <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" /> : undefined,
  }));

  const focusSection = (index: number) => {
    const section = SETTINGS_SECTIONS[index];
    if (!section) return;
    onChange(section.id);
    tabRefs.current[index]?.focus({ preventScroll: true });
  };

  /** تنقل بأسهم الكيبورد داخل tablist مع عكس الاتجاه في RTL (نمط roving tabindex) */
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const current = SETTINGS_SECTIONS.findIndex((section) => section.id === active);
    const rtl = dir === 'rtl';
    let next: number | null = null;
    if (event.key === 'ArrowRight') next = current + (rtl ? -1 : 1);
    else if (event.key === 'ArrowLeft') next = current + (rtl ? 1 : -1);
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = SETTINGS_SECTIONS.length - 1;
    if (next === null) return;
    event.preventDefault();
    focusSection((next + SETTINGS_SECTIONS.length) % SETTINGS_SECTIONS.length);
  };

  return (
    <div className="min-w-0 rounded-2xl border border-border bg-card p-1.5 shadow-xs sm:p-2">
      <div className="sm:hidden [&_.wasla-scroll-hint]:!size-11">
        <ScrollTabs tabs={scrollTabs} value={active} onChange={(id) => onChange(id as SettingsSection)} ariaLabel="أقسام إعدادات المنصة" idPrefix={MOBILE_TAB_ID_PREFIX} />
      </div>
      <div
        role="tablist"
        aria-label={translate('أقسام إعدادات المنصة')}
        aria-orientation="horizontal"
        className="hidden grid-cols-2 gap-1.5 sm:grid sm:grid-cols-3 lg:grid-cols-5"
      >
        {SETTINGS_SECTIONS.map(({ id, title, icon: Icon }, index) => (
          <button
            key={id}
            ref={(node) => { tabRefs.current[index] = node; }}
            id={`${DESKTOP_TAB_ID_PREFIX}-tab-${id}`}
            type="button"
            role="tab"
            aria-selected={active === id}
            aria-controls={`settings-panel-${id}`}
            tabIndex={active === id ? 0 : -1}
            onClick={() => onChange(id)}
            onKeyDown={onKeyDown}
            className={`flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl px-3 py-2.5 text-sm font-bold leading-6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 last:col-span-2 sm:last:col-span-1 ${
              active === id
                ? 'bg-primary text-primary-foreground shadow-sm'
                : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground'
            }`}
          >
            <Icon size={18} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 break-words">{translate(title)}</span>
            {dirtySections.has(id) && <span className="size-1.5 shrink-0 rounded-full bg-current" aria-hidden="true" />}
          </button>
        ))}
      </div>
    </div>
  );
}
