import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Bell, CalendarClock, CheckSquare, ClipboardCheck, Gift, Megaphone } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { useLocale } from '../../../i18n';
import type { Task } from '../../../types/db';
import type { MemberEvaluation } from '../../evaluations/api';
import AnnouncementsAPI from '../../../lib/api/announcements';
import type { MemberAnnouncement } from '../../../types/db';
import { formatDeadline, parseDeadline } from '../../../lib/dateUtils';
import { formatSigned } from '../../../lib/arabic';

type TodaySection = 'TASKS' | 'ANNOUNCEMENTS' | 'EVALUATIONS';

interface PortalTodayViewProps {
  memberId: number;
  tasks: Task[];
  evaluations: MemberEvaluation[];
  bonus: number | null;
  bonusInfinite: boolean;
  bonusLoading: boolean;
  onSelect: (section: TodaySection) => void;
  onOpenBonusStatement: () => void;
  /** فشل تحميل المهام/التقييمات: نعرض رسالة خطأ بدل «مفيش مهام». */
  tasksError?: boolean;
  evaluationsError?: boolean;
}

function nextTask(tasks: Task[], memberId: number): Task | null {
  const actionable = tasks.filter((task) => {
    const status = task.tracking?.[String(memberId)]?.status ?? 'pending';
    return status === 'pending' || status === 'in_progress' || status === 'revision_requested';
  });
  return actionable.sort((a, b) => {
    const aTime = a.has_deadline && a.deadline_date ? parseDeadline(a.deadline_date)?.getTime() ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    const bTime = b.has_deadline && b.deadline_date ? parseDeadline(b.deadline_date)?.getTime() ?? Number.MAX_SAFE_INTEGER : Number.MAX_SAFE_INTEGER;
    return aTime - bTime || a.id - b.id;
  })[0] ?? null;
}

export function PortalTodayView({ memberId, tasks, evaluations, bonus, bonusInfinite, bonusLoading, onSelect, onOpenBonusStatement, tasksError = false, evaluationsError = false }: PortalTodayViewProps) {
  const { t } = useLocale();
  const announcementsQuery = useQuery<MemberAnnouncement[]>({
    queryKey: ['member-portal-today-announcements', memberId],
    enabled: memberId > 0,
    staleTime: 15_000,
    queryFn: () => AnnouncementsAPI.getMemberAnnouncements(memberId),
  });
  const task = nextTask(tasks, memberId);
  const unreadAnnouncements = (announcementsQuery.data ?? []).filter((announcement) => !announcement.is_read);
  const latestEvaluation = evaluations[0];
  const Arrow = ArrowLeft;
  return (
    <section className="grid gap-4" aria-labelledby="portal-today-title">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <div>
          <p className="eyebrow">{t('ملخص سريع')}</p>
          <h2 id="portal-today-title" className="text-xl font-black tracking-tight text-foreground">{t('النهارده')}</h2>
        </div>
        <p className="text-sm text-muted-foreground">{t('كل اللي محتاج تعرفه في لمحة')}</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <Card className="grid gap-3 border-primary/20 bg-accent/50 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-primary dark:text-link"><CheckSquare size={18} aria-hidden="true" /><h3 className="font-extrabold">{t('المهمة الجاية')}</h3></div>
          {task ? (
            <>
              <p className="break-words text-base font-bold">{task.title}</p>
              {task.has_deadline && task.deadline_date && <p className="flex items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300"><CalendarClock size={16} aria-hidden="true" />{t('الموعد النهائي: ')}{formatDeadline(task.deadline_date, { weekday: true })}</p>}
              <Button variant="ghost" className="w-fit px-0" onClick={() => onSelect('TASKS')} icon={<Arrow size={16} aria-hidden="true" />}>{t('اعرض المهمة')}</Button>
            </>
          ) : tasksError ? (
            <p className="text-sm leading-6 font-bold text-[var(--destructive-text)]">{t('تعذر تحميل مهامك. جرّب تحديث البيانات.')}</p>
          ) : (
            <p className="text-sm leading-6 text-muted-foreground">{t('مفيش مهام مستنية تحركك دلوقتي.')}</p>
          )}
        </Card>
        <Card className="grid gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-primary dark:text-link"><Megaphone size={18} aria-hidden="true" /><h3 className="font-extrabold">{t('الإعلانات الجديدة')}</h3></div>
          {unreadAnnouncements.length > 0 ? (
            <>
              <div className="grid gap-2">
                {unreadAnnouncements.slice(0, 2).map((announcement) => <p key={announcement.id} className="line-clamp-2 text-sm font-bold">{announcement.title}</p>)}
              </div>
              <Button variant="ghost" className="w-fit px-0" onClick={() => onSelect('ANNOUNCEMENTS')} icon={<Arrow size={16} aria-hidden="true" />}>{t('اعرض الإعلانات')}</Button>
            </>
          ) : announcementsQuery.isError ? (
            <p className="text-sm leading-6 font-bold text-[var(--destructive-text)]">{t('تعذر تحميل الإعلانات. جرّب تحديث البيانات.')}</p>
          ) : <p className="text-sm leading-6 text-muted-foreground">{t('مفيش إعلانات جديدة.')}</p>}
        </Card>
        <Card className="grid gap-3 p-4 sm:p-5">
          <div className="flex items-center gap-2 text-primary dark:text-link"><ClipboardCheck size={18} aria-hidden="true" /><h3 className="font-extrabold">{t('آخر تقييم')}</h3></div>
          {latestEvaluation ? (
            <>
              <p className="break-words text-base font-bold">{latestEvaluation.title}</p>
              <p className="line-clamp-2 text-sm leading-6 text-muted-foreground">{latestEvaluation.feedback}</p>
              <Button variant="ghost" className="w-fit px-0" onClick={() => onSelect('EVALUATIONS')} icon={<Arrow size={16} aria-hidden="true" />}>{t('اعرض التقييمات')}</Button>
            </>
          ) : evaluationsError ? (
            <p className="text-sm leading-6 font-bold text-[var(--destructive-text)]">{t('تعذر تحميل تقييماتك. جرّب تحديث البيانات.')}</p>
          ) : <p className="text-sm leading-6 text-muted-foreground">{t('مفيش تقييمات جديدة دلوقتي.')}</p>}
        </Card>
        <button type="button" onClick={onOpenBonusStatement} className="card-glow lift grid min-h-32 content-between gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/90 p-4 text-start shadow-sm transition hover:border-amber-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:border-amber-800/60 dark:bg-amber-950/30 sm:p-5">
          <span className="flex items-center gap-2 font-extrabold text-amber-800 dark:text-amber-200"><Gift size={18} aria-hidden="true" />{t('رصيد البونص')}</span>
          <span className="flex items-end justify-between gap-3"><span className="text-sm font-bold text-amber-800 dark:text-amber-200">{t('افتح كشف الحساب')}</span>{bonusLoading ? <span className="h-7 w-14 animate-pulse rounded bg-amber-200/60" aria-label={t('بنحمّل الرصيد')} /> : <strong className="font-mono text-2xl tabular-nums text-amber-900 dark:text-amber-100">{bonusInfinite ? '∞' : typeof bonus === 'number' ? formatSigned(bonus) : '—'}</strong>}</span>
        </button>
      </div>
      {unreadAnnouncements.length > 2 && <p className="flex items-center gap-2 text-xs text-muted-foreground"><Bell size={14} aria-hidden="true" />{t('{p0} إعلانات جديدة', { p0: unreadAnnouncements.length })}</p>}
    </section>
  );
}

