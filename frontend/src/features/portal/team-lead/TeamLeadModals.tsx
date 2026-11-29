import { useEffect, useState, type FormEvent } from 'react';
import { Award, CheckCircle2, ClipboardCheck, ExternalLink, Megaphone, Plus, RotateCcw } from 'lucide-react';
import { translate, useLocale } from '../../../i18n';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { toast } from '../../../store/toast';
import { safeHref } from '../../../lib/validators';
import { formatSigned } from '../../../lib/arabic';
import { STATUS_META } from '../../tasks/taskMeta';
import { SubmissionTimeline } from '../../tasks/SubmissionTimeline';
import type { AnnouncementPriority, EvaluationGrade, TaskTrackingEntry } from '../../../types/db';
import {
  useTeamLeadAddEvaluation,
  useTeamLeadApproveTask,
  useTeamLeadCreateAnnouncement,
  useTeamLeadCreateTask,
  useTeamLeadRequestRevision,
  useTeamLeadRevokeApproval,
  useTeamLeadSubmissionHistory,
  type TeamLeadMember,
  type TeamLeadTask,
} from './api';

const inputCls = 'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

export function TeamLeadTaskModal({
  isOpen,
  onClose,
  leadMemberId,
  teamId,
  teamName,
  members,
}: {
  isOpen: boolean;
  onClose: () => void;
  leadMemberId: number;
  teamId: number;
  teamName: string;
  members: TeamLeadMember[];
}) {
  useLocale();
  const create = useTeamLeadCreateTask(leadMemberId);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [hasDeadline, setHasDeadline] = useState(false);
  const [deadlineDate, setDeadlineDate] = useState('');
  const [bonusPoints, setBonusPoints] = useState(0);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);

  useEffect(() => {
    if (isOpen) {
      setTitle('');
      setDescription('');
      setHasDeadline(false);
      setDeadlineDate('');
      setBonusPoints(0);
      setSelectedIds([]);
    }
  }, [isOpen]);

  const dirty = Boolean(title.trim() || description.trim() || hasDeadline || deadlineDate || bonusPoints || selectedIds.length);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      toast.warning(translate("اكتب عنوان المهمة الأول."));
      return;
    }
    try {
      await create.mutateAsync({
        teamId,
        title: title.trim(),
        description: description.trim(),
        hasDeadline,
        deadlineDate: hasDeadline && deadlineDate ? deadlineDate : null,
        bonusPoints,
        assignedMemberIds: selectedIds.length > 0 ? selectedIds : null,
      });
      toast.success(translate("تم إنشاء المهمة لفريق {p0}.", { p0: teamName }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إنشاء المهمة."));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("مهمة جديدة للفريق")}
      subtitle={teamName}
      icon={<Plus size={18} />}
      dirty={dirty}
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={create.isPending} fullOnMobile>{translate("إلغاء")}</Button>
          <Button type="submit" form="team-lead-task-form" isLoading={create.isPending} loadingText={translate("بننشر...")} fullOnMobile>{translate("إنشاء المهمة")}</Button>
        </div>
      )}
    >
      <form id="team-lead-task-form" onSubmit={(e) => void submit(e)} className="grid gap-3.5 text-sm">
        <label className="grid gap-1.5 font-bold">
          <span>{translate("عنوان المهمة")}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={200} required className={inputCls} />
        </label>
        <label className="grid gap-1.5 font-bold">
          <span>{translate("تفاصيل المهمة")}</span>
          <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={2000} className="min-h-24 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm text-[var(--text)]" />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 font-bold">
            <span>{translate("بونص المهمة (0-50)")}</span>
            <input type="number" min={0} max={50} value={bonusPoints} onChange={(e) => setBonusPoints(Math.max(0, Math.min(50, Number(e.target.value) || 0)))} className={inputCls} />
          </label>
          <div className="grid gap-1.5">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 font-bold">
              <input type="checkbox" checked={hasDeadline} onChange={(e) => setHasDeadline(e.target.checked)} className="size-5 accent-[var(--primary)]" />
              <span>{translate("تحديد موعد نهائي")}</span>
            </label>
            {hasDeadline && (
              <label className="grid gap-1.5 text-xs font-bold">
                <span>{translate("الموعد النهائي")}</span>
                <input type="datetime-local" dir="ltr" value={deadlineDate} onChange={(e) => setDeadlineDate(e.target.value)} className={inputCls} />
              </label>
            )}
          </div>
        </div>
        <div className="grid gap-2">
          <span className="font-bold">{translate("المكلّفون (اتركه فارغاً لكل أعضاء الفريق)")}</span>
          <div className="grid max-h-36 gap-1.5 overflow-y-auto sm:grid-cols-2">
            {members.map((m) => {
              const checked = selectedIds.includes(m.id);
              return (
                <label key={m.id} className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => setSelectedIds((prev) => checked ? prev.filter((x) => x !== m.id) : [...prev, m.id])}
                    className="size-5 accent-[var(--primary)]"
                  />
                  <span className="truncate">{m.full_name}</span>
                </label>
              );
            })}
          </div>
        </div>
      </form>
    </Modal>
  );
}

