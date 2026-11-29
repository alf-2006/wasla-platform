import { useState, type CSSProperties } from 'react';
import { useThemeStore } from '../../store/theme';
import { usePlatform } from './store';

interface LogoMarkProps {
  /** رابط الصورة — فارغ = حرف أول (Monogram) */
  src: string;
  /** الاسم المستخدم كهوية داخلية للعلامة البديلة */
  name: string;
  /** المقاس بالبكسل (عرض = ارتفاع) */
  size?: number;
  className?: string;
}

/** علامة الشعار الخام: صورة، أو علامة SVG محايدة لو مفيش صورة أو فشل تحميلها. */
export function LogoMark({ src, name, size = 40, className = '' }: LogoMarkProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const dimension = { inlineSize: size, blockSize: size };

  if (!src || failedSrc === src) {
    return (
      <span
        aria-hidden="true"
        data-brand-monogram=""
        data-brand-name={name}
        className={`inline-grid shrink-0 place-items-center rounded-[28%] bg-primary font-black leading-none text-primary-foreground shadow-brand ${className}`}
        style={{ ...dimension, '--logo-primary': 'var(--primary)', '--logo-accent': 'var(--brand-spark)', '--logo-foreground': 'var(--primary-foreground)' } as CSSProperties}
      >
        <svg viewBox="0 0 64 64" width={size} height={size} focusable="false" aria-hidden="true" className="size-full overflow-hidden rounded-[28%]">
          <rect width="64" height="64" rx="18" fill="var(--logo-primary)" />
          <path d="M16 16h13c10.493 0 19 8.507 19 19v13H35V35a6 6 0 0 0-6-6H16V16Z" fill="var(--logo-foreground)" />
          <path d="M48 48H35c-10.493 0-19-8.507-19-19V16h13v13a6 6 0 0 0 6 6h13v13Z" fill="var(--logo-accent)" />
          <path d="M29 16h6v32h-6z" fill="var(--logo-foreground)" opacity=".86" />
        </svg>
      </span>
    );
  }

  return (
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={`shrink-0 object-contain ${className}`}
      style={dimension}
      onError={() => setFailedSrc(src)}
      decoding="async"
    />
  );
}

interface BrandLogoProps {
  size?: number;
  className?: string;
}

/**
 * شعار المنصة الموحّد حسب «إعدادات المنصة»: يعرض شعار الوضع الداكن لو متوفر،
 * ويرجع تلقائياً لحرف أول من الاسم المختصر لو مفيش شعار أو الصورة فشلت.
 */
export function BrandLogo({ size = 40, className = '' }: BrandLogoProps) {
  const settings = usePlatform();
  const theme = useThemeStore((s) => s.theme);
  const src = theme === 'dark' && settings.logo_dark_url ? settings.logo_dark_url : settings.logo_url;
  return <LogoMark key={src} src={src} name={settings.short_name} size={size} className={className} />;
}
