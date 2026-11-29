import { isValidEgyptianPhone, normalizeArabicDigits } from '../../lib/validators.ts';
import type { MemberCustomField, MemberSelfProfile as DbMemberSelfProfile, MemberSelfProfilePatch } from '../../types/db';

export type ProfileCustomValue = string | number | boolean | null;

export type MemberSelfProfile = DbMemberSelfProfile;

export type ProfileFormValue = {
  full_name: string;
  phone: string;
  residence: string;
  work_conditions: string;
  bio: string;
  device: string;
  gender: string;
  can_go_alexandria: boolean;
  custom_fields: Record<string, ProfileCustomValue>;
};

export const PROFILE_EDITABLE_FIELDS = [
  'full_name',
  'phone',
  'residence',
  'work_conditions',
  'bio',
  'device',
  'gender',
  'can_go_alexandria',
  'custom_fields',
] as const;

export type ProfileEditableField = (typeof PROFILE_EDITABLE_FIELDS)[number];
export type ProfilePatch = {
  full_name?: MemberSelfProfilePatch['full_name'] | null;
  phone?: MemberSelfProfilePatch['phone'] | null;
  residence?: MemberSelfProfilePatch['residence'] | null;
  work_conditions?: MemberSelfProfilePatch['work_conditions'] | null;
  bio?: MemberSelfProfilePatch['bio'] | null;
  device?: MemberSelfProfilePatch['device'] | null;
  gender?: MemberSelfProfilePatch['gender'] | null;
  can_go_alexandria?: MemberSelfProfilePatch['can_go_alexandria'];
  custom_fields?: MemberSelfProfilePatch['custom_fields'];
};

const PERSONAL_FIELD_NAMES = new Set<string>(PROFILE_EDITABLE_FIELDS);
const PERSONAL_TEXT_LIMITS = {
  residence: 200,
  work_conditions: 500,
  bio: 2000,
  device: 120,
  gender: 40,
} as const;

function textLength(value: string): number {
  return Array.from(value).length;
}

function cleanText(value: string): string | null {
  const clean = value.trim();
  return clean || null;
}

function cleanPhone(value: string): string | null {
  const clean = normalizeArabicDigits(value.trim());
  return clean || null;
}

export function formValueFromProfile(profile: MemberSelfProfile): ProfileFormValue {
  return {
    full_name: profile.full_name ?? '',
    phone: profile.phone ?? '',
    residence: profile.residence ?? '',
    work_conditions: profile.work_conditions ?? '',
    bio: profile.bio ?? '',
    device: profile.device ?? '',
    gender: profile.gender ?? '',
    can_go_alexandria: Boolean(profile.can_go_alexandria),
    custom_fields: { ...profile.custom_fields },
  };
}

/** Merge only fields returned by a successful patch, preserving any local form values outside that patch. */
export function mergeSavedProfileIntoForm(
  current: ProfileFormValue,
  savedProfile: MemberSelfProfile,
  patch: ProfilePatch,
): ProfileFormValue {
  const saved = formValueFromProfile(savedProfile);
  const next: ProfileFormValue = {
    ...current,
    custom_fields: { ...current.custom_fields },
  };
  if (Object.prototype.hasOwnProperty.call(patch, 'full_name')) next.full_name = saved.full_name;
  if (Object.prototype.hasOwnProperty.call(patch, 'phone')) next.phone = saved.phone;
  if (Object.prototype.hasOwnProperty.call(patch, 'residence')) next.residence = saved.residence;
  if (Object.prototype.hasOwnProperty.call(patch, 'work_conditions')) next.work_conditions = saved.work_conditions;
  if (Object.prototype.hasOwnProperty.call(patch, 'bio')) next.bio = saved.bio;
  if (Object.prototype.hasOwnProperty.call(patch, 'device')) next.device = saved.device;
  if (Object.prototype.hasOwnProperty.call(patch, 'gender')) next.gender = saved.gender;
  if (Object.prototype.hasOwnProperty.call(patch, 'can_go_alexandria')) next.can_go_alexandria = saved.can_go_alexandria;
  if (patch.custom_fields && typeof patch.custom_fields === 'object') {
    for (const key of Object.keys(patch.custom_fields)) {
      if (Object.prototype.hasOwnProperty.call(saved.custom_fields, key)) {
        next.custom_fields[key] = saved.custom_fields[key];
      }
    }
  }
  return next;
}

/** Build a server patch from touched keys only; unknown/protected keys never leave the client. */
export function buildMemberProfilePatch(
  form: ProfileFormValue,
  dirtyFields: ReadonlySet<string>,
  activeFields: readonly MemberCustomField[] = [],
): ProfilePatch {
  const patch: ProfilePatch = {};
  for (const field of PROFILE_EDITABLE_FIELDS) {
    if (!dirtyFields.has(field)) continue;
    if (field === 'custom_fields') continue;
    if (field === 'full_name') patch.full_name = cleanText(form.full_name);
    if (field === 'phone') patch.phone = cleanPhone(form.phone);
    if (field === 'residence') patch.residence = cleanText(form.residence);
    if (field === 'work_conditions') patch.work_conditions = cleanText(form.work_conditions);
    if (field === 'bio') patch.bio = cleanText(form.bio);
    if (field === 'device') patch.device = cleanText(form.device);
    if (field === 'gender') patch.gender = cleanText(form.gender);
    if (field === 'can_go_alexandria') patch.can_go_alexandria = form.can_go_alexandria;
  }

  const customDirtyFields = new Set(
    [...dirtyFields]
      .filter((key) => key.startsWith('custom_fields.'))
      .map((key) => key.slice('custom_fields.'.length)),
  );
  if (customDirtyFields.size > 0) {
    const activeIds = new Set(activeFields.filter((field) => field.is_active !== false).map((field) => String(field.id)));
    const customPatch: Record<string, ProfileCustomValue> = {};
    for (const key of customDirtyFields) {
      if (activeIds.has(key)) customPatch[key] = form.custom_fields[key] ?? null;
    }
    patch.custom_fields = customPatch;
  }
  return patch;
}

