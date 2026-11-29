import { translate, useLocale } from '../../i18n';
import type { CSSProperties } from 'react';
import { CheckSquare, LayoutDashboard, Trophy, Users } from 'lucide-react';
import { fontOption, previewTokens } from './designSystem';
import { resolveFooterText, type EditablePlatformSettings } from './settings';
import { LogoMark } from './BrandLogo';

function PreviewPane({ draft, mode }: { draft: EditablePlatformSettings; mode: 'light' | 'dark' }) {
  useLocale();
  const tokens = previewTokens(draft, mode);
  const style = {
    ...tokens,
    fontFamily: `${fontOption(draft.font_family).stack}, system-ui, sans-serif`,
    background: 'var(--background)',
    color: 'var(--foreground)',
  } as CSSProperties;
  const logo = mode === 'dark' && draft.logo_dark_url ? draft.logo_dark_url : draft.logo_url;
  const nav = [
    { label: 'الرئيسية', icon: LayoutDashboard, active: true },
    { label: 'المهام', icon: CheckSquare },
    { label: 'الأعضاء', icon: Users },
    { label: 'الترتيب', icon: Trophy },
  ];

  return (
    <figure
      className={`${mode === 'dark' ? 'dark' : 'theme-light-scope'} m-0 overflow-hidden rounded-2xl border border-border shadow-md`}
      style={style}
      data-preview-mode={mode}
      aria-label={mode === 'dark' ? translate("معاينة الوضع الداكن") : translate("معاينة الوضع الفاتح")}
    >
      <div
        className="flex items-center justify-between gap-2 border-b border-border px-3 py-2.5"
        style={{ background: 'radial-gradient(120% 140% at 0% 0%, var(--ambient-glow-strong), transparent 60%), var(--card)' }}
      >
        <div className="flex min-w-0 items-center gap-2">
          <LogoMark key={logo} src={logo} name={draft.short_name || draft.platform_name} size={30} />
          <div className="grid min-w-0 leading-tight">
            <strong className="truncate text-[13px] font-extrabold">{draft.platform_name || '—'}</strong>
            <small className="truncate text-[10px] text-muted-foreground">{draft.admin_portal_label || draft.tagline}</small>
          </div>
        </div>
        <span className="shrink-0 rounded-full border border-primary/30 bg-accent px-2 py-0.5 text-[10px] font-bold text-accent-foreground">
          {mode === 'dark' ? translate("داكن") : translate("فاتح")}
        </span>
      </div>
      <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-0" style={{ background: 'var(--sunken)' }}>
        <nav className="grid content-start gap-1 border-e border-border p-1.5" style={{ background: 'var(--sidebar)' }} aria-hidden="true">
          {nav.map(({ label, icon: Icon, active }) => (
            <span
              key={label}
              className={`flex items-center gap-1.5 rounded-lg px-1.5 py-1.5 text-[10px] font-bold ${active ? 'bg-accent text-accent-foreground' : 'text-muted-foreground'}`}
            >
              <Icon size={12} aria-hidden="true" />
              <span className="truncate">{translate(label)}</span>
            </span>
          ))}
        </nav>
        <div className="grid min-w-0 gap-2 p-2.5">
          <div className="rounded-xl border border-border bg-card p-2.5 shadow-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-muted-foreground">{translate("مهام مكتملة")}</span>
              <span className="rounded-full bg-accent px-1.5 text-[10px] font-bold text-accent-foreground">+12%</span>
            </div>
            <strong className="mt-1 block font-mono text-xl font-black text-primary tabular-nums">128</strong>
            <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-secondary">
              <span className="block h-full w-2/3 rounded-full" style={{ background: 'linear-gradient(90deg, var(--primary), var(--brand-spark))' }} />
            </div>
          </div>
          <div className="rounded-xl border border-border bg-card p-2.5">
            <p className="text-[11px] leading-5 text-foreground">{translate("أهلاً بك في ")}{draft.team_name || translate('الفريق')} — <span className="font-bold underline" style={{ color: 'var(--link-text)' }}>{translate("عرض التفاصيل")}</span>
            </p>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span className="inline-flex min-h-8 items-center rounded-lg bg-primary px-2.5 text-[11px] font-bold text-primary-foreground shadow-brand">{translate("تكليف مهمة")}</span>
              <span className="inline-flex min-h-8 items-center rounded-lg border border-border bg-card px-2.5 text-[11px] font-bold text-foreground">{translate("إلغاء")}</span>
            </div>
            <span className="mt-2 flex min-h-8 items-center rounded-lg border px-2 text-[11px] text-muted-foreground" style={{ borderColor: 'var(--ring)', boxShadow: '0 0 0 3px var(--accent)' }}>{translate("ابحث عن عضو...")}</span>
          </div>
        </div>
      </div>
      <figcaption className="border-t border-border px-3 py-1.5 text-center text-[10px] text-muted-foreground" style={{ background: 'var(--card)' }}>
        {resolveFooterText({ footer_text: draft.footer_text, platform_name: draft.platform_name || '—' })}
      </figcaption>
    </figure>
  );
}

/** معاينة حية للمسودة بالوضعين — معزولة عن الهوية المحفوظة حالياً */
export function PlatformPreview({ draft, className = '' }: { draft: EditablePlatformSettings; className?: string }) {
  useLocale();
  return (
    <div className={`grid min-w-0 gap-5 ${className}`}>
      <PreviewPane draft={draft} mode="light" />
      <PreviewPane draft={draft} mode="dark" />
    </div>
  );
}
