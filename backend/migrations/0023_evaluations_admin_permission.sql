-- 0023 — Evaluations First-Class Admin Permission & Backward Compatibility
-- Wasla Tech: Elevate member evaluations to a first-class admin permission option.
-- Backward compatible with ranking, notes, and members permissions.

BEGIN;

-- 1. Update check constraint on public.admin_accounts to allow 'evaluations' and 'member_info'
ALTER TABLE public.admin_accounts
  DROP CONSTRAINT IF EXISTS admin_accounts_permissions_valid;

ALTER TABLE public.admin_accounts
  ADD CONSTRAINT admin_accounts_permissions_valid CHECK (
    jsonb_typeof(permissions) = 'object'
    AND (permissions ? 'dashboard') AND NOT (jsonb_typeof(permissions -> 'dashboard') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'members') AND NOT (jsonb_typeof(permissions -> 'members') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'tasks') AND NOT (jsonb_typeof(permissions -> 'tasks') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'ranking') AND NOT (jsonb_typeof(permissions -> 'ranking') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'notes') AND NOT (jsonb_typeof(permissions -> 'notes') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'announcements') AND NOT (jsonb_typeof(permissions -> 'announcements') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'whatsapp') AND NOT (jsonb_typeof(permissions -> 'whatsapp') IS DISTINCT FROM 'boolean')
    AND (permissions ? 'ai_assistant') AND NOT (jsonb_typeof(permissions -> 'ai_assistant') IS DISTINCT FROM 'boolean')
    AND (NOT (permissions ? 'evaluations') OR NOT (jsonb_typeof(permissions -> 'evaluations') IS DISTINCT FROM 'boolean'))
    AND (NOT (permissions ? 'member_info') OR NOT (jsonb_typeof(permissions -> 'member_info') IS DISTINCT FROM 'boolean'))
    AND ((permissions - ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant', 'evaluations', 'member_info']) = '{}'::jsonb)
  );

-- 2. has_admin_permission(TEXT): Add evaluations & member_info to permission array
CREATE OR REPLACE FUNCTION public.has_admin_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_permission = ANY (ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant', 'evaluations', 'member_info'])
    THEN EXISTS (
      SELECT 1
      FROM public.admin_accounts AS a
      WHERE a.user_id = auth.uid()
        AND (
          a.role = 'owner'
          OR (
            a.role = 'admin'
            AND (
              a.permissions @> pg_catalog.jsonb_build_object(p_permission, true)
              OR (
                p_permission = 'evaluations'
                AND (
                  a.permissions @> '{"ranking":true}'::jsonb
                  OR a.permissions @> '{"notes":true}'::jsonb
                  OR a.permissions @> '{"members":true}'::jsonb
                )
              )
              OR (
                p_permission = 'member_info'
                AND a.permissions @> '{"members":true}'::jsonb
              )
            )
          )
        )
    )
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.has_admin_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(TEXT) TO authenticated;

-- 3. admin_add_account(p_email TEXT): include evaluations:true in default permissions
CREATE OR REPLACE FUNCTION public.admin_add_account(p_email TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_email TEXT := pg_catalog.lower(pg_catalog.btrim(COALESCE(p_email, '')));
  v_user_id UUID;
  v_created_at TIMESTAMPTZ;
  v_permissions CONSTANT JSONB := '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"announcements":true,"whatsapp":true,"ai_assistant":true,"evaluations":true}'::jsonb;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid() AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_ONLY: إضافة المشرفين متاحة للمالك فقط.';
  END IF;

  IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' THEN
    RAISE EXCEPTION 'INVALID_EMAIL: اكتب بريد إلكتروني صحيح.';
  END IF;

  SELECT u.id INTO v_user_id FROM auth.users AS u WHERE pg_catalog.lower(u.email) = v_email LIMIT 1;
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'ADMIN_USER_NOT_FOUND: لازم الحساب يسجل في النظام أولاً قبل إضافته كمشرف.';
  END IF;

  IF EXISTS (SELECT 1 FROM public.admin_accounts AS a WHERE a.user_id = v_user_id) THEN
    RAISE EXCEPTION 'ALREADY_ADMIN: الحساب مضاف للإدارة بالفعل.';
  END IF;

  INSERT INTO public.admin_accounts (user_id, role, created_by, permissions)
  VALUES (v_user_id, 'admin', auth.uid(), v_permissions)
  RETURNING created_at INTO v_created_at;

  RETURN pg_catalog.jsonb_build_object(
    'user_id', v_user_id,
    'email', v_email,
    'role', 'admin',
    'created_at', v_created_at,
    'created_by', auth.uid(),
    'permissions', v_permissions
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_add_account(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_add_account(TEXT) TO authenticated;

-- 4. admin_update_permissions(UUID, JSONB): accept evaluations key
CREATE OR REPLACE FUNCTION public.admin_update_permissions(p_user_id UUID, p_permissions JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed UUID;
  v_required_keys CONSTANT TEXT[] := ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant'];
  v_all_known_keys CONSTANT TEXT[] := ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant', 'evaluations', 'member_info'];
  v_sanitized JSONB;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid() AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_ONLY: تعديل الصلاحيات متاح للمالك فقط.';
  END IF;

  IF p_user_id IS NULL OR EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = p_user_id AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_IMMUTABLE: صلاحيات مالك النظام ثابتة.';
  END IF;

  IF p_permissions IS NULL
     OR pg_catalog.jsonb_typeof(p_permissions) <> 'object'
     OR NOT (p_permissions ?& v_required_keys)
     OR p_permissions - v_all_known_keys <> '{}'::jsonb
     OR EXISTS (
       SELECT 1 FROM pg_catalog.jsonb_each(p_permissions) AS kv
       WHERE kv.key = ANY(v_all_known_keys) AND pg_catalog.jsonb_typeof(kv.value) <> 'boolean'
     ) THEN
    RAISE EXCEPTION 'INVALID_PERMISSIONS: اختر صلاحية صحيحة لكل قسم.';
  END IF;

  v_sanitized := p_permissions;
  IF NOT (v_sanitized ? 'evaluations') THEN
    v_sanitized := v_sanitized || pg_catalog.jsonb_build_object(
      'evaluations',
      COALESCE((v_sanitized ->> 'ranking')::boolean, false)
      OR COALESCE((v_sanitized ->> 'notes')::boolean, false)
      OR COALESCE((v_sanitized ->> 'members')::boolean, false)
    );
  END IF;

  UPDATE public.admin_accounts AS a
  SET permissions = v_sanitized
  WHERE a.user_id = p_user_id AND a.role = 'admin'
  RETURNING a.user_id INTO v_changed;

  IF v_changed IS NULL THEN
    RAISE EXCEPTION 'ADMIN_NOT_FOUND: حساب المشرف ده مش موجود.';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_permissions(UUID, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_permissions(UUID, JSONB) TO authenticated;

-- 5. RLS Policy on member_evaluations
DROP POLICY IF EXISTS "Admins manage member evaluations" ON public.member_evaluations;
CREATE POLICY "Admins manage member evaluations"
ON public.member_evaluations
FOR ALL
TO authenticated
USING (
  public.is_admin()
  AND (
    public.has_admin_permission('evaluations')
    OR public.has_admin_permission('ranking')
    OR public.has_admin_permission('notes')
    OR public.has_admin_permission('members')
  )
)
WITH CHECK (
  public.is_admin()
  AND (
    public.has_admin_permission('evaluations')
    OR public.has_admin_permission('ranking')
    OR public.has_admin_permission('notes')
    OR public.has_admin_permission('members')
  )
);

-- 6. Backfill existing owner & admin permissions
UPDATE public.admin_accounts
SET permissions = permissions || '{"evaluations": true}'::jsonb
WHERE role = 'owner' AND NOT (permissions ? 'evaluations');

UPDATE public.admin_accounts
SET permissions = permissions || '{"evaluations": false}'::jsonb
WHERE role = 'admin' AND NOT (permissions ? 'evaluations');

COMMIT;
