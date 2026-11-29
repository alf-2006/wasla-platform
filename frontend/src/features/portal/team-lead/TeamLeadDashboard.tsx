import { useMemo, useState } from 'react';
import { Award, BellRing, BookOpen, CalendarOff, CheckSquare, Crown, Megaphone, Plus, Trash2, Users, Vote } from 'lucide-react';
import { translate, translatePlural, localeDirection, useLocale } from '../../../i18n';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { EmptyState } from '../../../components/ui/EmptyState';
import { ScrollTabs, tabPanelProps } from '../../../components/ui/ScrollTabs';
import { toast } from '../../../store/toast';
import { formatDeadline, isOverdue } from '../../../lib/dateUtils';
import { formatSigned } from '../../../lib/arabic';
import { STATUS_META } from '../../tasks/taskMeta';
import type { TaskTrackingEntry } from '../../../types/db';
import {
  useTeamLeadDeleteTask,
  useTeamLeadNudgeMembers,
  useTeamLeadOverview,
  type TeamLeadMember,
  type TeamLeadTask,
} from './api';
import {
  TeamLeadAnnouncementModal,
  TeamLeadEvaluationModal,
  TeamLeadReviewModal,
  TeamLeadTaskModal,
} from './TeamLeadModals';
import {
  TeamLeadLeavesTab,
  TeamLeadPollsTab,
  TeamLeadResourcesTab,
} from './TeamLeadV4Tabs';

type SubTab = 'tasks' | 'members' | 'announcements' | 'leaves' | 'polls' | 'resources';

