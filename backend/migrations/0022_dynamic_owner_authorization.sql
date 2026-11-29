-- 0022 — Dynamic Owner Authorization & Superuser Bootstrap
-- Wasla Tech: Portability and Dynamic RBAC Architecture
-- Eliminates hardcoded owner UUID dependency; resolves owner status dynamically from public.admin_accounts.

BEGIN;

-- ============================================================================
-- 1. is_admin(): Check if authenticated user has owner or admin role
-- ============================================================================
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid()
      AND a.role IN ('owner', 'admin')
  );
$$;

REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;

-- ============================================================================
-- 2. has_admin_permission(TEXT): Owner has all permissions; admin checks permissions JSONB
-- ============================================================================
CREATE OR REPLACE FUNCTION public.has_admin_permission(p_permission TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_permission = ANY (ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant'])
    THEN EXISTS (
      SELECT 1
      FROM public.admin_accounts AS a
      WHERE a.user_id = auth.uid()
        AND (
          a.role = 'owner'
          OR (
            a.role = 'admin'
            AND a.permissions @> pg_catalog.jsonb_build_object(p_permission, true)
          )
        )
    )
    ELSE false
  END;
$$;

REVOKE ALL ON FUNCTION public.has_admin_permission(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.has_admin_permission(TEXT) TO authenticated;

-- ============================================================================
-- 3. get_admin_access(): Dynamic access profile resolution with full permissions for owner
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_admin_access()
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_email TEXT;
  v_role TEXT;
  v_permissions JSONB;
  v_all_permissions CONSTANT JSONB := '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb;
BEGIN
  IF v_user_id IS NULL THEN
    RETURN pg_catalog.jsonb_build_object('is_admin', false, 'is_owner', false, 'role', NULL, 'email', NULL, 'permissions', '{}'::jsonb);
  END IF;

  SELECT u.email INTO v_email FROM auth.users AS u WHERE u.id = v_user_id;
  SELECT a.role, a.permissions INTO v_role, v_permissions FROM public.admin_accounts AS a WHERE a.user_id = v_user_id;

  IF v_role = 'owner' THEN
    v_permissions := v_all_permissions;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'is_admin', COALESCE(v_role IN ('owner', 'admin'), false),
    'is_owner', COALESCE(v_role = 'owner', false),
    'role', v_role,
    'email', v_email,
    'permissions', COALESCE(v_permissions, '{}'::jsonb)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_admin_access() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_admin_access() TO authenticated;

-- ============================================================================
-- 4. admin_list_accounts(): Caller must be dynamic owner
-- ============================================================================
DROP FUNCTION IF EXISTS public.admin_list_accounts();
CREATE FUNCTION public.admin_list_accounts()
RETURNS TABLE (
  user_id UUID,
  email TEXT,
  role TEXT,
  created_at TIMESTAMPTZ,
  created_by UUID,
  permissions JSONB
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid() AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_ONLY: إدارة الحسابات متاحة للمالك فقط.';
  END IF;

  RETURN QUERY
  SELECT a.user_id, u.email::text, a.role, a.created_at, a.created_by, a.permissions
  FROM public.admin_accounts AS a
  JOIN auth.users AS u ON u.id = a.user_id
  ORDER BY CASE WHEN a.role = 'owner' THEN 0 ELSE 1 END, pg_catalog.lower(u.email);
END;
$$;

REVOKE ALL ON FUNCTION public.admin_list_accounts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_accounts() TO authenticated;

-- ============================================================================
-- 5. admin_add_account(p_email TEXT): Caller must be dynamic owner
-- ============================================================================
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
  v_permissions CONSTANT JSONB := '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb;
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

-- ============================================================================
-- 6. admin_update_permissions(UUID, JSONB): Dynamic owner caller; owner target immutable
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_update_permissions(p_user_id UUID, p_permissions JSONB)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_changed UUID;
  v_keys CONSTANT TEXT[] := ARRAY['dashboard', 'members', 'tasks', 'ranking', 'notes', 'announcements', 'whatsapp', 'ai_assistant'];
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
     OR NOT (p_permissions ?& v_keys)
     OR p_permissions - v_keys <> '{}'::jsonb
     OR EXISTS (SELECT 1 FROM pg_catalog.unnest(v_keys) AS k WHERE pg_catalog.jsonb_typeof(p_permissions -> k) <> 'boolean') THEN
    RAISE EXCEPTION 'INVALID_PERMISSIONS: اختر صلاحية صحيحة لكل قسم.';
  END IF;

  UPDATE public.admin_accounts AS a
  SET permissions = p_permissions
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

-- ============================================================================
-- 7. admin_remove_account(UUID): Role revocation function (removes admin role in database)
-- ============================================================================
CREATE OR REPLACE FUNCTION public.admin_remove_account(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_deleted UUID;
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = auth.uid() AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_ONLY: حذف المشرفين متاح للمالك فقط.';
  END IF;

  IF p_user_id IS NULL OR EXISTS (
    SELECT 1 FROM public.admin_accounts AS a
    WHERE a.user_id = p_user_id AND a.role = 'owner'
  ) THEN
    RAISE EXCEPTION 'OWNER_IMMUTABLE: مينفعش حذف مالك النظام.';
  END IF;

  DELETE FROM public.admin_accounts AS a
  WHERE a.user_id = p_user_id AND a.role = 'admin'
  RETURNING a.user_id INTO v_deleted;

  IF v_deleted IS NULL THEN
    RAISE EXCEPTION 'ADMIN_NOT_FOUND: حساب المشرف ده مش موجود.';
  END IF;

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_remove_account(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_remove_account(UUID) TO authenticated;

-- ============================================================================
-- 8. provision_initial_system_owner(UUID): Superuser-only bootstrap function
-- ============================================================================
CREATE OR REPLACE FUNCTION public.provision_initial_system_owner(p_user_id UUID)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_user_exists BOOLEAN;
  v_owner_exists BOOLEAN;
  v_all_permissions CONSTANT JSONB := '{"dashboard":true,"members":true,"tasks":true,"ranking":true,"notes":true,"announcements":true,"whatsapp":true,"ai_assistant":true}'::jsonb;
BEGIN
  -- Serialize concurrent bootstrap executions at the transaction level
  PERFORM pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext('wasla_owner_bootstrap'));

  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'INVALID_USER_ID: معرّف المستخدم مطلوب.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM auth.users AS u WHERE u.id = p_user_id
  ) INTO v_user_exists;

  IF NOT v_user_exists THEN
    RAISE EXCEPTION 'USER_NOT_FOUND: المستخدم غير موجود في سجلات الدخول.';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.admin_accounts AS a WHERE a.role = 'owner'
  ) INTO v_owner_exists;

  IF v_owner_exists THEN
    RAISE EXCEPTION 'OWNER_ALREADY_EXISTS: يوجد مالك مسجل بالفعل للنظام. لا يمكن تهيئة مالك إضافي.';
  END IF;

  INSERT INTO public.admin_accounts (user_id, role, created_at, created_by, permissions)
  VALUES (p_user_id, 'owner', pg_catalog.now(), NULL, v_all_permissions)
  ON CONFLICT (user_id) DO UPDATE
  SET role = 'owner', created_by = NULL, permissions = v_all_permissions;

  RETURN true;
END;
$$;

-- Complete PostgREST lockout: blocks anon, authenticated, and service_role tokens
REVOKE ALL ON FUNCTION public.provision_initial_system_owner(UUID) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.provision_initial_system_owner(UUID) TO postgres;

COMMIT;
