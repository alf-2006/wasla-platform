-- Repair production migration history after the manually applied 0029–0038 bundles.
--
-- This file is intentionally separate from the numbered migrations: it records
-- only the already-applied history and never re-runs DDL. Review the SELECT
-- output below before applying this file to the production project.
--
-- Run as a migration-admin role with access to supabase_migrations only.
-- Do not run this file from application code or through an anon/service API.
BEGIN;

INSERT INTO supabase_migrations.schema_migrations (version, name, statements)
VALUES
  ('0029', 'whatsapp_delivery_and_reminders', ARRAY['backend/migrations/0029_whatsapp_delivery_and_reminders.sql']::text[]),
  ('0030', 'submission_revision_loop', ARRAY['backend/migrations/0030_submission_revision_loop.sql']::text[]),
  ('0031', 'team_lead_portal', ARRAY['backend/migrations/0031_team_lead_portal.sql']::text[]),
  ('0032', 'admin_audit_log', ARRAY['backend/migrations/0032_admin_audit_log.sql']::text[]),
  ('0033', 'security_hardening_and_drift_cleanup', ARRAY['backend/migrations/0033_security_hardening_and_drift_cleanup.sql']::text[]),
  ('0034', 'normalize_3nf_tables', ARRAY['backend/migrations/0034_normalize_3nf_tables.sql']::text[]),
  ('0035', 'team_resources_and_storage', ARRAY['backend/migrations/0035_team_resources_and_storage.sql']::text[]),
  ('0036', 'polls_and_leave_requests', ARRAY['backend/migrations/0036_polls_and_leave_requests.sql']::text[]),
  ('0037', 'badges_certificates_and_unified_notifications', ARRAY['backend/migrations/0037_badges_certificates_and_unified_notifications.sql']::text[]),
  ('0038', 'analytics_views_and_bonus_statement', ARRAY['backend/migrations/0038_analytics_views_and_bonus_statement.sql']::text[])
ON CONFLICT (version) DO NOTHING;

COMMIT;

-- Verification only: this query returns every expected object and its status.
-- The DO block fails closed if any key object is absent.
WITH expected(kind, identifier, present) AS (
  VALUES
    ('table', 'public.whatsapp_campaigns', to_regclass('public.whatsapp_campaigns') IS NOT NULL),
    ('table', 'public.whatsapp_delivery_items', to_regclass('public.whatsapp_delivery_items') IS NOT NULL),
    ('table', 'public.reminder_settings', to_regclass('public.reminder_settings') IS NOT NULL),
    ('table', 'public.task_reminder_logs', to_regclass('public.task_reminder_logs') IS NOT NULL),
    ('storage bucket', 'whatsapp-media', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'whatsapp-media')),
    ('table', 'public.task_submission_events', to_regclass('public.task_submission_events') IS NOT NULL),
    ('function', 'public.admin_request_task_revision(bigint,bigint,text)', to_regprocedure('public.admin_request_task_revision(bigint,bigint,text)') IS NOT NULL),
    ('table', 'public.team_lead_nudges', to_regclass('public.team_lead_nudges') IS NOT NULL),
    ('function', 'public.assert_team_lead(bigint,text,bigint)', to_regprocedure('public.assert_team_lead(bigint,text,bigint)') IS NOT NULL),
    ('table', 'public.admin_audit_logs', to_regclass('public.admin_audit_logs') IS NOT NULL),
    ('function', 'public.record_admin_audit(text,text,text,text,text,text,jsonb)', to_regprocedure('public.record_admin_audit(text,text,text,text,text,text,jsonb)') IS NOT NULL),
    ('schema', 'private', to_regnamespace('private') IS NOT NULL),
    ('function', 'private.has_any_permission(text[])', to_regprocedure('private.has_any_permission(text[])') IS NOT NULL),
    ('table', 'public.task_assignments', to_regclass('public.task_assignments') IS NOT NULL),
    ('table', 'public.bonus_ledger', to_regclass('public.bonus_ledger') IS NOT NULL),
    ('view', 'public.v_member_rankings', to_regclass('public.v_member_rankings') IS NOT NULL),
    ('table', 'public.team_resources', to_regclass('public.team_resources') IS NOT NULL),
    ('storage bucket', 'team-resources', EXISTS (SELECT 1 FROM storage.buckets WHERE id = 'team-resources')),
    ('table', 'public.polls', to_regclass('public.polls') IS NOT NULL),
    ('table', 'public.member_leave_requests', to_regclass('public.member_leave_requests') IS NOT NULL),
    ('function', 'public.get_poll_analytics(bigint)', to_regprocedure('public.get_poll_analytics(bigint)') IS NOT NULL),
    ('table', 'public.member_certificates', to_regclass('public.member_certificates') IS NOT NULL),
    ('table', 'public.badge_definitions', to_regclass('public.badge_definitions') IS NOT NULL),
    ('table', 'public.member_badges', to_regclass('public.member_badges') IS NOT NULL),
    ('table', 'public.member_notification_reads', to_regclass('public.member_notification_reads') IS NOT NULL),
    ('view', 'public.v_team_analytics', to_regclass('public.v_team_analytics') IS NOT NULL),
    ('function', 'public.get_team_analytics()', to_regprocedure('public.get_team_analytics()') IS NOT NULL),
    ('function', 'public.get_member_bonus_statement(bigint,text,timestamp with time zone,timestamp with time zone,text)', to_regprocedure('public.get_member_bonus_statement(bigint,text,timestamp with time zone,timestamp with time zone,text)') IS NOT NULL)
)
SELECT kind, identifier, present
FROM expected
ORDER BY identifier;