export function TeamLeadDashboard({ leadMemberId }: { leadMemberId: number }) {
  useLocale();
  const overviewQuery = useTeamLeadOverview(leadMemberId, true);
  const deleteTask = useTeamLeadDeleteTask(leadMemberId);
  const nudge = useTeamLeadNudgeMembers(leadMemberId);

  const teams = overviewQuery.data ?? [];
  const [selectedTeamId, setSelectedTeamId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<SubTab>('tasks');
  const [openNewTask, setOpenNewTask] = useState(false);
  const [openNewAnn, setOpenNewAnn] = useState(false);
  const [reviewItem, setReviewItem] = useState<{ task: TeamLeadTask; member: TeamLeadMember; entry: TaskTrackingEntry | undefined } | null>(null);
  const [evalMember, setEvalMember] = useState<TeamLeadMember | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamLeadTask | null>(null);

  const activeTeam = useMemo(
    () => teams.find((t) => t.id === selectedTeamId) ?? teams[0] ?? null,
    [teams, selectedTeamId],
  );

  const stats = useMemo(() => {
    if (!activeTeam) return { members: 0, tasks: 0, review: 0, overdue: 0 };
    let review = 0;
    let overdue = 0;
    for (const task of activeTeam.tasks) {
      const taskLate = task.has_deadline && isOverdue(task.deadline_date);
      for (const m of activeTeam.members) {
        const st = task.tracking?.[String(m.id)]?.status ?? 'pending';
        if (st === 'under_review') review++;
        if (taskLate && st !== 'approved' && st !== 'under_review') overdue++;
      }
    }
    return { members: activeTeam.members.length, tasks: activeTeam.tasks.length, review, overdue };
  }, [activeTeam]);

  const sendTaskNudge = async (task: TeamLeadTask) => {
    if (!activeTeam) return;
    const pendingIds = activeTeam.members
      .filter((m) => {
        if (m.id === leadMemberId) return false;
        const st = task.tracking?.[String(m.id)]?.status ?? 'pending';
        return st !== 'approved' && st !== 'under_review';
      })
      .map((m) => m.id);
    if (pendingIds.length === 0) {
      toast.info(translate("كل أعضاء الفريق سلّموا المهمة دي بالفعل."));
      return;
    }
    try {
      const res = await nudge.mutateAsync({
        teamId: activeTeam.id,
        taskId: task.id,
        targetMemberIds: pendingIds,
        message: translate("تذكير من مسؤول فريق {p0} بمتابعة تسليم مهمة «{p1}».", { p0: activeTeam.name, p1: task.title }),
      });
      if (res.sent > 0) {
        toast.success(translatePlural(res.sent, {
          ar: {
            one: 'تم إرسال تذكير لعضو واحد من الفريق.',
            two: 'تم إرسال تذكير لعضوين من الفريق.',
            few: 'تم إرسال تذكير لـ {count} أعضاء من الفريق.',
            many: 'تم إرسال تذكير لـ {count} عضو من الفريق.',
            other: 'تم إرسال تذكير لـ {count} عضو من الفريق.',
          },
          en: {
            one: 'A reminder was sent to one team member.',
            other: 'Reminders were sent to {count} team members.',
          },
        }));
      } else {
        toast.info(translate("تم تذكير الأعضاء المتأخرين مؤخراً (الحد الأقصى تذكير كل 6 ساعات)."));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إرسال التذكير."));
    }
  };

  if (overviewQuery.isLoading) {
    return <Card><p className="text-sm text-[var(--text-muted)]">{translate("بنحمّل لوحة قيادة الفريق...")}</p></Card>;
  }

  if (overviewQuery.isError) {
    return (
      <Card>
        <p role="alert" className="text-sm text-[var(--danger)]">
          {overviewQuery.error instanceof Error ? overviewQuery.error.message : translate("تعذر تحميل لوحة قيادة الفريق.")}
        </p>
      </Card>
    );
  }

  if (!activeTeam) {
    return (
      <Card>
        <p className="text-sm text-[var(--text-muted)]">{translate("أنت حالياً غير معيّن كمسؤول لأي فريق.")}</p>
      </Card>
    );
  }

  const subTabs = [
    { id: 'tasks', label: "المهام والمراجعة", icon: CheckSquare },
    { id: 'members', label: "الأعضاء والتقييمات", icon: Users },
    { id: 'announcements', label: "إعلانات الفريق", icon: Megaphone },
    { id: 'leaves', label: "الإجازات", icon: CalendarOff },
    { id: 'polls', label: "التصويتات", icon: Vote },
    { id: 'resources', label: "الموارد", icon: BookOpen },
  ];

  return (
    <section className="grid min-w-0 gap-4" dir={localeDirection()}>
      <Card className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              <Crown size={20} aria-hidden="true" />
            </span>
            <div>
              <h2 className="text-base font-bold text-[var(--text)]">{translate("لوحة قيادة فريق:")} {activeTeam.name}</h2>
              <p className="text-xs text-[var(--text-muted)]">
                {translate("صلاحيات إدارة كاملة لأعضاء ومهام وتقييمات وإعلانات فريقك فقط.")}
              </p>
            </div>
          </div>

          {teams.length > 1 && (
            <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]">
              <span>{translate("اختيار الفريق الحالي")}</span>
              <select
                value={activeTeam.id}
                onChange={(e) => setSelectedTeamId(Number(e.target.value))}
                aria-label={translate("اختيار الفريق الحالي")}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)]"
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>{t.name}</option>
                ))}
              </select>
            </label>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-2)]">{translate("أعضاء الفريق")}</p>
            <p className="mt-1 font-mono text-xl font-black tabular-nums">{stats.members}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-2)]">{translate("مهام الفريق")}</p>
            <p className="mt-1 font-mono text-xl font-black tabular-nums">{stats.tasks}</p>
          </div>
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950/30">
            <p className="text-xs font-bold text-amber-800 dark:text-amber-200">{translate("بانتظار مراجعتك")}</p>
            <p className="mt-1 font-mono text-xl font-black tabular-nums text-amber-900 dark:text-amber-100">{stats.review}</p>
          </div>
          <div className="rounded-xl border border-red-200 bg-red-50 p-3 dark:border-red-900 dark:bg-red-950/30">
            <p className="text-xs font-bold text-red-800 dark:text-red-200">{translate("تسليمات متأخرة")}</p>
            <p className="mt-1 font-mono text-xl font-black tabular-nums text-red-900 dark:text-red-100">{stats.overdue}</p>
          </div>
        </div>

        <div className="grid gap-3">
          <div className="[&_.wasla-scroll-hint]:min-h-[44px] [&_.wasla-scroll-hint]:min-w-[44px]">
            <ScrollTabs tabs={subTabs} value={subTab} onChange={(id) => setSubTab(id as SubTab)} ariaLabel="تبويبات إدارة الفريق" idPrefix="team-lead-tabs" />
          </div>

          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" icon={<Plus size={15} />} onClick={() => setOpenNewTask(true)}>
              {translate("مهمة للفريق")}
            </Button>
            <Button type="button" size="sm" variant="secondary" icon={<Megaphone size={15} />} onClick={() => setOpenNewAnn(true)}>
              {translate("إعلان للفريق")}
            </Button>
          </div>
        </div>
      </Card>

      <div {...tabPanelProps('team-lead-tabs', subTab)}>
      {subTab === 'tasks' && (
        <div className="grid gap-3">
          {activeTeam.tasks.length === 0 ? (
            <EmptyState
              title={translate("مفيش مهام للفريق لسه — ابدأ بإنشاء أول مهمة.")}
              action={<Button type="button" icon={<Plus size={15} />} onClick={() => setOpenNewTask(true)}>{translate("مهمة للفريق")}</Button>}
            />
          ) : activeTeam.tasks.map((task) => (
            <Card key={task.id} className="grid gap-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h3 className="break-words text-sm font-bold text-[var(--text)]">{task.title}</h3>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {task.has_deadline && task.deadline_date ? formatDeadline(task.deadline_date, { weekday: true }) : translate("بدون موعد")}
                    {task.bonus_points > 0 ? ` · +${task.bonus_points} ${translate("بونص")}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    isLoading={nudge.isPending}
                    icon={<BellRing size={14} aria-hidden="true" />}
                    onClick={() => void sendTaskNudge(task)}
                  >
                    {translate("تذكير المتأخرين")}
                  </Button>
                  {task.team_exclusive && (
                    <Button
                      type="button"
                      size="sm"
                      variant="danger"
                      icon={<Trash2 size={14} aria-hidden="true" />}
                      onClick={() => setDeleteTarget(task)}
                    >
                      {translate("حذف")}
                    </Button>
                  )}
                </div>
              </div>

              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {activeTeam.members.map((m) => {
                  const entry = task.tracking?.[String(m.id)];
                  const st = entry?.status ?? 'pending';
                  const meta = STATUS_META[st];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setReviewItem({ task, member: m, entry })}
                      className="flex min-h-11 items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-start text-xs transition hover:border-[var(--primary)]"
                    >
                      <span className="min-w-0 truncate font-bold text-[var(--text)]">{m.full_name}</span>
                      <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[11px] font-bold ${meta?.tone ?? ''}`}>
                        {meta?.label ?? st}
                      </span>
                    </button>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {subTab === 'members' && (
        <div className="grid gap-3">
          <Card className="grid gap-2.5">
            <h3 className="text-sm font-bold text-[var(--text)]">{translate("أعضاء الفريق")}</h3>
            {activeTeam.members.length === 0 ? (
              <EmptyState title={translate("مفيش أعضاء في الفريق لسه — ضيف أعضاء من صفحة الأعضاء الأول.")} />
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {activeTeam.members.map((m) => (
                <div key={m.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
                  <div className="min-w-0">
                    <p className="flex items-center gap-1.5 text-sm font-bold text-[var(--text)]">
                      <span>{m.full_name}</span>
                      {m.is_lead && <Crown size={14} className="text-amber-600" aria-hidden="true" />}
                    </p>
                    <p className="text-xs text-[var(--text-muted)]">
                      {translate("الإنجاز:")} {m.completion_rank}% · {translate("البونص:")} {formatSigned(m.bonus_total)}
                    </p>
                  </div>
                  {m.id !== leadMemberId && (
                    <Button type="button" size="sm" variant="secondary" icon={<Award size={14} />} onClick={() => setEvalMember(m)}>
                      {translate("قيّم العضو")}
                    </Button>
                  )}
                </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="grid gap-2.5">
            <h3 className="text-sm font-bold text-[var(--text)]">{translate("آخر تقييمات الفريق")}</h3>
            {activeTeam.evaluations.length === 0 ? (
              <EmptyState title={translate("مفيش تقييمات مسجلة لحد دلوقتي")} />
            ) : (
              <div className="grid gap-2">
                {activeTeam.evaluations.map((ev) => {
                  const memberName = activeTeam.members.find((m) => m.id === ev.member_id)?.full_name ?? `#${ev.member_id}`;
                  return (
                    <div key={ev.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-[var(--text)]">{memberName} — {ev.title}</span>
                        <span className="font-mono font-black text-primary dark:text-link">{formatSigned(ev.points)}</span>
                      </div>
                      {ev.feedback && <p className="mt-1 text-[var(--text-2)]">{ev.feedback}</p>}
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}

      {subTab === 'announcements' && (
        <Card className="grid gap-3">
          <h3 className="text-sm font-bold text-[var(--text)]">{translate("إعلانات فريق")} {activeTeam.name}</h3>
          {activeTeam.announcements.length === 0 ? (
            <EmptyState title={translate("مفيش إعلانات خاصة بالفريق لسه.")} action={<Button type="button" variant="secondary" icon={<Megaphone size={15} />} onClick={() => setOpenNewAnn(true)}>{translate("إعلان للفريق")}</Button>} />
          ) : (
            <div className="grid gap-2.5">
              {activeTeam.announcements.map((a) => (
                <div key={a.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm">
                  <p className="font-bold text-[var(--text)]">{a.title}</p>
                  <p className="mt-1 whitespace-pre-line text-xs leading-6 text-[var(--text-2)]">{a.content}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      {subTab === 'leaves' && <TeamLeadLeavesTab leadMemberId={leadMemberId} teamId={activeTeam.id} />}
      {subTab === 'polls' && <TeamLeadPollsTab leadMemberId={leadMemberId} teamId={activeTeam.id} />}
      {subTab === 'resources' && <TeamLeadResourcesTab leadMemberId={leadMemberId} teamId={activeTeam.id} />}
      </div>

      <TeamLeadTaskModal
        isOpen={openNewTask}
        onClose={() => setOpenNewTask(false)}
        leadMemberId={leadMemberId}
        teamId={activeTeam.id}
        teamName={activeTeam.name}
        members={activeTeam.members}
      />

      <TeamLeadReviewModal
        item={reviewItem}
        leadMemberId={leadMemberId}
        teamId={activeTeam.id}
        onClose={() => setReviewItem(null)}
      />

      <TeamLeadEvaluationModal
        member={evalMember}
        leadMemberId={leadMemberId}
        teamId={activeTeam.id}
        onClose={() => setEvalMember(null)}
      />

      <TeamLeadAnnouncementModal
        isOpen={openNewAnn}
        onClose={() => setOpenNewAnn(false)}
        leadMemberId={leadMemberId}
        teamId={activeTeam.id}
        teamName={activeTeam.name}
      />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={translate("حذف مهمة الفريق")}
        itemName={deleteTarget?.title}
        description={translate("سيتم حذف المهمة وكل تسليماتها من هذا الفريق نهائياً.")}
        confirmLabel={translate("حذف")}
        isPending={deleteTask.isPending}
        onConfirm={async () => {
          if (!deleteTarget) return;
          try {
            await deleteTask.mutateAsync({ teamId: activeTeam.id, taskId: deleteTarget.id });
            toast.success(translate("تم حذف المهمة."));
            setDeleteTarget(null);
          } catch (err) {
            toast.error(err instanceof Error ? err.message : translate("تعذر حذف المهمة."));
          }
        }}
      />
    </section>
  );
}
