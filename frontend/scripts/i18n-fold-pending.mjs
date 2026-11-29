#!/usr/bin/env node
// يدمج src/i18n/pending/*.json في src/i18n/en.json ثم يمسح ملفات الـ pending.
// الاستخدام: npm run i18n:fold  (أو node scripts/i18n-fold-pending.mjs --dry-run)
import { readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const enPath = join(root, 'src/i18n/en.json');
const pendingDir = join(root, 'src/i18n/pending');
const dryRun = process.argv.includes('--dry-run');
const en = JSON.parse(readFileSync(enPath, 'utf8'));
const files = readdirSync(pendingDir).filter((name) => name.endsWith('.json')).sort();
const conflicts = [];
let added = 0;
let same = 0;
for (const file of files) {
  const entries = JSON.parse(readFileSync(join(pendingDir, file), 'utf8'));
  for (const [key, value] of Object.entries(entries)) {
    if (typeof value !== 'string' || !value.trim()) { conflicts.push(`${file}: empty/invalid value for "${key}"`); continue; }
    if (!(key in en)) { en[key] = value; added += 1; continue; }
    if (en[key] === value) { same += 1; continue; }
    conflicts.push(`${file}: "${key}" → "${value}" (existing: "${en[key]}")`);
  }
}
if (conflicts.length) {
  console.error(`i18n:fold — ${conflicts.length} conflict(s); en.json NOT written:\n  ${conflicts.join('\n  ')}`);
  console.error('Resolve by editing the pending file (keep the existing value unless it is wrong).');
  process.exit(1);
}
if (!dryRun) {
  writeFileSync(enPath, `${JSON.stringify(en, null, 2)}\n`);
  for (const file of files) unlinkSync(join(pendingDir, file));
}
console.log(`i18n:fold — ${files.length} file(s), ${added} new key(s), ${same} identical${dryRun ? ' (dry run)' : ''}.`);
