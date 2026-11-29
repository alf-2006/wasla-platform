import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getDeviceToken } from '../../store/auth';

export type ResourceCategory = 'guide' | 'template' | 'tool' | 'recording' | 'file' | 'link';
export type ResourceType = 'link' | 'file';

export interface TeamResource {
  id: number;
  team_id: number | null;
  team_name?: string | null;
  title: string;
  description: string;
  category: ResourceCategory;
  resource_type: ResourceType;
  url: string | null;
  storage_path: string | null;
  file_name: string | null;
  mime_type: string | null;
  file_size_bytes: number | null;
  is_pinned: boolean;
  created_by_name: string;
  created_at: string;
  updated_at: string;
}

export interface UpsertResourceInput {
  id?: number | null;
  teamId?: number | null;
  title: string;
  description: string;
  category: ResourceCategory;
  resourceType: ResourceType;
  url?: string | null;
  storagePath?: string | null;
  fileName?: string | null;
  mimeType?: string | null;
  fileSizeBytes?: number | null;
  isPinned?: boolean;
}

export const RESOURCE_CATEGORY_LABELS: Record<ResourceCategory, string> = {
  guide: 'دليل إرشادي',
  template: 'قالب جاهز',
  tool: 'أداة عمل',
  recording: 'تسجيل / شرح',
  file: 'ملف ومستند',
  link: 'رابط مفيد',
};

export const RESOURCE_ALLOWED_ACCEPT =
  '.pdf,.png,.jpg,.jpeg,.webp,.txt,.md,.csv,.zip,.docx,.xlsx,.pptx';

/** Admin: list all resources with team names */
export function useAdminResources() {
  return useQuery<TeamResource[]>({
    queryKey: ['admin-resources'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('team_resources')
        .select('*, internal_teams(name)')
        .order('is_pinned', { ascending: false })
        .order('created_at', { ascending: false });
      if (error) throw error;
      return (data ?? []).map((row) => {
        const teamRel = (row as { internal_teams?: { name?: string } | null }).internal_teams;
        return {
          ...(row as unknown as TeamResource),
          team_name: teamRel?.name ?? null,
        };
      });
    },
  });
}

/** Member: list global + own internal teams resources */
export function useMemberResources(memberId: number | undefined, enabled = true) {
  return useQuery<TeamResource[]>({
    queryKey: ['member-resources', memberId],
    enabled: Boolean(memberId) && enabled,
    queryFn: async () => {
      const token = getDeviceToken();
      if (!memberId || !token) return [];
      const { data, error } = await supabase.rpc('get_member_resources', {
        p_member_id: memberId,
        p_device_token: token,
      });
      if (error) throw error;
      return (data ?? []) as unknown as TeamResource[];
    },
  });
}

/** Upload file via private signed URL (works for both Admin JWT and Team Lead device token) */
export async function uploadResourceFile(
  file: File,
  opts: { teamId?: number | null; leadMemberId?: number } = {},
): Promise<{ storagePath: string; fileName: string; mimeType: string; fileSizeBytes: number }> {
  const mimeType = (file.type || 'application/octet-stream').toLowerCase();
  const body: Record<string, unknown> = {
    action: 'sign-upload',
    teamId: opts.teamId ?? null,
    fileName: file.name,
    mimeType,
    fileSizeBytes: file.size,
  };
  if (opts.leadMemberId) {
    body.leadMemberId = opts.leadMemberId;
    body.deviceToken = getDeviceToken();
  }

  const { data, error } = await supabase.functions.invoke<{
    storagePath?: string;
    signedUrl?: string;
    token?: string;
    error?: string;
  }>('team-resources', { body });

  if (error || !data?.signedUrl || !data?.storagePath || !data?.token) {
    throw new Error(data?.error || error?.message || 'تعذر تجهيز رفع الملف — تأكد من نشر دالة team-resources.');
  }

  const { error: putErr } = await supabase.storage
    .from('team-resources')
    .uploadToSignedUrl(data.storagePath, data.token, file, {
      contentType: mimeType,
    });
  if (putErr) throw putErr;

  return {
    storagePath: data.storagePath,
    fileName: file.name.slice(0, 255),
    mimeType,
    fileSizeBytes: file.size,
  };
}

