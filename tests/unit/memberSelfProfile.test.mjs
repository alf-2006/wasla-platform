import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMemberProfilePatch,
  formValueFromProfile,
  isAllowedProfilePatchKey,
  mergeSavedProfileIntoForm,
  safeProfileForSession,
  validateMemberProfile,
} from '../../frontend/src/features/member-profile/profileUtils.ts';

const fields = [
  { id: 7, label: 'الكلية', field_type: 'short_text', options: [], placeholder: '', show_in_card: true, is_required: true, is_active: true, sort_order: 1 },
  { id: 8, label: 'نوع الدراسة', field_type: 'select', options: ['انتظام', 'انتساب'], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 2 },
  { id: 9, label: 'متاح مساءً', field_type: 'yes_no', options: [], placeholder: '', show_in_card: true, is_required: true, is_active: true, sort_order: 3 },
  { id: 10, label: 'قديم', field_type: 'short_text', options: [], placeholder: '', show_in_card: true, is_required: true, is_active: false, sort_order: 4 },
];

const profile = {
  id: 42,
  email: 'member@example.com',
  full_name: 'عضو أصلي',
  phone: '01012345678',
  residence: 'القاهرة',
  work_conditions: 'دوام جزئي',
  bio: 'نبذة',
  device: 'لابتوب',
  gender: 'ذكر',
  can_go_alexandria: false,
  custom_fields: { '7': 'حاسبات', '8': 'انتظام', '9': false, '10': 'لا تلمسني' },
};

test('buildMemberProfilePatch sends only dirty personal fields and touched active custom fields', () => {
  const form = formValueFromProfile(profile);
  form.full_name = 'اسم جديد';
  form.custom_fields['7'] = 'هندسة';
  form.custom_fields['8'] = 'انتساب';
  form.custom_fields['10'] = 'محاولة';
  const patch = buildMemberProfilePatch(form, new Set(['full_name', 'custom_fields.7', 'custom_fields.8', 'custom_fields.10']), fields);
  assert.deepEqual(patch, {
    full_name: 'اسم جديد',
    custom_fields: { '7': 'هندسة', '8': 'انتساب' },
  });
  assert.equal('email' in patch, false);
  assert.equal('id' in patch, false);
  assert.equal('completion_rank' in patch, false);
  assert.equal('team_notes' in patch, false);
});

test('buildMemberProfilePatch does not overwrite untouched fields', () => {
  const form = formValueFromProfile(profile);
  const patch = buildMemberProfilePatch(form, new Set(['phone']), fields);
  assert.deepEqual(patch, { phone: '01012345678' });
  assert.equal('custom_fields' in patch, false);
  assert.equal('bio' in patch, false);
});

test('validateMemberProfile enforces full name and active required custom definitions', () => {
  const form = formValueFromProfile(profile);
  form.full_name = '  ';
  form.custom_fields['7'] = '';
  form.custom_fields['9'] = false;
  const errors = validateMemberProfile(form, fields);
  assert.equal(errors.full_name, 'اكتب الاسم الكامل.');
  assert.equal(errors['custom_fields.7'], 'الحقل ده مطلوب.');
  assert.equal(errors['custom_fields.9'], undefined, 'false is a valid yes/no answer');
  assert.equal(errors['custom_fields.10'], undefined, 'inactive definitions are not validated');
});

test('validateMemberProfile rejects invalid select values but accepts numeric zero and false', () => {
  const form = formValueFromProfile(profile);
  form.custom_fields['8'] = 'قيمة غير موجودة';
  const errors = validateMemberProfile(form, fields);
  assert.equal(errors['custom_fields.8'], 'اختار قيمة من القائمة المتاحة.');
  assert.equal(errors['custom_fields.9'], undefined);
});

test('validateMemberProfile enforces name bounds, Egyptian phone, and personal text limits', () => {
  const form = formValueFromProfile(profile);
  form.full_name = 'اب';
  form.phone = '٠١٠١٢٣٤٥٦٧٨';
  form.residence = 'س'.repeat(201);
  const errors = validateMemberProfile(form, fields);
  assert.equal(errors.full_name, 'الاسم لازم يكون من 3 إلى 120 حرفاً.');
  assert.equal(errors.phone, undefined, 'Arabic digits are accepted as an Egyptian phone');
  assert.match(errors.residence, /200/);

  const patch = buildMemberProfilePatch(form, new Set(['phone']), fields);
  assert.equal(patch.phone, '01012345678', 'Arabic phone digits are normalized before sending the patch');

  form.full_name = 'اسم صحيح';
  form.phone = '12345';
  const invalidPhone = validateMemberProfile(form, fields);
  assert.equal(invalidPhone.full_name, undefined);
  assert.equal(invalidPhone.phone, 'رقم الهاتف لازم يكون مصرياً صحيحاً أو اتركه فارغاً.');
});

