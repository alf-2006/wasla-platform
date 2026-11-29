import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import ts from '../../frontend/node_modules/typescript/lib/typescript.js';

const src = fileURLToPath(new URL('../../frontend/src/', import.meta.url));
const files = (dir) => readdirSync(dir, { withFileTypes: true }).flatMap((item) => item.isDirectory() ? files(path.join(dir, item.name)) : [path.join(dir, item.name)]);

test('locale changes never translate controlled option values or JSX identities', () => {
  const violations = [];
  for (const file of files(src).filter((name) => name.endsWith('.tsx'))) {
    const source = readFileSync(file, 'utf8');
    const ast = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const visit = (node) => {
      if (ts.isJsxAttribute(node) && ['value', 'key', 'id', 'name'].includes(node.name.getText(ast))) {
        const attribute = node.name.getText(ast);
        const element = node.parent.parent.tagName?.getText(ast);
        const isIdentityOrFormValue = attribute === 'key' || /^[a-z]/.test(element || '');
        if (isIdentityOrFormValue && /\b(?:translate|t)\(/.test(node.initializer?.getText(ast) || '')) violations.push(`${path.relative(src, file)}:${node.getText(ast)}`);
      }
      ts.forEachChild(node, visit);
    };
    visit(ast);
  }
  assert.deepEqual(violations, [], 'translation is display-only and cannot mutate canonical form values or identities');
});

test('admin member profile keeps custom labels verbatim and translates fixed labels separately', () => {
  const source = readFileSync(path.join(src, 'features/members/MemberProfileModal.tsx'), 'utf8');
  assert.match(source, /label:\s*field\.label/);
  assert.match(source, /label:\s*translate\('رقم الهاتف'\)/);
  assert.match(source, /\{label\}/);
  assert.doesNotMatch(source, /translate\(label\)/);
  assert.match(source, /translate\('\{p0\} نقطة'/);
});

test('registration device options retain canonical values and unavailable invite reasons translate at display', () => {
  const source = readFileSync(path.join(src, 'features/members/MemberSelfRegisterPage.tsx'), 'utf8');
  assert.match(source, /<option key=\{opt\} value=\{opt\}>/);
  assert.match(source, /\{translate\(reasonText\)\}/);
});
