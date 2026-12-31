#!/usr/bin/env node
/**
 * run-migrations.mjs — أداة التحقق من الـ Migrations وتخطيط التنفيذ
 *
 * Migration Verification Tool — Layer A Static Validator & Layer B/C Command Planner
 *
 * المهام:
 *   - Layer A: فحص وجود ملفات SQL، ترتيبها الرقمي الصارم، وتطابق بصمات SHA-256 مع manifest.json
 *   - Layer B: تخطيط أوامر استعلام سجل migrations في قاعدة البيانات (supabase_migrations.schema_migrations)
 *   - Layer C: تخطيط أوامر كشف الانحراف (drift detection) مقارنة بسكيما الأساس schema_baseline_v2.sql
 *
 * ملاحظة أمنية:
 *   - تم استئصال الاستدعاء غير الآمن لـ exec_sql عبر REST API بمفتاح anon بالكامل.
 *   - الأداة الاستاتيكية لا تدعي أبداً أن قاعدة البيانات مُحدثة بمجرد فحص الملفات المحلية.
 *
 * الاستخدام:
 *   node scripts/run-migrations.mjs --check      (فحص Layer A: وجود الملفات، الترتيب، وSHA-256)
 *   node scripts/run-migrations.mjs --print      (طباعة أوامر التنفيذ الموثقة وأوامر Layer B/C)
 *   node scripts/run-migrations.mjs --manifest   (تحديث أو إعادة توليد manifest.json عند الحاجة)
 */

