import { useState } from 'react';
import { Award, Clock, Flame, Lock, Sparkles, Star, Trophy, Vote, Zap } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import type { AdminMemberBadgeRow, BadgeTier, MemberBadgeItem } from './api';

const ICON_MAP: Record<string, typeof Award> = {
  'clock-check': Clock,
  zap: Zap,
  flame: Flame,
  sparkles: Sparkles,
  trophy: Trophy,
  star: Star,
  vote: Vote,
  award: Award,
};

const TIER_STYLES: Record<BadgeTier, string> = {
  bronze: 'border-amber-600/35 bg-amber-100/60 text-amber-900 dark:border-amber-700/50 dark:bg-amber-950/35 dark:text-amber-200',
  silver: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]',
  gold: 'border-amber-400/70 bg-amber-50 text-amber-800 dark:border-amber-600/60 dark:bg-amber-950/45 dark:text-amber-200',
  platinum: 'border-violet-400/60 bg-violet-50 text-violet-800 dark:border-violet-700/60 dark:bg-violet-950/45 dark:text-violet-200',
};

const TIER_LABEL: Record<BadgeTier, string> = {
  bronze: 'برونزي',
  silver: 'فضي',
  gold: 'ذهبي',
  platinum: 'بلاتيني',
};

export function BadgeIcon({ name, size = 14 }: { name: string; size?: number }) {
  const Icon = ICON_MAP[name] ?? Award;
  return <Icon size={size} aria-hidden="true" />;
}

/** Compact inline badges list for Ranking / MemberProfileModal */
export function EarnedBadgesInline({
  badges,
  maxVisible = 4,
}: {
  badges: ReadonlyArray<Pick<AdminMemberBadgeRow, 'code' | 'title_ar' | 'title_en' | 'description_ar' | 'description_en' | 'icon' | 'tier'>>;
  maxVisible?: number;
}) {
  const { locale } = useLocale();
  if (!badges.length) return null;
  const visible = badges.slice(0, maxVisible);
  const rest = badges.length - visible.length;

  return (
    <ul className="flex flex-wrap items-center gap-1.5" aria-label={translate("أوسمة العضو")}>
      {visible.map((b) => {
        const title = locale === 'en' ? b.title_en : b.title_ar;
        const desc = locale === 'en' ? b.description_en : b.description_ar;
        return (
          <li
            key={b.code}
            title={`${title} — ${desc}`}
            className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-bold ${TIER_STYLES[b.tier]}`}
          >
            <BadgeIcon name={b.icon} size={12} />
            <span>{title}</span>
          </li>
        );
      })}
      {rest > 0 && (
        <li className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
          +{rest}
        </li>
      )}
    </ul>
  );
}

/** Interactive ribbon for MemberHero with full gallery modal */
export function MemberBadgesRibbon({ badges }: { badges: MemberBadgeItem[] }) {
  const { locale } = useLocale();
  const [open, setOpen] = useState(false);

  if (badges.length === 0) return null;
  const earned = badges.filter((b) => b.earned);

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-3">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[var(--text-muted)]">
          <Trophy size={14} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
          {translate("أوسمتك ({p0}/{p1})", { p0: earned.length, p1: badges.length })}
        </span>
        {earned.length > 0 ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {earned.slice(0, 4).map((b) => {
              const title = locale === 'en' ? b.title_en : b.title_ar;
              return (
                <span
                  key={b.code}
                  title={locale === 'en' ? b.description_en : b.description_ar}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-bold ${TIER_STYLES[b.tier]}`}
                >
                  <BadgeIcon name={b.icon} size={12} />
                  {title}
                </span>
              );
            })}
          </div>
        ) : (
          <span className="text-xs text-[var(--text-muted)]">
            {translate("أكمل مهامك في الموعد وشارك في التصويتات لفتح أول وسام!")}
          </span>
        )}
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="ms-auto inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--primary-text)] transition-colors hover:border-[var(--primary)] dark:text-[var(--link)]"
        >
          <Sparkles size={13} aria-hidden="true" />
          {translate("عرض كل الأوسمة")}
        </button>
      </div>

      <Modal
        isOpen={open}
        onClose={() => setOpen(false)}
        title={translate("الأوسمة والإنجازات التلقائية ({p0}/{p1})", { p0: earned.length, p1: badges.length })}
        maxWidth="2xl"
        footer={<div className="flex justify-end"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>{translate("إغلاق")}</Button></div>}
      >
        <ul className="grid gap-3 sm:grid-cols-2" dir={localeDirection()} aria-label={translate("قائمة الأوسمة") }>
          {badges.map((b) => {
            const title = locale === 'en' ? b.title_en : b.title_ar;
            const desc = locale === 'en' ? b.description_en : b.description_ar;
            return (
              <li
                key={b.code}
                className={`flex items-start gap-3 rounded-xl border p-3.5 transition-opacity ${
                  b.earned
                    ? TIER_STYLES[b.tier]
                    : 'border-[var(--border)] bg-[var(--surface-2)]/60 opacity-70'
                }`}
              >
                <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-current/20 bg-[var(--surface)]/70">
                  {b.earned ? <BadgeIcon name={b.icon} size={18} /> : <Lock size={16} aria-hidden="true" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <strong className="text-sm font-extrabold">{title}</strong>
                    <span className="rounded-full border border-current/25 px-2 py-0.5 text-[10px] font-bold">
                      {translate(TIER_LABEL[b.tier])}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed opacity-90">{desc}</p>
                  {b.earned && b.earned_at && (
                    <p className="mt-1.5 text-[11px] font-bold opacity-80">
                      {translate("مكتسب بتاريخ {p0}", {
                        p0: new Date(b.earned_at).toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn'),
                      })}
                    </p>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </Modal>
    </>
  );
}
