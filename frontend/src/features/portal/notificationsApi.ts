import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export type UnifiedNotificationKind =
  | 'task_revision'
  | 'task_new'
  | 'task_approved'
  | 'team_nudge'
  | 'evaluation'
  | 'announcement'
  | 'poll_open'
  | 'leave_decision'
  | 'certificate_issued'
  | 'badge_earned';

export interface UnifiedNotificationItem {
  notification_key: string;
  kind: UnifiedNotificationKind;
  title: string;
  body: string;
  created_at: string;
  is_read: boolean;
  action_tab: 'tasks' | 'evaluations' | 'announcements' | 'polls' | 'leaves' | 'certificates' | 'resources';
  target_id: number | null;
  priority: 'low' | 'normal' | 'high' | 'urgent';
}

export function useUnifiedNotifications(memberId: number | undefined, enabled = true) {
  return useQuery<UnifiedNotificationItem[]>({
    queryKey: ['member-notifications', memberId],
    enabled: Boolean(memberId) && enabled,
    refetchInterval: 45_000,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_notifications', {
        p_member_id: memberId,
        p_device_token: token,
        p_limit: 50,
      });
      if (error) return [];
      return (data ?? []) as unknown as UnifiedNotificationItem[];
    },
  });
}

export function useMarkUnifiedNotificationsRead(memberId: number | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (keys: string[]) => {
      const token = getDeviceToken();
      if (!memberId || !token || keys.length === 0) return 0;
      const { data, error } = await supabase.rpc('mark_member_notifications_read', {
        p_member_id: memberId,
        p_device_token: token,
        p_keys: keys,
      });
      if (error) throw error;
      return Number(data ?? 0);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-notifications', memberId] });
      void qc.invalidateQueries({ queryKey: ['member-nudges', memberId] });
    },
  });
}
