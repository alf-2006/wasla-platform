-- ========================================================
-- 0026_team_targeting.sql
-- إسناد المهام وإرسال الإعلانات لفرق داخلية (0025).
--
-- التصميم (متوافق مع كل الكود القائم):
-- * المهام: عمود جديد tasks.target_team_ids يحفظ الفرق المستهدفة،
--   و assigned_to يفضل كما هو (قائمة أعضاء أو 'ALL') — فكل الدوال
--   الحالية (get_member_tasks / submit_task_status / الترتيب /
--   واتساب / المساعد) تشتغل من غير تعديل.
-- * الإعلانات: target_audience = {type:'specific', member_ids:[...], team_ids:[...]}
--   فالدوال الحالية (get_member_announcements / stats / details) تقرأ
--   member_ids كما هي.
-- * الخادم هو المرجع: Trigger يضيف أعضاء الفرق المختارة وقت الإنشاء
--   أو عند إضافة فريق جديد للاستهداف.
-- * مزامنة حيّة: عضو اتضاف لفريق ← تنزل له مهام الفريق المفتوحة
--   والإعلانات السارية. عضو اتشال من فريق ← تتشال منه مهام الفريق
--   اللي لسه ما اشتغلش عليها (pending بدون ملاحظة/رابط) وإعلانات
--   الفريق السارية — إلا لو لسه في فريق تاني مستهدف بنفس المهمة/الإعلان.
-- * مسح فريق لا يسحب أي مهمة أو إعلان من حد؛ بيتشال رقمه من الاستهداف بس.
-- الملف آمن لإعادة التشغيل.
-- ========================================================
BEGIN;

-- 1) عمود الفرق المستهدفة على المهام ----------------------------
ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS target_team_ids BIGINT[] NOT NULL DEFAULT '{}'::BIGINT[];

CREATE INDEX IF NOT EXISTS tasks_target_team_ids_gin
  ON public.tasks USING gin (target_team_ids);

-- 2) دوال مساعدة داخلية (غير مكشوفة للعملاء) ----------------------
CREATE OR REPLACE FUNCTION public.internal_team_member_ids(p_team_ids BIGINT[])
RETURNS BIGINT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT tm.member_id ORDER BY tm.member_id), ARRAY[]::BIGINT[])
  FROM public.internal_team_members AS tm
  WHERE tm.team_id = ANY (coalesce(p_team_ids, ARRAY[]::BIGINT[]));
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_ids(BIGINT[]) FROM PUBLIC, anon, authenticated;

-- أرقام فرق صالحة فقط، بدون تكرار ومرتبة
CREATE OR REPLACE FUNCTION public.normalize_internal_team_ids(p_team_ids BIGINT[])
RETURNS BIGINT[]
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT coalesce(pg_catalog.array_agg(DISTINCT x ORDER BY x), ARRAY[]::BIGINT[])
  FROM pg_catalog.unnest(coalesce(p_team_ids, ARRAY[]::BIGINT[])) AS x
  WHERE EXISTS (SELECT 1 FROM public.internal_teams AS t WHERE t.id = x);
$$;
REVOKE ALL ON FUNCTION public.normalize_internal_team_ids(BIGINT[]) FROM PUBLIC, anon, authenticated;

-- هل موعد المهمة لسه مفتوح؟ (تاريخ فقط = لآخر اليوم بتوقيت القاهرة)
CREATE OR REPLACE FUNCTION public.task_deadline_open(p_has_deadline BOOLEAN, p_deadline TEXT)
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SET search_path = ''
AS $$
BEGIN
  IF NOT coalesce(p_has_deadline, false) OR coalesce(pg_catalog.btrim(p_deadline), '') = '' THEN
    RETURN true;
  END IF;
  IF p_deadline ~ '^\d{4}-\d{2}-\d{2}$' THEN
    RETURN ((p_deadline::DATE + 1)::TIMESTAMP AT TIME ZONE 'Africa/Cairo') > pg_catalog.now();
  END IF;
  RETURN p_deadline::TIMESTAMPTZ > pg_catalog.now();
