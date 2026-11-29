-- 0028 — ملف العضو الذاتي الآمن
-- الوصول والتعديل مربوطان بجلسة الجهاز، ولا يعيدان أو يكتبان حقول الإدارة.
BEGIN;

CREATE OR REPLACE FUNCTION public.get_member_self_profile(
  p_member_id BIGINT,
  p_device_token TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_profile JSONB;
  v_custom_definitions JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT pg_catalog.jsonb_build_object(
    'id', m.id,
    'email', m.email,
    'full_name', m.full_name,
    'phone', m.phone,
    'residence', m.residence,
    'work_conditions', m.work_conditions,
    'bio', m.bio,
    'device', m.device,
    'gender', m.gender,
    'can_go_alexandria', m.can_go_alexandria,
    'custom_fields', COALESCE(m.custom_fields, '{}'::jsonb)
  )
  INTO v_profile
  FROM public.members AS m
  WHERE m.id = p_member_id;

  IF v_profile IS NULL THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;

  -- لا نرسل تعريفات الحقول غير النشطة. القيم القديمة داخل profile.custom_fields
  -- تبقى محفوظة حتى لا تحذفها عملية تعديل جزئي لاحقة.
  SELECT COALESCE(
    pg_catalog.jsonb_agg(
      pg_catalog.jsonb_build_object(
        'id', f.id,
        'label', f.label,
        'field_type', f.field_type,
        'options', f.options,
        'placeholder', f.placeholder,
        'show_in_card', f.show_in_card,
        'is_required', f.is_required,
        'sort_order', f.sort_order
      ) ORDER BY f.sort_order, f.id
    ),
    '[]'::jsonb
  )
  INTO v_custom_definitions
  FROM public.member_custom_fields AS f
  WHERE f.is_active;

  RETURN pg_catalog.jsonb_build_object(
    'profile', v_profile,
    'custom_fields', v_custom_definitions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_self_profile(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_self_profile(BIGINT, TEXT) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.update_member_self_profile(
  p_member_id BIGINT,
  p_device_token TEXT,
  p_patch JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_member public.members%ROWTYPE;
  v_profile JSONB;
  v_key TEXT;
  v_value JSONB;
  v_patch_custom JSONB;
  v_custom JSONB;
  v_field RECORD;
  v_field_id BIGINT;
  v_text TEXT;
  v_phone_digits TEXT;
  v_date DATE;
  v_valid BOOLEAN;
  v_object_count BIGINT;
  v_profile_keys CONSTANT TEXT[] := ARRAY[
    'full_name', 'phone', 'residence', 'work_conditions', 'bio',
    'device', 'gender', 'can_go_alexandria', 'custom_fields'
  ];
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  IF p_patch IS NULL OR pg_catalog.jsonb_typeof(p_patch) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_PROFILE_PATCH: التعديل لازم يكون كائن JSON.';
  END IF;
  SELECT count(*) INTO v_object_count FROM pg_catalog.jsonb_object_keys(p_patch);
  IF v_object_count > 20 OR pg_catalog.octet_length(p_patch::text) > 65536 THEN
    RAISE EXCEPTION 'INVALID_PROFILE_PATCH: بيانات التعديل أكبر من الحد المسموح.';
  END IF;

  -- القفل قبل القراءة والتحديث الجزئي يمنع الكتابة فوق تعديل إداري متزامن.
  SELECT m.* INTO v_member
  FROM public.members AS m
  WHERE m.id = p_member_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.';
  END IF;

  -- تحقق من مفاتيح الملف الأساسي؛ البريد وكل الحقول الإدارية للقراءة فقط.
  FOR v_key IN SELECT pg_catalog.jsonb_object_keys(p_patch) LOOP
    IF v_key = 'email' THEN
      RAISE EXCEPTION 'READ_ONLY_PROFILE_FIELD: البريد الإلكتروني للقراءة فقط.';
    END IF;
    IF NOT (v_key = ANY (v_profile_keys)) THEN
      RAISE EXCEPTION 'INVALID_PROFILE_KEY: الحقل % غير مسموح بتعديله.', v_key;
    END IF;
  END LOOP;

  IF p_patch ? 'full_name' THEN
    v_value := p_patch -> 'full_name';
    IF pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الاسم لازم يكون نصاً.';
    END IF;
    v_text := pg_catalog.btrim(v_value #>> '{}');
    IF pg_catalog.char_length(v_text) < 3 OR pg_catalog.char_length(v_text) > 120 THEN
      RAISE EXCEPTION 'INVALID_NAME: الاسم لازم يكون من 3 إلى 120 حرفاً.';
    END IF;
  END IF;

  IF p_patch ? 'phone' THEN
    v_value := p_patch -> 'phone';
    IF v_value = 'null'::jsonb THEN
      v_phone_digits := NULL;
    ELSIF pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PHONE: رقم الهاتف لازم يكون نصاً.';
    ELSE
      v_text := pg_catalog.btrim(v_value #>> '{}');
      IF v_text = '' THEN
        v_phone_digits := NULL;
      ELSE
        IF v_text !~ '^[0-9+(). -]+$' OR pg_catalog.char_length(v_text) > 32 THEN
          RAISE EXCEPTION 'INVALID_PHONE: اكتب رقم هاتف مصري صحيحاً أو اتركه فارغاً.';
        END IF;
        v_phone_digits := pg_catalog.regexp_replace(v_text, '[^0-9]', '', 'g');
        IF v_phone_digits LIKE '00%' THEN
          v_phone_digits := pg_catalog.substr(v_phone_digits, 3);
        END IF;
        IF v_phone_digits ~ '^01[0125][0-9]{8}$' THEN
          v_phone_digits := '20' || pg_catalog.substr(v_phone_digits, 2);
        ELSIF v_phone_digits !~ '^20(10|11|12|15)[0-9]{8}$' THEN
          RAISE EXCEPTION 'INVALID_PHONE: اكتب رقم هاتف مصري صحيحاً أو اتركه فارغاً.';
        END IF;
      END IF;
    END IF;
  END IF;

  IF p_patch ? 'residence' THEN
    v_value := p_patch -> 'residence';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: محل الإقامة لازم يكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 200 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: محل الإقامة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'work_conditions' THEN
    v_value := p_patch -> 'work_conditions';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: ظروف العمل أو الدراسة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 500 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: ظروف العمل أو الدراسة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'bio' THEN
    v_value := p_patch -> 'bio';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النبذة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 2000 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النبذة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'device' THEN
    v_value := p_patch -> 'device';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الأجهزة لازم تكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 120 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الأجهزة أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'gender' THEN
    v_value := p_patch -> 'gender';
    IF v_value <> 'null'::jsonb AND pg_catalog.jsonb_typeof(v_value) <> 'string' THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النوع لازم يكون نصاً.';
    END IF;
    IF v_value <> 'null'::jsonb AND pg_catalog.char_length(pg_catalog.btrim(v_value #>> '{}')) > 40 THEN
      RAISE EXCEPTION 'INVALID_PROFILE_VALUE: النوع أطول من الحد المسموح.';
    END IF;
  END IF;

  IF p_patch ? 'can_go_alexandria'
     AND pg_catalog.jsonb_typeof(p_patch -> 'can_go_alexandria') <> 'boolean' THEN
    RAISE EXCEPTION 'INVALID_PROFILE_VALUE: الجاهزية لازم تكون true أو false.';
  END IF;

  IF p_patch ? 'custom_fields' THEN
    v_patch_custom := p_patch -> 'custom_fields';
    IF pg_catalog.jsonb_typeof(v_patch_custom) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_CUSTOM_FIELDS: الحقول المخصصة لازم تكون كائن JSON.';
    END IF;
    SELECT count(*) INTO v_object_count FROM pg_catalog.jsonb_object_keys(v_patch_custom);
    IF v_object_count > 100 OR pg_catalog.octet_length(v_patch_custom::text) > 65536 THEN
      RAISE EXCEPTION 'INVALID_CUSTOM_FIELDS: بيانات الحقول المخصصة أكبر من الحد المسموح.';
    END IF;

    -- كل مفتاح هنا قيمة معدّلة فقط؛ المفاتيح القديمة (حتى غير النشطة) لا تُحذف.
    FOR v_key IN SELECT pg_catalog.jsonb_object_keys(v_patch_custom) LOOP
      BEGIN
        v_field_id := v_key::BIGINT;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'UNKNOWN_CUSTOM_FIELD: الحقل المخصص % غير متاح.', v_key;
      END;
      SELECT f.id, f.label, f.field_type, f.options, f.is_required
      INTO v_field
      FROM public.member_custom_fields AS f
      WHERE f.id = v_field_id AND f.is_active;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'UNKNOWN_CUSTOM_FIELD: الحقل المخصص % غير متاح.', v_key;
      END IF;

      v_value := v_patch_custom -> v_key;
      IF v_field.is_required AND (
        v_value IS NULL OR v_value = 'null'::jsonb
        OR (pg_catalog.jsonb_typeof(v_value) = 'string' AND pg_catalog.btrim(v_value #>> '{}') = '')
        OR v_value = '[]'::jsonb
      ) THEN
        RAISE EXCEPTION 'REQUIRED_CUSTOM_FIELD: الحقل المخصص «%» مطلوب.', v_field.label;
      END IF;
      IF v_value IS NULL OR v_value = 'null'::jsonb THEN
        CONTINUE;
      END IF;

      v_valid := true;
      IF v_field.field_type = 'short_text' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND pg_catalog.char_length(v_value #>> '{}') <= 500;
      ELSIF v_field.field_type = 'long_text' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND pg_catalog.char_length(v_value #>> '{}') <= 10000;
      ELSIF v_field.field_type = 'number' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'number';
      ELSIF v_field.field_type = 'yes_no' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'boolean';
      ELSIF v_field.field_type = 'select' THEN
        v_valid := pg_catalog.jsonb_typeof(v_value) = 'string'
          AND v_field.options ? (v_value #>> '{}');
      ELSIF v_field.field_type = 'date' THEN
        v_valid := false;
        IF pg_catalog.jsonb_typeof(v_value) = 'string'
           AND v_value #>> '{}' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          BEGIN
            v_date := (v_value #>> '{}')::DATE;
            v_valid := pg_catalog.to_char(v_date, 'YYYY-MM-DD') = (v_value #>> '{}');
          EXCEPTION WHEN OTHERS THEN
            v_valid := false;
          END;
        END IF;
      ELSE
        v_valid := false;
      END IF;

      IF NOT v_valid THEN
        RAISE EXCEPTION 'INVALID_CUSTOM_FIELD_VALUE: قيمة الحقل «%» غير صالحة.', v_field.label;
      END IF;
    END LOOP;
    v_custom := COALESCE(v_member.custom_fields, '{}'::jsonb) || v_patch_custom;
  ELSE
    v_custom := v_member.custom_fields;
  END IF;

  UPDATE public.members AS m
  SET full_name = CASE
        WHEN p_patch ? 'full_name' THEN pg_catalog.btrim(p_patch ->> 'full_name')
        ELSE m.full_name
      END,
      phone = CASE
        WHEN p_patch ? 'phone' THEN v_phone_digits
        ELSE m.phone
      END,
      residence = CASE
        WHEN p_patch ? 'residence' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'residence'), '')
        ELSE m.residence
      END,
      work_conditions = CASE
        WHEN p_patch ? 'work_conditions' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'work_conditions'), '')
        ELSE m.work_conditions
      END,
      bio = CASE
        WHEN p_patch ? 'bio' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'bio'), '')
        ELSE m.bio
      END,
      device = CASE
        WHEN p_patch ? 'device' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'device'), '')
        ELSE m.device
      END,
      gender = CASE
        WHEN p_patch ? 'gender' THEN NULLIF(pg_catalog.btrim(p_patch ->> 'gender'), '')
        ELSE m.gender
      END,
      can_go_alexandria = CASE
        WHEN p_patch ? 'can_go_alexandria' THEN (p_patch ->> 'can_go_alexandria')::BOOLEAN
        ELSE m.can_go_alexandria
      END,
      custom_fields = v_custom
  WHERE m.id = p_member_id;

  SELECT pg_catalog.jsonb_build_object(
    'id', m.id,
    'email', m.email,
    'full_name', m.full_name,
    'phone', m.phone,
    'residence', m.residence,
    'work_conditions', m.work_conditions,
    'bio', m.bio,
    'device', m.device,
    'gender', m.gender,
    'can_go_alexandria', m.can_go_alexandria,
    'custom_fields', COALESCE(m.custom_fields, '{}'::jsonb)
  )
  INTO v_profile
  FROM public.members AS m
  WHERE m.id = p_member_id;

  RETURN v_profile;
END;
$$;

REVOKE ALL ON FUNCTION public.update_member_self_profile(BIGINT, TEXT, JSONB) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_member_self_profile(BIGINT, TEXT, JSONB) TO anon, authenticated;

COMMIT;
