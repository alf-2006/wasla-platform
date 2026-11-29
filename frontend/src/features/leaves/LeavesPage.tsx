import { useMemo, useState } from 'react';
import { CalendarOff, CheckCircle2, Clock, Search, ShieldOff, X, XCircle } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { StatusChip } from '../../components/ui/StatusChip';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { formatDate, formatDateRange } from '../../lib/dateUtils';
import { normalizeArabic } from '../../lib/arabic';
import {
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  useAdminLeaves,
  useAdminReviewLeave,
  type LeaveStatus,
  type MemberLeaveRequest,
} from './api';

const STATUS_TONE: Record<LeaveStatus, 'warning' | 'success' | 'danger' | 'muted'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'muted',
};

const STATUS_FILTERS: Array<LeaveStatus | 'all'> = ['all', 'pending', 'approved', 'rejected', 'cancelled'];

export default function LeavesPage() {
  useLocale();
  const [statusFilter, setStatusFilter] = useState<LeaveStatus | 'all'>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const query = useAdminLeaves(statusFilter);
  const reviewMutation = useAdminReviewLeave();

  const [reviewTarget, setReviewTarget] = useState<{ req: MemberLeaveRequest; decision: 'approved' | 'rejected' } | null>(null);
  const [reviewNote, setReviewNote] = useState('');
  const [pendingCloseReview, setPendingCloseReview] = useState(false);

  const items = query.data ?? [];
  const needle = normalizeArabic(searchTerm.trim());
  const visibleItems = useMemo(() => {
    if (!needle) return items;
    return items.filter((req) => normalizeArabic(`${req.member_name ?? ''} ${(req.team_names ?? []).join(' ')}`).includes(needle));
  }, [items, needle]);
  const activeNow = useMemo(() => items.filter((r) => r.is_active_now), [items]);
  const pendingCount = useMemo(() => items.filter((r) => r.status === 'pending').length, [items]);
  const hasActiveFilter = statusFilter !== 'all' || Boolean(needle);
  const clearFilters = () => {
    setStatusFilter('all');
    setSearchTerm('');
  };

  const handleConfirmReview = async () => {
    if (!reviewTarget) return;
    try {
      await reviewMutation.mutateAsync({
        requestId: reviewTarget.req.id,
        decision: reviewTarget.decision,
        reviewNote: reviewNote.trim(),
      });
      toast.success(
        reviewTarget.decision === 'approved'
          ? translate("تم اعتماد الإجازة وإيقاف تذكيرات واتساب للعضو خلالها تلقائياً.")
          : translate("تم رفض طلب الإجازة."),
      );
      setReviewTarget(null);
      setReviewNote('');
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر تنفيذ قرار المراجعة."));
    }
  };

  const requestList = query.isLoading ? (
    <CardSkeletons count={3} />
  ) : query.isError ? (
    <ErrorState
      message={translate("معرفناش نحمّل طلبات الإجازات. جرّب تاني بعد شوية.")}
      onRetry={() => { void query.refetch(); }}
    />
  ) : items.length === 0 ? (
    hasActiveFilter ? (
      <EmptyState
        level={3}
        title={translate("مفيش طلبات مطابقة للفلتر")}
        description={translate("جرّب حالة تانية أو امسح البحث عشان تشوف كل الطلبات.")}
        action={<Button variant="secondary" onClick={clearFilters}>{translate("اعرض الكل")}</Button>}
      />
    ) : (
      <EmptyState
        level={3}
        title={translate("لا توجد طلبات إجازة في هذا القسم")}
        description={translate("عندما يقدّم أي عضو عذر أو إجازة من بوابته سيظهر هنا فوراً للمراجعة.")}
      />
    )
  ) : visibleItems.length === 0 ? (
    <EmptyState
      level={3}
      title={translate("مفيش نتائج مطابقة")}
      description={translate("جرّب كلمة بحث تانية أو امسح الفلتر.")}
      action={<Button variant="secondary" onClick={clearFilters}>{translate("اعرض الكل")}</Button>}
    />
  ) : (
    <div className="grid gap-3">
      {visibleItems.map((req) => (
        <Card key={req.id} className="grid gap-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="min-w-0 break-words text-base font-extrabold text-[var(--text)]">{req.member_name}</h3>
                <StatusChip tone={STATUS_TONE[req.status]}>
                  {req.status === 'approved' ? <CheckCircle2 size={12} /> : req.status === 'rejected' ? <XCircle size={12} /> : <Clock size={12} />}
                  {translate(LEAVE_STATUS_LABELS[req.status])}
                </StatusChip>
                {req.is_active_now && (
                  <StatusChip tone="success">
                    {translate("سارية اليوم")}
                  </StatusChip>
                )}
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                <span className="font-bold text-[var(--text-2)]">{translate(LEAVE_TYPE_LABELS[req.leave_type])}</span>
                <span className="font-bold">{formatDateRange(req.start_date, req.end_date)}</span>
                {req.team_names && req.team_names.length > 0 && (
                  <span>· {req.team_names.join('، ')}</span>
                )}
              </div>
            </div>

            {req.status === 'pending' && req.can_review !== false && (
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => { setReviewNote(''); setReviewTarget({ req, decision: 'approved' }); }}
                  icon={<CheckCircle2 size={15} />}
                  className="min-h-11"
                  aria-label={translate("موافقة على طلب {p0}", { p0: req.member_name ?? '' })}
                >
                  {translate("موافقة")}
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => { setReviewNote(''); setReviewTarget({ req, decision: 'rejected' }); }}
                  icon={<XCircle size={15} />}
                  className="min-h-11 text-[var(--danger)]"
                  aria-label={translate("رفض طلب {p0}", { p0: req.member_name ?? '' })}
                >
                  {translate("رفض")}
                </Button>
              </div>
            )}
            {req.status === 'pending' && req.can_review === false && (
              <p className="text-xs font-semibold text-[var(--text-muted)]">{translate("الطلب ده بيتعامل معاه قائد الفريق.")}</p>
            )}
          </div>

          <p className="rounded-xl bg-[var(--surface-2)] p-3 text-sm leading-relaxed text-[var(--text)]">
            {req.reason}
          </p>

          {req.reviewed_by_name && (
            <p className="text-xs text-[var(--text-muted)]">
              {translate("راجعه: {p0}", { p0: req.reviewed_by_name })}
              {req.review_note ? ` — «${req.review_note}»` : ''}
            </p>
          )}
        </Card>
      ))}
    </div>
  );

  return (
    <div className="grid min-w-0 gap-6 text-start" dir={localeDirection()}>
      <PageHeader
        icon={<CalendarOff size={24} />}
        title={translate("الإجازات والأعذار")}
        description={translate("راجع أعذار الأعضاء واعتمدها؛ تتوقف تذكيرات الواتساب التلقائية تلقائياً خلال فترة الإجازة المعتمدة فقط.")}
      />

      {activeNow.length > 0 && (
        <Card className="border-emerald-300/80 bg-emerald-50/70 dark:border-emerald-800/60 dark:bg-emerald-950/25">
          <div className="flex flex-wrap items-center gap-2 text-sm font-extrabold text-emerald-900 dark:text-emerald-200">
            <ShieldOff size={18} aria-hidden="true" />
            <span>{translate("أعضاء في إجازة معتمدة اليوم ({p0}) — تذكيرات واتساب موقوفة لهم:", { p0: activeNow.length })}</span>
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            {activeNow.map((a) => (
              <span
                key={a.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/60 bg-[var(--surface)] px-3 py-1 text-xs font-bold text-[var(--text)]"
              >
                <span>{a.member_name}</span>
                <span className="text-[11px] font-semibold text-[var(--text-muted)]">{translate("حتى {p0}", { p0: formatDate(a.end_date, 'd MMM') })}</span>
              </span>
            ))}
          </div>
        </Card>
      )}

      <section className="grid gap-4" aria-labelledby="leaves-requests-title">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="leaves-requests-title" className="text-lg font-bold text-[var(--text)]">{translate("طلبات الإجازة والأعذار")}</h2>
          {query.isFetching && !query.isLoading && (
            <span className="text-xs font-semibold text-[var(--text-muted)]" role="status">{translate("بنحدّث الطلبات...")}</span>
          )}
        </div>

        <div className="grid gap-3">
          <div className="flex flex-wrap gap-2" role="group" aria-label={translate("فلترة الطلبات حسب الحالة")}>
            {STATUS_FILTERS.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={statusFilter === st}
                onClick={() => setStatusFilter(st)}
                className={`min-h-11 rounded-xl border px-3.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  statusFilter === st
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-primary-foreground'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'
                }`}
              >
                {st === 'all' ? translate("الكل") : translate(LEAVE_STATUS_LABELS[st])}
                {st === 'pending' && pendingCount > 0 ? ` (${pendingCount})` : ''}
              </button>
            ))}
          </div>

          <div className="relative min-w-0">
            <Search size={18} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" aria-hidden="true" />
            <input
              id="leaves-search"
              type="search"
              value={searchTerm}
              onChange={(event) => setSearchTerm(event.target.value)}
              placeholder={translate("دوّر باسم العضو أو الفريق...")}
              aria-label={translate("البحث في طلبات الإجازة")}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-12 ps-10 text-base placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none sm:text-sm"
            />
            {searchTerm && (
              <button type="button" onClick={() => setSearchTerm('')} className="absolute inset-y-0 end-1.5 my-auto grid size-11 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" aria-label={translate("مسح البحث")}><X size={16} aria-hidden="true" /></button>
            )}
          </div>
        </div>

        {requestList}
      </section>

      <Modal
        isOpen={Boolean(reviewTarget)}
        onClose={() => { setReviewTarget(null); setReviewNote(''); }}
        title={reviewTarget?.decision === 'approved' ? translate("اعتماد طلب الإجازة") : translate("رفض طلب الإجازة")}
        maxWidth="md"
        dirty={Boolean(reviewTarget && reviewNote.trim())}
        dirtyMessage={translate("في ملاحظة مكتوبة للعضو — متأكد تقفل من غير ما تنفّذ القرار؟")}
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="secondary"
              onClick={() => { if (reviewNote.trim()) setPendingCloseReview(true); else { setReviewTarget(null); setReviewNote(''); } }}
              className="min-h-11"
            >
              {translate("إلغاء")}
            </Button>
            <Button
              onClick={() => { void handleConfirmReview(); }}
              isLoading={reviewMutation.isPending}
              className="min-h-11"
            >
              {reviewTarget?.decision === 'approved' ? translate("تأكيد الاعتماد") : translate("تأكيد الرفض")}
            </Button>
          </div>
        )}
      >
        <div className="grid gap-4" dir={localeDirection()}>
          {reviewTarget && (
            <dl className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{translate("العضو")}</dt>
                <dd className="min-w-0 break-words font-bold text-[var(--text)]">{reviewTarget.req.member_name}</dd>
              </div>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{translate("نوع الطلب")}</dt>
                <dd className="font-bold text-[var(--text)]">{translate(LEAVE_TYPE_LABELS[reviewTarget.req.leave_type])}</dd>
              </div>
              {reviewTarget.req.team_names && reviewTarget.req.team_names.length > 0 && (
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <dt className="text-xs font-bold text-[var(--text-muted)]">{translate("الفريق")}</dt>
                  <dd className="min-w-0 break-words font-bold text-[var(--text)]">{reviewTarget.req.team_names.join('، ')}</dd>
                </div>
              )}
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <dt className="text-xs font-bold text-[var(--text-muted)]">{translate("الفترة")}</dt>
                <dd className="font-bold text-[var(--text)]">{formatDateRange(reviewTarget.req.start_date, reviewTarget.req.end_date)}</dd>
              </div>
              {reviewTarget.req.reason && (
                <div className="grid gap-1 border-t border-[var(--border)] pt-2">
                  <dt className="text-xs font-bold text-[var(--text-muted)]">{translate("سبب الطلب")}</dt>
                  <dd className="break-words text-sm leading-7 text-[var(--text)]">{reviewTarget.req.reason}</dd>
                </div>
              )}
            </dl>
          )}
          <p className="text-sm text-[var(--text-2)]">
            {reviewTarget?.decision === 'approved'
              ? translate("سيتم اعتماد الإجازة وإيقاف تذكيرات الواتساب التلقائية للعضو طوال هذه الفترة فقط.")
              : translate("سيتم رفض طلب الإجازة الخاص بـ {p0}. يمكنك كتابة سبب توضيحي للعضو:", {
                  p0: reviewTarget?.req.member_name ?? '',
              })}
          </p>
          <label htmlFor="leave-review-note" className="text-xs font-bold text-[var(--text-2)]">
            {translate("ملاحظة المراجعة (اختيارية)")}
          </label>
          <textarea
            id="leave-review-note"
            rows={3}
            maxLength={500}
            value={reviewNote}
            onChange={(e) => setReviewNote(e.target.value)}
            placeholder={translate("ملاحظة اختيارية للعضو (مثلاً: بالتوفيق في الامتحانات)")}
            aria-describedby="leave-review-note-count"
            className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
          />
          <p id="leave-review-note-count" className="text-end text-xs font-semibold tabular-nums text-[var(--text-muted)]">{reviewNote.length}/500</p>
        </div>
      </Modal>
      <ConfirmDialog
        isOpen={pendingCloseReview}
        onClose={() => setPendingCloseReview(false)}
        onConfirm={() => { setPendingCloseReview(false); setReviewTarget(null); setReviewNote(''); }}
        title={translate("في ملاحظة مكتوبة للعضو — متأكد تقفل من غير ما تنفّذ القرار؟")}
        confirmLabel={translate("اقفل من غير حفظ")}
        cancelLabel={translate("كمّل التعديل")}
      />
    </div>
  );
}