export function TeamLeadReviewModal({
  item,
  leadMemberId,
  teamId,
  onClose,
}: {
  item: { task: TeamLeadTask; member: TeamLeadMember; entry: TaskTrackingEntry | undefined } | null;
  leadMemberId: number;
  teamId: number;
  onClose: () => void;
}) {
  useLocale();
  const [feedback, setFeedback] = useState('');
  const approve = useTeamLeadApproveTask(leadMemberId);
  const revise = useTeamLeadRequestRevision(leadMemberId);
  const revoke = useTeamLeadRevokeApproval(leadMemberId);
  const historyQuery = useTeamLeadSubmissionHistory(leadMemberId, teamId, item?.task.id, item?.member.id, Boolean(item));

  useEffect(() => { setFeedback(''); }, [item?.task.id, item?.member.id]);

  const entry = item?.entry;
  const isSelf = item?.member.id === leadMemberId;
  const isApproved = entry?.status === 'approved';
  const href = entry?.submission_url ? safeHref(entry.submission_url) : null;
  const bonus = item?.task.bonus_points ?? 0;
  const busy = approve.isPending || revise.isPending || revoke.isPending;
  const dirty = Boolean(feedback.trim());

  const handleApprove = async () => {
    if (!item || isSelf) return;
    try {
      await approve.mutateAsync({ teamId, taskId: item.task.id, targetMemberId: item.member.id, bonus });
      toast.success(translate("تم اعتماد تسليم {p0}.", { p0: item.member.full_name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر اعتماد التسليم."));
    }
  };

  const handleRevise = async () => {
    if (!item || isSelf) return;
    if (feedback.trim().length < 2) {
      toast.warning(translate("اكتب توجيهات التعديل للعضو أولاً."));
      return;
    }
    try {
      await revise.mutateAsync({ teamId, taskId: item.task.id, targetMemberId: item.member.id, feedback: feedback.trim() });
      toast.info(translate("تم إرسال طلب التعديل لـ {p0}.", { p0: item.member.full_name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إرسال طلب التعديل."));
    }
  };

  const handleRevoke = async () => {
    if (!item || isSelf) return;
    if (feedback.trim().length < 3) {
      toast.warning(translate("اكتب سبب إلغاء الاعتماد (3 أحرف على الأقل)."));
      return;
    }
    try {
      await revoke.mutateAsync({ teamId, taskId: item.task.id, targetMemberId: item.member.id, reason: feedback.trim() });
      toast.info(translate("تم إلغاء اعتماد تسليم {p0}.", { p0: item.member.full_name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إلغاء الاعتماد."));
    }
  };

  return (
    <Modal
      isOpen={Boolean(item)}
      onClose={onClose}
      title={translate("مراجعة تسليم عضو الفريق")}
      subtitle={item?.task.title}
      icon={<ClipboardCheck size={18} />}
      maxWidth="lg"
      dirty={dirty}
      footer={item && !isSelf && (
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>{translate("إغلاق")}</Button>
          {isApproved ? (
            <Button type="button" variant="danger" isLoading={revoke.isPending} onClick={() => void handleRevoke()} icon={<RotateCcw size={15} />}>
              {translate("إلغاء الاعتماد")}
            </Button>
          ) : (
            <>
              <Button type="button" variant="secondary" isLoading={revise.isPending} disabled={approve.isPending} onClick={() => void handleRevise()} icon={<RotateCcw size={15} />}>
                {translate("طلب تعديل")}
              </Button>
              <Button type="button" isLoading={approve.isPending} disabled={revise.isPending} onClick={() => void handleApprove()} icon={<CheckCircle2 size={15} />}>
                {bonus > 0 ? translate("اعتمد وادّي {p0}", { p0: formatSigned(bonus) }) : translate("اعتمد التسليم")}
              </Button>
            </>
          )}
        </div>
      )}
    >
      {item && (
        <div className="grid gap-3.5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-[var(--bg)] p-3">
            <span className="font-bold">{item.member.full_name}</span>
            {entry && (
              <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${STATUS_META[entry.status]?.tone ?? ''}`}>
                {STATUS_META[entry.status]?.label ?? entry.status}
              </span>
            )}
          </div>
          {isSelf && (
            <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
              {translate("لضمان النزاهة، اعتماد وتقييم تسليماتك الشخصية يتم من خلال الإدارة فقط.")}
            </p>
          )}
          {href && (
            <a href={href} target="_blank" rel="noreferrer noopener" className="flex min-h-11 items-center gap-2 break-all rounded-xl border border-[var(--border)] px-3 py-2 font-mono text-xs font-bold text-primary dark:text-link">
              <ExternalLink size={15} className="shrink-0" aria-hidden="true" />
              <span dir="ltr" className="break-all text-start">{href}</span>
            </a>
          )}
          {entry?.note && (
            <div className="rounded-xl border border-[var(--border)] p-3">
              <p className="mb-1 text-xs font-bold text-[var(--text-muted)]">{translate("ملاحظة العضو")}</p>
              <p className="whitespace-pre-line">{entry.note}</p>
            </div>
          )}
          <SubmissionTimeline events={historyQuery.data ?? []} loading={historyQuery.isLoading} />
          {!isSelf && (
            <label className="grid gap-1.5 font-bold">
              <span>{isApproved ? translate("سبب إلغاء الاعتماد") : translate("توجيهات التعديل (مطلوبة عند طلب تعديل)")}</span>
              <textarea
                rows={3}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                maxLength={2000}
                className="min-h-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal text-[var(--text)]"
              />
            </label>
          )}
        </div>
      )}
    </Modal>
  );
}

export function TeamLeadEvaluationModal({
  member,
  leadMemberId,
  teamId,
  onClose,
}: {
  member: TeamLeadMember | null;
  leadMemberId: number;
  teamId: number;
  onClose: () => void;
}) {
  useLocale();
  const addEval = useTeamLeadAddEvaluation(leadMemberId);
  const [title, setTitle] = useState('');
  const [grade, setGrade] = useState<EvaluationGrade>('very_good');
  const [points, setPoints] = useState(5);
  const [feedback, setFeedback] = useState('');
  const dirty = Boolean(title.trim() || feedback.trim() || grade !== 'very_good' || points !== 5);

  useEffect(() => {
    if (member) { setTitle(''); setGrade('very_good'); setPoints(5); setFeedback(''); }
  }, [member]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!member) return;
    try {
      await addEval.mutateAsync({ teamId, targetMemberId: member.id, title: title.trim(), grade, points, feedback: feedback.trim() });
      toast.success(translate("تم تسجيل التقييم لـ {p0}.", { p0: member.full_name }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر تسجيل التقييم."));
    }
  };

  return (
    <Modal
      isOpen={Boolean(member)}
      onClose={onClose}
      title={translate("تقييم عضو في الفريق")}
      subtitle={member?.full_name}
      icon={<Award size={18} />}
      dirty={dirty}
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={addEval.isPending} fullOnMobile>{translate("إلغاء")}</Button>
          <Button type="submit" form="team-lead-evaluation-form" isLoading={addEval.isPending} loadingText={translate("بنحفظ...")} fullOnMobile>{translate("حفظ التقييم")}</Button>
        </div>
      )}
    >
      <form id="team-lead-evaluation-form" onSubmit={(e) => void submit(e)} className="grid gap-3.5 text-sm">
        <label className="grid gap-1.5 font-bold">
          <span>{translate("عنوان التقييم")}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={160} placeholder={translate("مثال: التزام الأسبوع الثاني")} className={inputCls} />
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1.5 font-bold">
            <span>{translate("التقدير")}</span>
            <select value={grade} onChange={(e) => setGrade(e.target.value as EvaluationGrade)} className={inputCls}>
              <option value="excellent">{translate("ممتاز")}</option>
              <option value="very_good">{translate("جيد جداً")}</option>
              <option value="good">{translate("جيد")}</option>
              <option value="needs_improvement">{translate("يحتاج تحسين")}</option>
              <option value="warning">{translate("تنبيه")}</option>
            </select>
          </label>
          <label className="grid gap-1.5 font-bold">
            <span>{translate("نقاط البونص (-10 إلى +20)")}</span>
            <input type="number" min={-10} max={20} value={points} onChange={(e) => setPoints(Math.max(-10, Math.min(20, Number(e.target.value) || 0)))} className={inputCls} />
          </label>
        </div>
        <label className="grid gap-1.5 font-bold">
          <span>{translate("ملاحظات التقييم")}</span>
          <textarea rows={3} value={feedback} onChange={(e) => setFeedback(e.target.value)} maxLength={2000} className="min-h-24 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal text-[var(--text)]" />
        </label>
      </form>
    </Modal>
  );
}

export function TeamLeadAnnouncementModal({
  isOpen,
  onClose,
  leadMemberId,
  teamId,
  teamName,
}: {
  isOpen: boolean;
  onClose: () => void;
  leadMemberId: number;
  teamId: number;
  teamName: string;
}) {
  useLocale();
  const createAnn = useTeamLeadCreateAnnouncement(leadMemberId);
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [priority, setPriority] = useState<AnnouncementPriority>('normal');
  const dirty = Boolean(title.trim() || content.trim() || priority !== 'normal');

  useEffect(() => {
    if (isOpen) { setTitle(''); setContent(''); setPriority('normal'); }
  }, [isOpen]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await createAnn.mutateAsync({ teamId, title: title.trim(), content: content.trim(), priority, targetMemberIds: null });
      toast.success(translate("تم نشر الإعلان لأعضاء فريق {p0}.", { p0: teamName }));
      onClose();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر نشر الإعلان."));
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("إعلان جديد للفريق")}
      subtitle={teamName}
      icon={<Megaphone size={18} />}
      dirty={dirty}
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} disabled={createAnn.isPending} fullOnMobile>{translate("إلغاء")}</Button>
          <Button type="submit" form="team-lead-announcement-form" isLoading={createAnn.isPending} loadingText={translate("بننشر...")} fullOnMobile>{translate("نشر الإعلان")}</Button>
        </div>
      )}
    >
      <form id="team-lead-announcement-form" onSubmit={(e) => void submit(e)} className="grid gap-3.5 text-sm">
        <label className="grid gap-1.5 font-bold">
          <span>{translate("عنوان الإعلان")}</span>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} className={inputCls} />
        </label>
        <label className="grid gap-1.5 font-bold">
          <span>{translate("الأولوية")}</span>
          <select value={priority} onChange={(e) => setPriority(e.target.value as AnnouncementPriority)} className={inputCls}>
            <option value="low">{translate("عادي هادئ")}</option>
            <option value="normal">{translate("عادي")}</option>
            <option value="high">{translate("مهم")}</option>
            <option value="urgent">{translate("عاجل")}</option>
          </select>
        </label>
        <label className="grid gap-1.5 font-bold">
          <span>{translate("نص الإعلان")}</span>
          <textarea rows={4} value={content} onChange={(e) => setContent(e.target.value)} required maxLength={4000} className="min-h-28 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal text-[var(--text)]" />
        </label>
      </form>
    </Modal>
  );
}
