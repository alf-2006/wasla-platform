import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export interface TeamAnalyticsRow {
  team_id: number;
  team_name: string;
  lead_member_id: number | null;
  lead_name: string;
  member_count: number;
  active_member_count: number;
  on_leave_count: number;
  total_assignments: number;
  approved_assignments: number;
  approval_rate: number;
  on_time_submissions: number;
  late_submissions: number;
  on_time_rate: number | null;
  total_revisions: number;
  avg_revisions_per_task: number;
  team_bonus_total: number;
  avg_bonus_per_member: number;
  evaluations_count: number;
  avg_evaluation_score: number | null;
}

export interface BonusStatementRow {
  id: number;
  created_at: string;
  points: number;
  running_balance: number;
  reason: string;
  source_type: 'task_approval' | 'evaluation' | 'manual_rating' | 'reversal' | string;
  source_task_id: number | null;
  task_title: string | null;
  source_evaluation_id: number | null;
  evaluation_title: string | null;
  author_name: string;
  author_role: string;
}

export const BONUS_SOURCE_LABELS: Record<string, string> = {
  task_approval: 'اعتماد مهمة',
  evaluation: 'تقييم رسمي',
  manual_rating: 'تقييم / بونص إداري',
  reversal: 'إلغاء اعتماد',
};

export function useTeamAnalytics(enabled = true) {
  return useQuery<TeamAnalyticsRow[]>({
    queryKey: ['team-analytics'],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_team_analytics');
      if (error) throw error;
      return (data ?? []) as unknown as TeamAnalyticsRow[];
    },
  });
}

export function useMemberBonusStatement(opts: {
  memberId: number | null | undefined;
  asMemberPortal?: boolean;
  from?: string | null;
  to?: string | null;
  sourceType?: string | null;
  enabled?: boolean;
}) {
  return useQuery<BonusStatementRow[]>({
    queryKey: [
      'member-bonus-statement',
      opts.memberId,
      opts.asMemberPortal ? 'member' : 'admin',
      opts.from ?? '',
      opts.to ?? '',
      opts.sourceType ?? '',
    ],
    enabled: Boolean(opts.memberId) && (opts.enabled ?? true),
    queryFn: async () => {
      if (!opts.memberId) return [];
      const token = opts.asMemberPortal ? getDeviceToken() : null;
      const { data, error } = await supabase.rpc('get_member_bonus_statement', {
        p_member_id: opts.memberId,
        p_device_token: token,
        p_from: opts.from || null,
        p_to: opts.to || null,
        p_source_type: opts.sourceType && opts.sourceType !== 'all' ? opts.sourceType : null,
      });
      if (error) throw error;
      return (data ?? []) as unknown as BonusStatementRow[];
    },
  });
}
