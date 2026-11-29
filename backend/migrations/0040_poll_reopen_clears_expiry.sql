-- 0040_poll_reopen_clears_expiry.sql
-- Fix: reopening a manually closed or expired poll must make it effectively open.
-- Reopening intentionally removes the previous expiry so the poll does not close again immediately.

CREATE OR REPLACE FUNCTION public.admin_set_poll_status(
  p_poll_id BIGINT,
  p_status TEXT
)
RETURNS VOID
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_title TEXT;
BEGIN
  IF NOT private.has_any_permission(ARRAY['announcements', 'members']) THEN
    RAISE EXCEPTION 'PERMISSION_DENIED: غير مصرح بتعديل حالة التصويت.'
      USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('open', 'closed') THEN
    RAISE EXCEPTION 'INVALID_STATUS: حالة التصويت غير صالحة.';
  END IF;

  IF p_status = 'open' THEN
    UPDATE public.polls
    SET status = 'open', closes_at = NULL
    WHERE id = p_poll_id
    RETURNING title INTO v_title;
  ELSE
    UPDATE public.polls
    SET status = 'closed'
    WHERE id = p_poll_id
    RETURNING title INTO v_title;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'POLL_NOT_FOUND: التصويت غير موجود.';
  END IF;

  PERFORM public.record_admin_audit(
    'polls',
    CASE WHEN p_status = 'closed' THEN 'close_poll' ELSE 'reopen_poll' END,
    'poll', p_poll_id::TEXT, v_title,
    CASE WHEN p_status = 'closed' THEN 'إغلاق التصويت: ' || v_title ELSE 'إعادة فتح التصويت: ' || v_title END,
    pg_catalog.jsonb_build_object('status', p_status)
  );
END;
$$;

REVOKE ALL ON FUNCTION public.admin_set_poll_status(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_set_poll_status(BIGINT, TEXT) TO authenticated;
