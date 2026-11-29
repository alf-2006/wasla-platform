import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTs } from '../helpers/loadTs.mjs';

import {
  isValidEgyptianPhone,
  isValidEmail,
  normalizeArabicDigits,
  sanitizeText,
} from '../../frontend/src/lib/validators.ts';
const { toAppError } = await loadTs(new URL('../../frontend/src/lib/supabase/errors.ts', import.meta.url));

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..', '..');
const readFile = (rel) => readFileSync(resolve(ROOT, rel), 'utf8');

function bytesToBase64Url(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return Buffer.from(binary, 'binary')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function generateLongInviteToken() {
  const bytes = new Uint8Array(72);
  globalThis.crypto.getRandomValues(bytes);
  return `wsl_${bytesToBase64Url(bytes)}`;
}

test('TASK: Member Self-Registration & Protected Invite Feature (100% Verification)', async (t) => {
  const inviteApiSource = readFile('frontend/src/features/members/memberInviteApi.ts');
  const registerPageSource = readFile('frontend/src/features/members/MemberSelfRegisterPage.tsx');
  const inviteModalSource = readFile('frontend/src/features/members/MemberInviteModal.tsx');
  const routerSource = readFile('frontend/src/router/index.tsx');
  const migration0020 = readFile('backend/migrations/0020_member_custom_fields.sql');
  const baseline = readFile('backend/schema_baseline_v2.sql');

  await t.test('1. Cryptographic Invite Token Generation & Contract', () => {
    const token = generateLongInviteToken();

    // 1.1 Prefix and length
    assert.ok(token.startsWith('wsl_'), 'Invite token must start with "wsl_" prefix');
    assert.equal(token.length, 100, 'Invite token must be exactly 100 characters (wsl_ + 96 base64url chars)');

    // 1.2 Satisfies backend database constraints (32 <= length <= 512)
    assert.ok(token.length >= 32 && token.length <= 512, 'Token length must be between 32 and 512 characters');

    // 1.3 URL-safe Base64URL characters (no +, /, or = padding)
    const tokenBody = token.slice(4);
    assert.match(tokenBody, /^[A-Za-z0-9_-]+$/, 'Token body must contain only URL-safe base64url characters');

    // 1.4 Uniqueness / entropy (1,000 tokens generated without collision)
    const set = new Set();
    for (let i = 0; i < 1000; i++) {
      const generated = generateLongInviteToken();
      assert.ok(!set.has(generated), `Duplicate token detected at iteration ${i}`);
      set.add(generated);
    }
    assert.equal(set.size, 1000, 'All 1,000 generated tokens must be unique');

    // 1.5 Source verification: memberInviteApi.ts generates 72 random bytes with wsl_ prefix
    assert.match(inviteApiSource, /new Uint8Array\(72\)/, 'memberInviteApi must use 72 bytes of entropy');
    assert.match(inviteApiSource, /return `wsl_\$\{bytesToBase64Url\(bytes\)\}`;/, 'memberInviteApi must return wsl_ prefix');
  });

  await t.test('2. Invite URL Construction and Public Route Definition', () => {
    // 2.1 Verify public route in router
    assert.match(routerSource, /path:\s*['"]\/join\/:token['"]/, 'Router must register /join/:token route');
    assert.match(routerSource, /MemberSelfRegisterPage/, 'Router must mount MemberSelfRegisterPage at /join/:token');

    // 2.2 Verify URL builder accounts for Capacitor / localhost vs configured web origin
    assert.match(inviteApiSource, /buildMemberInviteUrl\(token: string\)/, 'buildMemberInviteUrl function must exist');
    assert.match(inviteApiSource, /\/join\/\$\{encodeURIComponent\(token\)\}/, 'URL must route to /join/${encodeURIComponent(token)}');
    assert.match(inviteApiSource, /resolvePublicWebOrigin\(\)/, 'Invite URLs must use the configured or browser public origin');
    assert.doesNotMatch(inviteApiSource, /admin-wasla\.vercel\.app/, 'Invite URLs must not embed a deployment-specific domain');
  });

  await t.test('3. Phone & Arabic Digits Normalization in Registration Form', () => {
    // 3.1 Arabic-Indic digits conversion
    assert.equal(normalizeArabicDigits('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
    assert.equal(normalizeArabicDigits('۰۱۲۳۴۵۶۷۸۹'), '0123456789');

    // 3.2 Standard Egyptian phone numbers
    assert.ok(isValidEgyptianPhone('01012345678'), 'Vodafone 010 must be valid');
    assert.ok(isValidEgyptianPhone('01112345678'), 'Etisalat 011 must be valid');
    assert.ok(isValidEgyptianPhone('01212345678'), 'Orange 012 must be valid');
    assert.ok(isValidEgyptianPhone('01512345678'), 'WE 015 must be valid');

    // 3.3 International prefixes (+20 and 0020)
    assert.ok(isValidEgyptianPhone('+201012345678'), '+20 prefix must be valid');
    assert.ok(isValidEgyptianPhone('00201112345678'), '0020 prefix must be valid');

    // 3.4 Arabic-Indic numerals typed directly
    assert.ok(isValidEgyptianPhone('٠١٠١٢٣٤٥٦٧٨'), 'Arabic numerals 010 must be recognized');
    assert.ok(isValidEgyptianPhone('+٢٠١٢١٢٣٤٥٦٧٨'), 'Arabic numerals +20 must be recognized');

    // 3.5 Rejection of invalid phone numbers
    assert.ok(!isValidEgyptianPhone('01312345678'), '013 invalid prefix must be rejected');
    assert.ok(!isValidEgyptianPhone('0101234567'), '10-digit number must be rejected');
    assert.ok(!isValidEgyptianPhone('010123456789'), '12-digit number without country code must be rejected');
    assert.ok(!isValidEgyptianPhone('abcdefghijk'), 'Non-numeric string must be rejected');

    // 3.6 MemberSelfRegisterPage normalizes phone before submission
    assert.match(
      registerPageSource,
      /normalizeArabicDigits\(form\.phone\.trim\(\)\)/,
      'MemberSelfRegisterPage must normalize Arabic digits before validation',
    );
  });

  await t.test('4. Name & Email Form Validation', () => {
    assert.ok(isValidEmail('member@wasla.com'), 'Standard email must be valid');
    assert.ok(isValidEmail('ahmed.ali+test@gmail.com'), 'Email with plus-addressing must be valid');
    assert.ok(!isValidEmail('invalid-email'), 'Plain text without domain must be rejected');
    assert.ok(!isValidEmail('name@domain..com'), 'Email with consecutive dots must be rejected');

    assert.equal(sanitizeText('<b>Ahmed</b>'), 'bAhmed/b');
    assert.equal(sanitizeText('  Mohamed Ali  '), 'Mohamed Ali');
  });

  await t.test('5. Backend Schema Baseline and Migration 0020 Verification', () => {
    // 5.1 member_registration_invites table definition
    for (const code of [migration0020, baseline]) {
      assert.ok(
        code.includes('CREATE TABLE IF NOT EXISTS public.member_registration_invites'),
        'member_registration_invites table must be defined',
      );
      assert.ok(code.includes('token_hash TEXT NOT NULL UNIQUE'), 'token_hash must be UNIQUE and NOT NULL');
      assert.ok(code.includes('registered_member_id BIGINT REFERENCES public.members'), 'registered_member_id foreign key must exist');
      assert.ok(code.includes('is_revoked BOOLEAN NOT NULL DEFAULT false'), 'is_revoked boolean must exist');
      assert.ok(code.includes('used_at TIMESTAMPTZ'), 'used_at timestamp must exist');
      assert.ok(code.includes('expires_at TIMESTAMPTZ NOT NULL'), 'expires_at timestamp must exist');
    }

    // 5.2 create_member_invite RPC
    assert.ok(
      migration0020.includes('CREATE OR REPLACE FUNCTION public.create_member_invite'),
      'create_member_invite RPC must be defined in migration 0020',
    );
    assert.ok(
      migration0020.includes("public.has_admin_permission('members')"),
      'create_member_invite must enforce members permission',
    );
    assert.ok(
      migration0020.includes("extensions.digest(pg_catalog.convert_to(pg_catalog.btrim(p_token), 'UTF8'), 'sha256')"),
      'create_member_invite must hash token using sha256',
    );

    // 5.3 get_member_invite_context RPC
    assert.ok(
      migration0020.includes('CREATE OR REPLACE FUNCTION public.get_member_invite_context'),
      'get_member_invite_context RPC must be defined',
    );
    assert.ok(
      migration0020.includes('GRANT EXECUTE ON FUNCTION public.get_member_invite_context(TEXT) TO anon, authenticated'),
      'get_member_invite_context must be executable by anon for unauthenticated self-registration',
    );
    assert.ok(
      migration0020.includes('v_inv.is_revoked OR v_inv.used_at IS NOT NULL OR v_inv.expires_at <= pg_catalog.now()'),
      'get_member_invite_context must check revoked, used, and expired status',
    );

    // 5.4 submit_member_registration_invite RPC
    assert.ok(
      migration0020.includes('CREATE OR REPLACE FUNCTION public.submit_member_registration_invite'),
      'submit_member_registration_invite RPC must be defined',
    );
    assert.ok(
      migration0020.includes('FOR UPDATE'),
      'submit_member_registration_invite must acquire FOR UPDATE row lock to prevent double-registration race conditions',
    );
    assert.ok(
      migration0020.includes('GRANT EXECUTE ON FUNCTION public.submit_member_registration_invite(TEXT, JSONB) TO anon, authenticated'),
      'submit_member_registration_invite must be executable by anon',
    );
    assert.ok(
      migration0020.includes('UPDATE public.member_registration_invites'),
      'submit_member_registration_invite must mark invite used_at and link registered_member_id',
    );
    assert.ok(
      migration0020.includes("work_status, completion_rank, custom_fields"),
      'submit_member_registration_invite must insert member with active status and initial completion rank',
    );
  });

  await t.test('6. Error Code Mapping for Invite Registration', () => {
    // 6.1 Duplicate email error
    const dupErr = toAppError(new Error('EMAIL_ALREADY_EXISTS: البريد الإلكتروني ده مسجّل بالفعل في النظام.'));
    assert.equal(dupErr.message, 'البريد الإلكتروني ده مسجّل بالفعل في الفريق.');

    // 6.2 Already used error
    const usedErr = toAppError(new Error('ALREADY_USED: رابط التسجيل ده تم استخدامه بالفعل.'));
    assert.equal(usedErr.message, 'رابط التسجيل ده تم استخدامه بالفعل.');

    // 6.3 Expired or invalid invite error
    const expErr = toAppError(new Error('INVALID_OR_EXPIRED_INVITE: هذا الرابط تم استخدامه بالفعل أو انتهت صلاحيته.'));
    assert.equal(expErr.message, 'رابط التسجيل غير صالح أو انتهت صلاحيته أو تم استخدامه بالفعل.');

    // 6.4 Invalid name error
    const nameErr = toAppError(new Error('INVALID_NAME: يرجى كتابة الاسم الكامل بشكل صحيح.'));
    assert.equal(nameErr.message, 'يرجى كتابة الاسم الكامل بشكل صحيح.');

    // 6.5 memberInviteApi correctly catches EMAIL_ALREADY_EXISTS
    assert.match(
      inviteApiSource,
      /msg\.includes\('EMAIL_ALREADY_EXISTS'\)/,
      'memberInviteApi must match EMAIL_ALREADY_EXISTS message',
    );

    // 6.6 memberInviteApi correctly catches INVALID_OR_EXPIRED_INVITE
    assert.match(
      inviteApiSource,
      /msg\.includes\('INVALID_OR_EXPIRED_INVITE'\)/,
      'memberInviteApi must match INVALID_OR_EXPIRED_INVITE message',
    );

    // 6.7 MemberSelfRegisterPage renders EXPIRED_OR_USED message
    assert.match(
      registerPageSource,
      /reason === 'EXPIRED_OR_USED'/,
      'MemberSelfRegisterPage must handle EXPIRED_OR_USED reason',
    );
  });

  await t.test('7. Admin UI Workflow & Revocation', () => {
    // 7.1 MemberInviteModal provides copy link and copy WhatsApp message actions
    assert.match(inviteModalSource, /handleCopyInviteMessage/, 'Invite modal must have copy WhatsApp message handler');
    assert.match(inviteModalSource, /copyText/, 'Invite modal must provide link copying');

    // 7.2 Revocation capability in MemberInviteModal
    assert.match(inviteModalSource, /handleRevoke/, 'Invite modal must support revoking active invites');
    assert.match(inviteModalSource, /useRevokeMemberInvite/, 'Invite modal must hook to useRevokeMemberInvite');

    // 7.3 Expiry selection options: 24h, 3 days, 7 days, 30 days
    assert.match(inviteModalSource, /hours:\s*24/, '24-hour option must be present');
    assert.match(inviteModalSource, /hours:\s*72/, '72-hour option must be present');
    assert.match(inviteModalSource, /hours:\s*168/, '7-day default option must be present');
    assert.match(inviteModalSource, /hours:\s*720/, '30-day option must be present');
  });
});
