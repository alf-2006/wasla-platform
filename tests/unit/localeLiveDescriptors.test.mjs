import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { rolldown } from '../../frontend/node_modules/rolldown/dist/index.mjs';

const root = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const read = (relative) => readFileSync(path.join(root, relative), 'utf8');
const source = {
  ai: read('features/ai-assistant/AiMessages.tsx'),
  invite: read('features/members/MemberInviteModal.tsx'),
  memberTasks: read('features/portal/MemberTasks.tsx'),
  assignment: read('features/tasks/TaskAssignmentModal.tsx'),
  announcements: read('features/admin/announcements/AnnouncementsPage.tsx'),
  announcementApi: read('lib/api/announcements.ts'),
  composer: read('features/messages/MessageComposer.tsx'),
  template: read('features/messages/messageTemplate.ts'),
  platform: read('features/platform/PlatformSettingsPage.tsx'),
  tasks: read('features/tasks/TasksPage.tsx'),
  evaluations: read('features/evaluations/EvaluationsPage.tsx'),
  evaluationCreate: read('features/evaluations/EvaluationCreateModal.tsx'),
  notifications: read('features/portal/WhatsAppNotificationCenter.tsx'),
};

let locale;
before(async () => {
  globalThis.window = {
    localStorage: { getItem: () => null, setItem: () => {} },
    addEventListener: () => {},
  };
  globalThis.document = { documentElement: { lang: 'ar', dir: 'rtl' } };
  const bundle = await rolldown({
    input: fileURLToPath(new URL('../../frontend/src/i18n/core.ts', import.meta.url)),
    platform: 'node',
  });
  try {
    const { output } = await bundle.generate({ format: 'esm' });
    const code = output.find((item) => item.type === 'chunk' && item.isEntry)?.code;
    assert.equal(typeof code, 'string');
    locale = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`);
    locale.setEnglishDictionary(JSON.parse(read('i18n/en.json')));
  } finally {
    await bundle.close();
  }
});

test('targeted fixed descriptors translate at render boundaries', () => {
  assert.match(source.ai, /\{translate\(title\)\}/);
  assert.match(source.ai, /\{translate\(description\)\}/);
  assert.match(source.ai, /actionTitle \? translate\(actionTitle\)/);
  assert.match(source.ai, /\{translate\(detail\.label\)\}/);
  assert.match(source.invite, /<option key=\{opt\.hours\} value=\{opt\.hours\}>[\s\S]*\{translate\(opt\.label\)\}/);
  assert.match(source.memberTasks, /\{translate\(title\)\}/);
  assert.match(source.memberTasks, /\{translate\(hint\)\}/);
  assert.match(source.assignment, /\{translate\(optionTitle\)\}/);
  assert.match(source.assignment, /action=\{translate\("المهمة هتتعمل عادي"\)\}/);
  assert.match(source.announcements, /return formatDateTime\(dateString\)/);
  assert.match(source.announcementApi, /return labels\[priority\] \? translate\(labels\[priority\]\)/);
  assert.match(source.announcementApi, /return translate\('كل الأعضاء'\)/);
  assert.match(source.composer, /\{translate\(variable\.label\)\}/);
  assert.match(source.composer, /const optionalHints = .*translate\(v\.label\)/);
  assert.match(source.platform, /title=\{translate\(preset\.label\)\}>\{translate\(preset\.label\)\}/);
  assert.match(source.platform, /\{translate\(check\.label\)\}/);
  assert.match(source.platform, /\{check\.ratio\.toFixed\(2\)\}:1/);
  assert.match(source.notifications, /\{translate\(categoryLabel\(activeBanner\.category\)\)\}/);
  assert.match(source.notifications, /\{translate\(categoryLabel\(item\.category\)\)\}/);
  assert.match(source.tasks, /translate\('\{p0\} مستنيين المراجعة'/);
  assert.match(source.tasks, /translate\('\{p0\} متأخرة'/);
  assert.match(source.evaluationCreate, /\{translate\(EVALUATION_GRADE_LABELS\[g\]\)\}/);
  assert.match(source.evaluations, /value=\{gradeFilter\}/);
  assert.match(source.evaluations, /\{translate\(EVALUATION_GRADE_LABELS\[g\]\)\}/);
  assert.match(source.evaluations, /\{translate\(EVALUATION_GRADE_LABELS\[ev\.grade\]\)\}/);
});

test('canonical option values, IDs, grades, and message text stay untranslated', () => {
  assert.match(source.invite, /key=\{opt\.hours\} value=\{opt\.hours\}/);
  assert.match(source.assignment, /name=\{`\$\{formId\}-mode`\}[\s\S]*value=\{value\}/);
  assert.match(source.platform, /key=\{preset\.id\}/);
  assert.match(source.platform, /onClick=\{\(\) => applyPreset\(preset\.id\)\}/);
  assert.match(source.evaluationCreate, /setGrade\(g\)/);
  assert.match(source.evaluationCreate, /grade,\n\s+points,/);
  assert.match(source.template, /'أهلًا \{الاسم\} 👋،'/);
  assert.match(source.template, /key: 'عنوان_المهمة'/);
  assert.doesNotMatch(source.composer, /translate\(value\)/);
});

test('English runtime translations cover the fixed task and grade display descriptors', () => {
  locale.setLocale('en');
  assert.equal(locale.translate('{p0} مستنيين المراجعة', { p0: '2 submissions' }), '2 submissions awaiting review');
  assert.equal(locale.translate('{p0} متأخرة', { p0: 3 }), '3 overdue');
  assert.equal(locale.translate('ممتاز'), 'Excellent');
  assert.equal(locale.translate('جيد جداً'), 'Very good');
  assert.equal(locale.translate('لفت نظر'), 'Notice');
  assert.equal(locale.translate('نص الأزرار (فاتح)'), 'Button text (light)');
  assert.equal(locale.translate('العناصر النشطة في القوائم (داكن)'), 'Active list items (dark)');
  assert.equal(locale.translate('مهمة جديدة'), 'New task');
});