EXCEPTION WHEN OTHERS THEN
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.task_deadline_open(BOOLEAN, TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.jsonb_id_list_has(p_list JSONB, p_id BIGINT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
SET search_path = ''
AS $$
  SELECT pg_catalog.jsonb_typeof(p_list) = 'array'
     AND (p_list ? p_id::TEXT OR p_list @> pg_catalog.to_jsonb(p_id));
$$;
REVOKE ALL ON FUNCTION public.jsonb_id_list_has(JSONB, BIGINT) FROM PUBLIC, anon, authenticated;

-- 3) المهام: توسيع الفرق المستهدفة لأعضاء -------------------------
CREATE OR REPLACE FUNCTION public.tasks_apply_team_targets()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_ids BIGINT[];
  v_assigned JSONB;
  v_tracking JSONB;
  v_new_teams BIGINT[];
BEGIN
  NEW.target_team_ids := public.normalize_internal_team_ids(NEW.target_team_ids);

  -- "كل الفريق" تغطي الكل — مفيش داعي لفرق
  IF NEW.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT) THEN
    NEW.target_team_ids := ARRAY[]::BIGINT[];
    RETURN NEW;
  END IF;
  IF pg_catalog.cardinality(NEW.target_team_ids) = 0 THEN
    RETURN NEW;
  END IF;

  -- عند التعديل: نوسّع الفرق الجديدة فقط (مسح فريق من الاستهداف لا يضيف حد)
  IF TG_OP = 'UPDATE' THEN
    SELECT coalesce(pg_catalog.array_agg(x), ARRAY[]::BIGINT[]) INTO v_new_teams
    FROM pg_catalog.unnest(NEW.target_team_ids) AS x
    WHERE NOT (x = ANY (coalesce(OLD.target_team_ids, ARRAY[]::BIGINT[])));
  ELSE
    v_new_teams := NEW.target_team_ids;
  END IF;
  IF pg_catalog.cardinality(v_new_teams) = 0 THEN
    RETURN NEW;
  END IF;

  v_ids := public.internal_team_member_ids(v_new_teams);
  v_assigned := CASE WHEN pg_catalog.jsonb_typeof(NEW.assigned_to) = 'array' THEN NEW.assigned_to ELSE '[]'::JSONB END;
  v_tracking := coalesce(NEW.tracking, '{}'::JSONB);

  SELECT coalesce(pg_catalog.jsonb_agg(s.id ORDER BY s.id::BIGINT), '[]'::JSONB)
    INTO NEW.assigned_to
  FROM (
    SELECT DISTINCT e.v AS id
    FROM pg_catalog.jsonb_array_elements_text(v_assigned) AS e(v)
    WHERE e.v ~ '^\d+$'
    UNION
    SELECT x::TEXT FROM pg_catalog.unnest(v_ids) AS x
  ) AS s;

  SELECT v_tracking || coalesce(pg_catalog.jsonb_object_agg(
           x::TEXT,
           pg_catalog.jsonb_build_object('status', 'pending', 'updated_at', pg_catalog.now(), 'note', '', 'submission_url', '')
         ), '{}'::JSONB)
    INTO NEW.tracking
  FROM pg_catalog.unnest(v_ids) AS x
  WHERE NOT (v_tracking ? x::TEXT);

  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.tasks_apply_team_targets() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_tasks_apply_team_targets ON public.tasks;
CREATE TRIGGER trg_tasks_apply_team_targets
  BEFORE INSERT OR UPDATE OF target_team_ids, assigned_to ON public.tasks
  FOR EACH ROW EXECUTE FUNCTION public.tasks_apply_team_targets();

