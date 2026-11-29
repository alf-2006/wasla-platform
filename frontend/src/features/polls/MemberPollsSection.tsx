import { useState } from 'react';
import { BarChart3, CheckCircle2, Clock, Lock, Vote } from 'lucide-react';
import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { StatusChip } from '../../components/ui/StatusChip';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { useCastPollVote, useMemberPolls, type MemberPollItem } from './api';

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

function PollCard({
  poll,
  onVote,
  isBusy,
}: {
  poll: MemberPollItem;
  onVote: (pollId: number, optionIds: number[]) => Promise<void>;
  isBusy: boolean;
}) {
  useLocale();
  const [selected, setSelected] = useState<number[]>(poll.my_option_ids ?? []);
  const [editing, setEditing] = useState(!poll.has_voted);

  const toggleOption = (optId: number) => {
    if (!poll.is_effective_open) return;
    if (poll.allow_multiple) {
      setSelected((prev) => (prev.includes(optId) ? prev.filter((id) => id !== optId) : [...prev, optId]));
    } else {
      setSelected([optId]);
    }
  };

  const handleSubmit = async () => {
    if (selected.length === 0) {
      toast.error(translate("اختر إجابة واحدة على الأقل."));
      return;
    }
    await onVote(poll.id, selected);
    setEditing(false);
  };

  const showResults = !editing || !poll.is_effective_open;

  return (
    <Card className="grid gap-3.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-extrabold text-[var(--text)]">{poll.title}</h3>
            {poll.is_effective_open ? (
              <StatusChip tone="success">
                {translate("مفتوح للتصويت")}
              </StatusChip>
            ) : (
              <StatusChip tone="muted">
                <Lock size={11} aria-hidden="true" />
                {translate("مغلق")}
              </StatusChip>
            )}
            {poll.allow_multiple && (
              <span className="rounded-full border border-[var(--border)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-muted)]">
                {translate("اختيار متعدد")}
              </span>
            )}
          </div>
          {poll.description && <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">{poll.description}</p>}
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-bold text-[var(--text-muted)] tabular-nums">
          <BarChart3 size={14} aria-hidden="true" />
          {voteCountLabel(poll.total_voted)}
        </span>
      </div>

      {poll.closes_at && (
        <p className="inline-flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
          <Clock size={13} aria-hidden="true" />
          {translate("ينتهي في: {p0}", { p0: new Date(poll.closes_at).toLocaleString('ar-EG-u-nu-latn') })}
        </p>
      )}

      <div className="grid gap-2">
        {poll.options.map((opt) => {
          const isPicked = selected.includes(opt.id);
          const isMySaved = poll.my_option_ids.includes(opt.id);

          if (showResults) {
            return (
              <div
                key={opt.id}
                className={`relative overflow-hidden rounded-xl border p-3 ${
                  isMySaved
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)]/50'
                    : 'border-[var(--border)] bg-[var(--surface-2)]/60'
                }`}
                role="group"
                aria-label={opt.label}
              >
                <div
                  className="pointer-events-none absolute inset-y-0 start-0 bg-[var(--primary)]/15 transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, Number(opt.pct) || 0))}%` }}
                  role="progressbar"
                  aria-label={opt.label}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.min(100, Math.max(0, Number(opt.pct) || 0))}
                />
                <div className="relative flex items-center justify-between gap-2 text-sm">
                  <span className="flex items-center gap-2 font-bold text-[var(--text)]">
                    {isMySaved && <CheckCircle2 size={15} className="text-[var(--primary-text)]" aria-hidden="true" />}
                    {opt.label}
                  </span>
                  <span className="font-mono text-xs font-extrabold text-[var(--text)] tabular-nums">
                    {opt.pct}% · {voteCountLabel(opt.vote_count)}
                  </span>
                </div>
              </div>
            );
          }

          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => toggleOption(opt.id)}
              aria-pressed={isPicked}
              className={`flex min-h-11 items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-start text-sm font-bold transition-all ${
                isPicked
                  ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]'
                  : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)] hover:border-[var(--primary)]/50'
              }`}
            >
              <span>{opt.label}</span>
              <span className={`grid size-5 shrink-0 place-items-center rounded-full border ${isPicked ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)]'}`}>
                {isPicked && <CheckCircle2 size={13} aria-hidden="true" />}
              </span>
            </button>
          );
        })}
      </div>

      {poll.is_effective_open && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
          {poll.is_anonymous ? (
            <span className="text-[11px] text-[var(--text-muted)]">{translate("تصويت سري — لا تظهر أسماء المصوّتين")}</span>
          ) : (
            <span className="text-[11px] text-[var(--text-muted)]">{translate("نتائج فورية")}</span>
          )}
          {editing ? (
            <div className="flex gap-2">
              {poll.has_voted && (
                <Button variant="secondary" onClick={() => { setSelected(poll.my_option_ids); setEditing(false); }} className="min-h-11">
                  {translate("عرض النتائج")}
                </Button>
              )}
              <Button onClick={() => { void handleSubmit(); }} isLoading={isBusy} icon={<Vote size={15} />} className="min-h-11">
                {poll.has_voted ? translate("تحديث صوتي") : translate("تأكيد التصويت")}
              </Button>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => { setSelected(poll.my_option_ids); setEditing(true); }} className="min-h-11">
              {translate("تغيير اختياري")}
            </Button>
          )}
        </div>
      )}
    </Card>
  );
}

export function MemberPollsSection({ memberId }: { memberId: number }) {
  useLocale();
  const query = useMemberPolls(memberId);
  const voteMutation = useCastPollVote(memberId);

  const items = query.data ?? [];

  const handleVote = async (pollId: number, optionIds: number[]) => {
    try {
      await voteMutation.mutateAsync({ pollId, optionIds });
      toast.success(translate("تم تسجيل صوتك بنجاح!"));
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر تسجيل صوتك."));
    }
  };

  if (query.isLoading) return <CardSkeletons count={2} />;
  if (query.isError) {
    return (
      <ErrorState
        message={translate("تعذر تحميل الاستبيانات والتصويتات.")}
        onRetry={() => { void query.refetch(); }}
      />
    );
  }

  return (
    <section className="grid gap-4" dir={localeDirection()}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-10 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]">
          <Vote size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-extrabold text-[var(--text)]">{translate("الاستبيانات والتصويت السريع")}</h2>
          <p className="text-xs text-[var(--text-muted)]">{translate("شارك برأيك وتابع النتائج الفورية للفريق")}</p>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title={translate("لا توجد تصويتات متاحة حالياً")}
          description={translate("عندما تطرح الإدارة أو مسؤول فريقك تصويتاً جديداً سيظهر هنا فوراً.")}
          action={<Button variant="secondary" onClick={() => { void query.refetch(); }} className="min-h-11">{translate("تحديث القائمة")}</Button>}
        />
      ) : (
        <div className="grid gap-4">
          {items.map((poll) => (
            <PollCard
              key={poll.id}
              poll={poll}
              onVote={handleVote}
              isBusy={voteMutation.isPending}
            />
          ))}
        </div>
      )}
    </section>
  );
}