test('validateMemberProfile validates active custom text, types, and strict dates', () => {
  const customFields = [
    { id: 11, label: 'نص قصير', field_type: 'short_text', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 1 },
    { id: 12, label: 'نص طويل', field_type: 'long_text', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 2 },
    { id: 13, label: 'تاريخ', field_type: 'date', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 3 },
    { id: 14, label: 'رقم', field_type: 'number', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 4 },
    { id: 15, label: 'اختيار نعم أو لا', field_type: 'yes_no', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 5 },
  ];
  const form = formValueFromProfile(profile);
  form.custom_fields = {
    '11': 'س'.repeat(501),
    '12': 'ل'.repeat(10001),
    '13': '2025-02-30',
    '14': '12',
    '15': 'true',
  };
  const errors = validateMemberProfile(form, customFields);
  assert.equal(errors['custom_fields.11'], 'النص القصير لازم يكون نصاً بحد أقصى 500 حرف.');
  assert.equal(errors['custom_fields.12'], 'النص الطويل لازم يكون نصاً بحد أقصى 10000 حرف.');
  assert.equal(errors['custom_fields.13'], 'اكتب تاريخاً صحيحاً بصيغة YYYY-MM-DD.');
  assert.equal(errors['custom_fields.14'], 'اكتب رقم صحيح.');
  assert.equal(errors['custom_fields.15'], 'اختار نعم أو لا.');

  form.custom_fields = { '11': 'تمام', '12': 'نبذة', '13': '2024-02-29', '14': 0, '15': false };
  assert.deepEqual(validateMemberProfile(form, customFields), {});
});

test('validateMemberProfile only requires missing custom fields when they are dirty', () => {
  const form = formValueFromProfile(profile);
  form.custom_fields['7'] = '';
  assert.equal(validateMemberProfile(form, fields, new Set(['full_name']))['custom_fields.7'], undefined);
  assert.equal(validateMemberProfile(form, fields, new Set(['custom_fields.7']))['custom_fields.7'], 'الحقل ده مطلوب.');
});

test('mergeSavedProfileIntoForm updates only submitted fields and preserves other local values', () => {
  const form = formValueFromProfile(profile);
  form.full_name = 'اسم محلي محفوظ';
  form.bio = 'تعديل محلي آخر';
  const saved = { ...profile, full_name: 'اسم من الخادم', bio: 'نبذة من الخادم' };
  const merged = mergeSavedProfileIntoForm(form, saved, { full_name: 'اسم محلي محفوظ' });
  assert.equal(merged.full_name, 'اسم من الخادم');
  assert.equal(merged.bio, 'تعديل محلي آخر');
  assert.equal(merged.custom_fields['7'], 'حاسبات');
});

test('safeProfileForSession keeps only safe profile data and excludes protected fields', () => {
  const safe = safeProfileForSession({
    ...profile,
    completion_rank: 99,
    bonus_infinite: true,
    team_notes: 'admin note',
    work_status: 'inactive',
    unknown_profile_field: 'nope',
  });
  assert.equal(safe.full_name, 'عضو أصلي');
  assert.equal(safe.email, 'member@example.com');
  assert.deepEqual(safe.custom_fields, profile.custom_fields);
  assert.equal('completion_rank' in safe, false);
  assert.equal('bonus_infinite' in safe, false);
  assert.equal('team_notes' in safe, false);
  assert.equal('work_status' in safe, false);
  assert.equal('unknown_profile_field' in safe, false);
});

test('profile patch allowlist excludes protected and unknown keys', () => {
  for (const key of ['full_name', 'phone', 'residence', 'work_conditions', 'bio', 'device', 'gender', 'can_go_alexandria', 'custom_fields']) {
    assert.equal(isAllowedProfilePatchKey(key), true, key);
  }
  for (const key of ['id', 'email', 'completion_rank', 'bonus_infinite', 'work_status', 'team_notes', 'admin_notes', 'scores', 'unknown']) {
    assert.equal(isAllowedProfilePatchKey(key), false, key);
  }
});
