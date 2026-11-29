import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export type CertificateTheme = 'royal' | 'emerald' | 'gold' | 'midnight';

export interface MemberCertificateRecord {
  id: number;
  verification_code: string;
  member_id: number;
  member_name?: string;
  rank_title: string;
  period_label: string;
  citation: string;
  template_theme: CertificateTheme;
  signature_label: string;
  issued_by_name: string;
  sent_via_whatsapp: boolean;
  whatsapp_campaign_id?: number | null;
  created_at: string;
}

export interface VerifiedCertificateInfo {
  verification_code: string;
  member_name: string;
  rank_title: string;
  period_label: string;
  citation: string;
  template_theme: CertificateTheme;
  signature_label: string;
  issued_by_name: string;
  created_at: string;
}

export function useMemberCertificates(memberId: number | undefined, enabled = true) {
  return useQuery<MemberCertificateRecord[]>({
    queryKey: ['member-certificates', memberId],
    enabled: Boolean(memberId) && enabled,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_certificates', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) throw error;
      return (data ?? []) as unknown as MemberCertificateRecord[];
    },
  });
}

export function useAdminCertificates(memberId?: number | null) {
  return useQuery<MemberCertificateRecord[]>({
    queryKey: ['admin-certificates', memberId ?? 'all'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_admin_certificates', {
        p_member_id: memberId ?? null,
        p_limit: 150,
      });
      if (error) throw error;
      return (data ?? []) as unknown as MemberCertificateRecord[];
    },
  });
}

export function useIssueCertificate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: {
      memberId: number;
      rankTitle: string;
      periodLabel: string;
      citation: string;
      templateTheme?: CertificateTheme;
      signatureLabel?: string;
      issuedByName?: string;
    }) => {
      const { data, error } = await supabase.rpc('issue_member_certificate', {
        p_member_id: input.memberId,
        p_rank_title: input.rankTitle,
        p_period_label: input.periodLabel,
        p_citation: input.citation,
        p_template_theme: input.templateTheme ?? 'royal',
        p_signature_label: input.signatureLabel ?? '',
        p_issued_by_name: input.issuedByName ?? '',
      });
      if (error) throw error;
      return data as unknown as MemberCertificateRecord;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-certificates'] });
      void qc.invalidateQueries({ queryKey: ['member-certificates'] });
      void qc.invalidateQueries({ queryKey: ['all-member-badges'] });
    },
  });
}

export async function markCertificateWhatsAppSent(
  certificateId: number,
  campaignId?: number | null,
): Promise<void> {
  await supabase.rpc('mark_certificate_whatsapp_sent', {
    p_certificate_id: certificateId,
    p_campaign_id: campaignId ?? null,
  });
}

export async function verifyCertificateByCode(code: string): Promise<VerifiedCertificateInfo | null> {
  const { data, error } = await supabase.rpc('verify_certificate_code', {
    p_code: code.trim().toUpperCase(),
  });
  if (error) throw error;
  const rows = (data ?? []) as unknown as VerifiedCertificateInfo[];
  return rows[0] ?? null;
}
