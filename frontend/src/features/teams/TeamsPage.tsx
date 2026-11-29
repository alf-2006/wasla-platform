import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useState } from 'react';
import { Crown, Eye, Pencil, Plus, Search, Trash2, UserX, UsersRound } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { useMembers } from '../members/api';
import { useDeleteInternalTeam, useInternalTeams, useSaveInternalTeam } from './api';
import { buildTeamsWithMembers, teamsByMember } from './teamUtils';
import type { TeamDraft, TeamWithMembers } from './teamUtils';
import { TeamEditorModal } from './TeamEditorModal';
import { TeamDetailsModal } from './TeamDetailsModal';
import { PageHeader } from '../../components/ui/PageHeader';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { ErrorState } from '../../components/ui/ErrorState';
import { EmptyState } from '../../components/ui/EmptyState';
import { handleSupabaseError, logError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';

const MEMBERS_PREVIEW = 8;

export default function TeamsPage() {
  useLocale();
  const teamsQuery = useInternalTeams();
  const membersQuery = useMembers();
  const save = useSaveInternalTeam();
  const remove = useDeleteInternalTeam();
  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<TeamWithMembers | null>(null);
  const [serverError, setServerError] = useState('');
  const [toDelete, setToDelete] = useState<TeamWithMembers | null>(null);
  const [detailsTeam, setDetailsTeam] = useState<TeamWithMembers | null>(null);
  const [search, setSearch] = useState('');
  const [expanded, setExpanded] = useState<Set<number>>(new Set());
  const [searchParams, setSearchParams] = useSearchParams();

  const members = useMemo(() => membersQuery.data ?? [], [membersQuery.data]);
  const teams = useMemo(
    () => buildTeamsWithMembers(teamsQuery.data?.teams ?? [], teamsQuery.data?.memberships ?? [], members),
    [teamsQuery.data, members],
  );
  const index = useMemo(() => teamsByMember(teams), [teams]);
  const withoutTeam = members.filter((member) => !index.has(member.id)).length;
  const multiTeam = members.filter((member) => (index.get(member.id)?.length ?? 0) > 1).length;
  const visibleTeams = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return teams;
    return teams.filter((team) =>
      `${team.name} ${team.description} ${team.members.map((m) => m.full_name).join(' ')}`.toLowerCase().includes(term),
    );
  }, [search, teams]);

  const openNew = () => {
    setEditing(null);
    setServerError('');
    setEditorOpen(true);
  };
  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    openNew();
    setSearchParams((current) => {
      const next = new URLSearchParams(current);
      next.delete('new');
      return next;
    }, { replace: true });
  }, [searchParams, setSearchParams]);
  const openEdit = (team: TeamWithMembers) => {
    setEditing(team);
    setServerError('');
    setEditorOpen(true);
  };
  const handleSave = async (draft: TeamDraft) => {
    setServerError('');
    try {
      await save.mutateAsync({ id: editing?.id ?? null, draft });
      toast.success(editing ? translate("الفريق اتحدث.") : translate("الفريق اتعمل."));
      setEditorOpen(false);
    } catch (cause) {
      logError(cause, 'TeamsPage.save');
      setServerError(handleSupabaseError(cause).message);
    }
  };
  const confirmDelete = async () => {
    const target = toDelete;
    if (!target) return;
    try {
      await remove.mutateAsync(target.id);
      toast.success(translate("{p0} اتمسح. الأعضاء نفسهم ما اتمسحوش.", {p0: (target.name)}));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message || translate("معرفناش نمسح الفريق."));
    } finally {
      setToDelete(null);
    }
  };
  const toggleExpanded = (id: number) => setExpanded((current) => {
    const next = new Set(current);
    if (next.has(id)) next.delete(id); else next.add(id);
    return next;
  });

  const isLoading = teamsQuery.isLoading || membersQuery.isLoading;
  const isError = teamsQuery.isError || membersQuery.isError;

  return (
    <section className="flex min-w-0 w-full flex-col gap-5" id="page-teams" dir={localeDirection()}>
      <PageHeader
        icon={<UsersRound size={24} />}
        title={translate("الفرق الداخلية")}
        description={translate("قسّم الأعضاء لفرق زي تيم الهارد وتيم السوفت. سمّي الفرق براحتك، حدد مسؤول لكل فريق لو حابب، والعضو الواحد ممكن يكون في أكتر من فريق.")}
        actions={<Button onClick={openNew} icon={<Plus size={18} aria-hidden="true" />} fullOnMobile>{translate("فريق جديد")}</Button>}
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label={translate("عدد الفرق")} value={isLoading ? '—' : teams.length} />
        <Stat label={translate("فرق ليها مسؤول")} value={isLoading ? '—' : teams.filter((team) => team.lead).length} />
        <Stat label={translate("أعضاء في أكتر من فريق")} value={isLoading ? '—' : multiTeam} />
        <Stat label={translate("أعضاء من غير فريق")} value={isLoading ? '—' : withoutTeam} tone={withoutTeam > 0 ? 'warn' : undefined} />
      </div>

      {teams.length > 0 && (
        <label className="relative block">
          <span className="sr-only">{translate("ابحث في الفرق")}</span>
          <Search size={18} aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={translate("ابحث باسم الفريق أو اسم عضو...")}
            className="min-h-[var(--touch)] w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface)] pe-3 ps-10 text-base font-semibold text-[var(--text)] outline-none transition-colors placeholder:font-normal placeholder:text-[var(--text-muted)] hover:border-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30 sm:text-sm"
          />
        </label>
      )}

      {isLoading ? (
        <CardSkeletons count={3} />
      ) : isError ? (
        <ErrorState
          message={translate("معرفناش نحمّل الفرق الداخلية.")}
          onRetry={() => { void teamsQuery.refetch(); void membersQuery.refetch(); }}
        />
      ) : teams.length === 0 ? (
        <EmptyState
          title={translate("لسه مفيش فرق داخلية")}
          description={translate("ابدأ بفريق زي تيم الهارد أو تيم السوفت، وضيف الأعضاء ليه. تقدر تحط نفس العضو في أكتر من فريق.")}
          action={<Button onClick={openNew} icon={<Plus size={16} aria-hidden="true" />} className="mt-2">{translate("اعمل أول فريق")}</Button>}
        />
      ) : visibleTeams.length === 0 ? (
        <EmptyState title={translate("مفيش فرق مطابقة")} description={translate("جرّب كلمة بحث تانية.")} />
      ) : (
        <ul className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3" aria-label={translate("قائمة الفرق الداخلية")}>
          {visibleTeams.map((team) => {
            const isExpanded = expanded.has(team.id);
            const shown = isExpanded ? team.members : team.members.slice(0, MEMBERS_PREVIEW);
            return (
              <li key={team.id} className="card-glow lift flex min-w-0 flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5">
                <div className="flex min-w-0 items-start gap-3">
                  <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-[var(--primary-soft)] text-primary dark:text-link" aria-hidden="true">
                    <UsersRound size={22} />
                  </span>
                  <div className="min-w-0 flex-1">
                    <h2 className="break-words text-base font-extrabold leading-7 text-[var(--text)]">
                      <button
                        type="button"
                        onClick={() => setDetailsTeam(team)}
                        className="min-h-11 max-w-full break-words rounded text-start hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
                      >{team.name}</button>
                    </h2>
                    <p className="text-xs font-bold text-[var(--text-muted)]">
                      {translatePlural(team.members.length, {
                        ar: { zero: 'مفيش أعضاء لسه', one: 'عضو واحد', two: 'عضوان', few: '{count} أعضاء', many: '{count} عضواً', other: '{count} عضو' },
                        en: { zero: 'No members yet', one: '{count} member', other: '{count} members' },
                      })}</p>
                    {team.description && <p className="mt-1 break-words text-sm leading-6 text-[var(--text-2)]">{team.description}</p>}
                  </div>
                </div>

                <div className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${team.lead ? 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200' : 'border-dashed border-[var(--border)] text-[var(--text-muted)]'}`}>
                  {team.lead ? <Crown size={16} aria-hidden="true" className="shrink-0" /> : <UserX size={16} aria-hidden="true" className="shrink-0" />}
                  <span className="min-w-0 truncate font-bold">{team.lead ? translate("المسؤول: {p0}", {p0: (team.lead.full_name)}) : translate("من غير مسؤول")}</span>
                </div>

                {team.members.length ? (
                  <ul id={`team-members-${team.id}`} className="flex flex-wrap gap-1.5" aria-label={translate("أعضاء {p0}", {p0: (team.name)})}>
                    {shown.map((member) => (
                      <li key={member.id} className="inline-flex max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-xs font-bold text-[var(--text-2)]" title={member.email}>
                        {member.id === team.lead_member_id && <Crown size={12} className="shrink-0 text-amber-500" aria-label={translate("المسؤول")} />}
                        <span className="truncate">{member.full_name}</span>
                      </li>
                    ))}
                    {team.members.length > MEMBERS_PREVIEW && (
                      <li>
                        <button
                          type="button"
                          onClick={() => toggleExpanded(team.id)}
                          aria-expanded={isExpanded}
                          aria-controls={`team-members-${team.id}`}
                          className="inline-flex min-h-11 items-center rounded-full border border-[var(--border)] px-3 text-xs font-bold text-primary hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] dark:text-link"
                        >
                          {isExpanded ? translate("عرض أقل") : translate("+{p0} كمان", {p0: (team.members.length - MEMBERS_PREVIEW)})}
                        </button>
                      </li>
                    )}
                  </ul>
                ) : (
                  <p className="text-sm text-[var(--text-muted)]">{translate("الفريق لسه فاضي. دوس تعديل وضيف أعضاء.")}</p>
                )}

                <div className="mt-auto grid grid-cols-[1fr_auto] gap-2 border-t border-[var(--border)] pt-3">
                  <div className="flex flex-wrap gap-2">
                    <Button variant="secondary" onClick={() => openEdit(team)} icon={<Pencil size={16} aria-hidden="true" />}>{translate("تعديل الفريق")}</Button>
                    <Button variant="ghost" onClick={() => setDetailsTeam(team)} icon={<Eye size={16} aria-hidden="true" />}>{translate("التفاصيل")}</Button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setToDelete(team)}
                    className="grid size-[var(--touch)] place-items-center rounded-[var(--radius-sm)] border border-transparent text-[var(--text-muted)] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--danger)] dark:hover:border-red-900/40 dark:hover:bg-red-950/30"
                    aria-label={`${translate("مسح الفريق")}: ${team.name}`}
                    title={translate("مسح الفريق")}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <TeamEditorModal
        isOpen={editorOpen}
        team={editing}
        teams={teams}
        members={members}
        isSaving={save.isPending}
        serverError={serverError}
        onClose={() => setEditorOpen(false)}
        onSave={(draft) => { void handleSave(draft); }}
      />
      <TeamDetailsModal
        team={detailsTeam}
        onClose={() => setDetailsTeam(null)}
        onEdit={openEdit}
        onDelete={(target) => { setDetailsTeam(null); setToDelete(target); }}
      />
      <ConfirmDialog
        isOpen={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={() => { void confirmDelete(); }}
        title={translate("مسح الفريق")}
        itemName={toDelete?.name}
        description={translate("هيتمسح الفريق بس، والأعضاء هيفضلوا موجودين في النظام وفي باقي فرقهم.")}
        confirmLabel={translate("امسح الفريق")}
        isPending={remove.isPending}
        pendingLabel={translate("بنمسح...")}
      />
    </section>
  );
}

function Stat({ label, value, tone }: { label: string; value: number | string; tone?: 'warn' }) {
  useLocale();
  return (
    <div className="card-glow rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)]">
      <span className="text-xs font-bold text-[var(--text-muted)] sm:text-sm">{translate(label)}</span>
      <p className={`mt-2 font-mono text-2xl font-bold tabular-nums sm:text-3xl ${tone === 'warn' ? 'text-amber-600 dark:text-amber-400' : 'text-[var(--text)]'}`}>{value}</p>
    </div>
  );
}
