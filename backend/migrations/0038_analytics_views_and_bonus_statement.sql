-- ============================================================================
-- 0038_analytics_views_and_bonus_statement.sql
-- V4 Feature 7: Team Analytics Comparison & Per-Member Bonus Ledger Statement
--   • public.v_team_analytics (WITH security_invoker = true, anti-fanout CTEs)
--   • public.get_team_analytics() (permission-aware admin RPC)
--   • public.get_member_bonus_statement() (chronological running-balance ledger
--     accessible to authorized admins OR device-verified member for own rows)
-- ============================================================================
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';

-- ============================================================================
-- 1. SECURITY INVOKER View: public.v_team_analytics (Zero Cartesian Fan-Out)
-- ============================================================================
CREATE OR REPLACE VIEW public.v_team_analytics
WITH (security_invoker = true) AS
SELECT
  t.id AS team_id,
  t.name AS team_name,
  t.lead_member_id,
  COALESCE(lm.full_name, '') AS lead_name,
  pg_catalog.count(DISTINCT tm.member_id)::INT AS member_count,
  pg_catalog.count(DISTINCT tm.member_id) FILTER (
    WHERE COALESCE(m.work_status, 'active') <> 'inactive'
  )::INT AS active_member_count,
  pg_catalog.count(DISTINCT tm.member_id) FILTER (
    WHERE COALESCE(lv.is_on_leave, false)
  )::INT AS on_leave_count,
  COALESCE(pg_catalog.sum(ta.assigned_tasks), 0)::INT AS total_assignments,
  COALESCE(pg_catalog.sum(ta.approved_tasks), 0)::INT AS approved_assignments,
  CASE
    WHEN COALESCE(pg_catalog.sum(ta.assigned_tasks), 0) > 0
    THEN pg_catalog.round(
      (COALESCE(pg_catalog.sum(ta.approved_tasks), 0)::NUMERIC / pg_catalog.sum(ta.assigned_tasks)::NUMERIC) * 100,
      1
    )
    ELSE 0::NUMERIC
  END AS approval_rate,
  COALESCE(pg_catalog.sum(ta.on_time_submissions), 0)::INT AS on_time_submissions,
  COALESCE(pg_catalog.sum(ta.late_submissions), 0)::INT AS late_submissions,
  CASE
    WHEN COALESCE(pg_catalog.sum(ta.on_time_submissions + ta.late_submissions), 0) > 0
    THEN pg_catalog.round(
      (COALESCE(pg_catalog.sum(ta.on_time_submissions), 0)::NUMERIC
        / pg_catalog.sum(ta.on_time_submissions + ta.late_submissions)::NUMERIC) * 100,
      1
    )
    ELSE NULL::NUMERIC
  END AS on_time_rate,
  COALESCE(pg_catalog.sum(ta.total_revisions), 0)::INT AS total_revisions,
  CASE
    WHEN COALESCE(pg_catalog.sum(ta.assigned_tasks), 0) > 0
    THEN pg_catalog.round(
      COALESCE(pg_catalog.sum(ta.total_revisions), 0)::NUMERIC / pg_catalog.sum(ta.assigned_tasks)::NUMERIC,
      2
    )
    ELSE 0::NUMERIC
  END AS avg_revisions_per_task,
  COALESCE(pg_catalog.sum(bl.total_bonus), 0)::BIGINT AS team_bonus_total,
  CASE
    WHEN pg_catalog.count(DISTINCT tm.member_id) > 0
    THEN pg_catalog.round(
      COALESCE(pg_catalog.sum(bl.total_bonus), 0)::NUMERIC / pg_catalog.count(DISTINCT tm.member_id)::NUMERIC,
      1
    )
    ELSE 0::NUMERIC
  END AS avg_bonus_per_member,
  COALESCE(pg_catalog.sum(ev.eval_count), 0)::INT AS evaluations_count,
  CASE
    WHEN COALESCE(pg_catalog.sum(ev.eval_count), 0) > 0
    THEN pg_catalog.round(
      COALESCE(pg_catalog.sum(ev.score_sum), 0)::NUMERIC / pg_catalog.sum(ev.eval_count)::NUMERIC,
      1
    )
    ELSE NULL::NUMERIC
  END AS avg_evaluation_score