-- 4) الإعلانات: توسيع team_ids داخل target_audience ----------------
CREATE OR REPLACE FUNCTION public.announcements_apply_team_targets()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_raw BIGINT[];
  v_teams BIGINT[];
  v_old_teams BIGINT[] := ARRAY[]::BIGINT[];
  v_new_teams BIGINT[];
  v_member_ids JSONB;
BEGIN
  IF NEW.target_audience IS NULL OR pg_catalog.jsonb_typeof(NEW.target_audience) <> 'object' THEN
    RETURN NEW;
  END IF;
  IF coalesce(NEW.target_audience ->> 'type', '') <> 'specific' THEN
    NEW.target_audience := NEW.target_audience - 'team_ids';
    RETURN NEW;
  END IF;
  IF NOT (NEW.target_audience ? 'team_ids') THEN
    RETURN NEW;
  END IF;

  SELECT coalesce(pg_catalog.array_agg(e.v::BIGINT), ARRAY[]::BIGINT[]) INTO v_raw
  FROM pg_catalog.jsonb_array_elements_text(
    CASE WHEN pg_catalog.jsonb_typeof(NEW.target_audience -> 'team_ids') = 'array'
         THEN NEW.target_audience -> 'team_ids' ELSE '[]'::JSONB END
  ) AS e(v)
  WHERE e.v ~ '^\d{1,18}$';
  v_teams := public.normalize_internal_team_ids(v_raw);

  IF TG_OP = 'UPDATE' AND pg_catalog.jsonb_typeof(OLD.target_audience -> 'team_ids') = 'array' THEN
    SELECT coalesce(pg_catalog.array_agg(e.v::BIGINT), ARRAY[]::BIGINT[]) INTO v_old_teams
    FROM pg_catalog.jsonb_array_elements_text(OLD.target_audience -> 'team_ids') AS e(v)
    WHERE e.v ~ '^\d{1,18}$';
  END IF;
  SELECT coalesce(pg_catalog.array_agg(x), ARRAY[]::BIGINT[]) INTO v_new_teams
  FROM pg_catalog.unnest(v_teams) AS x
  WHERE NOT (x = ANY (v_old_teams));

  SELECT coalesce(pg_catalog.jsonb_agg(s.id ORDER BY s.id), '[]'::JSONB) INTO v_member_ids
  FROM (
    SELECT DISTINCT e.v::BIGINT AS id
    FROM pg_catalog.jsonb_array_elements_text(
      CASE WHEN pg_catalog.jsonb_typeof(NEW.target_audience -> 'member_ids') = 'array'
           THEN NEW.target_audience -> 'member_ids' ELSE '[]'::JSONB END
    ) AS e(v)
    WHERE e.v ~ '^\d{1,18}$'
    UNION
    SELECT x FROM pg_catalog.unnest(public.internal_team_member_ids(v_new_teams)) AS x
  ) AS s;

  NEW.target_audience := NEW.target_audience
    || pg_catalog.jsonb_build_object('member_ids', v_member_ids, 'team_ids', pg_catalog.to_jsonb(v_teams));
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.announcements_apply_team_targets() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_announcements_apply_team_targets ON public.announcements;
CREATE TRIGGER trg_announcements_apply_team_targets
  BEFORE INSERT OR UPDATE OF target_audience ON public.announcements
  FOR EACH ROW EXECUTE FUNCTION public.announcements_apply_team_targets();