DO $$
DECLARE
  missing TEXT;
BEGIN
  WITH expected(identifier, present) AS (
    VALUES
      ('public.whatsapp_campaigns', to_regclass('public.whatsapp_campaigns') IS NOT NULL),
      ('public.whatsapp_delivery_items', to_regclass('public.whatsapp_delivery_items') IS NOT NULL),
      ('public.reminder_settings', to_regclass('public.reminder_settings') IS NOT NULL),
      ('public.task_reminder_logs', to_regclass('public.task_reminder_logs') IS NOT NULL),
      ('public.task_submission_events', to_regclass('public.task_submission_events') IS NOT NULL),
      ('public.team_lead_nudges', to_regclass('public.team_lead_nudges') IS NOT NULL),
      ('public.admin_audit_logs', to_regclass('public.admin_audit_logs') IS NOT NULL),
      ('private', to_regnamespace('private') IS NOT NULL),
      ('public.task_assignments', to_regclass('public.task_assignments') IS NOT NULL),
      ('public.bonus_ledger', to_regclass('public.bonus_ledger') IS NOT NULL),
      ('public.v_member_rankings', to_regclass('public.v_member_rankings') IS NOT NULL),
      ('public.team_resources', to_regclass('public.team_resources') IS NOT NULL),
      ('public.polls', to_regclass('public.polls') IS NOT NULL),
      ('public.member_leave_requests', to_regclass('public.member_leave_requests') IS NOT NULL),
      ('public.member_certificates', to_regclass('public.member_certificates') IS NOT NULL),
      ('public.badge_definitions', to_regclass('public.badge_definitions') IS NOT NULL),
      ('public.member_badges', to_regclass('public.member_badges') IS NOT NULL),
      ('public.member_notification_reads', to_regclass('public.member_notification_reads') IS NOT NULL),
      ('public.v_team_analytics', to_regclass('public.v_team_analytics') IS NOT NULL)
  )
  SELECT string_agg(identifier, ', ' ORDER BY identifier)
  INTO missing
  FROM expected
  WHERE NOT present;
  IF missing IS NOT NULL THEN
    RAISE EXCEPTION '0029–0038 history repair verification failed; missing: %', missing;
  END IF;
END
$$;
