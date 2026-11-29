import { translate, useLocale } from '../../i18n';
import { ChevronLeft, Clock3, Laptop, MapPinned, Users } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { DashboardMetrics } from './metrics';

type Card = {
  key: string;
  title: string;
  shortLabel: string;
  icon: typeof Users;
  tone: 'brand' | 'neutral';
  to: string;
  value: (m: DashboardMetrics) => string | number;
  detail: (m: DashboardMetrics) => string;
  alert?: (m: DashboardMetrics) => boolean;
};

/**
 * الأعداد المرتبطة معاً ("16 من 22") تُلصق بمسافات غير قابلة للكسر
 * حتى لا تنكسر بين "16 من" و"22" على الشاشات الضيقة فيصبح ترتيبها مربكاً.
 */
function keepCountsTogether(text: string): string {
  return text.replace(/(\d[\d,]*)\s+(من|of)\s+(\d[\d,]*)/g, '$1\u00A0$2\u00A0$3');
}

const cards: Card[] = [
  { key: 'totalMembers', title: 'أعضاء الفريق', shortLabel: 'الأعضاء', icon: Users, tone: 'brand', to: '/admin/members', value: (m) => m.totalMembers, detail: () => translate('إجمالي الأعضاء المسجلين') },
  { key: 'laptopPercentage', title: 'جاهزية الأجهزة', shortLabel: 'الأجهزة', icon: Laptop, tone: 'neutral', to: '/admin/members', value: (m) => `${m.laptopPercentage}%`, detail: (m) => translate('عندهم لابتوب: {count} من {total}', { count: m.laptopCount, total: m.totalMembers }) },
  { key: 'alexPercentage', title: 'جاهزية الميدان', shortLabel: 'الميدان', icon: MapPinned, tone: 'neutral', to: '/admin/members', value: (m) => `${m.alexPercentage}%`, detail: (m) => translate('يقدروا ينزلوا: {count} من {total}', { count: m.alexCount, total: m.totalMembers }) },
  { key: 'underReview', title: 'تسليمات للمراجعة', shortLabel: 'التسليمات', icon: Clock3, tone: 'neutral', to: '/admin/tasks?status=review', value: (m) => m.underReview, detail: (m) => m.overdue ? translate('متأخر عن الموعد: {count}', { count: m.overdue }) : translate('مفيش تكليفات متأخرة'), alert: (m) => m.overdue > 0 },
];

export function DashboardMetricsGrid({ metrics }: { metrics: DashboardMetrics }) {
  useLocale();
  const navigate = useNavigate();
  return (
    <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={translate('مؤشرات الفريق')}>
      {cards.map(({ key, title, shortLabel, icon: Icon, tone, to, value, detail, alert }) => (
        <button
          key={key}
          type="button"
          onClick={() => navigate(to)}
          className="group flex min-w-0 cursor-pointer flex-col rounded-xl border border-border bg-card p-4 text-start shadow-xs transition-[border-color,box-shadow] hover:border-primary/45 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:p-5"
        >
          <span className="flex items-start justify-between gap-2">
            <span className="pt-1 text-sm font-bold text-foreground"><span className="hidden sm:inline">{translate(title)}</span><span className="sm:hidden">{translate(shortLabel)}</span></span>
            <span className={`grid size-10 shrink-0 place-items-center rounded-xl border ${tone === 'brand' ? 'border-primary/30 bg-accent text-primary dark:text-link' : 'border-border bg-sunken text-muted-foreground'}`} aria-hidden="true"><Icon size={18} /></span>
          </span>
          <span className="mt-3 font-mono text-3xl font-extrabold tabular-nums text-foreground">{value(metrics)}</span>
          <span className="mt-1.5 flex items-center justify-between gap-2 text-xs leading-5 sm:text-[13px]">
            <span className={`min-w-0 break-words ${alert?.(metrics) ? 'font-bold text-red-700 dark:text-red-300' : 'text-muted-foreground'}`}>{keepCountsTogether(detail(metrics))}</span>
            <ChevronLeft size={15} className="shrink-0 text-primary transition-transform group-hover:-translate-x-0.5 dark:text-link" aria-hidden="true" />
          </span>
        </button>
      ))}
    </section>
  );
}
