import { Languages } from 'lucide-react';
import { useLocale } from '../i18n';

interface LanguageToggleProps {
  className?: string;
}

export function LanguageToggle({ className = '' }: LanguageToggleProps) {
  const { locale, setLocale } = useLocale();
  const nextLocale = locale === 'ar' ? 'en' : 'ar';
  const label = locale === 'ar' ? 'English' : 'العربية';
  const ariaLabel = locale === 'ar' ? `${label} — Switch to English` : `${label} — التبديل إلى العربية`;
  return (
    <button
      type="button"
      onClick={() => setLocale(nextLocale)}
      className={`language-toggle min-h-11 min-w-11 ${className}`.trim()}
      aria-label={ariaLabel}
      title={ariaLabel}
    >
      <Languages size={17} aria-hidden="true" />
      <span dir="ltr">{label}</span>
    </button>
  );
}

export default LanguageToggle;
