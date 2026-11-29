import { useState } from 'react';
import { translate, useLocale } from '../../i18n';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Clock3, History, MessageSquareWarning, Send, UsersRound } from 'lucide-react';
import type { Task, TaskStatus } from '../../types/db';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { formatDeadline, hoursRemaining, isOverdue } from '../../lib/dateUtils';
import { arDurationPhrase } from '../../lib/arabic';
import { BonusChip, STATUS_META, taskBonus } from '../tasks/taskMeta';
import { useMemberTaskHistory } from '../tasks/api';
import { SubmissionTimeline } from '../tasks/SubmissionTimeline';

export function MemberTaskCard({ task, memberId, isStarting = false, onStart, onSubmit }: { task: Task; memberId: string; isStarting?: boolean; onStart: (task: Task) => void; onSubmit: (task: Task) => void }) {
  useLocale();
  const [showHistory, setShowHistory] = useState(false);
  const tracking = task.tracking?.[memberId] || { status: 'pending' as TaskStatus };
  const isApproved = tracking.status === 'approved';
  const isUnderReview = tracking.status === 'under_review';
  const needsRevision = tracking.status === 'revision_requested';
  const approvalWasReversed = tracking.status === 'revision_requested' && Boolean(tracking.approval_reversed_at);
  const deadline = task.has_deadline ? task.deadline_date : null;
  const late = !isApproved && !isUnderReview && isOverdue(deadline);
  const hoursLeft = hoursRemaining(deadline);
  const soon = !late && !isApproved && !isUnderReview && hoursLeft !== null && hoursLeft > 0 && hoursLeft < 24;
  const urgent = soon && hoursLeft !== null && hoursLeft < 6;
  const bonus = isApproved ? (tracking.bonus_awarded ?? taskBonus(task)) : taskBonus(task);
  const revisionFeedback = tracking.admin_feedback?.trim() || (needsRevision ? tracking.note : '');
  const ownNote = tracking.admin_feedback ? tracking.note : (!needsRevision ? tracking.note : '');
  const hasRounds = Boolean(tracking.revision_count && tracking.revision_count > 0) || isApproved || isUnderReview || needsRevision;
  const historyQuery = useMemberTaskHistory(task.id, Number(memberId), showHistory);
  const statusMeta = STATUS_META[tracking.status];
  const statusTone = statusMeta.tone;

  return (
    <Card className="grid content-between gap-4">
      <div className="grid gap-3">
        <div className="flex items-start justify-between gap-3">
          <h3 className="min-w-0 break-words text-base font-bold leading-6">{task.title}</h3>
          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
            {Boolean(tracking.revision_count && tracking.revision_count > 0) && (
              <span className="rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                {translate("جولة #{p0}", { p0: (tracking.revision_count ?? 0) + 1 })}
              </span>
            )}
            <span className={`inline-flex min-h-7 max-w-full shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-bold ${statusTone}`}>
              <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-current" />
              <span className="truncate">{translate(statusMeta.label)}</span>
            </span>
          </div>
        </div>
        {task.team_names && task.team_names.length > 0 && (
          <p className="flex min-w-0 flex-wrap items-center gap-1.5" role="group" aria-label={translate("مهمة لفريق {p0}", { p0: task.team_names.join(' و') })}>
            {task.team_names.map((name) => (
              <span key={name} className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-full border border-[var(--primary)]/30 bg-[var(--primary-soft)] px-2.5 py-0.5 text-xs font-bold text-[var(--primary-ink)]">
                <UsersRound size={13} className="shrink-0" aria-hidden="true" />
                <span className="truncate" dir="auto">{name}</span>
              </span>
            ))}
          </p>
        )}
        {task.description && <p className="whitespace-pre-line text-sm leading-6 text-[var(--text-2)]">{task.description}</p>}
        {(deadline || bonus > 0) && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            {deadline && (
              <p className={`flex items-center gap-2 text-sm font-bold ${late || urgent ? 'text-red-700 dark:text-red-300' : 'text-amber-800 dark:text-amber-300'}`}>
                {late ? <AlertCircle size={16} aria-hidden="true" /> : <Clock3 size={16} aria-hidden="true" />}
                <span>
                  {late ? translate("الموعد خلص: ") : translate("الموعد النهائي: ")}{formatDeadline(deadline, { weekday: true })}
                  {soon && hoursLeft !== null && <span className="ms-1 inline-block whitespace-nowrap font-black">{translate("(فاضل ")}{arDurationPhrase(hoursLeft)})</span>}
                </span>
              </p>
            )}
            <BonusChip points={bonus} earned={isApproved} />
          </div>
        )}
        {revisionFeedback && (needsRevision || approvalWasReversed) && (
          <div className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm leading-6 text-orange-950 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-100">
            <strong className="mb-1 flex items-center gap-1.5 font-bold">
              <MessageSquareWarning size={16} aria-hidden="true" />
              {approvalWasReversed ? translate("سبب إلغاء الاعتماد") : translate("ملاحظات التعديل المطلوبة")}
            </strong>
            <span className="whitespace-pre-line">{revisionFeedback}</span>
          </div>
        )}
        {ownNote && (
          <p className="rounded-lg bg-[var(--bg)] p-3 text-sm leading-6">
            <strong className="block">{translate("ملاحظتك اللي فاتت")}</strong>
            <span className="whitespace-pre-line">{ownNote}</span>
          </p>
        )}
        {hasRounds && (
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => setShowHistory((v) => !v)}
              className="inline-flex min-h-11 w-fit items-center gap-1.5 text-xs font-bold text-primary underline dark:text-link"
            >
              <History size={14} aria-hidden="true" />
              <span>{showHistory ? translate("إخفاء سجل الجولات") : translate("عرض سجل التسليم والتعديلات")}</span>
              {showHistory ? <ChevronUp size={14} aria-hidden="true" /> : <ChevronDown size={14} aria-hidden="true" />}
            </button>
            {showHistory && <SubmissionTimeline events={historyQuery.data ?? []} loading={historyQuery.isLoading} />}
          </div>
        )}
      </div>
      <div className="flex flex-wrap gap-2 border-t border-[var(--border)] pt-3">
        {isApproved ? <span className="flex min-h-11 items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300"><CheckCircle2 size={18} aria-hidden="true" />{translate("المهمة اتعتمدت")}</span>
          : isUnderReview ? <span className="flex min-h-11 items-center gap-2 text-sm font-bold text-amber-800 dark:text-amber-300"><Clock3 size={18} aria-hidden="true" />{translate("مستنية مراجعة الإدارة")}</span>
            : <>
              {tracking.status === 'pending' && (
                <Button variant="secondary" onClick={() => onStart(task)} disabled={isStarting} isLoading={isStarting} loadingText={translate("بنسجّل بدء المهمة...")} fullOnMobile>
                  {translate("ابدأ الشغل")}
                </Button>
              )}
              <Button onClick={() => onSubmit(task)} icon={<Send size={17} aria-hidden="true" />} fullOnMobile>{needsRevision ? translate("سلّم تاني بعد التعديل") : tracking.status === 'in_progress' ? translate("سلّم للمراجعة") : translate("سلّم المهمة")}</Button>
            </>}
      </div>
    </Card>
  );
}