-- 5) مزامنة حيّة مع عضوية الفرق -----------------------------------
CREATE OR REPLACE FUNCTION public.internal_team_member_added_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mid TEXT := NEW.member_id::TEXT;
BEGIN
  UPDATE public.tasks AS t
  SET assigned_to = CASE
        WHEN pg_catalog.jsonb_typeof(t.assigned_to) = 'array' THEN t.assigned_to || pg_catalog.to_jsonb(v_mid)
        ELSE pg_catalog.jsonb_build_array(v_mid)
      END,
      tracking = CASE
        WHEN coalesce(t.tracking, '{}'::JSONB) ? v_mid THEN t.tracking
        ELSE coalesce(t.tracking, '{}'::JSONB) || pg_catalog.jsonb_build_object(
          v_mid,
          pg_catalog.jsonb_build_object('status', 'pending', 'updated_at', pg_catalog.now(), 'note', '', 'submission_url', ''))
      END
  WHERE NEW.team_id = ANY (t.target_team_ids)
    AND t.assigned_to IS DISTINCT FROM pg_catalog.to_jsonb('ALL'::TEXT)
    AND NOT public.jsonb_id_list_has(coalesce(t.assigned_to, '[]'::JSONB), NEW.member_id)
    AND public.task_deadline_open(t.has_deadline, t.deadline_date);

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'member_ids',
        CASE WHEN pg_catalog.jsonb_typeof(a.target_audience -> 'member_ids') = 'array'
             THEN a.target_audience -> 'member_ids' ELSE '[]'::JSONB END || pg_catalog.to_jsonb(NEW.member_id))
  WHERE a.target_audience ->> 'type' = 'specific'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', NEW.team_id)
    AND NOT public.jsonb_id_list_has(coalesce(a.target_audience -> 'member_ids', '[]'::JSONB), NEW.member_id)
    AND a.is_active
    AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now());

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_added_sync() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.internal_team_member_removed_sync()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_mid TEXT := OLD.member_id::TEXT;
BEGIN
  -- مسح الفريق نفسه أو مسح العضو (Cascade): لا نسحب أي تكليف
  IF NOT EXISTS (SELECT 1 FROM public.internal_teams AS t WHERE t.id = OLD.team_id)
     OR NOT EXISTS (SELECT 1 FROM public.members AS m WHERE m.id = OLD.member_id) THEN
    RETURN NULL;
  END IF;

  UPDATE public.tasks AS t
  SET assigned_to = (
        SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
        FROM pg_catalog.jsonb_array_elements(t.assigned_to) AS e(v)
        WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(v_mid)
          AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.member_id)
      ),
      tracking = coalesce(t.tracking, '{}'::JSONB) - v_mid
  WHERE OLD.team_id = ANY (t.target_team_ids)
    AND pg_catalog.jsonb_typeof(t.assigned_to) = 'array'
    AND public.jsonb_id_list_has(t.assigned_to, OLD.member_id)
    AND public.task_deadline_open(t.has_deadline, t.deadline_date)
    -- لسه ما اشتغلش عليها
    AND coalesce(t.tracking -> v_mid ->> 'status', 'pending') = 'pending'
    AND coalesce(t.tracking -> v_mid ->> 'note', '') = ''
    AND coalesce(t.tracking -> v_mid ->> 'submission_url', '') = ''
    -- ومش في فريق تاني مستهدف بنفس المهمة
    AND NOT EXISTS (
      SELECT 1 FROM public.internal_team_members AS tm
      WHERE tm.member_id = OLD.member_id
        AND tm.team_id <> OLD.team_id
        AND tm.team_id = ANY (t.target_team_ids)
    );

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'member_ids', (
          SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
          FROM pg_catalog.jsonb_array_elements(a.target_audience -> 'member_ids') AS e(v)
          WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.member_id)
            AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(v_mid)
        ))
  WHERE a.target_audience ->> 'type' = 'specific'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND pg_catalog.jsonb_typeof(a.target_audience -> 'member_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', OLD.team_id)
    AND public.jsonb_id_list_has(a.target_audience -> 'member_ids', OLD.member_id)
    AND a.is_active
    AND (a.expires_at IS NULL OR a.expires_at > pg_catalog.now())
    AND NOT EXISTS (
      SELECT 1 FROM public.internal_team_members AS tm
      WHERE tm.member_id = OLD.member_id
        AND tm.team_id <> OLD.team_id
        AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', tm.team_id)
    );

  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_member_removed_sync() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_internal_team_member_added_sync ON public.internal_team_members;
