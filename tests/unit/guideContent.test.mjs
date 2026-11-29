import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs } from '../helpers/loadTs.mjs';

const guideModuleUrl = new URL('../../frontend/src/features/guide/guideContent.ts', import.meta.url);
const guide = await loadTs(guideModuleUrl);

const {
  audienceLabel,
  buildGuideFaq,
  buildGuideSections,
  canOpenGuideSection,
  filterGuideFaq,
  filterGuideSections,
  normalizeArabic,
  setLocale,
  whenLocaleReady,
  WASLA_CREDIT,
} = guide;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const routeSource = readFileSync(path.join(root, 'frontend/src/router/index.tsx'), 'utf8');
const sidebarSource = readFileSync(path.join(root, 'frontend/src/components/layout/navigation.ts'), 'utf8');
const settings = {
  platform_name: 'فريق ألف',
  assistant_name: 'المساعد الخاص',
  member_portal_label: 'مساحة الأعضاء',
};
const sections = buildGuideSections(settings);
setLocale('en');
await whenLocaleReady();
const englishSections = buildGuideSections(settings);
const englishFaq = buildGuideFaq(settings);
setLocale('ar');

const sectionTexts = sections.map((section) => [section.title, section.summary, ...(section.points ?? []).flatMap(({ term, detail }) => [term, detail]), ...(section.steps ?? [])].join(' '));

test('الدليل يغطي كل أقسام الإدارة والتطبيق والخصوصية', () => {
  const ids = new Set(sections.map(({ id }) => id));
  for (const id of ['start', 'dashboard', 'members', 'tasks', 'evaluations', 'ranking', 'notes', 'announcements', 'whatsapp', 'assistant', 'admins', 'settings', 'portal', 'apps', 'security']) {
    assert.ok(ids.has(id), `missing guide section: ${id}`);
  }
  assert.match(sectionTexts[sections.findIndex(({ id }) => id === 'whatsapp')], /جسر واتساب/);
  assert.match(sectionTexts[sections.findIndex(({ id }) => id === 'apps')], /APK/);
});

test('المحتوى المتغير يستخدم هوية المنصة بدل أسماء ثابتة', () => {
  assert.match(sections.find(({ id }) => id === 'start').summary, /فريق ألف/);
  assert.equal(sections.find(({ id }) => id === 'assistant').title, 'المساعد الخاص');
  assert.match(sections.find(({ id }) => id === 'portal').title, /مساحة الأعضاء/);
  assert.match(buildGuideFaq(settings).find(({ id }) => id === 'member-login').question, /مساحة الأعضاء/);
});

test('محتوى الدليل الثابت يتبدّل للإنجليزية ويحافظ على أسماء الإعدادات كما هي', () => {
  const start = englishSections.find(({ id }) => id === 'start');
  const assistant = englishSections.find(({ id }) => id === 'assistant');
  const portal = englishSections.find(({ id }) => id === 'portal');
  assert.match(start.summary, /has two interfaces/);
  assert.match(start.summary, /فريق ألف/);
  assert.match(start.summary, /مساحة الأعضاء/);
  assert.equal(assistant.title, 'المساعد الخاص');
  assert.equal(portal.title, 'مساحة الأعضاء');
  assert.equal(englishSections.find(({ id }) => id === 'tasks').title, 'Tasks');
  assert.match(englishFaq.find(({ id }) => id === 'undo-approval').question, /approved|approval/i);
  assert.ok(filterGuideSections(englishSections, 'tasks').some(({ id }) => id === 'tasks'));
  assert.ok(filterGuideFaq(englishFaq, 'approval').some(({ id }) => id === 'undo-approval'));
});

test('نسبة الفضل لوصلة تك وروابطه وترخيص MIT ثابتة وواضحة', () => {
  assert.equal(WASLA_CREDIT.teamName, 'فريق وصلة تك');
  assert.equal(WASLA_CREDIT.websiteUrl, 'https://waslatech.tech');
  assert.equal(WASLA_CREDIT.repositoryUrl, 'https://github.com/alf-2006/wasla-platform');
  assert.equal(WASLA_CREDIT.license, 'MIT');
});

test('البحث العربي يتجاهل التشكيل والهمزات ويبحث في تفاصيل الخطوات', () => {
  assert.equal(normalizeArabic('إِعْلَانٌ'), 'اعلان');
  assert.ok(filterGuideSections(sections, 'APK').some(({ id }) => id === 'apps'));
  assert.ok(filterGuideSections(sections, 'رابط تسجيل').some(({ id }) => id === 'members'));
  assert.ok(filterGuideFaq(buildGuideFaq(settings), 'اعتمدت مهمة بالغلط').some(({ id }) => id === 'undo-approval'));
});

test('محتوى الدليل يميز أقسام المالك حسب صلاحية الحساب', () => {
  const settingsSection = sections.find(({ id }) => id === 'settings');
  const adminsSection = sections.find(({ id }) => id === 'admins');
  assert.equal(canOpenGuideSection(settingsSection, { isOwner: false, permissions: {} }), false);
  assert.equal(canOpenGuideSection(adminsSection, { isOwner: true, permissions: {} }), true);
  assert.equal(canOpenGuideSection(sections.find(({ id }) => id === 'tasks'), { isOwner: false, permissions: { tasks: true } }), true);
  assert.equal(canOpenGuideSection(sections.find(({ id }) => id === 'tasks'), { isOwner: false, permissions: { tasks: false } }), false);
  assert.equal(canOpenGuideSection(sections.find(({ id }) => id === 'portal'), { isOwner: true, permissions: {} }), false);
  assert.equal(audienceLabel(settingsSection.audience), 'للمالك فقط');
});

test('الدليل lazy route محمي بلوحة المشرفين والرابط ظاهر تحت إعدادات النظام', () => {
  assert.match(routeSource, /const GuidePage = lazy\(\(\) => import\('\.\.\/features\/guide\/GuidePage'\)\)/);
  assert.match(routeSource, /path: 'guide', element: <Page><GuidePage \/><\/Page>/);
  assert.match(sidebarSource, /to: '\/admin\/settings'.*ownerOnly: true/);
  assert.match(sidebarSource, /to: '\/admin\/guide', label: 'الدليل'/);
});
