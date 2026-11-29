import { useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  BarChart3,
  Clock,
  Lock,
  MessageCircle,
  Plus,
  ShieldOff,
  Trash2,
  Unlock,
  Users,
  Vote,
  X,
} from 'lucide-react';
import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { QuickDateField } from '../../components/ui/QuickDateField';
import { StatusChip } from '../../components/ui/StatusChip';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { combineLocalDateTime, formatDateTime } from '../../lib/dateUtils';
import { useInternalTeams } from '../teams/api';
import { sendWhatsAppPollReminder } from '../whatsapp/api';
import {
  useAdminCreatePoll,
  useAdminDeletePoll,
  useAdminPolls,
  useAdminSetPollStatus,
  type AdminPollItem,
} from './api';

const POLLS_LIMIT = 100;
type PollFilter = 'all' | 'open' | 'closed';

interface FieldErrors {
  title?: string;
  options?: string;
  teams?: string;
  closesAt?: string;
}

function voteCountLabel(count: number): string {
  return translatePlural(count, {
    ar: {
      zero: 'لا توجد أصوات',
      one: 'صوت واحد',
      two: 'صوتان',
      few: '{count} أصوات',
      many: '{count} صوتاً',
      other: '{count} صوت',
    },
    en: { zero: 'No votes', one: '{count} vote', other: '{count} votes' },
  });
}

