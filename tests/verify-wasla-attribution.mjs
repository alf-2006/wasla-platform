import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const failures = [];

function expectText(file, needle, description) {
  const source = readFileSync(path.join(root, file), 'utf8');
  if (!source.includes(needle)) failures.push(`${file}: missing ${description}`);
}

// Runtime attribution remains fixed and outside the white-label settings.
expectText('frontend/src/features/guide/guideContent.ts', "teamName: 'فريق وصلة تك'", 'the credited team name');
expectText('frontend/src/features/guide/guideContent.ts', "latinName: 'Wasla Tech'", 'the Latin team name');
expectText('frontend/src/features/guide/guideContent.ts', "websiteUrl: 'https://waslatech.tech'", 'the official website URL');
expectText('frontend/src/features/guide/guideContent.ts', "repositoryUrl: 'https://github.com/alf-2006/wasla-platform'", 'the source repository URL');
expectText('frontend/src/features/guide/guideContent.ts', "license: 'MIT'", 'the license identifier');
expectText('frontend/src/features/guide/GuidePage.tsx', 'WASLA_CREDIT.teamName', 'visible team credit in the Guide page');
expectText('frontend/src/features/guide/GuidePage.tsx', 'WASLA_CREDIT.websiteUrl', 'a link to the official website');
expectText('frontend/src/features/guide/GuidePage.tsx', 'WASLA_CREDIT.repositoryUrl', 'a link to the source repository');
expectText('docs/ATTRIBUTION.md', 'https://waslatech.tech', 'the documented official website URL');
expectText('docs/ATTRIBUTION.md', 'MIT', 'the documented MIT license');

if (failures.length > 0) {
  for (const failure of failures) console.error(`::error::Attribution check failed — ${failure}`);
  process.exitCode = 1;
} else {
  console.log('Attribution integrity check passed: Team Wasla credit, official links, and MIT are present.');
}
