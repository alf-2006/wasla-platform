import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export type LeaveType = 'exam' | 'medical' | 'personal' | 'travel' | 'other';
export type LeaveStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface MemberLeaveRequest {
  id: number;
  member_id: number;
  member_name?: string;
  member_email?: string;
  team_names?: string[];
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
  reason: string;
  status: LeaveStatus;
  reviewed_by_name: string;
  review_note: string;
  reviewed_at: string | null;
  created_at: string;
  is_active_now: boolean;
  can_review?: boolean;
}

export interface ActiveLeaveInfo {
  member_id: number;
  leave_type: LeaveType;
  start_date: string;
  end_date: string;
}

export const LEAVE_TYPE_LABELS: Record<LeaveType, string> = {
  exam: 'فترة امتحانات',
  medical: 'عذر مرضي',
  personal: 'ظروف شخصية / عائلية',
  travel: 'سفر',
  other: 'عذر آخر',
};

export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = {
  pending: 'قيد المراجعة',
  approved: 'معتمدة',
  rejected: 'مرفوضة',
  cancelled: 'ملغاة',
};

export function useMemberLeaves(memberId: number | undefined, enabled = true) {
  return useQuery<MemberLeaveRequest[]>({
    queryKey: ['member-leaves', memberId],
    enabled: Boolean(memberId) && enabled,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_leave_requests', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) throw error;
      return (data ?? []) as unknown as MemberLeaveRequest[];
    },
  });
}

export function useSubmitLeaveRequest(memberId: number | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      leaveType: LeaveType;
      startDate: string;
      endDate: string;
      reason: string;
    }) => {
      const token = getDeviceToken();
      if (!memberId || !token) throw new Error('جلسة الجهاز غير متاحة.');
      const { data, error } = await supabase.rpc('submit_leave_request', {
        p_member_id: memberId,
        p_device_token: token,
        p_leave_type: input.leaveType,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
        p_reason: input.reason,
      });
      if (error) throw error;
      return data as unknown as MemberLeaveRequest;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-leaves', memberId] });
      void qc.invalidateQueries({ queryKey: ['admin-leaves'] });
    },
  });
}

export function useCancelLeaveRequest(memberId: number | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (requestId: number) => {
      const token = getDeviceToken();
      if (!memberId || !token) throw new Error('جلسة الجهاز غير متاحة.');
      const { error } = await supabase.rpc('cancel_leave_request', {
        p_member_id: memberId,
        p_device_token: token,
        p_request_id: requestId,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-leaves', memberId] });
      void qc.invalidateQueries({ queryKey: ['admin-leaves'] });
      void qc.invalidateQueries({ queryKey: ['active-leaves'] });
    },
  });
}

export function useAdminLeaves(statusFilter: LeaveStatus | 'all' = 'all') {
  return useQuery<MemberLeaveRequest[]>({
    queryKey: ['admin-leaves', statusFilter],
    // عند تغيير الفلتر نُبقي نتائج الفلتر السابق معروضة (مع مؤشر تحديث خفيف)
    // بدل مسح الصفحة كلها واستبدالها بـ skeletons.
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('admin_get_leave_requests', {
        p_status: statusFilter === 'all' ? null : statusFilter,
      });
      if (error) throw error;
      return (data ?? []) as unknown as MemberLeaveRequest[];
    },
  });
}

export function useActiveLeaves(enabled = true) {
  return useQuery<ActiveLeaveInfo[]>({
    queryKey: ['active-leaves'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_active_leaves');
      if (error) return [];
      return (data ?? []) as unknown as ActiveLeaveInfo[];
    },
  });
}

export function useAdminReviewLeave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      requestId: number;
      decision: 'approved' | 'rejected';
      reviewNote?: string;
    }) => {
      const { data, error } = await supabase.rpc('admin_review_leave_request', {
        p_request_id: input.requestId,
        p_decision: input.decision,
        p_review_note: input.reviewNote ?? '',
      });
      if (error) throw error;
      return data as unknown as MemberLeaveRequest;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-leaves'] });
      void qc.invalidateQueries({ queryKey: ['active-leaves'] });
      void qc.invalidateQueries({ queryKey: ['member-leaves'] });
      void qc.invalidateQueries({ queryKey: ['team-analytics'] });
    },
  });
}

export function useTeamLeadLeaves(leadMemberId: number, teamId: number | undefined) {
  return useQuery<MemberLeaveRequest[]>({
    queryKey: ['team-lead-leaves', leadMemberId, teamId],
    enabled: Boolean(leadMemberId && teamId),
    queryFn: async () => {
      const token = getDeviceToken();
      if (!teamId || !token) return [];
      const { data, error } = await supabase.rpc('team_lead_get_leave_requests', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: teamId,
      });
      if (error) throw error;
      return (data ?? []) as unknown as MemberLeaveRequest[];
    },
  });
}

export function useTeamLeadReviewLeave(leadMemberId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      teamId: number;
      requestId: number;
      decision: 'approved' | 'rejected';
      reviewNote?: string;
    }) => {
      const token = getDeviceToken();
      if (!token) throw new Error('جلسة الجهاز غير متاحة.');
      const { data, error } = await supabase.rpc('team_lead_review_leave_request', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: input.teamId,
        p_request_id: input.requestId,
        p_decision: input.decision,
        p_review_note: input.reviewNote ?? '',
      });
      if (error) throw error;
      return data as unknown as MemberLeaveRequest;
    },
    onSuccess: (_data, vars) => {
      void qc.invalidateQueries({ queryKey: ['team-lead-leaves', leadMemberId, vars.teamId] });
      void qc.invalidateQueries({ queryKey: ['member-leaves'] });
      void qc.invalidateQueries({ queryKey: ['admin-leaves'] });
      void qc.invalidateQueries({ queryKey: ['active-leaves'] });
    },
  });
}
