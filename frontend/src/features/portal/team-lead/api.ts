import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../../lib/supabase/client';
import { getDeviceToken } from '../../../store/auth';
import { handleSupabaseError } from '../../../lib/errorHandler';
import { translate } from '../../../i18n';
import type { AnnouncementPriority, EvaluationGrade, TaskSubmissionEvent, TaskTrackingEntry } from '../../../types/db';

export interface TeamLeadMember {
  id: number;
  full_name: string;
  work_status: string | null;
  completion_rank: number;
  is_lead: boolean;
  bonus_total: number;
}

export interface TeamLeadTask {
  id: number;
  created_at: string;
  title: string;
  description: string | null;
  has_deadline: boolean;
  deadline_date: string | null;
  bonus_points: number;
  target_team_ids: number[];
  team_exclusive: boolean;
  assigned_to: string[] | string | null;
  tracking: Record<string, TaskTrackingEntry>;
}

export interface TeamLeadEvaluation {
  id: number;
  member_id: number;
  title: string;
  grade: EvaluationGrade;
  points: number;
  feedback: string | null;
  evaluator_name: string | null;
  created_at: string;
}

export interface TeamLeadAnnouncement {
  id: number;
  title: string;
  content: string;
  priority: AnnouncementPriority;
  created_at: string;
  created_by: string | null;
}

export interface TeamLeadTeamOverview {
  id: number;
  name: string;
  description: string | null;
  members: TeamLeadMember[];
  tasks: TeamLeadTask[];
  evaluations: TeamLeadEvaluation[];
  announcements: TeamLeadAnnouncement[];
}

export interface MemberNudge {
  id: number;
  team_id: number;
  team_name: string;
  task_id: number;
  task_title: string;
  lead_name: string;
  message: string;
  read_at: string | null;
  created_at: string;
}

function toErr(error: unknown, fallback: string) {
  return new Error(handleSupabaseError(error).message || fallback);
}

function requireToken() {
  const token = getDeviceToken();
  if (!token) throw new Error(translate("DEVICE_REQUIRED: سجّل الدخول من جديد للمتابعة."));
  return token;
}

export const useTeamLeadOverview = (memberId: number | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ['team-lead-overview', memberId],
    enabled: Boolean(enabled && memberId),
    staleTime: 10_000,
    retry: false,
    queryFn: async () => {
      if (!memberId) return [] as TeamLeadTeamOverview[];
      const token = requireToken();
      const { data, error } = await supabase.rpc('get_team_lead_overview', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) {
        if (error.code === 'PGRST202') return [] as TeamLeadTeamOverview[];
        throw toErr(error, translate("تعذر تحميل لوحة قيادة الفريق."));
      }
      const teams = (data as unknown as { teams?: TeamLeadTeamOverview[] } | null)?.teams;
      return Array.isArray(teams) ? teams : [];
    },
  });

export const useTeamLeadSubmissionHistory = (
  leadMemberId: number | undefined,
  teamId: number | undefined,
  taskId: number | undefined,
  targetMemberId: number | undefined,
  enabled: boolean,
) =>
  useQuery({
    queryKey: ['team-lead-history', teamId, taskId, targetMemberId],
    enabled: Boolean(enabled && leadMemberId && teamId && taskId && targetMemberId),
    retry: false,
    queryFn: async () => {
      if (!leadMemberId || !teamId || !taskId || !targetMemberId) return [] as TaskSubmissionEvent[];
      const token = requireToken();
      const { data, error } = await supabase.rpc('get_team_lead_submission_history', {
        p_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: teamId,
        p_task_id: taskId,
        p_target_member_id: targetMemberId,
      });
      if (error) {
        if (error.code === 'PGRST202') return [] as TaskSubmissionEvent[];
        throw toErr(error, translate("تعذر تحميل سجل التسليم."));
      }
      return (Array.isArray(data) ? data : []) as unknown as TaskSubmissionEvent[];
    },
  });

function useTeamLeadInvalidate(leadMemberId: number) {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['team-lead-overview', leadMemberId] }),
      qc.invalidateQueries({ queryKey: ['member-tasks'] }),
      qc.invalidateQueries({ queryKey: ['member-bonus'] }),
    ]);
}

export const useTeamLeadCreateTask = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  return useMutation({
    mutationFn: async (input: {
      teamId: number;
      title: string;
      description: string;
      hasDeadline: boolean;
      deadlineDate: string | null;
      bonusPoints: number;
      assignedMemberIds: number[] | null;
    }) => {
      const { data, error } = await supabase.rpc('team_lead_create_task', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_title: input.title,
        p_description: input.description,
        p_has_deadline: input.hasDeadline,
        p_deadline_date: input.deadlineDate,
        p_bonus_points: input.bonusPoints,
        p_assigned_member_ids: input.assignedMemberIds,
      });
      if (error) throw toErr(error, translate("تعذر إنشاء مهمة للفريق."));
      return data;
    },
    onSettled: () => void invalidate(),
  });
};

export const useTeamLeadDeleteTask = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  return useMutation({
    mutationFn: async ({ teamId, taskId }: { teamId: number; taskId: number }) => {
      const { error } = await supabase.rpc('team_lead_delete_task', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: teamId,
        p_task_id: taskId,
      });
      if (error) throw toErr(error, translate("تعذر حذف المهمة."));
      return taskId;
    },
    onSettled: () => void invalidate(),
  });
};

