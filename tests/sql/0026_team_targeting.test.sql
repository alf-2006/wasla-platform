-- اختبار تكامل لهجرة 0026 (استهداف الفرق في المهام والإعلانات).
-- التشغيل: psql -v ON_ERROR_STOP=1 -f tests/sql/supabase_stub.sql -f backend/migrations/0025_internal_teams.sql \
--   -f backend/migrations/0026_team_targeting.sql -f tests/sql/0026_team_targeting.test.sql
\set QUIET on
SET client_min_messages = warning;

CREATE OR REPLACE FUNCTION pg_temp.check(p_ok BOOLEAN, p_msg TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'FAIL: %', p_msg; END IF;
END $$;
CREATE OR REPLACE FUNCTION pg_temp.ids(p JSONB) RETURNS TEXT LANGUAGE sql AS $$
  SELECT coalesce(string_agg(v, ',' ORDER BY v::BIGINT), '') FROM jsonb_array_elements_text(p) AS e(v)
$$;

-- تجهيز
DELETE FROM public.tasks;
DELETE FROM public.announcements;
DELETE FROM public.internal_teams;
DELETE FROM public.member_device_sessions;
DELETE FROM public.members;
INSERT INTO public.members (id, email, full_name) VALUES
  (1, 'm1@example.org', 'أحمد'), (2, 'm2@example.org', 'منى'), (3, 'm3@example.org', 'عمر'),
  (4, 'm4@example.org', 'سارة'), (5, 'm5@example.org', 'كريم');
INSERT INTO public.member_device_sessions (member_id, token) VALUES (2, 'tok-2');

SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false); -- owner

SELECT set_config('t.hard', public.admin_save_internal_team(NULL, 'تيم الهارد', '', 1, ARRAY[1,2]::BIGINT[])::TEXT, false);
SELECT set_config('t.soft', public.admin_save_internal_team(NULL, 'تيم السوفت', '', NULL, ARRAY[2,3]::BIGINT[])::TEXT, false);

-- 1) مهمة لفريق الهارد: الخادم يوسّعها لأعضائه + تتبع pending
INSERT INTO public.tasks (title, assigned_to, tracking, target_team_ids)
VALUES ('hard-only', '[]', '{}', ARRAY[current_setting('t.hard')::BIGINT]);
SELECT pg_temp.check(pg_temp.ids(assigned_to) = '1,2', 'hard task assigned to 1,2: ' || assigned_to::TEXT)
FROM public.tasks WHERE title = 'hard-only';
SELECT pg_temp.check(tracking -> '1' ->> 'status' = 'pending' AND tracking ? '2', 'hard task tracking created')
FROM public.tasks WHERE title = 'hard-only';

-- 2) فريقين + عضو إضافي: اتحاد بدون تكرار
INSERT INTO public.tasks (title, assigned_to, tracking, target_team_ids)
VALUES ('both', '["4"]', '{"4":{"status":"pending"}}',
        ARRAY[current_setting('t.hard')::BIGINT, current_setting('t.soft')::BIGINT, current_setting('t.soft')::BIGINT]);
SELECT pg_temp.check(pg_temp.ids(assigned_to) = '1,2,3,4', 'both task assigned 1..4: ' || assigned_to::TEXT)
FROM public.tasks WHERE title = 'both';
SELECT pg_temp.check(cardinality(target_team_ids) = 2, 'target team ids de-duplicated') FROM public.tasks WHERE title = 'both';

-- 3) ALL تلغي الفرق، 4) فريق مش موجود يتشال
INSERT INTO public.tasks (title, assigned_to, target_team_ids) VALUES ('all', '"ALL"', ARRAY[current_setting('t.hard')::BIGINT]);
SELECT pg_temp.check(cardinality(target_team_ids) = 0 AND assigned_to = '"ALL"', 'ALL keeps no teams') FROM public.tasks WHERE title = 'all';
INSERT INTO public.tasks (title, assigned_to, target_team_ids) VALUES ('ghost', '["4"]', ARRAY[987654]::BIGINT[]);
SELECT pg_temp.check(cardinality(target_team_ids) = 0 AND pg_temp.ids(assigned_to) = '4', 'unknown team dropped') FROM public.tasks WHERE title = 'ghost';

-- مهمة موعدها فات لا تنزل على عضو جديد
INSERT INTO public.tasks (title, assigned_to, has_deadline, deadline_date, target_team_ids)
VALUES ('expired', '[]', true, '2000-01-01', ARRAY[current_setting('t.hard')::BIGINT]);

-- 5) عضو جديد في الهارد ← تنزل له المهام المفتوحة فقط
SELECT public.admin_set_member_internal_teams(5, ARRAY[current_setting('t.hard')::BIGINT]);
SELECT pg_temp.check(pg_temp.ids(assigned_to) = '1,2,5', 'new member 5 gets hard task: ' || assigned_to::TEXT)
FROM public.tasks WHERE title = 'hard-only';
SELECT pg_temp.check(tracking -> '5' ->> 'status' = 'pending', 'new member tracking pending') FROM public.tasks WHERE title = 'hard-only';
SELECT pg_temp.check(pg_temp.ids(assigned_to) = '1,2,3,4,5', 'new member 5 gets both task') FROM public.tasks WHERE title = 'both';
SELECT pg_temp.check(NOT (assigned_to ? '5'), 'expired task not given to new member') FROM public.tasks WHERE title = 'expired';
SELECT pg_temp.check(pg_temp.ids(assigned_to) = '4', 'unrelated task untouched') FROM public.tasks WHERE title = 'ghost';