CREATE TRIGGER trg_internal_team_member_added_sync
  AFTER INSERT ON public.internal_team_members
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_member_added_sync();

DROP TRIGGER IF EXISTS trg_internal_team_member_removed_sync ON public.internal_team_members;
CREATE TRIGGER trg_internal_team_member_removed_sync
  AFTER DELETE ON public.internal_team_members
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_member_removed_sync();

-- 6) مسح فريق: يتشال رقمه من الاستهداف فقط ------------------------
CREATE OR REPLACE FUNCTION public.internal_team_deleted_cleanup()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  UPDATE public.tasks AS t
  SET target_team_ids = pg_catalog.array_remove(t.target_team_ids, OLD.id)
  WHERE OLD.id = ANY (t.target_team_ids);

  UPDATE public.announcements AS a
  SET target_audience = a.target_audience || pg_catalog.jsonb_build_object(
        'team_ids', (
          SELECT coalesce(pg_catalog.jsonb_agg(e.v), '[]'::JSONB)
          FROM pg_catalog.jsonb_array_elements(a.target_audience -> 'team_ids') AS e(v)
          WHERE e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.id)
            AND e.v IS DISTINCT FROM pg_catalog.to_jsonb(OLD.id::TEXT)
        ))
  WHERE pg_catalog.jsonb_typeof(a.target_audience -> 'team_ids') = 'array'
    AND public.jsonb_id_list_has(a.target_audience -> 'team_ids', OLD.id);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.internal_team_deleted_cleanup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_internal_team_deleted_cleanup ON public.internal_teams;
CREATE TRIGGER trg_internal_team_deleted_cleanup
  AFTER DELETE ON public.internal_teams
  FOR EACH ROW EXECUTE FUNCTION public.internal_team_deleted_cleanup();

-- 7) بوابة العضو: أسماء فرق المهمة اللي العضو فيها -----------------
CREATE OR REPLACE FUNCTION public.get_member_tasks(p_member_id BIGINT, p_device_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_tasks JSONB;
BEGIN
  PERFORM public.assert_member_device(p_member_id, p_device_token);

  SELECT COALESCE(jsonb_agg(
    jsonb_build_object(
      'id', t.id,
      'created_at', t.created_at,
      'title', t.title,
      'description', t.description,
      'has_deadline', t.has_deadline,
      'deadline_date', t.deadline_date,
      'assigned_to', jsonb_build_array(p_member_id::TEXT),
      'tracking', CASE
        WHEN COALESCE(t.tracking, '{}'::jsonb) ? p_member_id::TEXT
        THEN jsonb_build_object(p_member_id::TEXT, t.tracking -> p_member_id::TEXT)
        ELSE '{}'::jsonb
      END,
      'bonus_points', COALESCE(t.bonus_points, 0),
      'team_names', COALESCE((
        SELECT jsonb_agg(it.name ORDER BY lower(it.name))
        FROM public.internal_teams AS it
        JOIN public.internal_team_members AS itm
          ON itm.team_id = it.id AND itm.member_id = p_member_id
        WHERE it.id = ANY (COALESCE(t.target_team_ids, ARRAY[]::BIGINT[]))
      ), '[]'::jsonb)
    ) ORDER BY t.created_at DESC, t.id DESC
  ), '[]'::jsonb)
  INTO v_tasks
  FROM public.tasks AS t
  WHERE t.assigned_to = pg_catalog.to_jsonb('ALL'::TEXT)
    OR CASE
      WHEN jsonb_typeof(t.assigned_to) = 'array' THEN EXISTS (
        SELECT 1
        FROM jsonb_array_elements_text(t.assigned_to) AS assigned(member_id)
        WHERE assigned.member_id = p_member_id::TEXT
      )
      ELSE false
    END;

  RETURN v_tasks;
END;
$$;
REVOKE ALL ON FUNCTION public.get_member_tasks(BIGINT, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_tasks(BIGINT, TEXT) TO anon, authenticated;

COMMIT;
