import { useQuery } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export type BadgeTier = 'bronze' | 'silver' | 'gold' | 'platinum';

export interface MemberBadgeItem {
  code: string;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  icon: string;
  tier: BadgeTier;
  sort_order?: number;
  earned: boolean;
  earned_at: string | null;
  metadata?: Record<string, unknown>;
}

export interface AdminMemberBadgeRow {
  member_id: number;
  code: string;
  title_ar: string;
  title_en: string;
  description_ar: string;
  description_en: string;
  icon: string;
  tier: BadgeTier;
  earned_at: string;
}

export function useMemberBadges(memberId: number | undefined, enabled = true) {
  return useQuery<MemberBadgeItem[]>({
    queryKey: ['member-badges', memberId],
    enabled: Boolean(memberId) && enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_badges', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) return [];
      return (data ?? []) as unknown as MemberBadgeItem[];
    },
  });
}

export function useAllMemberBadges(enabled = true) {
  return useQuery<Map<number, AdminMemberBadgeRow[]>>({
    queryKey: ['all-member-badges'],
    enabled,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_all_member_badges');
      const map = new Map<number, AdminMemberBadgeRow[]>();
      if (error || !Array.isArray(data)) return map;
      for (const row of data as unknown as AdminMemberBadgeRow[]) {
        const list = map.get(row.member_id) ?? [];
        list.push(row);
        map.set(row.member_id, list);
      }
      return map;
    },
  });
}
