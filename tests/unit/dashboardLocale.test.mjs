import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTs } from '../helpers/loadTs.mjs';
const { getDashboardMetrics, whenLocaleReady } = await loadTs(new URL('../../frontend/src/features/dashboard/metrics.ts', import.meta.url));

test('dashboard activity switches locale without translating authored content or changing data', async () => {
  const members = [{ id: 91, full_name: 'عضو عربي', residence: 'القاهرة', created_at: '2026-11-21T10:00:00Z', device: 'لابتوب', can_go_alexandria: true, bonus_infinite: false }];
  const tasks = [{ id: 81, title: 'مهمة بالعربية', description: 'وصف كتبه الفريق', assigned_to: 'ALL', tracking: {}, created_at: '2026-11-21T09:00:00Z' }];
  const notes = [{ id: 71, author: 'مشرف عربي', target_member_id: 91, target_name: 'عضو عربي', text: 'ملاحظة كتبها المشرف', created_at: '2026-11-21T08:00:00Z' }];
  const before = JSON.stringify({ members, tasks, notes });
  const ar = getDashboardMetrics(members, tasks, notes, 'ar');
  await whenLocaleReady('en');
  const en = getDashboardMetrics(members, tasks, notes, 'en');
  assert.equal(ar.recentActivity[0].title, 'عضو جديد انضم: عضو عربي');
  assert.equal(en.recentActivity[0].title, 'New member joined: عضو عربي');
  assert.equal(en.recentActivity[1].title, 'New task assigned: مهمة بالعربية');
  assert.equal(en.recentActivity[1].description, 'وصف كتبه الفريق');
  assert.equal(en.recentActivity[2].title, 'مشرف عربي added a note for عضو عربي');
  assert.equal(en.recentActivity[2].description, 'ملاحظة كتبها المشرف');
  assert.deepEqual(en.recentActivity.map(a => a.meta), ['Members', 'Tasks', 'Notes']);
  assert.equal(en.totalMembers, ar.totalMembers);
  assert.equal(JSON.stringify({ members, tasks, notes }), before);
});

test('dashboard recomputes locale-bound metrics and translates fixed chart/action/empty copy', () => {
  const page = fs.readFileSync(new URL('../../frontend/src/features/dashboard/DashboardPage.tsx', import.meta.url), 'utf8');
  const widgets = fs.readFileSync(new URL('../../frontend/src/features/dashboard/DashboardWidgets.tsx', import.meta.url), 'utf8');
  const cards = fs.readFileSync(new URL('../../frontend/src/features/dashboard/DashboardMetrics.tsx', import.meta.url), 'utf8');
  assert.match(page, /getDashboardMetrics\(members, tasks, notes, locale\), \[members, tasks, notes, locale\]/);
  assert.match(widgets, /translate\(action\.label\)/);
  assert.match(widgets, /translate\(text\)/);
  assert.match(widgets, /name: translate\('اتعتمدت'\)/);
  assert.match(widgets, /name: translate\('لابتوب'\)/);
  assert.match(cards, /translate\(title\)/);
});
