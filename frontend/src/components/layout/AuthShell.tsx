import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Award, ListChecks, Megaphone, Moon, Star, Sun, Trophy } from 'lucide-react';
import { useThemeStore } from '../../store/theme';
import { BrandLogo } from '../../features/platform/BrandLogo';
import { usePlatform } from '../../features/platform/store';
import { resolveFooterText } from '../../features/platform/settings';
import { useLocale } from '../../i18n';
import { LanguageToggle } from '../LanguageToggle';
import { platformDisplayName } from '../../features/auth/useAuthDocumentTitle';

interface AuthShellProps {
  title: string;
  description: string;
  badge: string;
  audience: 'admin' | 'member';
  children: ReactNode;
  footer: ReactNode;
}

export function AuthShell({ title, description, badge, audience, children, footer }: AuthShellProps) {
  const { theme, toggle } = useThemeStore();
  const platform = usePlatform();
  const { dir, t } = useLocale();
  const audienceLabel = audience === 'admin' ? t('بوابة الإدارة') : (platform.member_portal_label || t('بوابة الأعضاء'));
  const storyTitle = audience === 'admin' ? t('إدارة الأعضاء والمهام') : t('مهامك وتحديثات فريقك');
  const storyCopy = audience === 'admin'
    ? t('تابع التكليفات والتقييمات ونشاط الفريق من لوحة واحدة.')
    : t('تابع مهامك وإعلانات الفريق وتقييماتك من بوابة {p0}.', { p0: platformDisplayName() });
  // العمود التسويقي على الديسكتوب: بدونه يبقى نصّان في مساحة واسعة فاضية
  const storyPoints = audience === 'admin'
    ? [
        { icon: ListChecks, title: t('توزيع المهام والمواعيد'), copy: t('حدد المسؤول والموعد لكل تكليف وتابع التسليمات.') },
        { icon: Star, title: t('تقييمات شهرية وترتيب'), copy: t('نقاط الفريق وترتيبه محسوبة بوضوح كل شهر.') },
        { icon: Megaphone, title: t('إعلانات وموارد الفريق'), copy: t('كل التحديثات والملفات في مكان واحد.') },
      ]
    : [
        { icon: ListChecks, title: t('مهامك في مكان واحد'), copy: t('اعرف المطلوب منك وموعده وسلّم من غير لف ودوران.') },
        { icon: Trophy, title: t('تقييماتك ونقاطك'), copy: t('شوف تقييمك الشهري ومكانك في ترتيب الفريق.') },
        { icon: Award, title: t('شهاداتك وإنجازاتك'), copy: t('استلم شهادات التقدير وأكواد التحقق بتاعتها.') },
      ];

  return (
    <div className="auth-shell" dir={dir}>
      <header className="auth-topbar">
          <Link className="auth-brand" to="/login">
          <BrandLogo size={38} />
          <span><strong>{platform.platform_name}</strong>{platform.latin_name && <small dir="ltr">{platform.latin_name}</small>}</span>
        </Link>
        <div className="flex items-center gap-2 sm:gap-3">
          <span className="auth-topbar-caption">{audienceLabel}</span>
          <LanguageToggle />
        </div>
      </header>
      <main className="auth-layout">
        <section className="auth-story" aria-label={t('عن {p0}', { p0: platform.short_name })}>
          {/* عنوان تسويقي وليس عنوانًا هيكليًا: يظهر قبل الـ h1 في DOM على الديسكتوب فيكسر ترتيب العناوين */}
          <p className="auth-story-title">{storyTitle}</p>
          <p className="auth-story-copy">{storyCopy}</p>
          <ul className="auth-story-points">
            {storyPoints.map(({ icon: Icon, title: pointTitle, copy }) => (
              <li key={pointTitle} className="auth-story-point">
                <span className="auth-story-point-icon" aria-hidden="true"><Icon size={19} /></span>
                <span className="auth-story-point-text">
                  <strong>{pointTitle}</strong>
                  <span>{copy}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <section className="auth-panel" aria-labelledby="auth-title">
          <button type="button" onClick={toggle} className="auth-theme-toggle" aria-label={theme === 'dark' ? t('شغّل الوضع الفاتح') : t('شغّل الوضع الداكن')}>
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          <div className="auth-heading">
            <p className="auth-context">{t(badge)}</p>
            <h1 id="auth-title">{t(title)}</h1>
            <p>{t(description)}</p>
          </div>
          {children}
          <div className="auth-footer">{footer}</div>
        </section>
      </main>
      <footer className="auth-page-footer">{resolveFooterText(platform)}</footer>
    </div>
  );
}