FROM public.internal_teams AS t
LEFT JOIN public.members AS lm ON lm.id = t.lead_member_id
LEFT JOIN public.internal_team_members AS tm ON tm.team_id = t.id
LEFT JOIN public.members AS m ON m.id = tm.member_id
LEFT JOIN (
  SELECT
    a.member_id,
    pg_catalog.count(*)::INT AS assigned_tasks,
    pg_catalog.count(*) FILTER (WHERE a.status = 'approved')::INT AS approved_tasks,
    pg_catalog.count(*) FILTER (
      WHERE a.last_submitted_at IS NOT NULL
        AND private.parse_task_deadline(tk.has_deadline, tk.deadline_date) IS NOT NULL
        AND a.last_submitted_at <= private.parse_task_deadline(tk.has_deadline, tk.deadline_date)
    )::INT AS on_time_submissions,
    pg_catalog.count(*) FILTER (
      WHERE a.last_submitted_at IS NOT NULL
        AND private.parse_task_deadline(tk.has_deadline, tk.deadline_date) IS NOT NULL
        AND a.last_submitted_at > private.parse_task_deadline(tk.has_deadline, tk.deadline_date)
    )::INT AS late_submissions,
    COALESCE(pg_catalog.sum(a.revision_count), 0)::INT AS total_revisions
  FROM public.task_assignments AS a
  JOIN public.tasks AS tk ON tk.id = a.task_id
  WHERE tk.title NOT LIKE '[[WASLA_%'
  GROUP BY a.member_id
) AS ta ON ta.member_id = tm.member_id
LEFT JOIN (
  SELECT member_id, pg_catalog.sum(points)::BIGINT AS total_bonus
  FROM public.bonus_ledger
  GROUP BY member_id
) AS bl ON bl.member_id = tm.member_id
LEFT JOIN (
  SELECT
    member_id,
    pg_catalog.count(*)::INT AS eval_count,
    pg_catalog.sum(
      CASE grade
        WHEN 'excellent' THEN 100
        WHEN 'very_good' THEN 85
        WHEN 'good' THEN 70
        WHEN 'needs_improvement' THEN 50
        WHEN 'warning' THEN 25
        ELSE 70
      END
    )::NUMERIC AS score_sum
  FROM public.member_evaluations
  GROUP BY member_id
) AS ev ON ev.member_id = tm.member_id
LEFT JOIN (
  SELECT DISTINCT lr.member_id, true AS is_on_leave
  FROM public.member_leave_requests AS lr
  WHERE lr.status = 'approved'
    AND ((pg_catalog.now() AT TIME ZONE 'Africa/Cairo')::DATE) BETWEEN lr.start_date AND lr.end_date
) AS lv ON lv.member_id = tm.member_id
GROUP BY t.id, t.name, t.lead_member_id, lm.full_name;

REVOKE ALL ON public.v_team_analytics FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.v_team_analytics TO authenticated, service_role;