function hasValue(value: ProfileCustomValue | undefined): boolean {
  return value !== undefined && value !== null && !(typeof value === 'string' && value.trim() === '');
}

function isValidISODate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split('-').map(Number);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

export type ProfileValidationErrors = Record<string, string>;

export function validateMemberProfile(
  form: ProfileFormValue,
  activeFields: readonly MemberCustomField[] = [],
  dirtyFields?: ReadonlySet<string>,
): ProfileValidationErrors {
  const errors: ProfileValidationErrors = {};
  const fullName = form.full_name.trim();
  if (!fullName) errors.full_name = 'اكتب الاسم الكامل.';
  else if (textLength(fullName) < 3 || textLength(fullName) > 120) errors.full_name = 'الاسم لازم يكون من 3 إلى 120 حرفاً.';

  if (form.phone.trim() && !isValidEgyptianPhone(form.phone)) {
    errors.phone = 'رقم الهاتف لازم يكون مصرياً صحيحاً أو اتركه فارغاً.';
  } else if (textLength(normalizeArabicDigits(form.phone.trim())) > 32) {
    errors.phone = 'رقم الهاتف أطول من الحد المسموح.';
  }

  for (const [key, maxLength] of Object.entries(PERSONAL_TEXT_LIMITS)) {
    const value = form[key as keyof typeof PERSONAL_TEXT_LIMITS];
    if (typeof value === 'string' && value.trim() && textLength(value.trim()) > maxLength) {
      errors[key] = `${key === 'residence' ? 'محل الإقامة' : key === 'work_conditions' ? 'ظروف العمل' : key === 'bio' ? 'النبذة' : key === 'device' ? 'الجهاز' : 'النوع'} أطول من ${maxLength} حرفاً.`;
    }
  }

  for (const field of activeFields) {
    if (field.is_active === false) continue;
    const key = `custom_fields.${field.id}`;
    const value = form.custom_fields[String(field.id)];
    if (field.is_required && !hasValue(value) && (dirtyFields === undefined || dirtyFields.has(key))) {
      errors[key] = 'الحقل ده مطلوب.';
      continue;
    }
    if (!hasValue(value)) continue;
    if (field.field_type === 'short_text' && (typeof value !== 'string' || textLength(value) > 500)) {
      errors[key] = 'النص القصير لازم يكون نصاً بحد أقصى 500 حرف.';
    } else if (field.field_type === 'long_text' && (typeof value !== 'string' || textLength(value) > 10000)) {
      errors[key] = 'النص الطويل لازم يكون نصاً بحد أقصى 10000 حرف.';
    } else if (field.field_type === 'select' && (typeof value !== 'string' || !field.options.includes(value))) {
      errors[key] = 'اختار قيمة من القائمة المتاحة.';
    } else if (field.field_type === 'number' && (typeof value !== 'number' || !Number.isFinite(value))) {
      errors[key] = 'اكتب رقم صحيح.';
    } else if (field.field_type === 'yes_no' && typeof value !== 'boolean') {
      errors[key] = 'اختار نعم أو لا.';
    } else if (field.field_type === 'date' && (typeof value !== 'string' || !isValidISODate(value))) {
      errors[key] = 'اكتب تاريخاً صحيحاً بصيغة YYYY-MM-DD.';
    }
  }
  return errors;
}

/** Defensive response filtering used before merging RPC data into the local member session. */
export function safeProfileForSession(profile: Partial<MemberSelfProfile>): Partial<MemberSelfProfile> {
  const safe: Partial<MemberSelfProfile> = {};
  if (profile.full_name !== undefined) safe.full_name = profile.full_name;
  if (profile.phone !== undefined) safe.phone = profile.phone;
  if (profile.residence !== undefined) safe.residence = profile.residence;
  if (profile.work_conditions !== undefined) safe.work_conditions = profile.work_conditions;
  if (profile.bio !== undefined) safe.bio = profile.bio;
  if (profile.device !== undefined) safe.device = profile.device;
  if (profile.gender !== undefined) safe.gender = profile.gender;
  if (profile.can_go_alexandria !== undefined) safe.can_go_alexandria = profile.can_go_alexandria;
  if (profile.email !== undefined) safe.email = profile.email;
  if (profile.id !== undefined) safe.id = profile.id;
  if (profile.custom_fields && typeof profile.custom_fields === 'object' && !Array.isArray(profile.custom_fields)) {
    safe.custom_fields = { ...profile.custom_fields };
  }
  return safe;
}

export function isAllowedProfilePatchKey(key: string): boolean {
  return PERSONAL_FIELD_NAMES.has(key);
}