import { readFileSync, existsSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const MIGRATIONS_DIR = resolve(ROOT, 'backend', 'migrations');
const MANIFEST_PATH = resolve(MIGRATIONS_DIR, 'manifest.json');

const PRINT_ONLY = process.argv.includes('--print');
const CHECK_ONLY = process.argv.includes('--check');
const GEN_MANIFEST = process.argv.includes('--manifest');

const C = {
  green: '\x1b[32m',
  red: '\x1b[31m',
  yellow: '\x1b[33m',
  cyan: '\x1b[36m',
  bold: '\x1b[1m',
  reset: '\x1b[0m',
  dim: '\x1b[2m',
};

console.log(`\n${C.bold}وصلة — أداة التحقق من الـ Migrations وتخطيط التنفيذ (Phase 2)${C.reset}\n`);

// ── 1. فحص مجلد migrations ─────────────────────────────────
if (!existsSync(MIGRATIONS_DIR)) {
  console.error(`  ${C.red}✗${C.reset}  مجلد migrations غير موجود: ${MIGRATIONS_DIR}`);
  process.exit(1);
}

// ── 2. قائمة الـ Migrations الرسمية (0001 إلى 0027) ────────
export const MIGRATION_ORDER = [
  { file: '0001_security_hardening.sql',               desc: 'RLS + Column Security + Vault' },
  { file: '0002_whatsapp_settings.sql',                desc: 'WhatsApp Settings Table' },
  { file: '0003_atomic_approval_and_member_lookup.sql', desc: 'Atomic Approval + Member Lookup RPC' },
  { file: '0004_push_notifications.sql',               desc: 'Push Subscription Column + RPC' },
  { file: '0005_announcements_system.sql',             desc: 'Announcements System (6 RPCs)' },
  { file: '0006_remove_team_concept.sql',              desc: 'Remove Team Concept' },
  { file: '0007_device_session_token.sql',             desc: 'Single Device Session Token' },
  { file: '0008_admin_email_rls.sql',                  desc: 'Admin Emails RLS restriction' },
  { file: '0009_member_device_binding.sql',            desc: 'Device-Bound Member RPCs (BOLA fix)' },
  { file: '0010_announcement_views.sql',               desc: 'Announcement View Tracking + Per-Member Details' },
  { file: '0011_rogue_policy_cleanup.sql',             desc: 'Remove Rogue Database Policies' },
  { file: '0012_task_bonus_and_deadline_time.sql',     desc: 'Per-Task Bonus + Deadline Time' },
  { file: '0013_member_device_sessions.sql',           desc: 'Multi-Device Member Sessions' },
  { file: '0014_admin_access_control.sql',             desc: 'Immutable Owner + Admin Account Management' },
  { file: '0015_admin_permissions_and_full_delete.sql', desc: 'Per-Section Permissions + Full Auth Account Deletion' },
  { file: '0016_member_infinite_bonus.sql',            desc: 'Audited Infinite Member Bonus' },
  { file: '0017_member_bonus_privacy.sql',             desc: 'Device-Verified Bonus Read + Private Notes' },
  { file: '0018_task_approval_reversal_and_ratings.sql', desc: 'Permission-Safe Task Approval Reversal + Rating RPC' },
  { file: '0019_member_information_and_ratings.sql',   desc: 'Custom Member Information Forms + Admin Ratings' },
  { file: '0020_member_custom_fields.sql',             desc: 'Dynamic Member Custom Fields (JSONB + Metadata)' },
  { file: '0021_member_evaluations.sql',               desc: 'Formal Member Evaluations System' },
  { file: '0022_dynamic_owner_authorization.sql',      desc: 'Dynamic Owner Authorization & Superuser Bootstrap' },
  { file: '0023_evaluations_admin_permission.sql',     desc: 'Evaluations First-Class Admin Permission' },
  { file: '0024_platform_customization.sql',          desc: 'Platform Customization (White-Label Identity + Design System)' },
  { file: '0025_internal_teams.sql',    desc: 'Internal Teams (named teams, optional lead, many-to-many membership)' },
  { file: '0026_team_targeting.sql',    desc: 'Team targeting for tasks & announcements (auto-sync on join/leave)' },
  { file: '0027_message_templates.sql', desc: 'Editable WhatsApp message templates (task & announcement)' },
  { file: '0028_member_self_profile.sql', desc: 'Device-Verified Member Self-Service Profile' },
  { file: '0029_whatsapp_delivery_and_reminders.sql', desc: 'WhatsApp delivery history, retry failed, media bucket & scheduled reminders' },
  { file: '0030_submission_revision_loop.sql', desc: 'Task submission revision loop, timeline & separated admin feedback' },
  { file: '0031_team_lead_portal.sql', desc: 'Team Lead Portal RPCs with team isolation & self-action protection' },
  { file: '0032_admin_audit_log.sql', desc: 'Immutable Admin & Team Lead Audit Log with automatic triggers' },
  { file: '0033_security_hardening_and_drift_cleanup.sql', desc: 'Private helper schema, revoke TRUNCATE/TRIGGER/REFERENCES, FK indexes, drift cleanup & explicit RLS' },
  { file: '0034_normalize_3nf_tables.sql', desc: '1NF/2NF/3NF normalized tables (assignments, bonus ledger, announcements, push subs, custom fields) & SECURITY INVOKER views' },
  { file: '0035_team_resources_and_storage.sql', desc: 'Team Resources / Knowledge Hub, private storage bucket, V4 audit categories & Team Lead resource RPCs' },
  { file: '0036_polls_and_leave_requests.sql', desc: 'Polls & Quick Forms (3NF + non-voters) and Leave/Excuse Requests with claim_task_reminder pause guard' },
  { file: '0037_badges_certificates_and_unified_notifications.sql', desc: 'Automatic Badges & Milestones, Persistent Certificates with QR verification & Unified In-App Notification Center' },
  { file: '0038_analytics_views_and_bonus_statement.sql', desc: 'Team Analytics Comparison view (v_team_analytics) & chronological Bonus Ledger Statement RPC' },
  { file: '0039_security_round2.sql', desc: 'Round-2 hardening: team-lead task scope, inactive-member lock, rate limits, storage path guard, private realtime channel' },
  { file: '0040_poll_reopen_clears_expiry.sql', desc: 'Reopen expired or closed polls by clearing the previous expiry' },
];

/**
 * حساب بصمة SHA-256 لملف
 */
export function computeSha256(filePath) {
  const content = readFileSync(filePath);
  return createHash('sha256').update(content).digest('hex');
}

// ── توليد أو تحديث manifest.json عند طلب --manifest ────────
if (GEN_MANIFEST) {
  const manifestData = {
    version: '1.0.0',
    generatedAt: new Date().toISOString(),
    algorithm: 'sha256',
    totalFiles: MIGRATION_ORDER.length,
    files: MIGRATION_ORDER.map((m) => {
      const p = resolve(MIGRATIONS_DIR, m.file);
      const sha256 = existsSync(p) ? computeSha256(p) : null;
      const bytes = existsSync(p) ? readFileSync(p).length : 0;
      return {
        file: m.file,
        version: m.file.match(/^\d{4}/)?.[0] || '',
        desc: m.desc,
        sha256,
        bytes,
      };
    }),
  };

  writeFileSync(MANIFEST_PATH, JSON.stringify(manifestData, null, 2) + '\n', 'utf8');
  console.log(`  ${C.green}✓${C.reset}  تم توليد manifest.json بنجاح: ${MANIFEST_PATH}`);
  process.exit(0);
}

// ── تحميل manifest.json المعتمد ────────────────────────────
let manifestMap = new Map();
if (existsSync(MANIFEST_PATH)) {
  try {
    const raw = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'));
    for (const f of raw.files || []) {
      manifestMap.set(f.file, f);
    }
  } catch (e) {
    console.warn(`  ${C.yellow}⚠${C.reset}  تعذر قراءة manifest.json: ${e.message}`);
  }
}

// ── فحص Layer A: وجود الملفات، الترتيب، وSHA-256 ────────────
let layerAPassed = true;
const fileResults = [];

for (let i = 0; i < MIGRATION_ORDER.length; i++) {
  const m = MIGRATION_ORDER[i];
  const expectedNum = String(i + 1).padStart(4, '0');
  const actualPrefix = m.file.match(/^(\d{4})_/)?.[1];

  // 1. فحص الترتيب الرقمي الصارم
  const isOrderValid = actualPrefix === expectedNum;
  if (!isOrderValid) {
    layerAPassed = false;
  }

  // 2. فحص وجود الملف
  const filePath = resolve(MIGRATIONS_DIR, m.file);
  const exists = existsSync(filePath);
  if (!exists) {
    layerAPassed = false;
    fileResults.push({ ...m, exists: false, orderValid: isOrderValid, hashValid: false });
    continue;
  }

  // 3. حساب وفحص SHA-256
  const currentHash = computeSha256(filePath);
  const manifestEntry = manifestMap.get(m.file);
  const hashMatches = manifestEntry ? manifestEntry.sha256 === currentHash : false;
  if (!hashMatches && manifestMap.size > 0) {
    layerAPassed = false;
  }

  const lines = readFileSync(filePath, 'utf8').split('\n').length;
  fileResults.push({
    ...m,
    exists: true,
    orderValid: isOrderValid,
    hashValid: hashMatches,
    currentHash,
    expectedHash: manifestEntry?.sha256,
    lines,
  });
}

// ── عرض نتائج الفحص ─────────────────────────────────────────
console.log(`${C.bold}Layer A: فحص سلامة الملفات المحلية (${fileResults.length} ملف):${C.reset}\n`);
for (const r of fileResults) {
  if (!r.exists) {
    console.log(`  ${C.red}✗ [مفقود]${C.reset}  ${r.file}`);
  } else if (!r.orderValid) {
    console.log(`  ${C.red}✗ [ترتيب خاطئ]${C.reset}  ${r.file}`);
  } else if (manifestMap.size > 0 && !r.hashValid) {
    console.log(`  ${C.yellow}⚠ [تطابق الهاش فاشل]${C.reset}  ${r.file}`);
    console.log(`     ${C.dim}الحالي: ${r.currentHash}${C.reset}`);
    console.log(`     ${C.dim}المتوقع: ${r.expectedHash}${C.reset}`);
  } else {
    console.log(`  ${C.green}✓${C.reset}  ${r.file}  ${C.dim}(${r.lines} سطر | SHA-256: ${r.currentHash.slice(0, 12)}...)${C.reset}`);
  }
}

// ── وضع --check ─────────────────────────────────────────────
if (CHECK_ONLY) {
  console.log('\n' + '─'.repeat(70));
  if (layerAPassed) {
    console.log(`  ${C.green}${C.bold}✓ Layer A (Local File Integrity): نجح الفحص.${C.reset}`);
    console.log(`  ${C.dim}جميع ملفات الـ migrations الـ ${fileResults.length} موجودة ومرتبة وبصمات SHA-256 مطابقة للمانيفست.${C.reset}`);
    console.log(`\n  ${C.yellow}${C.bold}تنبيه هام (Architectural Boundary):${C.reset}`);
    console.log(`  ${C.yellow}هذا الفحص استاتيكي محلي فقط. لم يتم التحقق من سجل قاعدة البيانات (Layer B) أو انحراف السكيما (Layer C).${C.reset}`);
    console.log(`  ${C.dim}للتحقق من تطبيق الـ migrations فعلياً، شغّل: npx supabase migration list${C.reset}\n`);
    process.exit(0);
  } else {
    console.log(`  ${C.red}${C.bold}✗ Layer A (Local File Integrity): فشل الفحص.${C.reset}`);
    console.log(`  ${C.red}يوجد ملفات مفقودة أو ترتيب غير متسلسل أو اختلاف في بصمة التشفير.${C.reset}\n`);
    process.exit(1);
  }
}

// ── وضع --print ─────────────────────────────────────────────
if (PRINT_ONLY) {
  console.log(`\n${C.bold}أوامر التنفيذ الموثقة وتخطيط الطبقات الثلاث:${C.reset}\n`);

  console.log(`${C.cyan}${C.bold}1. Layer A — التحقق المحلي من الملفات والهاش:${C.reset}`);
  console.log(`   npm run migrate:check\n`);

  console.log(`${C.cyan}${C.bold}2. Layer B — فحص سجل الـ Migrations المطبقة على قاعدة البيانات:${C.reset}`);
  console.log(`   # عبر Supabase CLI:`);
  console.log(`   npx supabase migration list\n`);
  console.log(`   # أو استعلام SQL موثوق عبر psql / SQL Editor:`);
  console.log(`   SELECT version, name FROM supabase_migrations.schema_migrations ORDER BY version ASC;\n`);
  console.log(`   ${C.dim}(ملاحظة: جدول supabase_migrations.schema_migrations يحتوي على version و name و statements؛ لا يوجد عمود inserted_at)${C.reset}\n`);

  console.log(`${C.cyan}${C.bold}3. Layer C — كشف انحراف السكيما الحية (Live Schema Drift Detection):${C.reset}`);
  console.log(`   # مقارنة السكيما الحية مع ملف الأساس الموحد schema_baseline_v2.sql:`);
  console.log(`   npx supabase db diff --use-migra\n`);

  console.log(`${C.cyan}${C.bold}4. تطبيق الـ Migrations عبر المسارات المعتمدة:${C.reset}`);
  console.log(`   # مسار الإنتاج والتطوير الرسمي (Supabase CLI):`);
  console.log(`   npx supabase db push\n`);
  console.log(`   # أو تنفيذ forward migration 0022 يدوياً في Supabase Dashboard SQL Editor.`);
  console.log(`   ${C.dim}(ملاحظة: تم إلغاء التنفيذ التلقائي عبر REST API anon exec_sql نهائياً لخطورته الأمنية)${C.reset}\n`);

  process.exit(0);
}

// السلوك الافتراضي: طباعة التعليمات
console.log(`\nالخيارات المتاحة:`);
console.log(`  node scripts/run-migrations.mjs --check      فحص سلامة وترتيب وبصمات الملفات (Layer A)`);
console.log(`  node scripts/run-migrations.mjs --print      عرض أوامر التحقق والتطبيق للطبقات الثلاث`);
console.log(`  node scripts/run-migrations.mjs --manifest   تحديث وتوليد manifest.json الرسمي\n`);
