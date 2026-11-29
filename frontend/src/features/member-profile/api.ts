import { translate } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { getDeviceToken } from '../../store/auth';
import { supabase } from '../../lib/supabase/client';
import { toAppError } from '../../lib/supabase/errors';
import type { MemberCustomField, MemberSelfProfileContext, MemberSelfProfilePatch } from '../../types/db';
import {
  type MemberSelfProfile,
  type ProfileCustomValue,
  type ProfilePatch,
  safeProfileForSession,
} from './profileUtils';

export const MEMBER_SELF_PROFILE_KEY = (memberId: number) => ['member-self-profile', memberId] as const;
export const MEMBER_READINESS_KEY = ['member-readiness'] as const;

type SelfProfileResponse = Partial<MemberSelfProfileContext> & { profile?: Partial<MemberSelfProfile> | null };

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeCustomFields(value: unknown): Record<string, ProfileCustomValue> {
  if (!isRecord(value)) return {};
  const safe: Record<string, ProfileCustomValue> = {};
  for (const [key, item] of Object.entries(value)) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean' || item === null) {
      safe[key] = item;
    }
  }
  return safe;
}

function invalidProfileResponse(reason: string): never {
  console.warn('[member-profile] Invalid profile response', { reason });
  throw new Error(translate('معرفناش نحمّل ملفك دلوقتي، جرّب تاني بعد شوية.'));
}

function normalizeProfile(value: unknown): MemberSelfProfile {
  if (!isRecord(value)) return invalidProfileResponse('response is not an object');
  const profile = isRecord(value.profile) ? value.profile : value;
  const id = Number(profile.id);
  if (!Number.isFinite(id) || typeof profile.email !== 'string' || typeof profile.full_name !== 'string') {
    return invalidProfileResponse('missing required profile fields');
  }
  return {
    id,
    email: profile.email,
    full_name: profile.full_name,
    phone: typeof profile.phone === 'string' ? profile.phone : null,
    residence: typeof profile.residence === 'string' ? profile.residence : null,
    work_conditions: typeof profile.work_conditions === 'string' ? profile.work_conditions : null,
    bio: typeof profile.bio === 'string' ? profile.bio : null,
    device: typeof profile.device === 'string' ? profile.device : null,
    gender: typeof profile.gender === 'string' ? profile.gender : null,
    can_go_alexandria: Boolean(profile.can_go_alexandria),
    custom_fields: normalizeCustomFields(profile.custom_fields),
  };
}

export type MemberSelfProfileResult = {
  profile: MemberSelfProfile;
  custom_fields: MemberCustomField[];
};

export async function fetchMemberSelfProfile(memberId: number, deviceToken = getDeviceToken()): Promise<MemberSelfProfileResult> {
  if (!deviceToken) throw Object.assign(new Error(translate('جلسة الجهاز غير متاحة. سجّل الدخول مرة أخرى.')), { code: 'DEVICE_REQUIRED' });
  const { data, error } = await supabase.rpc('get_member_self_profile', {
    p_member_id: memberId,
    p_device_token: deviceToken,
  });
  if (error) throw toAppError(error, translate('معرفناش نحمّل بيانات ملفك الشخصي.'));
  const response = (isRecord(data) ? data : {}) as SelfProfileResponse;
  const profile = normalizeProfile(response);
  const customFields = Array.isArray(response.custom_fields)
    ? response.custom_fields.filter((field): field is MemberCustomField => isRecord(field) && Number.isFinite(Number(field.id)))
    : [];
  return { profile, custom_fields: customFields.filter((field) => field.is_active !== false) };
}

function sanitizePatch(patch: ProfilePatch): ProfilePatch {
  const clean: ProfilePatch = {};
  if (typeof patch.full_name === 'string') clean.full_name = patch.full_name.trim() || null;
  if (typeof patch.phone === 'string') clean.phone = patch.phone.trim() || null;
  if (typeof patch.residence === 'string') clean.residence = patch.residence.trim() || null;
  if (typeof patch.work_conditions === 'string') clean.work_conditions = patch.work_conditions.trim() || null;
  if (typeof patch.bio === 'string') clean.bio = patch.bio.trim() || null;
  if (typeof patch.device === 'string') clean.device = patch.device.trim() || null;
  if (typeof patch.gender === 'string') clean.gender = patch.gender.trim() || null;
  if (typeof patch.can_go_alexandria === 'boolean') clean.can_go_alexandria = patch.can_go_alexandria;
  if (patch.custom_fields && typeof patch.custom_fields === 'object' && !Array.isArray(patch.custom_fields)) {
    clean.custom_fields = normalizeCustomFields(patch.custom_fields);
  }
  return clean;
}

export async function updateMemberSelfProfile(
  memberId: number,
  patch: ProfilePatch,
  deviceToken = getDeviceToken(),
): Promise<MemberSelfProfile> {
  if (!deviceToken) throw Object.assign(new Error(translate('جلسة الجهاز غير متاحة. سجّل الدخول مرة أخرى.')), { code: 'DEVICE_REQUIRED' });
  const cleanPatch = sanitizePatch(patch);
  const { data, error } = await supabase.rpc('update_member_self_profile', {
    p_member_id: memberId,
    p_device_token: deviceToken,
    p_patch: cleanPatch as MemberSelfProfilePatch,
  });
  if (error) throw toAppError(error, translate('معرفناش نحفظ تعديلات ملفك الشخصي.'));
  return normalizeProfile(data);
}

export function useMemberSelfProfile(memberId: number | null) {
  return useQuery({
    queryKey: memberId ? MEMBER_SELF_PROFILE_KEY(memberId) : ['member-self-profile', 'none'],
    queryFn: () => fetchMemberSelfProfile(memberId as number),
    enabled: memberId !== null,
  });
}

export function useUpdateMemberSelfProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ memberId, patch }: { memberId: number; patch: ProfilePatch }) =>
      updateMemberSelfProfile(memberId, patch),
    onSuccess: (profile, variables) => {
      queryClient.setQueryData(MEMBER_SELF_PROFILE_KEY(variables.memberId), (current: MemberSelfProfileResult | undefined) =>
        current ? { ...current, profile } : current,
      );
      void queryClient.invalidateQueries({ queryKey: ['members'] });
      void queryClient.invalidateQueries({ queryKey: MEMBER_READINESS_KEY });
    },
  });
}

export { safeProfileForSession };