/** Get 5-min signed download URL for private resource file */
export async function getResourceDownloadUrl(
  resourceId: number,
  opts: { memberId?: number } = {},
): Promise<{ signedUrl: string; fileName: string }> {
  const body: Record<string, unknown> = {
    action: 'download',
    resourceId,
  };
  if (opts.memberId) {
    body.memberId = opts.memberId;
    body.deviceToken = getDeviceToken();
  }
  const { data, error } = await supabase.functions.invoke<{
    signedUrl?: string;
    fileName?: string;
    error?: string;
  }>('team-resources', { body });
  if (error || !data?.signedUrl) {
    throw new Error(data?.error || error?.message || 'تعذر تجهيز رابط تحميل الملف.');
  }
  return { signedUrl: data.signedUrl, fileName: data.fileName || 'resource' };
}

export function useAdminUpsertResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpsertResourceInput) => {
      const { data, error } = await supabase.rpc('admin_upsert_resource', {
        p_id: input.id ?? null,
        p_team_id: input.teamId ?? null,
        p_title: input.title,
        p_description: input.description,
        p_category: input.category,
        p_resource_type: input.resourceType,
        p_url: input.resourceType === 'link' ? (input.url ?? null) : null,
        p_storage_path: input.resourceType === 'file' ? (input.storagePath ?? null) : null,
        p_file_name: input.resourceType === 'file' ? (input.fileName ?? null) : null,
        p_mime_type: input.resourceType === 'file' ? (input.mimeType ?? null) : null,
        p_file_size_bytes: input.resourceType === 'file' ? (input.fileSizeBytes ?? null) : null,
        p_is_pinned: Boolean(input.isPinned),
      });
      if (error) throw error;
      return data as unknown as TeamResource;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-resources'] });
      void qc.invalidateQueries({ queryKey: ['member-resources'] });
    },
  });
}

export function useAdminDeleteResource() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number) => {
      const { data, error } = await supabase.rpc('admin_delete_resource', { p_id: id });
      if (error) throw error;
      if (typeof data === 'string' && data.trim()) {
        await supabase.storage.from('team-resources').remove([data]).catch(() => {});
      }
      return data;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin-resources'] });
      void qc.invalidateQueries({ queryKey: ['member-resources'] });
    },
  });
}

export function useTeamLeadUpsertResource(leadMemberId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: UpsertResourceInput & { teamId: number }) => {
      const token = getDeviceToken();
      if (!token) throw new Error('جلسة الجهاز غير متاحة.');
      const { data, error } = await supabase.rpc('team_lead_upsert_resource', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: input.teamId,
        p_id: input.id ?? null,
        p_title: input.title,
        p_description: input.description,
        p_category: input.category,
        p_resource_type: input.resourceType,
        p_url: input.resourceType === 'link' ? (input.url ?? null) : null,
        p_storage_path: input.resourceType === 'file' ? (input.storagePath ?? null) : null,
        p_file_name: input.resourceType === 'file' ? (input.fileName ?? null) : null,
        p_mime_type: input.resourceType === 'file' ? (input.mimeType ?? null) : null,
        p_file_size_bytes: input.resourceType === 'file' ? (input.fileSizeBytes ?? null) : null,
        p_is_pinned: Boolean(input.isPinned),
      });
      if (error) throw error;
      return data as unknown as TeamResource;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-resources'] });
      void qc.invalidateQueries({ queryKey: ['admin-resources'] });
    },
  });
}

export function useTeamLeadDeleteResource(leadMemberId: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ teamId, id }: { teamId: number; id: number }) => {
      const token = getDeviceToken();
      if (!token) throw new Error('جلسة الجهاز غير متاحة.');
      const { error } = await supabase.rpc('team_lead_delete_resource', {
        p_lead_member_id: leadMemberId,
        p_device_token: token,
        p_team_id: teamId,
        p_id: id,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['member-resources'] });
      void qc.invalidateQueries({ queryKey: ['admin-resources'] });
    },
  });
}
