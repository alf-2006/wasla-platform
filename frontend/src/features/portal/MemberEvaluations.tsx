import { getLocale, translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useState } from 'react';
import { Check, CheckCheck, ClipboardCheck } from 'lucide-react';
import {
  EVALUATION_GRADE_LABELS,
  useMarkEvaluationRead,
  useMemberEvaluations,
} from '../evaluations/api';
import { getGradeBadgeVariant } from '../evaluations/EvaluationsPage';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Badge } from '../../components/ui/Badge';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';

interface Props {
  memberId: number;
}

const evaluationCountForms = {
  ar: {
    one: 'تقييم واحد',
    two: 'تقييمين',
    few: '{count} تقييمات',
    many: '{count} تقييم',
    other: '{count} تقييم',
  },
  en: { one: '{count} evaluation', other: '{count} evaluations' },
} as const;

const unreadEvaluationForms = {
  ar: {
    one: 'تقييم جديد',
    two: 'تقييمين جديدين',
    few: '{count} تقييمات جديدة',
    many: '{count} تقييم جديد',
    other: '{count} تقييم جديد',
  },
  en: { one: '{count} new evaluation', other: '{count} new evaluations' },
} as const;

export function MemberEvaluations({ memberId }: Props) {
  useLocale();
  const evaluationsQuery = useMemberEvaluations(memberId);
  const markRead = useMarkEvaluationRead();
  const [pendingKey, setPendingKey] = useState<string | null>(null);

  const evaluations = evaluationsQuery.data ?? [];
  const unreadCount = evaluations.filter((e) => !e.read_at).length;

  const handleMarkRead = async (evaluationId: number, mode: 'native' | 'fallback') => {
    const key = `${mode}-${evaluationId}`;
    if (pendingKey) return;
    setPendingKey(key);
    try {
      await markRead.mutateAsync({ evaluationId, memberId, mode });
      toast.success(translate("تم تأكيد اطلاعك على التقييم."));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message);
    } finally {
      setPendingKey(null);
    }
  };

  const formatDate = (dateString: string) => {
    try {
      return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', {
        year: 'numeric',
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(dateString));
    } catch {
      return dateString;
    }
  };

  if (evaluationsQuery.isLoading) {
    return (
      <div dir={localeDirection()} role="status" aria-label={translate("بنحمّل التقييمات")}>
        <CardSkeletons count={2} />
      </div>
    );
  }

  if (evaluationsQuery.isError) {
    return (
      <div dir={localeDirection()}>
        <ErrorState
          message={translate("معرفناش نحمّل تقييمات الأداء.")}
          onRetry={() => {
            void evaluationsQuery.refetch();
          }}
        />
      </div>
    );
  }

  return (
    <section className="grid gap-3" dir={localeDirection()} aria-labelledby="member-evaluations-title">
      {/* Header */}
        <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-accent text-primary dark:text-link">
            <ClipboardCheck size={20} aria-hidden="true" />
          </span>
          <h2 id="member-evaluations-title" className="text-lg font-extrabold text-foreground">{translate("تقييماتي وملاحظات الأداء")}</h2>
          {unreadCount > 0 && (
            <Badge variant="danger">
              {translatePlural(unreadCount, unreadEvaluationForms)}
            </Badge>
          )}
        </div>

        {evaluations.length > 0 && (
          <p className="shrink-0 font-mono text-sm text-muted-foreground">
            {translatePlural(evaluations.length, evaluationCountForms)}
          </p>
        )}
      </div>

      {evaluations.length === 0 ? (
        <EmptyState
          title={translate("مفيش تقييمات مسجلة لحد دلوقتي")}
          description={translate("هتظهر هنا تقييمات الأداء والملاحظات الموجهة ليك من الإدارة.")}
        />
      ) : (
        <div className="grid gap-3">
          {evaluations.map((ev) => {
            const isRead = Boolean(ev.read_at);
            return (
              <Card
                key={`${ev.mode}-${ev.id}`}
                className={`grid gap-3 p-4 transition-colors sm:p-5 ${
                  !isRead
                    ? 'border-s-4 border-s-primary bg-accent/80'
                    : ''
                }`}
              >
                <div className="grid gap-3 sm:flex sm:items-start sm:justify-between">
                  <div className="grid min-w-0 gap-2">
                    <h3 className="break-words font-bold text-foreground">{ev.title}</h3>
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <Badge variant={getGradeBadgeVariant(ev.grade)}>{translate("التقدير:")}{' '}{translate(EVALUATION_GRADE_LABELS[ev.grade])}</Badge>
                      {ev.points !== 0 && (
                        <Badge variant={ev.points > 0 ? 'success' : 'danger'}>
                          {ev.points > 0 ? translate("+{p0} نقاط بونص", {p0: (ev.points)}) : translate("{p0} نقاط", {p0: (ev.points)})}
                        </Badge>
                      )}
                      {!isRead && <Badge variant="info">{translate("جديد")}</Badge>}
                    </div>
                  </div>

                  <time className="text-start font-mono text-xs text-muted-foreground sm:shrink-0 sm:text-end">
                    {formatDate(ev.created_at)}
                  </time>
                </div>

                <p
                  className={`whitespace-pre-wrap text-sm leading-6 ${
                    !isRead ? 'font-semibold text-foreground' : 'text-[var(--text-2)]'
                  }`}
                >
                  {ev.feedback}
                </p>

                <div className="flex flex-col items-start gap-3 border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="break-words text-xs font-bold text-muted-foreground">{translate("المقيّم: ")}{ev.evaluator_name}
                  </span>

                  <div>
                    {!isRead ? (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          void handleMarkRead(ev.id, ev.mode);
                        }}
                        isLoading={pendingKey === `${ev.mode}-${ev.id}`}
                        disabled={pendingKey !== null}
                        loadingText={translate("بنسجّل...")}
                        icon={<Check size={16} aria-hidden="true" />}
                        fullOnMobile
                      >{translate("اطلعت على التقييم")}</Button>
                    ) : (
                      <span className="flex min-h-11 items-center gap-1.5 text-xs font-bold text-primary dark:text-link">
                        <CheckCheck size={16} aria-hidden="true" />{translate("تم الاطلاع")}</span>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
