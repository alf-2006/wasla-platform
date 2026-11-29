import { AlertCircle, BellRing, CheckCircle2, ClipboardCheck, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { translate, useLocale } from '../../i18n';
import { arCount, AR } from '../../lib/arabic';
import type { DashboardMetrics } from './metrics';

type AttentionCard = {
  id: string;
  count: number;
  title: string;
  action: string;
  to: string;
  icon: typeof ClipboardCheck;
  tone: 'warning' | 'danger' | 'brand';
  /** المعدود المناسب للبطاقة حتى تكون الأعداد صحيحة نحوياً بدل "عنصر" العامة */
  countLabel: (count: number) => string;
};

export function DashboardNeedsAttention({ metrics }: { metrics: DashboardMetrics }) {
  useLocale();
  const allCards: AttentionCard[] = [
    { id: 'reviews', count: metrics.underReview, title: 'تسليمات للمراجعة', action: 'ابدأ المراجعة', to: '/admin/tasks?status=review', icon: ClipboardCheck, tone: 'warning' as const, countLabel: (count) => arCount(count, AR.submission) },
    { id: 'late', count: metrics.overdue, title: 'تسليمات متأخرة', action: 'افتح المتأخرين', to: '/admin/tasks?status=late', icon: BellRing, tone: 'danger' as const, countLabel: (count) => arCount(count, AR.submission) },
    { id: 'follow-up', count: metrics.needsFollowUpCount, title: 'أعضاء محتاجين متابعة', action: 'افتح القائمة', to: '/admin/members?filter=needs-follow-up', icon: Users, tone: 'brand' as const, countLabel: (count) => arCount(count, AR.member) },
  ];
  const cards = allCards.filter((card) => card.count > 0).slice(0, 3);

  return (
    <section className="rounded-2xl border border-border bg-card p-4 shadow-xs sm:p-5" aria-labelledby="dashboard-needs-attention-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-attention-soft text-attention-soft-foreground" aria-hidden="true"><AlertCircle size={19} /></span>
          <div>
            <h2 id="dashboard-needs-attention-title" className="text-lg font-extrabold text-foreground">{translate('محتاج انتباهك دلوقتي')}</h2>
            <p className="mt-1 text-sm leading-6 text-muted-foreground">{translate('حاجات بسيطة لو خلصتها النهارده هتخلّي الفريق ماشي بسلاسة.')}</p>
          </div>
        </div>
      </div>
      {cards.length > 0 ? (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          {cards.map(({ id, count, title, action, to, icon: Icon, tone, countLabel }) => (
            <Link key={id} to={to} className={`group flex min-h-[88px] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-start transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${tone === 'warning' ? 'border-amber-300/70 bg-amber-50/70 hover:border-amber-500 dark:border-amber-700/60 dark:bg-amber-950/20' : tone === 'danger' ? 'border-red-300/70 bg-red-50/70 hover:border-red-500 dark:border-red-800/60 dark:bg-red-950/20' : 'border-primary/25 bg-accent hover:border-primary/60'}`}>
              <span className="flex min-w-0 items-center gap-3">
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-card text-primary shadow-xs dark:text-link" aria-hidden="true"><Icon size={19} /></span>
                <span className="min-w-0">
                  <span className="block break-words font-bold text-foreground">{translate(title)}</span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{countLabel(count)}</span>
                </span>
              </span>
              <span className="shrink-0 text-sm font-extrabold text-primary transition-transform group-hover:-translate-x-0.5 dark:text-link">{translate(action)}</span>
            </Link>
          ))}
        </div>
      ) : (
        <div className="mt-4 flex min-h-20 items-center gap-3 rounded-xl border border-success/25 bg-success/5 px-4 py-3 text-success dark:bg-success/10">
          <CheckCircle2 size={21} aria-hidden="true" />
          <p className="font-bold">{translate('كله تمام، مفيش حاجة مستعجلة دلوقتي')}</p>
        </div>
      )}
    </section>
  );
}
