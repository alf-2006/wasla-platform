import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export interface PollOptionAnalytics {
  id: number;
  label: string;
  sort_order: number;
  vote_count: number;
  pct: number;
  voters?: Array<{ id: number; full_name: string }>;
}

export interface PollNonVoter {
  id: number;
  full_name: string;
  email?: string;
  phone?: string | null;
  on_approved_leave: boolean;
}

export interface AdminPollItem {
  id: number;
  title: string;
  description: string;
  allow_multiple: boolean;
  is_anonymous: boolean;
  target_scope: 'all' | 'teams';
  target_teams: Array<{ id: number; name: string }>;
  status: 'open' | 'closed';
  is_effective_open: boolean;
  closes_at: string | null;
  created_by_name: string;
  created_at: string;
  total_targeted: number;
  total_voted: number;
  options: PollOptionAnalytics[];
  non_voters: PollNonVoter[];
}

export interface MemberPollItem {
  id: number;
  title: string;
  description: string;
  allow_multiple: boolean;
  is_anonymous: boolean;
  target_scope: 'all' | 'teams';
  status: 'open' | 'closed';
  is_effective_open: boolean;
  closes_at: string | null;
  created_by_name: string;
  created_at: string;
  total_voted: number;
  my_option_ids: number[];
  has_voted: boolean;
  options: Array<{
    id: number;
    label: string;
    sort_order: number;
    vote_count: number;
    pct: number;
  }>;
}

export interface TeamLeadPollItem {
  id: number;
  title: string;
  description: string;
  allow_multiple: boolean;
  is_anonymous: boolean;
  status: 'open' | 'closed';
  is_effective_open: boolean;
  closes_at: string | null;
  created_by_name: string;
  created_at: string;
  can_manage: boolean;
  total_targeted: number;
  total_voted: number;
  non_voters: PollNonVoter[];
  options: Array<{ id: number; label: string; sort_order: number; vote_count: number }>;
}

export function useAdminPolls() {
  return useQuery<AdminPollItem[]>({
    queryKey: ['admin-polls'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_admin_polls');
      if (error) throw error;
      return Array.isArray(data) ? (data as unknown as AdminPollItem[]) : [];
    },
  });
}

export function useAdminCreatePoll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      title: string;
      description: string;
      options: string[];
      allowMultiple: boolean;
      isAnonymous: boolean;
      targetScope: 'all' | 'teams';
      targetTeamIds: number[];
      closesAt?: string | null;
    }) => {
      const { data, error } = await supabase.rpc('admin_create_poll', {
        p_title: input.title,
        p_description: input.description,
        p_options: input.options,
        p_allow_multiple: input.allowMultiple,
        p_is_anonymous: input.isAnonymous,
        p_target_scope: input.targetScope,
        p_target_team_ids: input.targetTeamIds,
        p_closes_at: input.closesAt || null,
      });
      if (error) throw error;
      return data as number;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-polls'] });
      void qc.invalidateQueries({ queryKey: ['member-polls'] });
    },
  });
}

export function useAdminSetPollStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ pollId, status }: { pollId: number; status: 'open' | 'closed' }) => {
      const { error } = await supabase.rpc('admin_set_poll_status', {
        p_poll_id: pollId,
        p_status: status,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-polls'] });
      void qc.invalidateQueries({ queryKey: ['member-polls'] });
    },
  });
}

export function useAdminDeletePoll() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (pollId: number) => {
      const { error } = await supabase.rpc('admin_delete_poll', { p_poll_id: pollId });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-polls'] });
      void qc.invalidateQueries({ queryKey: ['member-polls'] });
    },
  });
}

export function useMemberPolls(memberId: number | undefined, enabled = true) {
  return useQuery<MemberPollItem[]>({
    queryKey: ['member-polls', memberId],
    enabled: Boolean(memberId) && enabled,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_polls', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) throw error;
      return Array.isArray(data) ? (data as unknown as MemberPollItem[]) : [];
    },
  });
}

export function useCastPollVote(memberId: number | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ pollId, optionIds }: { pollId: number; optionIds: number[] }) => {
      const token = getDeviceToken();
      if (!memberId || !token) throw new Error('جلسة الجهاز غير متاحة.');
      const { data, error } = await supabase.rpc('cast_poll_vote', {
        p_member_id: memberId,
        p_device_token: token,
        p_poll_id: pollId,
        p_option_ids: optionIds,
      });
      if (error) throw error;
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-polls', memberId] });
      void qc.invalidateQueries({ queryKey: ['member-badges', memberId] });
      void qc.invalidateQueries({ queryKey: ['member-notifications', memberId] });
      void qc.invalidateQueries({ queryKey: ['admin-polls'] });
    },
  });
}

export function useTeamLeadPolls(leadMemberId: number, teamId: number | undefined) {
  return useQuery<TeamLeadPollItem[]>({
    queryKey: ['team-lead-polls', leadMemberId, teamId],
    enabled: Boolean(leadMemberId && teamId),
    queryFn: async () => {
      const token = getDeviceToken();
      if (!teamId || !token) return [];
      const { data, error } = await supabase.rpc('team_lead_get_polls', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: teamId,
      });
      if (error) throw error;
      return Array.isArray(data) ? (data as unknown as TeamLeadPollItem[]) : [];
    },
  });
}

export function useTeamLeadCreatePoll(leadMemberId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      teamId: number;
      title: string;
      description: string;
      options: string[];
      allowMultiple: boolean;
      isAnonymous: boolean;
      closesAt?: string | null;
    }) => {
      const token = getDeviceToken();
      if (!token) throw new Error('جلسة الجهاز غير متاحة.');
      const { data, error } = await supabase.rpc('team_lead_create_poll', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: input.teamId,
        p_title: input.title,
        p_description: input.description,
        p_options: input.options,
        p_allow_multiple: input.allowMultiple,
        p_is_anonymous: input.isAnonymous,
        p_closes_at: input.closesAt || null,
      });
      if (error) throw error;
      return data as number;
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['team-lead-polls', leadMemberId, vars.teamId] });
      void qc.invalidateQueries({ queryKey: ['member-polls'] });
    },
  });
}

export function useTeamLeadClosePoll(leadMemberId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ teamId, pollId }: { teamId: number; pollId: number }) => {
      const token = getDeviceToken();
      if (!token) throw new Error('جلسة الجهاز غير متاحة.');
      const { error } = await supabase.rpc('team_lead_close_poll', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: teamId,
        p_poll_id: pollId,
      });
      if (error) throw error;
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['team-lead-polls', leadMemberId, vars.teamId] });
      void qc.invalidateQueries({ queryKey: ['member-polls'] });
    },
  });
}