interface EvaluationNoticeProps {
  evaluation: MemberEvaluation | null;
  onOpen: () => void;
  onDismiss: () => void;
  /** مدة الإخفاء التلقائي بالمللي ثانية — تتوقف مؤقتًا عند المرور أو التركيز داخل الكارت. */
  autoDismissMs?: number;
}

export function EvaluationNotice({ evaluation, onOpen, onDismiss, autoDismissMs = 8_000 }: EvaluationNoticeProps) {
  const { t } = useLocale();
  const pausedRef = useRef(false);
  const remainingRef = useRef(autoDismissMs);
  const timerRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  const evaluationKey = evaluation ? `${evaluation.mode}-${evaluation.id}` : null;

  useEffect(() => {
    if (!evaluationKey) return;
    remainingRef.current = autoDismissMs;
    const start = () => {
      if (pausedRef.current) return;
      startedAtRef.current = Date.now();
      timerRef.current = window.setTimeout(() => dismissRef.current(), remainingRef.current);
    };
    const stop = () => {
      if (timerRef.current === null) return;
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
      remainingRef.current = Math.max(1_500, remainingRef.current - (Date.now() - startedAtRef.current));
    };
    start();
    const node = document.getElementById('portal-evaluation-notice');
    const pause = () => { pausedRef.current = true; stop(); };
    const resume = () => { pausedRef.current = false; start(); };
    node?.addEventListener('mouseenter', pause);
    node?.addEventListener('mouseleave', resume);
    node?.addEventListener('focusin', pause);
    node?.addEventListener('focusout', resume);
    return () => {
      stop();
      node?.removeEventListener('mouseenter', pause);
      node?.removeEventListener('mouseleave', resume);
      node?.removeEventListener('focusin', pause);
      node?.removeEventListener('focusout', resume);
    };
  }, [evaluationKey, autoDismissMs]);

  if (!evaluation) return null;
  return (
    <div
      id="portal-evaluation-notice"
      className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-[var(--z-sticky)] max-w-sm rounded-2xl border border-primary/25 bg-card/95 p-3 text-foreground shadow-lg backdrop-blur-xl sm:bottom-auto sm:end-5 sm:start-auto sm:top-20 sm:p-4"
      role="region"
      aria-label={t('تقييم جديد')}
      aria-live="polite"
    >
      <div className="flex items-start gap-3">
        <span className="hidden size-10 shrink-0 place-items-center rounded-xl bg-accent text-primary dark:text-link sm:grid"><Bell size={18} aria-hidden="true" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-bold text-primary dark:text-link">{t('تقييم جديد')}</p>
          <p className="mt-0.5 line-clamp-2 break-words text-sm font-extrabold">{evaluation.title}</p>
          <button type="button" onClick={onOpen} className="mt-1 min-h-11 text-sm font-bold text-primary underline underline-offset-2 dark:text-link">{t('اعرض التقييم')}</button>
        </div>
        <button type="button" onClick={onDismiss} className="grid size-11 shrink-0 place-items-center rounded-xl text-muted-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring" aria-label={t('اقفل التنبيه')}>&times;</button>
      </div>
    </div>
  );
}
