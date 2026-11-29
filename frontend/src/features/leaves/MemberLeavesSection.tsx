import { useState } from 'react';
import type { FormEvent } from 'react';
import { CalendarOff, CheckCircle2, Clock, Plus, ShieldOff, XCircle } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { QuickDateField } from '../../components/ui/QuickDateField';
import { StatusChip } from '../../components/ui/StatusChip';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import {
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  useCancelLeaveRequest,
  useMemberLeaves,
  useSubmitLeaveRequest,
  type LeaveStatus,
  type LeaveType,
} from './api';

const STATUS_TONE: Record<LeaveStatus, 'warning' | 'success' | 'danger' | 'muted'> = {
  pending: 'warning',
  approved: 'success',
  rejected: 'danger',
  cancelled: 'muted',
};

function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function MemberLeavesSection({ memberId }: { memberId: number }) {
  useLocale();
  const query = useMemberLeaves(memberId);
  const submitMutation = useSubmitLeaveRequest(memberId);
  const cancelMutation = useCancelLeaveRequest(memberId);

  const [showForm, setShowForm] = useState(false);
  const [leaveType, setLeaveType] = useState<LeaveType>('exam');
  const [startDate, setStartDate] = useState(todayIso());
  const [endDate, setEndDate] = useState(todayIso());
  const [reason, setReason] = useState('');

  const items = query.data ?? [];
  const activeLeave = items.find((r) => r.is_active_now);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reason.trim().length < 5) {
      toast.error(translate("اكتب سبب العذر أو الإجازة (5 أحرف على الأقل)."));
      return;
    }
    if (!startDate || !endDate || startDate > endDate) {
      toast.error(translate("اختار تاريخ نهاية يساوي أو بعد تاريخ البداية."));
      return;
    }
    try {
      await submitMutation.mutateAsync({
        leaveType,
        startDate,
        endDate,
        reason: reason.trim(),
      });
      toast.success(translate("تم إرسال طلب الإجازة بنجاح وسيتم مراجعته من الإدارة أو مسؤول فريقك."));
      setReason('');
      setShowForm(false);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر إرسال طلب الإجازة."));
    }
  };

  const handleCancel = async (id: number) => {
    try {
      await cancelMutation.mutateAsync(id);
      toast.success(translate("تم إلغاء الطلب بنجاح."));
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر إلغاء الطلب."));
    }
  };

  if (query.isLoading) return <CardSkeletons count={2} />;
  if (query.isError) {
    return (
      <ErrorState
        message={translate("تعذر تحميل سجل الإجازات حالياً.")}
        onRetry={() => { void query.refetch(); }}
      />
    );
  }

  return (
    <section className="grid gap-4" dir={localeDirection()}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]">
            <CalendarOff size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-[var(--text)]">{translate("الإجازات والأعذار")}</h2>
            <p className="text-xs text-[var(--text-muted)]">
              {translate("عند اعتماد إجازتك تتوقف عنك تذكيرات الواتساب التلقائية خلال هذه الفترة فقط.")}
            </p>
          </div>
        </div>
        <Button onClick={() => setShowForm((v) => !v)} icon={<Plus size={16} />} className="min-h-11">
          {showForm ? translate("إغلاق النموذج") : translate("تقديم عذر / إجازة")}
        </Button>
      </div>

      {activeLeave && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-300 bg-emerald-50 p-4 text-emerald-950 dark:border-emerald-800/70 dark:bg-emerald-950/35 dark:text-emerald-100"
        >
          <div className="flex items-start gap-2.5">
            <ShieldOff size={20} className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-300" aria-hidden="true" />
            <div>
              <p className="text-sm font-extrabold">
                {translate("أنت حالياً في إجازة معتمدة ({p0})", { p0: translate(LEAVE_TYPE_LABELS[activeLeave.leave_type]) })}
              </p>
              <p className="mt-0.5 text-xs opacity-90">
                {translate("من {p0} إلى {p1} — تذكيرات واتساب التلقائية موقوفة تلقائياً حتى نهاية الفترة.", {
                  p0: activeLeave.start_date,
                  p1: activeLeave.end_date,
                })}
              </p>
            </div>
          </div>
        </div>
      )}

      {showForm && (
        <Card>
          <form onSubmit={(e) => { void handleSubmit(e); }} className="grid gap-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="grid gap-1.5">
                <label className="text-xs font-bold text-[var(--text-2)]">{translate("نوع العذر / الإجازة")}</label>
                <select
                  value={leaveType}
                  onChange={(e) => setLeaveType(e.target.value as LeaveType)}
                  className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
                >
                  {(Object.keys(LEAVE_TYPE_LABELS) as LeaveType[]).map((t) => (
                    <option key={t} value={t}>{translate(LEAVE_TYPE_LABELS[t])}</option>
                  ))}
                </select>
              </div>
              <QuickDateField
                label={translate("تاريخ البداية")}
                value={startDate}
                required
                onChange={(value) => {
                  setStartDate(value);
                  if (value > endDate) setEndDate(value);
                }}
              />
              <QuickDateField
                label={translate("تاريخ النهاية")}
                value={endDate}
                min={startDate}
                required
                onChange={setEndDate}
              />
            </div>

            <div className="grid gap-1.5">
              <label className="text-xs font-bold text-[var(--text-2)]">{translate("سبب الإجازة / العذر *")}</label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={1000}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={translate("مثال: امتحانات الفاينال بالكلية خلال هذا الأسبوع...")}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"
              />
            </div>

            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setShowForm(false)} className="min-h-11">
                {translate("إلغاء")}
              </Button>
              <Button type="submit" isLoading={submitMutation.isPending} className="min-h-11">
                {translate("إرسال الطلب للمراجعة")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {items.length === 0 ? (
        <EmptyState
          title={translate("لا توجد طلبات إجازة سابقة")}
          description={translate("لو عندك فترة امتحانات أو ظرف طارئ، قدّم طلب إجازة من هنا عشان الإدارة ومسؤول فريقك يكونوا على علم.")}
        />
      ) : (
        <div className="grid gap-3">
          {items.map((req) => (
            <Card key={req.id} className="grid gap-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-extrabold text-[var(--text)]">
                    {translate(LEAVE_TYPE_LABELS[req.leave_type])}
                  </span>
                  <span className="font-mono text-xs font-bold text-[var(--text-muted)]" dir="ltr">
                    {req.start_date} → {req.end_date}
                  </span>
                </div>
                <StatusChip tone={STATUS_TONE[req.status]}>
                  {req.status === 'approved' ? <CheckCircle2 size={12} /> : req.status === 'rejected' ? <XCircle size={12} /> : <Clock size={12} />}
                  {translate(LEAVE_STATUS_LABELS[req.status])}
                </StatusChip>
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-2)]">{req.reason}</p>
              {req.review_note && (
                <p className="rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs text-[var(--text-2)]">
                  <strong>{translate("ملاحظة المراجع ({p0}):", { p0: req.reviewed_by_name || translate('الإدارة') })}</strong> {req.review_note}
                </p>
              )}
              {(req.status === 'pending' || req.is_active_now) && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={cancelMutation.isPending}
                    onClick={() => { void handleCancel(req.id); }}
                    className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--danger)] hover:border-[var(--danger)]"
                  >
                    {req.status === 'pending' ? translate("إلغاء الطلب") : translate("إنهاء الإجازة مبكراً")}
                  </button>
                </div>
              )}
            </Card>
          ))}
        </div>
      )}
    </section>
  );
}