export default function PollsPage() {
  useLocale();
  const pollsQuery = useAdminPolls();
  const teamsQuery = useInternalTeams();
  const createMutation = useAdminCreatePoll();
  const statusMutation = useAdminSetPollStatus();
  const deleteMutation = useAdminDeletePoll();

  const [createOpen, setCreateOpen] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AdminPollItem | null>(null);
  const [closeTarget, setCloseTarget] = useState<AdminPollItem | null>(null);
  const [remindingPollId, setRemindingPollId] = useState<number | null>(null);
  const [expandedNonVoters, setExpandedNonVoters] = useState<number | null>(null);
  const [pollFilter, setPollFilter] = useState<PollFilter>('all');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pendingCloseCreate, setPendingCloseCreate] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);
  const firstOptionRef = useRef<HTMLInputElement>(null);

  // Form state
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [targetScope, setTargetScope] = useState<'all' | 'teams'>('all');
  const [targetTeamIds, setTargetTeamIds] = useState<number[]>([]);
  const [closesAt, setClosesAt] = useState('');

  const createDirty = Boolean(
    title.trim() || description.trim() || options.some((option) => option.trim()) || allowMultiple || isAnonymous
      || targetScope !== 'all' || targetTeamIds.length > 0 || closesAt,
  );

  const teams = teamsQuery.data?.teams ?? [];
  const polls = pollsQuery.data ?? [];
  const counts = useMemo(() => ({
    all: polls.length,
    open: polls.filter((poll) => poll.is_effective_open).length,
    closed: polls.filter((poll) => !poll.is_effective_open).length,
  }), [polls]);
  const visiblePolls = useMemo(() => polls.filter((poll) => {
    if (pollFilter === 'open') return poll.is_effective_open;
    if (pollFilter === 'closed') return !poll.is_effective_open;
    return true;
  }), [pollFilter, polls]);

  const resetForm = () => {
    setTitle('');
    setDescription('');
    setOptions(['', '']);
    setAllowMultiple(false);
    setIsAnonymous(false);
    setTargetScope('all');
    setTargetTeamIds([]);
    setClosesAt('');
    setFieldErrors({});
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    // تحقق داخلي (noValidate) حتى تظهر رسائل عربية مضمّنة بدل فقاعة المتصفح الإنجليزية.
    const nextErrors: FieldErrors = {};
    const cleanOptions = options.map((o) => o.trim()).filter(Boolean);
    if (!title.trim()) nextErrors.title = translate("اكتب سؤال التصويت.");
    if (cleanOptions.length < 2) {
      nextErrors.options = translate("أضف خيارَين على الأقل للتصويت.");
    } else if (new Set(cleanOptions.map((option) => option.toLocaleLowerCase())).size !== cleanOptions.length) {
      nextErrors.options = translate("في خيارات مكررة — شيل التكرار الأول.");
    }
    if (targetScope === 'teams' && targetTeamIds.length === 0) {
      nextErrors.teams = translate("اختر فريقاً واحداً على الأقل.");
    }
    const closesIso = closesAt
      ? combineLocalDateTime(closesAt.slice(0, 10), closesAt.slice(11, 16) || '18:00')
      : null;
    if (closesIso && new Date(closesIso).getTime() <= Date.now()) {
      nextErrors.closesAt = translate("وقت الإغلاق لازم يكون في المستقبل.");
    }
    if (Object.keys(nextErrors).length > 0) {
      setFieldErrors(nextErrors);
      if (nextErrors.title) titleRef.current?.focus();
      else if (nextErrors.options) firstOptionRef.current?.focus();
      return;
    }
    setFieldErrors({});
    try {
      await createMutation.mutateAsync({
        title: title.trim(),
        description: description.trim(),
        options: cleanOptions,
        allowMultiple,
        isAnonymous,
        targetScope,
        targetTeamIds,
        closesAt: closesIso,
      });
      toast.success(translate("تم نشر التصويت بنجاح وسيظهر للأعضاء فوراً."));
      resetForm();
      setCreateOpen(false);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر إنشاء التصويت."));
    }
  };

  const handleRemindNonVoters = async (poll: AdminPollItem) => {
    const eligibleIds = poll.non_voters
      .filter((nv) => !nv.on_approved_leave)
      .map((nv) => nv.id);

    if (eligibleIds.length === 0) {
      toast.info(translate("لا يوجد أعضاء غير مصوّتين متاحين للتذكير (الجميع صوّت أو في إجازة معتمدة)."));
      return;
    }

    setRemindingPollId(poll.id);
    try {
      const res = await sendWhatsAppPollReminder(poll.id, eligibleIds);
      toast.success(
        translate("تم إرسال تذكير التصويت عبر واتساب لـ {p0} عضو{p1}.", {
          p0: res.sent,
          p1: res.failed > 0 ? translate(" (فشل {p0})", { p0: res.failed }) : '',
        }),
      );
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إرسال التذكير عبر واتساب."));
    } finally {
      setRemindingPollId(null);
    }
  };

  const handleToggleStatus = async (poll: AdminPollItem) => {
    const next = poll.is_effective_open ? 'closed' : 'open';
    try {
      await statusMutation.mutateAsync({ pollId: poll.id, status: next });
      toast.success(next === 'closed' ? translate("تم إغلاق التصويت.") : translate("تم إعادة فتح التصويت."));
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر تحديث حالة التصويت."));
    } finally {
      setCloseTarget(null);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(translate("تم حذف التصويت."));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر حذف التصويت."));
    }
  };

  const statusMutationPollId = statusMutation.isPending ? statusMutation.variables?.pollId ?? null : null;

  return (
    <div className="grid min-w-0 gap-6 text-start" dir={localeDirection()}>
      <PageHeader
        icon={<Vote size={24} />}
        title={translate("الاستبيانات والتصويت السريع")}
        description={translate("اطرح تصويتاً فورياً للأعضاء، تابع النتائج اللحظية، واعرف من لم يصوّت لتذكيره بضغطة واحدة عبر واتساب.")}
        actions={
          <Button onClick={() => { resetForm(); setCreateOpen(true); }} icon={<Plus size={17} />} fullOnMobile className="min-h-11">
            {translate("إنشاء تصويت جديد")}
          </Button>
        }
      />

      {pollsQuery.isLoading ? (
        <div aria-label={translate("بنحمّل الاستبيانات...")}><CardSkeletons count={3} /></div>
      ) : pollsQuery.isError ? (
        <ErrorState
          message={translate("معرفناش نحمّل الاستبيانات. جرّب تاني بعد شوية.")}
          onRetry={() => { void pollsQuery.refetch(); }}
        />
      ) : polls.length === 0 ? (
        <EmptyState
          title={translate("لم يتم إنشاء أي استبيانات بعد")}
          description={translate("ابدأ بأول تصويت لاختيار موعد اجتماع أو تقييم فعالية للفريق.")}
          action={<Button onClick={() => setCreateOpen(true)} icon={<Plus size={16} />}>{translate("إنشاء تصويت")}</Button>}
        />
      ) : (
        <section className="grid gap-4" aria-label={translate("قائمة التصويتات")}>
          <div className="flex flex-wrap gap-2" role="group" aria-label={translate("فلترة التصويتات حسب الحالة")}>
            {(['all', 'open', 'closed'] as const).map((value) => (
              <button
                key={value}
                type="button"
                aria-pressed={pollFilter === value}
                onClick={() => setPollFilter(value)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                  pollFilter === value
                    ? 'border-[var(--primary)] bg-[var(--primary)] text-primary-foreground'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'
                }`}
              >
                {value === 'all' ? translate("الكل") : value === 'open' ? translate("مفتوح") : translate("مغلق")}
                <span className="rounded-full bg-[var(--surface)] px-1.5 font-mono tabular-nums text-[var(--text-2)]">{counts[value]}</span>
              </button>
            ))}
          </div>

          {polls.length >= POLLS_LIMIT && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs font-semibold text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-100">
              {translate("بيتم عرض أحدث {p0} تصويت بس — الأقدم مش ظاهر هنا.", { p0: POLLS_LIMIT })}
            </p>
          )}

          {visiblePolls.length === 0 ? (
            <EmptyState
              title={translate("مفيش تصويتات بالفلتر ده")}
              description={translate("غيّر الفلتر عشان تشوف باقي التصويتات.")}
              action={<Button variant="secondary" onClick={() => setPollFilter('all')}>{translate("اعرض الكل")}</Button>}
            />
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {visiblePolls.map((poll) => {
                const participationPct = poll.total_targeted > 0
                  ? Math.round((poll.total_voted / poll.total_targeted) * 100)
                  : 0;
                const showNonVoters = expandedNonVoters === poll.id;
                const nonVotersId = `poll-non-voters-${poll.id}`;
                // التصويت المنتهي تلقائياً (closes_at عدّى) حالته الفعلية "مغلق" حتى لو status='open'
                const autoEnded = !poll.is_effective_open && poll.status === 'open';
                const statusLabel = autoEnded
                  ? { label: translate("منتهي"), tone: 'danger' as const }
                  : poll.is_effective_open
                    ? { label: translate("مفتوح"), tone: 'success' as const }
                    : { label: translate("مغلق"), tone: 'muted' as const };
                const toggling = statusMutationPollId === poll.id;

                return (
                  <Card key={poll.id} className="grid grid-cols-[minmax(0,1fr)] gap-4">
                    <div className="grid min-w-0 gap-3 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-6">
                      <div className="grid min-w-0 gap-2">
                        <div className="flex min-w-0 flex-wrap items-center gap-2">
                          <h2 className="min-w-0 break-words text-base font-extrabold text-[var(--text)] [overflow-wrap:anywhere]">{poll.title}</h2>
                          <StatusChip tone={statusLabel.tone}>{statusLabel.label}</StatusChip>
                          {poll.allow_multiple && (
                            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]">
                              {translate("اختيار متعدد")}
                            </span>
                          )}
                          {poll.target_scope === 'all' ? (
                            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]">
                              {translate("الجميع")}
                            </span>
                          ) : (
                            poll.target_teams.map((t) => (
                              <span key={t.id} className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-[var(--primary-text)] dark:text-[var(--link)]">
                                {t.name}
                              </span>
                            ))
                          )}
                          {poll.is_anonymous && (
                            <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]">
                              {translate("سري")}
                            </span>
                          )}
                        </div>
                        {poll.description && <p className="min-w-0 break-words text-xs text-[var(--text-2)] [overflow-wrap:anywhere]">{poll.description}</p>}
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[var(--text-2)]">
                          {poll.closes_at && (
                            <span className="inline-flex items-center gap-1">
                              <Clock size={13} aria-hidden="true" />
                              {translate("يُغلق تلقائياً: {p0}", { p0: formatDateTime(poll.closes_at) })}
                            </span>
                          )}
                          {poll.created_by_name && (
                            <span>{translate("أنشأه {p0} · {p1}", { p0: poll.created_by_name, p1: formatDateTime(poll.created_at) })}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                            type="button"
                            onClick={() => { if (poll.is_effective_open) setCloseTarget(poll); else void handleToggleStatus(poll); }}
                            disabled={toggling}
                            aria-busy={toggling || undefined}
                            aria-label={poll.is_effective_open ? translate("إغلاق التصويت: {p0}", { p0: poll.title }) : translate("إعادة فتح التصويت: {p0}", { p0: poll.title })}
                            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text-2)] hover:border-[var(--primary)] disabled:cursor-not-allowed disabled:opacity-70"
                          >
                            {poll.is_effective_open ? <Lock size={14} aria-hidden="true" /> : <Unlock size={14} aria-hidden="true" />}
                            {toggling
                              ? (poll.is_effective_open ? translate("بنقفل...") : translate("بنفتح..."))
                              : (poll.is_effective_open ? translate("إغلاق") : translate("إعادة فتح"))}
                          </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(poll)}
                          aria-label={translate("حذف التصويت: {p0}", { p0: poll.title })}
                          className="grid size-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--danger)] hover:border-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>

                    {/* Live results bars */}
                    <div className="grid gap-2">
                      {poll.options.map((opt) => (
                        <div key={opt.id} className="relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/60 p-3" role="group" aria-label={opt.label}>
                          <div
                            className="pointer-events-none absolute inset-y-0 start-0 bg-[var(--primary)]/15"
                            style={{ width: `${Math.min(100, Math.max(0, Number(opt.pct) || 0))}%` }}
                            aria-hidden="true"
                          />
                          <div className="relative flex min-w-0 items-start justify-between gap-2 text-sm">
                            <span className="min-w-0 break-words font-bold text-[var(--text)] [overflow-wrap:anywhere]">{opt.label}</span>
                            <span className="shrink-0 whitespace-nowrap font-mono text-xs font-extrabold text-[var(--text)] tabular-nums">
                              {opt.pct}% · {voteCountLabel(opt.vote_count)}
                            </span>
                          </div>
                          {!poll.is_anonymous && opt.voters && opt.voters.length > 0 && (
                            <p className="relative mt-1 break-words text-xs font-semibold text-[var(--text-2)] [overflow-wrap:anywhere]">
                              {opt.voters.map((v) => v.full_name).join('، ')}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Participation & Non-voters actions */}
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3">
                      <div className="flex flex-wrap items-center gap-3 text-xs font-bold text-[var(--text-2)]">
                        <span className="inline-flex items-center gap-1 tabular-nums">
                          <BarChart3 size={14} className="text-[var(--primary-text)]" aria-hidden="true" />
                          {translate("المشاركة: {p0}/{p1} ({p2}%)", {
                            p0: poll.total_voted,
                            p1: poll.total_targeted,
                            p2: participationPct,
                          })}
                        </span>
                        <button
                          type="button"
                          onClick={() => setExpandedNonVoters(showNonVoters ? null : poll.id)}
                          aria-expanded={showNonVoters}
                          aria-controls={nonVotersId}
                          className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)] hover:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                        >
                          <Users size={14} aria-hidden="true" />
                          {translate("لم يصوّتوا ({p0})", { p0: poll.non_voters.length })}
                        </button>
                      </div>

                      {poll.is_effective_open && poll.non_voters.length > 0 && (
                        <Button
                          variant="secondary"
                          isLoading={remindingPollId === poll.id}
                          onClick={() => { void handleRemindNonVoters(poll); }}
                          icon={<MessageCircle size={15} />}
                          className="min-h-11"
                          aria-label={translate("تذكير من لم يصوّت عبر واتساب: {p0}", { p0: poll.title })}
                        >
                          {translate("تذكير من لم يصوّت عبر واتساب")}
                        </Button>
                      )}
                    </div>

                    {showNonVoters && (
                      <div id={nonVotersId} role="region" aria-label={translate("الأعضاء اللي لسه ما صوّتوش")} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)]/70 p-3">
                        {poll.non_voters.length === 0 ? (
                          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300">
                            {translate("ممتاز! جميع الأعضاء المستهدفين شاركوا في التصويت.")}
                          </p>
                        ) : (
                          <div className="flex flex-wrap gap-2">
                            {poll.non_voters.map((nv) => (
                              <span
                                key={nv.id}
                                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-xs font-bold text-[var(--text)]"
                              >
                                {nv.full_name}
                                {nv.on_approved_leave && (
                                  <span
                                    title={translate("في إجازة معتمدة — مستثنى تلقائياً من التذكير")}
                                    className="inline-flex items-center gap-0.5 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200"
                                  >
                                    <ShieldOff size={10} aria-hidden="true" />
                                    {translate("إجازة")}
                                  </span>
                                )}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </section>
      )}

      <Modal
        isOpen={createOpen}
        onClose={() => setCreateOpen(false)}
        title={translate("إنشاء تصويت / استبيان سريع")}
        maxWidth="xl"
        dirty={createDirty}
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => (createDirty ? setPendingCloseCreate(true) : setCreateOpen(false))} className="min-h-11">
              {translate("إلغاء")}
            </Button>
            <Button type="submit" form="create-poll-form" isLoading={createMutation.isPending} className="min-h-11">
              {translate("نشر التصويت")}
            </Button>
          </div>
        )}
      >
        <form id="create-poll-form" onSubmit={(e) => { void handleCreate(e); }} className="grid gap-4" dir={localeDirection()} noValidate>
          <div className="grid gap-1.5">
            <label htmlFor="poll-title" className="text-xs font-bold text-[var(--text-2)]">{translate("سؤال التصويت *")}</label>
            <input
              id="poll-title"
              ref={titleRef}
              type="text"
              maxLength={200}
              value={title}
              onChange={(e) => { setTitle(e.target.value); setFieldErrors((prev) => ({ ...prev, title: undefined })); }}
              placeholder={translate("مثال: ما أنسب موعد لاجتماع الفريق هذا الأسبوع؟")}
              aria-required="true"
              aria-invalid={Boolean(fieldErrors.title) || undefined}
              aria-describedby={fieldErrors.title ? 'poll-title-error' : undefined}
              className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
            />
            {fieldErrors.title && <p id="poll-title-error" role="alert" className="text-xs font-bold text-[var(--danger)]">{fieldErrors.title}</p>}
          </div>

          <div className="grid gap-1.5">
            <label htmlFor="poll-description" className="text-xs font-bold text-[var(--text-2)]">{translate("توضيح اختياري")}</label>
            <textarea
              id="poll-description"
              rows={2}
              maxLength={1000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
            />
          </div>

          <div className="grid gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold text-[var(--text-2)]">{translate("الخيارات (خياران إلى 12 خياراً) *")}</span>
              {options.length < 12 && (
                <button
                  type="button"
                  onClick={() => setOptions((prev) => [...prev, ''])}
                  className="inline-flex min-h-11 items-center gap-1 text-xs font-bold text-[var(--primary-text)] dark:text-[var(--link)]"
                >
                  <Plus size={14} aria-hidden="true" />
                  {translate("إضافة خيار")}
                </button>
              )}
            </div>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  id={`poll-option-${idx + 1}`}
                  ref={idx === 0 ? firstOptionRef : undefined}
                  type="text"
                  maxLength={200}
                  value={opt}
                  onChange={(e) => { setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v))); setFieldErrors((prev) => ({ ...prev, options: undefined })); }}
                  aria-label={translate("الخيار #{p0}", { p0: idx + 1 })}
                  aria-invalid={Boolean(fieldErrors.options) || undefined}
                  aria-describedby={fieldErrors.options ? 'poll-options-error' : undefined}
                  placeholder={translate("الخيار #{p0}", { p0: idx + 1 })}
                  className="min-h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    aria-label={translate("حذف الخيار #{p0}", { p0: idx + 1 })}
                    className="grid size-11 shrink-0 place-items-center rounded-xl border border-[var(--border)] text-[var(--danger)]"
                  >
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            {fieldErrors.options && <p id="poll-options-error" role="alert" className="text-xs font-bold text-[var(--danger)]">{fieldErrors.options}</p>}
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor="poll-target-scope" className="text-xs font-bold text-[var(--text-2)]">{translate("الجمهور المستهدف")}</label>
              <select
                id="poll-target-scope"
                value={targetScope}
                onChange={(e) => setTargetScope(e.target.value as 'all' | 'teams')}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
              >
                <option value="all">{translate("جميع الأعضاء النشطين")}</option>
                <option value="teams">{translate("فرق داخلية محددة")}</option>
              </select>
            </div>
            <div className="grid gap-1.5">
              <QuickDateField
                id="poll-closes-at"
                label={translate("موعد الإغلاق التلقائي (اختياري)")}
                mode="datetime"
                defaultTime="18:00"
                value={closesAt}
                onChange={(value) => { setClosesAt(value); setFieldErrors((prev) => ({ ...prev, closesAt: undefined })); }}
                error={fieldErrors.closesAt}
              />
            </div>
          </div>

          {targetScope === 'teams' && (
            <div className="grid gap-1.5">
              <div className="flex flex-wrap gap-2" role="group" aria-label={translate("الفرق المستهدفة")}>
                {teams.map((t) => {
                  const active = targetTeamIds.includes(t.id);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => { setTargetTeamIds((prev) => (active ? prev.filter((id) => id !== t.id) : [...prev, t.id])); setFieldErrors((prev) => ({ ...prev, teams: undefined })); }}
                      className={`min-h-11 rounded-xl border px-3 text-xs font-bold ${
                        active
                          ? 'border-[var(--primary)] bg-[var(--primary)] text-primary-foreground'
                          : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'
                      }`}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
              {fieldErrors.teams && <p role="alert" className="text-xs font-bold text-[var(--danger)]">{fieldErrors.teams}</p>}
            </div>
          )}

          <div className="flex flex-wrap gap-4">
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-bold text-[var(--text)]">
              <input type="checkbox" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              {translate("السماح باختيار أكثر من إجابة")}
            </label>
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-xs font-bold text-[var(--text)]">
              <input type="checkbox" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} className="size-4 accent-[var(--primary)]" />
              {translate("تصويت سري (إخفاء أسماء المصوّتين)")}
            </label>
          </div>

        </form>
      </Modal>

      <ConfirmDialog
        isOpen={pendingCloseCreate}
        onClose={() => setPendingCloseCreate(false)}
        onConfirm={() => { setPendingCloseCreate(false); setCreateOpen(false); resetForm(); }}
        title={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
        confirmLabel={translate("اقفل من غير حفظ")}
        cancelLabel={translate("كمّل التعديل")}
      />

      <ConfirmDialog
        isOpen={Boolean(closeTarget)}
        onClose={() => setCloseTarget(null)}
        onConfirm={() => { if (closeTarget) void handleToggleStatus(closeTarget); }}
        title={translate("إغلاق التصويت")}
        itemName={closeTarget?.title}
        description={translate("هيوقف استقبال أصوات جديدة من الأعضاء فوراً، والنتايج الحالية هتفضل ظاهرة. تقدر تعيد فتحه في أي وقت.")}
        confirmLabel={translate("إغلاق التصويت")}
        destructive={false}
        isPending={statusMutation.isPending}
        pendingLabel={translate("بنقفل...")}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => { void handleDelete(); }}
        title={translate("حذف التصويت")}
        itemName={deleteTarget?.title}
        description={translate("هل أنت متأكد من حذف هذا التصويت وجميع أصواته؟")}
        confirmLabel={translate("حذف")}
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
