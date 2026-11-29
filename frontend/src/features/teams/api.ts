import { translate } from '../../i18n';
// =====================================================
// طبقة بيانات الفرق الداخلية — Online-First (هجرة 0025)
// القراءة من الجداول مباشرة (RLS)، والكتابة عبر RPC ذرية فقط.
// =====================================================
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { toAppError } from '../../lib/supabase/errors';
import { TABLES } from '../../types/db';
import type { InternalTeam, InternalTeamMember, MemberInternalTeam } from '../../types/db';
import { getDeviceToken } from '../../store/auth';
import { finalizeTeamMemberIds, normalizeTeamName } from './teamUtils';
import type { TeamDraft } from './teamUtils';

export const INTERNAL_TEAMS_KEY = ['internal_teams'] as const;

export type InternalTeamsData = {
  teams: InternalTeam[];
  memberships: Pick<InternalTeamMember, 'team_id' | 'member_id'>[];
};

const getInternalTeams = async (): Promise<InternalTeamsData> => {
  const [teamsResult, membershipsResult] = await Promise.all([
    supabase
      .from(TABLES.internal_teams)
      .select('id, name, description, lead_member_id, created_at, updated_at, created_by')
      .order('name', { ascending: true }),
    supabase.from(TABLES.internal_team_members).select('team_id, member_id'),
  ]);
  if (teamsResult.error) throw toAppError(teamsResult.error, translate("معرفناش نحمّل الفرق الداخلية."));
  if (membershipsResult.error) throw toAppError(membershipsResult.error, translate("معرفناش نحمّل أعضاء الفرق."));
  return {
    teams: (teamsResult.data ?? []) as InternalTeam[],
    memberships: (membershipsResult.data ?? []) as InternalTeamsData['memberships'],
  };
};

export const useInternalTeams = (enabled = true) =>
  useQuery({ queryKey: INTERNAL_TEAMS_KEY, queryFn: getInternalTeams, enabled });

export const useSaveInternalTeam = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, draft }: { id: number | null; draft: TeamDraft }) => {
      const { data, error } = await supabase.rpc('admin_save_internal_team', {
        p_team_id: id,
        p_name: normalizeTeamName(draft.name),
        p_description: draft.description.trim(),
        p_lead_member_id: draft.leadMemberId,
        p_member_ids: finalizeTeamMemberIds(draft),
      });
      if (error) throw toAppError(error, translate("معرفناش نحفظ الفريق."));
      return data as number;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: INTERNAL_TEAMS_KEY }),
  });
};

export const useDeleteInternalTeam = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const { data, error } = await supabase.from(TABLES.internal_teams).delete().eq('id', id).select('id');
      if (error) throw toAppError(error, translate("معرفناش نمسح الفريق."));
      if (!data?.length) throw new Error(translate("معندكش صلاحية تمسح الفريق ده أو إنه اتمسح قبل كده."));
      return id;
    },
    onSettled: () => qc.invalidateQueries({ queryKey: INTERNAL_TEAMS_KEY }),
  });
};

/** تحديد فرق عضو واحد (من شاشة تعديل العضو) */
export const setMemberInternalTeams = async (memberId: number, teamIds: number[]): Promise<void> => {
  const { error } = await supabase.rpc('admin_set_member_internal_teams', {
    p_member_id: memberId,
    p_team_ids: [...new Set(teamIds)],
  });
  if (error) throw toAppError(error, translate("بيانات العضو اتحفظت، بس معرفناش نحدّث فرقه."));
};

export const useSetMemberInternalTeams = () => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, teamIds }: { memberId: number; teamIds: number[] }) => setMemberInternalTeams(memberId, teamIds),
    onSettled: () => qc.invalidateQueries({ queryKey: INTERNAL_TEAMS_KEY }),
  });
};

/** فرق العضو في البوابة — موثقة برمز الجهاز */
export const useMemberInternalTeams = (memberId: number | null | undefined) =>
  useQuery({
    queryKey: ['member_internal_teams', memberId],
    enabled: Boolean(memberId),
    queryFn: async (): Promise<MemberInternalTeam[]> => {
      const { data, error } = await supabase.rpc('get_member_internal_teams', {
        p_member_id: memberId as number,
        p_device_token: getDeviceToken() ?? '',
      });
      if (error) throw toAppError(error, translate("معرفناش نحمّل فرقك."));
      return (data ?? []) as MemberInternalTeam[];
    },
  });
