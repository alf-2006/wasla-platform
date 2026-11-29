#!/usr/bin/env node
/**
 * Token-level contrast report for the neutral theme.
 *
 * The matrix is intentionally informational for every text/surface token pair;
 * the semantic checks below enforce the pairs that the UI actually composes.
 * This keeps the report useful without rejecting valid inverse or accent tokens
 * merely because they are not intended to sit on every surface.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const tokensPath = path.join(here, '../src/styles/tokens.css');
const source = readFileSync(tokensPath, 'utf8');

const LIGHT_START = 0;
const DARK_START = source.indexOf('\n.dark,');
if (DARK_START < 0) throw new Error('Could not find the dark token block in tokens.css');

function parseBlock(block) {
  return Object.fromEntries([...block.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;{}]+);/gi)].map((match) => [match[1], match[2].trim()]));
}

const raw = {
  light: parseBlock(source.slice(LIGHT_START, DARK_START)),
  dark: parseBlock(source.slice(DARK_START)),
};

function resolve(name, values, stack = []) {
  if (stack.includes(name)) throw new Error(`Circular token reference: ${[...stack, name].join(' -> ')}`);
  const value = values[name];
  if (!value) return null;
  return value.replace(/var\((--[a-z0-9-]+)\)/gi, (_, reference) => resolve(reference, values, [...stack, name]) ?? `var(${reference})`);
}

function hex(value) {
  const match = value.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return null;
  const digits = match[1].length === 3 ? match[1].split('').map((digit) => digit + digit).join('') : match[1];
  return [0, 2, 4].map((offset) => Number.parseInt(digits.slice(offset, offset + 2), 16) / 255);
}

function luminance(value) {
  const rgb = hex(value);
  if (!rgb) return null;
  const linear = rgb.map((channel) => (channel <= 0.03928 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4));
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function ratio(foreground, background) {
  const fg = luminance(foreground);
  const bg = luminance(background);
  if (fg === null || bg === null) return null;
  const [hi, lo] = fg >= bg ? [fg, bg] : [bg, fg];
  return (hi + 0.05) / (lo + 0.05);
}

const surfaces = [
  '--background', '--card', '--popover', '--secondary', '--muted', '--accent',
  '--sunken', '--elevated', '--sidebar', '--surface', '--surface-2', '--bg',
  '--bg-elevated', '--card-hover',
];
const textTokens = [
  '--foreground', '--card-foreground', '--popover-foreground', '--secondary-foreground',
  '--muted-foreground', '--subtle-foreground', '--accent-foreground', '--primary-foreground',
  '--sidebar-foreground', '--sidebar-primary-foreground', '--sidebar-accent-foreground',
  '--link-text', '--text', '--text-2', '--text-secondary', '--text-muted', '--text-inverse',
  '--inverse-foreground', '--destructive', '--success', '--warning', '--attention-foreground',
  '--attention-soft-foreground', '--status-late-fg', '--status-review-fg', '--status-bonus-fg',
  '--status-approved-fg', '--status-changes-fg', '--status-pending-fg', '--rank-gold-fg',
  '--rank-silver-fg', '--rank-bronze-fg',
];
const semanticPairs = [
  ['--foreground', '--background', 4.5],
  ['--card-foreground', '--card', 4.5],
  ['--popover-foreground', '--popover', 4.5],
  ['--secondary-foreground', '--secondary', 4.5],
  ['--muted-foreground', '--muted', 4.5],
  ['--subtle-foreground', '--surface-2', 4.5],
  ['--accent-foreground', '--accent', 4.5],
  ['--primary-foreground', '--primary', 4.5],
  ['--sidebar-foreground', '--sidebar', 4.5],
  ['--sidebar-primary-foreground', '--sidebar-primary', 4.5],
  ['--sidebar-accent-foreground', '--sidebar-accent', 4.5],
  ['--link-text', '--background', 4.5],
  ['--text', '--background', 4.5],
  ['--text-2', '--surface-2', 4.5],
  ['--text-secondary', '--surface-2', 4.5],
  ['--text-muted', '--surface-2', 4.5],
  ['--inverse-foreground', '--inverse', 4.5],
  ['--destructive', '--background', 4.5],
  ['--destructive', '--card', 4.5],
  ['--destructive', '--surface-2', 4.5],
  ['--success', '--background', 3],
  ['--warning', '--background', 3],
  ['--status-late-fg', '--status-late-bg', 4.5],
  ['--status-review-fg', '--status-review-bg', 4.5],
  ['--status-bonus-fg', '--status-bonus-bg', 4.5],
  ['--status-approved-fg', '--status-approved-bg', 4.5],
  ['--status-changes-fg', '--status-changes-bg', 4.5],
  ['--status-pending-fg', '--status-pending-bg', 4.5],
  ['--rank-gold-fg', '--rank-gold-bg', 4.5],
  ['--rank-silver-fg', '--rank-silver-bg', 4.5],
  ['--rank-bronze-fg', '--rank-bronze-bg', 4.5],
];
const borderPairs = [
  ['--status-late-border', '--status-late-bg'],
  ['--status-review-border', '--status-review-bg'],
  ['--status-bonus-border', '--status-bonus-bg'],
  ['--status-approved-border', '--status-approved-bg'],
  ['--status-changes-border', '--status-changes-bg'],
  ['--status-pending-border', '--status-pending-bg'],
];

let failures = 0;
for (const [mode, values] of Object.entries(raw)) {
  console.log(`\n${mode.toUpperCase()} CONTRAST MATRIX`);
  const resolved = Object.fromEntries(Object.keys(values).map((name) => [name, resolve(name, values)]));
  for (const text of textTokens) {
    const foreground = resolved[text];
    if (!foreground) continue;
    for (const surface of surfaces) {
      const background = resolved[surface];
      if (!background) continue;
      const value = ratio(foreground, background);
      console.log(`${text} on ${surface}: ${value === null ? 'n/a' : `${value.toFixed(2)}:1`}`);
    }
  }
  console.log(`\n${mode.toUpperCase()} SEMANTIC CHECKS`);
  for (const [foregroundToken, backgroundToken, target] of semanticPairs) {
    const value = ratio(resolved[foregroundToken], resolved[backgroundToken]);
    const pass = value !== null && value >= target;
    console.log(`${pass ? 'PASS' : 'FAIL'} ${foregroundToken} on ${backgroundToken}: ${value === null ? 'n/a' : `${value.toFixed(2)}:1`} (target ${target}:1)`);
    if (!pass) failures += 1;
  }
  for (const [borderToken, backgroundToken] of borderPairs) {
    const value = ratio(resolved[borderToken], resolved[backgroundToken]);
    const pass = value !== null && value >= 3;
    console.log(`${pass ? 'PASS' : 'FAIL'} ${borderToken} on ${backgroundToken}: ${value === null ? 'n/a' : `${value.toFixed(2)}:1`} (target 3:1)`);
    if (!pass) failures += 1;
  }
}

if (failures > 0) {
  console.error(`\n${failures} contrast checks failed.`);
  process.exitCode = 1;
} else {
  console.log('\nAll semantic body-text and UI contrast checks passed.');
}