-- Permission-aware Admin RPC for Team Analytics (safe for sub-admins with dashboard/ranking/notes)
CREATE OR REPLACE FUNCTION public.get_team_analytics()
RETURNS TABLE (
  team_id BIGINT,
  team_name TEXT,
  lead_member_id BIGINT,
  lead_name TEXT,
  member_count INT,
  active_member_count INT,
  on_leave_count INT,
  total_assignments INT,
  approved_assignments INT,
  approval_rate NUMERIC,
  on_time_submissions INT,
  late_submissions INT,
  on_time_rate NUMERIC,
  total_revisions INT,
  avg_revisions_per_task NUMERIC,
  team_bonus_total BIGINT,
  avg_bonus_per_member NUMERIC,
  evaluations_count INT,
  avg_evaluation_score NUMERIC
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF NOT private.has_any_permission(ARRAY['dashboard', 'ranking', 'notes', 'members', 'tasks']) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: غير مصرح بعرض تحليلات الفرق.'
      USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  SELECT
    v.team_id,
    v.team_name,
    v.lead_member_id,
    v.lead_name,
    v.member_count,
    v.active_member_count,
    v.on_leave_count,
    v.total_assignments,
    v.approved_assignments,
    v.approval_rate,
    v.on_time_submissions,
    v.late_submissions,
    v.on_time_rate,
    v.total_revisions,
    v.avg_revisions_per_task,
    v.team_bonus_total,
    v.avg_bonus_per_member,
    v.evaluations_count,
    v.avg_evaluation_score
  FROM public.v_team_analytics AS v
  ORDER BY v.avg_bonus_per_member DESC, v.approval_rate DESC, v.team_name ASC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_team_analytics() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_team_analytics() TO authenticated;

-- ============================================================================
-- 2. Chronological Bonus Ledger Statement with Running Balance
--    • Authorized Admins: can view any member's statement
--    • Verified Members (device-bound): can view ONLY their own statement
-- ============================================================================
CREATE OR REPLACE FUNCTION public.get_member_bonus_statement(
  p_member_id BIGINT,
  p_device_token TEXT DEFAULT NULL,
  p_from TIMESTAMPTZ DEFAULT NULL,
  p_to TIMESTAMPTZ DEFAULT NULL,
  p_source_type TEXT DEFAULT NULL
)
RETURNS TABLE (
  id BIGINT,
  created_at TIMESTAMPTZ,
  points INT,
  running_balance BIGINT,
  reason TEXT,
  source_type TEXT,
  source_task_id BIGINT,
  task_title TEXT,
  source_evaluation_id BIGINT,
  evaluation_title TEXT,
  author_name TEXT,
  author_role TEXT
)
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_is_admin BOOLEAN := false;
BEGIN
  IF p_member_id IS NULL OR p_member_id <= 0 THEN
    RAISE EXCEPTION 'INVALID_MEMBER_ID: معرّف العضو غير صالح.';
  END IF;

  IF auth.uid() IS NOT NULL AND private.has_any_permission(ARRAY['ranking', 'notes', 'dashboard', 'members', 'evaluations']) THEN
    v_is_admin := true;
  END IF;

  IF NOT v_is_admin THEN
    PERFORM public.assert_member_device(p_member_id, p_device_token);
  END IF;

  RETURN QUERY
  WITH ledger_with_balance AS (
    SELECT
      bl.id,
      bl.created_at,
      bl.points,
      pg_catalog.sum(bl.points) OVER (
        PARTITION BY bl.member_id
        ORDER BY bl.created_at ASC, bl.id ASC
      )::BIGINT AS running_balance,
      bl.reason,
      bl.source_type::TEXT AS source_type,
      bl.source_task_id,
      tk.title AS task_title,
      bl.source_evaluation_id,
      ev.title AS evaluation_title,
      bl.author_name,
      bl.author_role
    FROM public.bonus_ledger AS bl
    LEFT JOIN public.tasks AS tk ON tk.id = bl.source_task_id
    LEFT JOIN public.member_evaluations AS ev ON ev.id = bl.source_evaluation_id
    WHERE bl.member_id = p_member_id
  )
  SELECT
    l.id,
    l.created_at,
    l.points,
    l.running_balance,
    l.reason,
    l.source_type,
    l.source_task_id,
    l.task_title,
    l.source_evaluation_id,
    l.evaluation_title,
    l.author_name,
    l.author_role
  FROM ledger_with_balance AS l
  WHERE (p_from IS NULL OR l.created_at >= p_from)
    AND (p_to IS NULL OR l.created_at <= p_to)
    AND (p_source_type IS NULL OR l.source_type = p_source_type)
  ORDER BY l.created_at DESC, l.id DESC
  LIMIT 500;
END;
$$;

REVOKE ALL ON FUNCTION public.get_member_bonus_statement(BIGINT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_member_bonus_statement(BIGINT, TEXT, TIMESTAMPTZ, TIMESTAMPTZ, TEXT) TO anon, authenticated;

COMMIT;