-- 6) العضو 1 بدأ يشتغل على hard-only ثم اتشال من الهارد
UPDATE public.tasks SET tracking = jsonb_set(tracking, '{1}', '{"status":"in_progress","note":"شغال"}') WHERE title = 'hard-only';
SELECT public.admin_set_member_internal_teams(1, ARRAY[]::BIGINT[]);
SELECT pg_temp.check(assigned_to ? '1', 'worked task kept after leaving team') FROM public.tasks WHERE title = 'hard-only';
SELECT pg_temp.check(NOT (assigned_to ? '1') AND NOT (tracking ? '1'), 'untouched task removed after leaving team')
FROM public.tasks WHERE title = 'both';

-- العضو 2 خرج من الهارد لكنه لسه في السوفت
SELECT public.admin_set_member_internal_teams(2, ARRAY[current_setting('t.soft')::BIGINT]);
SELECT pg_temp.check(assigned_to ? '2', 'still in another targeted team keeps task') FROM public.tasks WHERE title = 'both';
SELECT pg_temp.check(NOT (assigned_to ? '2'), 'hard-only task removed from member 2') FROM public.tasks WHERE title = 'hard-only';

-- 7) الإعلانات
INSERT INTO public.announcements (title, content, target_audience)
VALUES ('ann-soft', 'x', jsonb_build_object('type', 'specific', 'member_ids', '[4]'::JSONB,
        'team_ids', jsonb_build_array(current_setting('t.soft')::BIGINT)));
SELECT pg_temp.check(pg_temp.ids(target_audience -> 'member_ids') = '2,3,4', 'announcement expanded: ' || target_audience::TEXT)
FROM public.announcements WHERE title = 'ann-soft';
INSERT INTO public.announcements (title, content, target_audience, expires_at)
VALUES ('ann-old', 'x', jsonb_build_object('type', 'specific', 'member_ids', '[]'::JSONB,
        'team_ids', jsonb_build_array(current_setting('t.soft')::BIGINT)), now() - interval '1 day');
INSERT INTO public.announcements (title, content, target_audience)
VALUES ('ann-all', 'x', jsonb_build_object('type', 'all', 'team_ids', jsonb_build_array(current_setting('t.soft')::BIGINT)));
SELECT pg_temp.check(NOT (target_audience ? 'team_ids'), 'all audience strips team ids') FROM public.announcements WHERE title = 'ann-all';

SELECT public.admin_set_member_internal_teams(5, ARRAY[current_setting('t.hard')::BIGINT, current_setting('t.soft')::BIGINT]);
SELECT pg_temp.check(pg_temp.ids(target_audience -> 'member_ids') = '2,3,4,5', 'new soft member receives active announcement')
FROM public.announcements WHERE title = 'ann-soft';
SELECT pg_temp.check(NOT (target_audience -> 'member_ids' @> '[5]'), 'expired announcement untouched')
FROM public.announcements WHERE title = 'ann-old';

SELECT public.admin_set_member_internal_teams(3, ARRAY[]::BIGINT[]);
SELECT pg_temp.check(pg_temp.ids(target_audience -> 'member_ids') = '2,4,5', 'member leaving team loses active announcement')
FROM public.announcements WHERE title = 'ann-soft';

-- 9) بوابة العضو: أسماء فرق المهمة
RESET ROLE;
SET ROLE anon;
SELECT pg_temp.check(
  (SELECT t -> 'team_names' FROM jsonb_array_elements(public.get_member_tasks(2, 'tok-2')) AS t WHERE t ->> 'title' = 'both')
    = '["تيم السوفت"]'::JSONB,
  'portal shows team names the member belongs to');
DO $$ BEGIN
  PERFORM public.internal_team_member_ids(ARRAY[1]::BIGINT[]);
  RAISE EXCEPTION 'FAIL: anon executed internal helper';
EXCEPTION WHEN insufficient_privilege THEN NULL;
END $$;
RESET ROLE;

-- 8) مسح فريق السوفت: الاستهداف يتنضف، ومحدش يخسر تكليفه
SET ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false);
DELETE FROM public.internal_teams WHERE id = current_setting('t.soft')::BIGINT;
RESET ROLE;
SELECT pg_temp.check(target_team_ids = ARRAY[current_setting('t.hard')::BIGINT] AND pg_temp.ids(assigned_to) = '2,4,5',
  'team deletion keeps assignments: ' || assigned_to::TEXT || ' ' || target_team_ids::TEXT)
FROM public.tasks WHERE title = 'both';
SELECT pg_temp.check(target_audience -> 'team_ids' = '[]'::JSONB AND pg_temp.ids(target_audience -> 'member_ids') = '2,4,5',
  'team deletion keeps announcement recipients: ' || target_audience::TEXT)
FROM public.announcements WHERE title = 'ann-soft';

-- مسح عضو بالكامل لا يكسر حاجة
DELETE FROM public.members WHERE id = 5;
SELECT pg_temp.check(count(*) = 0, 'member deletion cascades team membership')
FROM public.internal_team_members WHERE member_id = 5;

SELECT 'PASS: 0026_team_targeting' AS result;