export const useTeamLeadRequestRevision = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { teamId: number; taskId: number; targetMemberId: number; feedback: string }) => {
      const { data, error } = await supabase.rpc('team_lead_request_task_revision', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_task_id: input.taskId,
        p_target_member_id: input.targetMemberId,
        p_feedback: input.feedback,
      });
      if (error) throw toErr(error, translate("تعذر إرسال طلب التعديل."));
      return data;
    },
    onSettled: (_d, _e, vars) => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ['team-lead-history', vars.teamId, vars.taskId, vars.targetMemberId] });
    },
  });
};

export const useTeamLeadApproveTask = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { teamId: number; taskId: number; targetMemberId: number; bonus: number }) => {
      const { data, error } = await supabase.rpc('team_lead_approve_task_submission', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_task_id: input.taskId,
        p_target_member_id: input.targetMemberId,
        p_bonus: input.bonus,
      });
      if (error) throw toErr(error, translate("تعذر اعتماد التسليم."));
      return data as { bonus_awarded?: number; completion_rank?: number };
    },
    onSettled: (_d, _e, vars) => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ['team-lead-history', vars.teamId, vars.taskId, vars.targetMemberId] });
    },
  });
};

export const useTeamLeadRevokeApproval = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: { teamId: number; taskId: number; targetMemberId: number; reason: string }) => {
      const { data, error } = await supabase.rpc('team_lead_revoke_task_approval', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_task_id: input.taskId,
        p_target_member_id: input.targetMemberId,
        p_reason: input.reason,
      });
      if (error) throw toErr(error, translate("تعذر إلغاء الاعتماد."));
      return data as { rank_reversed?: number; bonus_reversed?: number };
    },
    onSettled: (_d, _e, vars) => {
      void invalidate();
      void qc.invalidateQueries({ queryKey: ['team-lead-history', vars.teamId, vars.taskId, vars.targetMemberId] });
    },
  });
};

export const useTeamLeadAddEvaluation = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  return useMutation({
    mutationFn: async (input: {
      teamId: number;
      targetMemberId: number;
      title: string;
      grade: EvaluationGrade;
      points: number;
      feedback: string;
    }) => {
      const { data, error } = await supabase.rpc('team_lead_add_evaluation', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_target_member_id: input.targetMemberId,
        p_title: input.title,
        p_grade: input.grade,
        p_points: input.points,
        p_feedback: input.feedback,
      });
      if (error) throw toErr(error, translate("تعذر حفظ التقييم."));
      return data;
    },
    onSettled: () => void invalidate(),
  });
};

export const useTeamLeadCreateAnnouncement = (leadMemberId: number) => {
  const invalidate = useTeamLeadInvalidate(leadMemberId);
  return useMutation({
    mutationFn: async (input: {
      teamId: number;
      title: string;
      content: string;
      priority: AnnouncementPriority;
      targetMemberIds: number[] | null;
    }) => {
      const { data, error } = await supabase.rpc('team_lead_create_announcement', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_title: input.title,
        p_content: input.content,
        p_priority: input.priority,
        p_target_member_ids: input.targetMemberIds,
      });
      if (error) throw toErr(error, translate("تعذر نشر الإعلان للفريق."));
      return data;
    },
    onSettled: () => {
      void invalidate();
      window.dispatchEvent(new CustomEvent('wasla-announcements-updated'));
    },
  });
};

export const useTeamLeadNudgeMembers = (leadMemberId: number) =>
  useMutation({
    mutationFn: async (input: { teamId: number; taskId: number; targetMemberIds: number[]; message: string }) => {
      const { data, error } = await supabase.rpc('team_lead_nudge_members', {
        p_member_id: leadMemberId,
        p_device_token: requireToken(),
        p_team_id: input.teamId,
        p_task_id: input.taskId,
        p_target_member_ids: input.targetMemberIds,
        p_message: input.message,
      });
      if (error) throw toErr(error, translate("تعذر إرسال التذكير."));
      return data as unknown as { sent: number; skipped_rate_limited: number };
    },
  });

export const useMemberNudges = (memberId: number | undefined) =>
  useQuery({
    queryKey: ['member-nudges', memberId],
    enabled: Boolean(memberId),
    staleTime: 20_000,
    retry: false,
    queryFn: async () => {
      if (!memberId) return [] as MemberNudge[];
      const token = getDeviceToken();
      if (!token) return [] as MemberNudge[];
      const { data, error } = await supabase.rpc('get_member_nudges', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) {
        if (error.code === 'PGRST202') return [] as MemberNudge[];
        throw error;
      }
      return (Array.isArray(data) ? data : []) as unknown as MemberNudge[];
    },
  });

export const useMarkMemberNudgeRead = (memberId: number | undefined) => {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (nudgeId: number) => {
      const token = getDeviceToken();
      if (!token || !memberId) return false;
      const { error } = await supabase.rpc('mark_member_nudge_read', {
        p_member_id: memberId,
        p_device_token: token,
        p_nudge_id: nudgeId,
      });
      if (error) throw error;
      return true;
    },
    onSettled: () => void qc.invalidateQueries({ queryKey: ['member-nudges', memberId] }),
  });
};
