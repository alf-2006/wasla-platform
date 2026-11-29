import { translate, translatePlural, useLocale } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, CheckCircle2, ClipboardCheck, ExternalLink, Gift, Info, MessageSquareWarning, RotateCcw } from 'lucide-react';
import type { Member } from '../../types/db';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { safeHref } from '../../lib/validators';
import { formatDateTime, formatDeadline, isOverdue, parseDeadline } from '../../lib/dateUtils';
import { formatSigned } from '../../lib/arabic';
import {
  useApproveTaskSubmission,
  useRequestTaskRevision,
  useRevokeTaskApproval,
  useTaskSubmissionHistory,
} from './api';
import { STATUS_META, taskBonus } from './taskMeta';
import { SubmissionTimeline } from './SubmissionTimeline';
import type { ReviewItem } from './filters/taskFilters';

/** فترة قفل قصيرة بعد كل إجراء تمنع اعتماد التسليم التالي بمفتاح متكرر قبل ما يتغير التركيز. */
const SHORTCUT_COOLDOWN_MS = 700;
const FIELD_SELECTOR = 'input, textarea, select, [contenteditable="true"]';

export function TaskReviewModal({ item, queueItems, members, onClose }: { item: ReviewItem | null; queueItems?: ReviewItem[]; members: Member[]; onClose: () => void }) {
  const { locale } = useLocale();
  const approve = useApproveTaskSubmission();
  const revoke = useRevokeTaskApproval();
  const revise = useRequestTaskRevision();
  const [feedback, setFeedback] = useState('');
  const [feedbackError, setFeedbackError] = useState('');
  const [notifyPush, setNotifyPush] = useState(true);
  const [queueIndex, setQueueIndex] = useState(0);
  const [queueReviewed, setQueueReviewed] = useState(0);
  const [queueComplete, setQueueComplete] = useState(false);
  const queueMode = Boolean(queueItems);
  const activeItem = queueItems ? (queueComplete ? null : queueItems[queueIndex] ?? null) : item;
  const itemKey = activeItem ? `${activeItem.task.id}:${activeItem.memberId}` : '';

  useEffect(() => {
    setFeedback('');
    setFeedbackError('');
    setNotifyPush(true);
  }, [itemKey]);

  useEffect(() => {
    if (!queueItems) return;
    setQueueIndex(0);
    setQueueReviewed(0);
    setQueueComplete(false);
  }, [queueItems]);

  const historyQuery = useTaskSubmissionHistory(activeItem?.task.id, activeItem?.memberId, Boolean(activeItem));
  const member = activeItem && members.find((candidate) => candidate.id === activeItem.memberId);
  const memberName = member?.full_name ?? (activeItem ? translate('عضو #{p0}', { p0: activeItem.memberId }) : '');
  const entry = activeItem?.entry;
  const href = entry?.submission_url ? safeHref(entry.submission_url) : null;
  const hasSubmission = Boolean(href || entry?.note);
  const isApproved = entry?.status === 'approved';
  const busy = approve.isPending || revise.isPending || revoke.isPending;
  // حارس فوري ضد الضغط المزدوج: حالة الطلب (isPending) بتتحدث بعد render، فالـ ref هو اللي بيسدّ الباب.
  const inFlightRef = useRef(false);
  const cooldownRef = useRef(0);
  const bonus = activeItem ? taskBonus(activeItem.task) : 0;
  const deadline = activeItem?.task.has_deadline ? activeItem.task.deadline_date : null;
  const submittedAt = entry?.updated_at ? new Date(entry.updated_at) : null;
  const deadlineAt = parseDeadline(deadline);
  const submittedLate = Boolean(deadlineAt && submittedAt && submittedAt.getTime() > deadlineAt.getTime());
  const adminFeedback = entry?.admin_feedback?.trim() || (entry?.status === 'revision_requested' && !entry?.admin_feedback ? entry?.note : '');
  const memberNote = entry?.admin_feedback ? entry?.note : (entry?.status !== 'revision_requested' ? entry?.note : '');

  const finishAction = () => {
    cooldownRef.current = Date.now();
    if (!queueItems) {
      onClose();
      return;
    }
    setQueueReviewed((count) => count + 1);
    if (queueIndex >= queueItems.length - 1) setQueueComplete(true);
    else setQueueIndex((index) => index + 1);
  };

  /** يقفل الإجراء قبل أي await؛ أي ضغطة/اختصار تاني بيترفض لحد ما الطلب يخلص. */
  const lockAction = () => {
    if (inFlightRef.current) return false;
    inFlightRef.current = true;
    return true;
  };

  /** رسالة داخل النافذة (مش توست) + تمرير للحقل حتى تبان تحت الفوتر الثابت على الموبايل. */
  const showFeedbackError = (message: string) => {
    setFeedbackError(message);
    window.requestAnimationFrame(() => {
      const field = document.getElementById('task-review-feedback');
      const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      field?.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
      field?.focus({ preventScroll: true });
    });
  };

  const accept = async () => {
    if (!activeItem || !lockAction()) return;
    try {
      const result = await approve.mutateAsync({ taskId: activeItem.task.id, memberId: activeItem.memberId, bonus });
      const awarded = result.bonusAwarded > 0 ? translate(' ومنحه {p0} بونص', { p0: formatSigned(result.bonusAwarded) }) : '';
      const total = result.totalBonus !== null ? translate(' — إجمالي بونصه دلوقتي {p0}', { p0: formatSigned(result.totalBonus) }) : '';
      toast.success(translate('اتعتمد تسليم {p0}{p1}{p2}.', { p0: memberName, p1: awarded, p2: total }));
      finishAction();
    } catch (cause) { toast.error(handleSupabaseError(cause).message || translate('معرفناش نعتمد التسليم — مفيش حاجة اتغيرت.')); }
    finally { inFlightRef.current = false; }
  };

  const requestRevision = async () => {
    if (!activeItem) return;
    const note = feedback.trim();
    if (note.length < 2) {
      showFeedbackError(translate('اكتب للعضو إيه اللي محتاج يتعدل قبل ما تبعت.'));
      return;
    }
    if (!lockAction()) return;
    setFeedbackError('');
    try {
      await revise.mutateAsync({ taskId: activeItem.task.id, memberId: activeItem.memberId, feedback: note, notifyPush, submissionUrl: entry?.submission_url ?? '' });
      toast.info(translate('اتبعت طلب التعديل لـ {p0}.', { p0: memberName }));
      finishAction();
    } catch (cause) { toast.error(handleSupabaseError(cause).message || translate('معرفناش نبعت طلب التعديل — مفيش حاجة اتغيرت.')); }
    finally { inFlightRef.current = false; }
  };

  const revokeApproval = async () => {
    if (!activeItem) return;
    const reason = feedback.trim();
    if (reason.length < 3) {
      showFeedbackError(translate('اكتب سبب إلغاء الاعتماد عشان يتسجل في سجل العضو.'));
      return;
    }
    if (!lockAction()) return;
    setFeedbackError('');
    try {
      const result = await revoke.mutateAsync({ taskId: activeItem.task.id, memberId: activeItem.memberId, reason });
      const points = result.rank_reversed ? translate(' واتخصم {p0} نقطة', { p0: result.rank_reversed }) : '';
      const bonusStr = result.bonus_reversed ? translate(' واتشال بونص {p0}', { p0: formatSigned(result.bonus_reversed) }) : '';
      toast.info(translate('اتلغى اعتماد {p0}{p1}{p2}، ورجع التسليم للعضو عشان يقدر يعيد إرساله.', { p0: memberName, p1: points, p2: bonusStr }));
      cooldownRef.current = Date.now();
      onClose();
    } catch (cause) { toast.error(handleSupabaseError(cause).message || translate('معرفناش نلغي الاعتماد — مفيش حاجة اتغيرت.')); }
    finally { inFlightRef.current = false; }
  };

  const moveQueue = (direction: -1 | 1) => {
    if (!queueItems || busy || queueComplete) return;
    setQueueIndex((index) => Math.min(queueItems.length - 1, Math.max(0, index + direction)));
  };

  useEffect(() => {
    if (!queueItems || queueComplete) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      const focused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      // الاختصارات ممنوعة تمامًا أثناء الكتابة في أي حقل، أو فوق حوار تأكيد مكدّس.
      if (target?.closest(FIELD_SELECTOR) || focused?.closest(FIELD_SELECTOR)) return;
      if (focused?.closest('[role="alertdialog"]')) return;
      // ممنوع أثناء طلب جاري أو في فترة القفل بعد اعتماد/طلب تعديل — دي اللي كانت بتعتمد التسليم اللي بعده.
      if (inFlightRef.current || busy || Date.now() - cooldownRef.current < SHORTCUT_COOLDOWN_MS) return;
      if (event.key === 'ArrowRight') { event.preventDefault(); moveQueue(locale === 'ar' ? -1 : 1); }
      else if (event.key === 'ArrowLeft') { event.preventDefault(); moveQueue(locale === 'ar' ? 1 : -1); }
      else if (event.key.toLowerCase() === 'a') { event.preventDefault(); void accept(); }
      else if (event.key.toLowerCase() === 'r') { event.preventDefault(); void requestRevision(); }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [accept, busy, locale, moveQueue, queueComplete, queueItems, requestRevision]);

  const completionSummary = translatePlural(queueReviewed, {
    ar: { zero: 'مفيش مراجعات اتسجلت.', one: 'خلصت مراجعة تسليم واحد.', two: 'خلصت مراجعة تسليمين.', few: 'خلصت مراجعة {count} تسليمات.', many: 'خلصت مراجعة {count} تسليم.', other: 'خلصت مراجعة {count} تسليم.' },
    en: { one: 'You reviewed one submission.', other: 'You reviewed {count} submissions.' },
  });

  return (
    <Modal
      isOpen={Boolean(item) || queueMode}
      onClose={onClose}
      title={queueComplete ? translate('المراجعة اكتملت') : isApproved ? translate('إلغاء اعتماد المهمة') : translate('مراجعة تسليم المهمة')}
      subtitle={queueComplete ? completionSummary : activeItem?.task.title}
      icon={<ClipboardCheck size={20} />}
      maxWidth="xl"
      footer={queueComplete ? <Button onClick={onClose} fullOnMobile>{translate('إغلاق')}</Button> : activeItem && (
        <div className="grid min-w-0 gap-2">
          {/* التنقل في الطابور في صف مستقل حتى لا تتكسّر أزرار الإجراءات في صف واحد ضيق */}
          {queueItems && <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-bold tabular-nums text-[var(--text-2)]">{translate('{p0} من {p1}', { p0: queueIndex + 1, p1: queueItems.length })}</span>
            <div className="flex shrink-0 gap-2">
              <Button variant="secondary" className="whitespace-nowrap" onClick={() => moveQueue(-1)} disabled={busy || queueIndex === 0} icon={<ArrowRight size={16} />}>{translate('السابق')}</Button>
              <Button variant="secondary" className="whitespace-nowrap" onClick={() => moveQueue(1)} disabled={busy || queueIndex === queueItems.length - 1} icon={<ArrowLeft size={16} />}>{translate('التالي')}</Button>
            </div>
          </div>}
          <div className={`grid gap-2 ${isApproved ? 'grid-cols-1' : 'grid-cols-2'} sm:flex sm:flex-wrap sm:items-center sm:justify-end`}>
            <Button variant="secondary" className="hidden whitespace-nowrap sm:inline-flex" onClick={onClose} disabled={busy}>{translate('إغلاق')}</Button>
            {isApproved
              ? <Button variant="danger" className="whitespace-nowrap" onClick={() => void revokeApproval()} isLoading={revoke.isPending} loadingText={translate('بنلغي الاعتماد...')} disabled={busy || feedback.trim().length < 3} icon={<RotateCcw size={16} />}>{translate('إلغاء الاعتماد')}</Button>
              : <>
                <Button variant="secondary" className="whitespace-nowrap" onClick={() => void requestRevision()} isLoading={revise.isPending} loadingText={translate('بنبعت...')} disabled={busy} icon={<RotateCcw size={16} />}>{translate('طلب تعديل')}</Button>
                <Button className="col-span-2 whitespace-nowrap sm:col-auto" onClick={() => void accept()} isLoading={approve.isPending} loadingText={translate('بنعتمد...')} disabled={busy} icon={<CheckCircle2 size={17} />}>{bonus > 0 ? translate('اعتمد وادّي {p0}', { p0: formatSigned(bonus) }) : translate('اعتمد التسليم')}</Button>
              </>}
          </div>
        </div>
      )}
    >
      {queueItems && !queueComplete && activeItem && <div className="mb-4 grid gap-2 rounded-xl border border-[var(--primary)]/30 bg-[var(--primary-soft)] p-3" role="status" aria-live="polite">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-sm font-bold"><span>{translate('{p0} من {p1}', { p0: queueIndex + 1, p1: queueItems.length })}</span><span className="hidden text-xs text-[var(--text-2)] sm:inline">{translate('اختصارات: A اعتماد · R طلب تعديل')}</span></div>
        <div className="h-1.5 overflow-hidden rounded-full bg-[var(--surface)]"><div className="h-full rounded-full bg-[var(--primary)] transition-[width]" style={{ width: `${((queueIndex + 1) / queueItems.length) * 100}%` }} /></div>
      </div>}
      {activeItem && (
        <div className="grid gap-4 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg)] p-3">
            <span className="font-bold">{translate('العضو: ')}<span className="text-primary dark:text-link">{memberName}</span></span>
            <div className="flex flex-wrap items-center gap-2">
              {Boolean(entry?.revision_count && entry.revision_count > 0) && <span className="rounded-full border border-amber-300 bg-amber-50 px-2.5 py-0.5 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{translate('تعديلات سابقة: {p0}', { p0: entry?.revision_count ?? 0 })}</span>}
              {entry && <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_META[entry.status]?.tone ?? ''}`}>{translate(STATUS_META[entry.status]?.label ?? entry.status)}</span>}
            </div>
          </div>
          {entry?.updated_at && <p className="text-xs text-[var(--text-muted)]">{translate('آخر تحديث: ')}{formatDateTime(entry.updated_at)}</p>}
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-xl border border-[var(--border)] p-3"><p className="text-xs font-bold text-[var(--text-muted)]">{translate('الموعد النهائي')}</p><p className={`mt-0.5 font-bold ${submittedLate || (deadline && isOverdue(deadline) && entry?.status !== 'under_review') ? 'text-red-700 dark:text-red-300' : 'text-[var(--text)]'}`}>{deadline ? formatDeadline(deadline, { weekday: true }) : translate('بدون موعد')}</p>{deadline && submittedAt && entry?.status === 'under_review' && <p className={`mt-0.5 text-xs font-bold ${submittedLate ? 'text-red-700 dark:text-red-300' : 'text-emerald-700 dark:text-emerald-300'}`}>{submittedLate ? translate('اتسلّمت بعد الموعد') : translate('اتسلّمت في الموعد')}</p>}</div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-900 dark:bg-amber-950/30"><p className="flex items-center gap-1 text-xs font-bold text-amber-800 dark:text-amber-200"><Gift size={13} aria-hidden="true" />{translate('بونص المهمة')}</p><p className="mt-0.5 font-mono font-black tabular-nums text-amber-900 dark:text-amber-100">{bonus > 0 ? translate('{p0} بونص عند الاعتماد', { p0: formatSigned(bonus) }) : translate('بدون بونص')}</p></div>
          </div>
          {href && <a href={href} target="_blank" rel="noreferrer noopener" className="flex min-h-11 items-center gap-2 break-all rounded-xl border border-[var(--border)] px-3 py-2 font-bold text-primary dark:text-link hover:bg-[var(--primary-soft)]"><ExternalLink size={16} className="shrink-0" aria-hidden="true" /><span dir="ltr" className="min-w-0 break-all font-mono text-xs text-start">{href}</span></a>}
          {memberNote && <div className="rounded-xl border border-[var(--border)] p-3"><p className="mb-1 text-xs font-bold text-[var(--text-muted)]">{translate('ملاحظة العضو')}</p><p className="whitespace-pre-line leading-7">{memberNote}</p></div>}
          {adminFeedback && <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100"><p className="mb-1 flex items-center gap-1.5 text-xs font-bold"><MessageSquareWarning size={14} aria-hidden="true" />{entry?.approval_reversed_at && entry?.status === 'revision_requested' ? translate('سبب إلغاء الاعتماد') : translate('آخر ملاحظة تعديل من الإدارة')}</p><p className="whitespace-pre-line leading-7">{adminFeedback}</p></div>}
          {!hasSubmission && <p className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 font-bold leading-6 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><Info size={17} className="mt-0.5 shrink-0" aria-hidden="true" />{isApproved ? translate('التسليم اتعتمد من غير رابط أو ملاحظة.') : translate('العضو لسه ما رفعش رابط أو ملاحظة. الاعتماد هيضيف له النقاط على طول.')}</p>}
          <SubmissionTimeline events={historyQuery.data ?? []} loading={historyQuery.isLoading} />
          {isApproved && <p className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-bold leading-6 text-red-900 dark:border-red-900 dark:bg-red-950/30 dark:text-red-100">{translate('إلغاء الاعتماد هيرجع المهمة للعضو عشان يقدر يعيد إرسالها، وهيعكس النقاط والبونص اللي اتمنحوا بسبب الاعتماد.')}</p>}
          <label htmlFor="task-review-feedback" className="grid gap-1.5 font-bold">{isApproved ? <>{translate('سبب إلغاء الاعتماد ')}<span className="text-xs font-medium text-[var(--text-muted)]">{translate('(مطلوب، وبيتسجل في سجل العضو)')}</span></> : <>{translate('توجيهات التعديل ')}<span className="text-xs font-medium text-[var(--text-muted)]">{translate('(مطلوبة عند طلب تعديل — محفوظة في السجل من غير مسح ملاحظة العضو)')}</span></>}<textarea id="task-review-feedback" value={feedback} onChange={(event) => { setFeedback(event.target.value); if (feedbackError) setFeedbackError(''); }} rows={3} minLength={isApproved ? 3 : undefined} maxLength={isApproved ? 1000 : 2000} aria-invalid={Boolean(feedbackError) || undefined} aria-describedby={feedbackError ? 'task-review-feedback-error' : undefined} placeholder={isApproved ? translate('اكتب ليه بتلغي الاعتماد.') : translate('مثال: الصورة التانية محتاجة دقة أعلى، والنص محتاج مراجعة لغوية.')} className={`min-h-24 rounded-xl border bg-[var(--bg)] p-3 text-base font-normal leading-7 placeholder:text-[var(--text-muted)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] ${feedbackError ? 'border-[var(--danger)] focus:border-[var(--danger)]' : 'border-[var(--border)] focus:border-[var(--primary)]'}`} /></label>
          {feedbackError && <p id="task-review-feedback-error" role="alert" className="flex items-start gap-1.5 text-xs font-bold leading-5 text-[var(--danger)]"><MessageSquareWarning size={14} className="mt-0.5 shrink-0" aria-hidden="true" />{feedbackError}</p>}
          {!isApproved && <label className="flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text-2)]"><input type="checkbox" checked={notifyPush} onChange={(event) => setNotifyPush(event.target.checked)} className="size-5 accent-[var(--primary)]" /><span>{translate('ابعت إشعار فوري (Push) للعضو عند طلب التعديل')}</span></label>}
        </div>
      )}
    </Modal>
  );
}
