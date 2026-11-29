// =====================================================
// منطق الفرق الداخلية النقي (بدون React/Supabase) — قابل للاختبار مباشرة.
// =====================================================
import type { InternalTeam, InternalTeamMember, Member } from '../../types/db';

export const TEAM_NAME_MAX = 60;
export const TEAM_DESCRIPTION_MAX = 300;

/** أمثلة جاهزة للبداية السريعة — المستخدم حر يسمي أي فريق */
export const TEAM_NAME_SUGGESTIONS = ['تيم الهارد', 'تيم السوفت', 'تيم الميديا', 'تيم التسويق', 'تيم الدعم الفني'] as const;

export type TeamWithMembers = InternalTeam & {
  memberIds: number[];
  members: Pick<Member, 'id' | 'full_name' | 'email'>[];
  lead: Pick<Member, 'id' | 'full_name' | 'email'> | null;
};

export type TeamDraft = {
  name: string;
  description: string;
  leadMemberId: number | null;
  memberIds: number[];
};

export function normalizeTeamName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** يرجع رسالة الخطأ بالعربي أو null لو المسودة سليمة */
export function validateTeamDraft(draft: TeamDraft, existingTeams: Pick<InternalTeam, 'id' | 'name'>[], editingId: number | null): string | null {
  const name = normalizeTeamName(draft.name);
  if (!name) return 'اكتب اسم الفريق.';
  if (name.length > TEAM_NAME_MAX) return `اسم الفريق أقصاه ${TEAM_NAME_MAX} حرف.`;
  if (draft.description.trim().length > TEAM_DESCRIPTION_MAX) return `الوصف أقصاه ${TEAM_DESCRIPTION_MAX} حرف.`;
  const taken = existingTeams.some((team) => team.id !== editingId && team.name.toLowerCase() === name.toLowerCase());
  if (taken) return 'فيه فريق تاني بنفس الاسم.';
  return null;
}

/** المسؤول لازم يبقى عضو؛ لو مش في القائمة بيتضاف، والتكرار بيتشال */
export function finalizeTeamMemberIds(draft: TeamDraft): number[] {
  const ids = new Set(draft.memberIds.filter((id) => Number.isInteger(id) && id > 0));
  if (draft.leadMemberId) ids.add(draft.leadMemberId);
  return [...ids].sort((a, b) => a - b);
}

/** يدمج الفرق مع العضويات وبيانات الأعضاء، ويرتب الفرق بالاسم والأعضاء (المسؤول أولاً) */
export function buildTeamsWithMembers(
  teams: InternalTeam[],
  memberships: Pick<InternalTeamMember, 'team_id' | 'member_id'>[],
  members: Pick<Member, 'id' | 'full_name' | 'email'>[],
): TeamWithMembers[] {
  const memberById = new Map(members.map((member) => [member.id, member]));
  const idsByTeam = new Map<number, number[]>();
  for (const row of memberships) {
    const list = idsByTeam.get(row.team_id) ?? [];
    list.push(row.member_id);
    idsByTeam.set(row.team_id, list);
  }
  return [...teams]
    .sort((a, b) => a.name.localeCompare(b.name, 'ar'))
    .map((team) => {
      const memberIds = idsByTeam.get(team.id) ?? [];
      const teamMembers = memberIds
        .map((id) => memberById.get(id))
        .filter((member): member is Pick<Member, 'id' | 'full_name' | 'email'> => Boolean(member))
        .sort((a, b) => {
          if (a.id === team.lead_member_id) return -1;
          if (b.id === team.lead_member_id) return 1;
          return a.full_name.localeCompare(b.full_name, 'ar');
        });
      const lead = team.lead_member_id ? memberById.get(team.lead_member_id) ?? null : null;
      return { ...team, memberIds, members: teamMembers, lead };
    });
}

/** فهرس: لكل عضو قائمة فرقه (مع علامة لو هو المسؤول) */
export function teamsByMember(teams: TeamWithMembers[]): Map<number, { id: number; name: string; isLead: boolean }[]> {
  const index = new Map<number, { id: number; name: string; isLead: boolean }[]>();
  for (const team of teams) {
    for (const memberId of team.memberIds) {
      const list = index.get(memberId) ?? [];
      list.push({ id: team.id, name: team.name, isLead: team.lead_member_id === memberId });
      index.set(memberId, list);
    }
  }
  return index;
}

/** فلتر الأعضاء: ALL = الكل، NONE = بدون فريق، أو رقم الفريق */
export function memberMatchesTeamFilter(
  memberId: number,
  filter: string,
  index: Map<number, { id: number }[]>,
): boolean {
  if (filter === 'ALL') return true;
  const teams = index.get(memberId) ?? [];
  if (filter === 'NONE') return teams.length === 0;
  return teams.some((team) => String(team.id) === filter);
}

/** اتحاد أعضاء الفرق المختارة بدون تكرار (مرتب تصاعديًا) — نفس منطق الخادم في 0026 */
export function unionTeamMemberIds(
  teams: Pick<TeamWithMembers, 'id' | 'memberIds'>[],
  selectedTeamIds: readonly number[],
): number[] {
  const wanted = new Set(selectedTeamIds);
  const ids = new Set<number>();
  for (const team of teams) {
    if (!wanted.has(team.id)) continue;
    for (const memberId of team.memberIds) ids.add(memberId);
  }
  return [...ids].sort((a, b) => a - b);
}

/** أسماء الفرق بالترتيب المطلوب مع تجاهل الفرق الممسوحة */
export function teamNamesFor(
  teamIds: readonly number[] | null | undefined,
  nameById: ReadonlyMap<number, string>,
): string[] {
  if (!teamIds?.length) return [];
  const names: string[] = [];
  for (const id of teamIds) {
    const name = nameById.get(Number(id));
    if (name && !names.includes(name)) names.push(name);
  }
  return names;
}

/** "تيم الهارد" / "تيم الهارد وتيم السوفت" / "تيم الهارد وتيم السوفت و2 كمان" */
export function formatTeamList(names: readonly string[], max = 2): string {
  if (names.length === 0) return '';
  if (names.length <= max) return names.join(' و');
  return `${names.slice(0, max).join('، ')} و${names.length - max} كمان`;
}
