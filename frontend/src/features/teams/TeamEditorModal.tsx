import { translate, useLocale } from '../../i18n';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Crown, Search, UsersRound } from 'lucide-react';
import type { Member } from '../../types/db';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { TEAM_DESCRIPTION_MAX, TEAM_NAME_MAX, TEAM_NAME_SUGGESTIONS, normalizeTeamName } from './teamUtils';
import type { TeamDraft, TeamWithMembers } from './teamUtils';

const inputClass =
  'min-h-[var(--touch)] w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-2)] px-3 text-base font-semibold text-[var(--text)] outline-none transition-colors placeholder:font-normal placeholder:text-[var(--text-muted)] hover:border-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:bg-[var(--surface)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30 aria-[invalid=true]:border-[var(--danger)] aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-[var(--danger)]/30 sm:text-sm';

export function TeamEditorModal({
  isOpen,
  team,
  teams,
  members,
  isSaving,
  serverError,
  onClose,
  onSave,
}: {
  isOpen: boolean;
  team: TeamWithMembers | null;
  teams: TeamWithMembers[];
  members: Pick<Member, 'id' | 'full_name' | 'email'>[];
  isSaving: boolean;
  serverError: string;
  onClose: () => void;
  onSave: (draft: TeamDraft) => void;
}) {
  useLocale();
  const [draft, setDraft] = useState<TeamDraft>({ name: '', description: '', leadMemberId: null, memberIds: [] });
  const [search, setSearch] = useState('');
  const [nameError, setNameError] = useState('');
  const [descriptionError, setDescriptionError] = useState('');
  const nameRef = useRef<HTMLInputElement>(null);
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setDraft(team
      ? { name: team.name, description: team.description, leadMemberId: team.lead_member_id, memberIds: [...team.memberIds] }
      : { name: '', description: '', leadMemberId: null, memberIds: [] });
    setSearch('');
    setNameError('');
    setDescriptionError('');
  }, [isOpen, team]);

  const selected = useMemo(() => new Set(draft.memberIds), [draft.memberIds]);
  const sortedMembers = useMemo(
    () => [...members].sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar')),
    [members],
  );
  const visibleMembers = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return sortedMembers;
    return sortedMembers.filter((member) => `${member.full_name} ${member.email}`.toLowerCase().includes(term));
  }, [search, sortedMembers]);
  /**
   * خيارات المسؤول = أعضاء الفريق المختارين + المسؤول الحالي (حتى لو لسه مش مختار في القائمة)
   * حتى لا يرجع الحقل بصريًا لـ«بدون مسؤول» بينما القيمة محفوظة في الحالة.
   */
  const leadOptions = useMemo(
    () => sortedMembers.filter((member) => selected.has(member.id) || member.id === draft.leadMemberId),
    [draft.leadMemberId, selected, sortedMembers],
  );
  const unusedSuggestions = TEAM_NAME_SUGGESTIONS.filter(
    (name) => !teams.some((existing) => existing.name.toLowerCase() === name.toLowerCase()),
  );
  const isDirty = isOpen && isTeamDraftDirty(draft, team);

  const toggleMember = (id: number) => {
    setDraft((current) => {
      const isMember = current.memberIds.includes(id);
      return {
        ...current,
        memberIds: isMember ? current.memberIds.filter((value) => value !== id) : [...current.memberIds, id],
        // شيل المسؤول لو اتشال من الفريق
        leadMemberId: isMember && current.leadMemberId === id ? null : current.leadMemberId,
      };
    });
  };

  /** المسؤول عضو دائم في الفريق: اختياره يضيفه تلقائيًا لعضوية الفريق. */
  const chooseLead = (value: string) => {
    const leadMemberId = value ? Number(value) : null;
    setDraft((current) => ({
      ...current,
      leadMemberId,
      memberIds: leadMemberId && !current.memberIds.includes(leadMemberId) ? [...current.memberIds, leadMemberId] : current.memberIds,
    }));
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = normalizeTeamName(draft.name);
    const nameTaken = teams.some((existing) => existing.id !== (team?.id ?? null) && existing.name.toLowerCase() === cleanName.toLowerCase());
    const nextNameError = !cleanName
      ? translate('اكتب اسم الفريق.')
      : draft.name.trim().length > TEAM_NAME_MAX
        ? translate('اسم الفريق أقصاه {p0} حرف.', { p0: TEAM_NAME_MAX })
        : nameTaken
          ? translate('فيه فريق تاني بنفس الاسم.')
          : '';
    const nextDescriptionError = draft.description.trim().length > TEAM_DESCRIPTION_MAX
      ? translate('الوصف أقصاه {p0} حرف.', { p0: TEAM_DESCRIPTION_MAX })
      : '';
    setNameError(nextNameError);
    setDescriptionError(nextDescriptionError);
    if (nextNameError || nextDescriptionError) {
      // ننقل المستخدم لأول حقل خاطئ بدل ما يفضل واقف تحت النموذج بدون رد فعل
      const target = nextNameError ? nameRef.current : descriptionRef.current;
      target?.focus();
      target?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    onSave(draft);
  };

  const formId = 'internal-team-form';

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={team ? translate("تعديل {p0}", {p0: (team.name)}) : translate("فريق داخلي جديد")}
      subtitle={translate("سمّي الفريق، اختار أعضاءه، وحدد مسؤول لو حابب. العضو الواحد ممكن يكون في أكتر من فريق.")}
      icon={<UsersRound size={20} />}
      maxWidth="2xl"
      dirty={isDirty}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} fullOnMobile>{translate("إلغاء")}</Button>
          <Button type="submit" form={formId} isLoading={isSaving} loadingText={translate("بنحفظ...")} fullOnMobile>
            {team ? translate("احفظ التعديلات") : translate("أنشئ الفريق")}
          </Button>
        </div>
      }
    >
      <form id={formId} onSubmit={submit} className="grid gap-5" noValidate>
        {serverError && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm font-bold text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200" role="alert">
            {serverError}
          </p>
        )}

        <label className="grid gap-1.5 text-xs font-bold text-[var(--text-muted)]">{translate("اسم الفريق *")}<input
            ref={nameRef}
            data-autofocus
            value={draft.name}
            maxLength={TEAM_NAME_MAX}
            onChange={(event) => {
              setNameError('');
              setDraft({ ...draft, name: event.target.value });
            }}
            placeholder={translate("مثلاً: تيم الهارد")}
            className={inputClass}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? 'team-name-error' : 'team-name-counter'}
            required
          />
          <span className="flex flex-wrap items-center justify-between gap-2">
            {nameError
              ? <span id="team-name-error" className="text-xs font-bold text-[var(--danger)]" role="alert">{nameError}</span>
              : <span />}
            <span id="team-name-counter" className={`text-[11px] font-bold tabular-nums ${draft.name.length >= TEAM_NAME_MAX ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}>
              {draft.name.length}/{TEAM_NAME_MAX}
            </span>
          </span>
        </label>

        {!team && unusedSuggestions.length > 0 && !draft.name.trim() && (
          <div className="flex flex-wrap items-center gap-2" aria-label={translate("أسماء مقترحة")}>
            <span className="text-xs font-bold text-[var(--text-muted)]">{translate("اقتراحات:")}</span>
            {unusedSuggestions.map((name) => (
              <button
                key={name}
                type="button"
                onClick={() => setDraft({ ...draft, name })}
                className="min-h-11 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] transition-colors hover:border-[var(--primary)] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] dark:hover:text-link"
              >
                {name}
              </button>
            ))}
          </div>
        )}

        <label className="grid gap-1.5 text-xs font-bold text-[var(--text-muted)]">{translate("وصف مختصر (اختياري)")}<textarea
            ref={descriptionRef}
            value={draft.description}
            maxLength={TEAM_DESCRIPTION_MAX}
            onChange={(event) => {
              setDescriptionError('');
              setDraft({ ...draft, description: event.target.value });
            }}
            placeholder={translate("الفريق ده مسؤول عن إيه؟")}
            rows={2}
            className={`${inputClass} py-2.5 leading-6`}
            aria-invalid={descriptionError ? true : undefined}
            aria-describedby={descriptionError ? 'team-description-error' : 'team-description-counter'}
          />
          <span className="flex flex-wrap items-center justify-between gap-2">
            {descriptionError
              ? <span id="team-description-error" className="text-xs font-bold text-[var(--danger)]" role="alert">{descriptionError}</span>
              : <span />}
            <span id="team-description-counter" className={`text-[11px] font-bold tabular-nums ${draft.description.length >= TEAM_DESCRIPTION_MAX ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`}>
              {draft.description.length}/{TEAM_DESCRIPTION_MAX}
            </span>
          </span>
        </label>

        <fieldset className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
          <legend className="px-1 text-sm font-bold text-[var(--text)]">{translate("أعضاء الفريق ")}<span className="font-mono tabular-nums text-primary dark:text-link">({finalCount(draft)})</span>
          </legend>
          <label className="relative block">
            <span className="sr-only">{translate("ابحث عن عضو")}</span>
            <Search size={17} aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" />
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={translate("ابحث بالاسم أو الإيميل...")}
              className={`${inputClass} ps-10`}
            />
          </label>
          {members.length === 0 ? (
            <p className="text-sm text-[var(--text-muted)]">{translate("لسه مفيش أعضاء مسجلين. ضيف أعضاء الأول من صفحة الأعضاء.")}</p>
          ) : (
            <ul className="grid min-w-0 grid-cols-1 gap-1.5 sm:max-h-72 sm:overflow-y-auto sm:overscroll-contain sm:grid-cols-2" aria-label={translate("اختيار الأعضاء")}>
              {visibleMembers.map((member) => {
                const checked = selected.has(member.id) || draft.leadMemberId === member.id;
                const isLead = draft.leadMemberId === member.id;
                return (
                  <li key={member.id} className="min-w-0">
                    <label className={`flex min-h-12 min-w-0 cursor-pointer items-center gap-3 rounded-lg border px-3 py-2 transition-colors focus-within:ring-2 focus-within:ring-[var(--primary)] ${checked ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-[var(--border)] hover:bg-[var(--surface-2)]'}`}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMember(member.id)}
                        className="size-5 shrink-0 accent-[var(--primary)]"
                        aria-describedby={isLead ? `team-lead-hint-${member.id}` : undefined}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-[var(--text)]">{member.full_name}</span>
                        <span className="block truncate font-mono text-[11px] text-[var(--text-muted)]" dir="ltr"><bdi>{member.email}</bdi></span>
                        {isLead && <span id={`team-lead-hint-${member.id}`} className="block text-[11px] font-bold text-amber-700 dark:text-amber-300">{translate("مسؤول الفريق — شيل العلامة لو عايز تشيله من الفريق")}</span>}
                      </span>
                      {isLead && <Crown size={15} className="shrink-0 text-amber-500" aria-label={translate("المسؤول")} />}
                    </label>
                  </li>
                );
              })}
              {visibleMembers.length === 0 && (
                <li className="text-sm text-[var(--text-muted)] sm:col-span-2">{translate("مفيش أعضاء مطابقين للبحث.")}</li>
              )}
            </ul>
          )}
        </fieldset>

        <label className="grid gap-1.5 text-xs font-bold text-[var(--text-muted)]">
          <span className="flex items-center gap-1.5"><Crown size={14} aria-hidden="true" />{translate(" مسؤول الفريق (اختياري)")}</span>
          <select
            value={draft.leadMemberId ?? ''}
            onChange={(event) => chooseLead(event.target.value)}
            className={inputClass}
          >
            <option value="">{translate("بدون مسؤول")}</option>
            {leadOptions.map((member) => (
              <option key={member.id} value={member.id}>{member.full_name}</option>
            ))}
          </select>
          <span className="text-[11px] font-semibold leading-5 text-[var(--text-muted)]">
            {selected.size
              ? translate("الاختيار من أعضاء الفريق. لو شِلت المسؤول من الفريق، الفريق هيفضل من غير مسؤول.")
              : translate("لو اخترت مسؤول قبل الأعضاء، هيتضاف للفريق تلقائيًا.")}
          </span>
        </label>
      </form>
    </Modal>
  );
}

function finalCount(draft: TeamDraft) {
  const ids = new Set(draft.memberIds);
  if (draft.leadMemberId) ids.add(draft.leadMemberId);
  return ids.size;
}

function isTeamDraftDirty(draft: TeamDraft, team: TeamWithMembers | null): boolean {
  if (!team) {
    return Boolean(draft.name.trim() || draft.description.trim() || draft.leadMemberId || draft.memberIds.length);
  }
  if (draft.name !== team.name || draft.description !== team.description || draft.leadMemberId !== team.lead_member_id) return true;
  const original = new Set(team.memberIds);
  return original.size !== draft.memberIds.length || draft.memberIds.some((id) => !original.has(id));
}
