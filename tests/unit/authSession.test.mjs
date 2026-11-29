import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadTs } from '../helpers/loadTs.mjs';

// Direct ESM imports of actual production functions
import {
  isMemberDeviceSessionError,
  MEMBER_SESSION_ERROR_CODES,
  createSessionExpirationManager,
  createSessionAwareQueryClient,
} from '../../frontend/src/lib/auth/sessionExpiration.ts';
const { toAppError } = await loadTs(new URL('../../frontend/src/lib/supabase/errors.ts', import.meta.url));

const here = path.dirname(fileURLToPath(import.meta.url));
const frontendSrc = (p) => readFileSync(path.resolve(here, '../../frontend', p), 'utf8');

function createMockStorage() {
  const map = new Map();
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    clear: () => { map.clear(); },
    get length() { return map.size; },
    get raw() { return Object.fromEntries(map); },
  };
}

test('BUG-04: isMemberDeviceSessionError correctly classifies explicit device session error codes', () => {
  // Test explicit codes in error objects
  for (const code of MEMBER_SESSION_ERROR_CODES) {
    assert.equal(
      isMemberDeviceSessionError({ code, message: 'Session failed' }),
      true,
      `Should match error object with code: ${code}`
    );
    assert.equal(
      isMemberDeviceSessionError(new Error(`${code}: Explicit backend failure`)),
      true,
      `Should match Error instance with message containing: ${code}`
    );
  }

  // Exact PostgreSQL backend error messages
  assert.equal(
    isMemberDeviceSessionError(new Error('DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.')),
    true,
    'Must match backend session expired error'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('DEVICE_REQUIRED: يلزم رمز جهاز صالح للتحقق من الجلسة.')),
    true,
    'Must match backend missing device token error'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('DEVICE_REQUIRED: رمز الجهاز غير صالح.')),
    true,
    'Must match backend invalid device token error'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('DEVICE_REQUIRED: يلزم رمز الجهاز للتحقق من هوية العضو.')),
    true,
    'Must match 0009 backend missing device token error'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('DEVICE_REQUIRED: سجّل دخولك من جديد للتحقق من جلسة الجهاز.')),
    true,
    'Must match client query guard error'
  );

  // Exact Arabic translated messages from toAppError
  assert.equal(
    isMemberDeviceSessionError(new Error('رمز الجهاز مش صحيح. سجّل دخولك تاني.')),
    true,
    'Must match translated DEVICE_REQUIRED message'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('رمز الجهاز غير صالح. سجّل دخولك تاني.')),
    true,
    'Must match translated INVALID_DEVICE_TOKEN message'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('جلسة العضو غير صالحة. سجّل دخولك تاني.')),
    true,
    'Must match translated INVALID_MEMBER_SESSION message'
  );
  assert.equal(
    isMemberDeviceSessionError(new Error('جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.')),
    true,
    'Must match translated SESSION_EXPIRED message'
  );
});

test('BUG-04: isMemberDeviceSessionError strictly excludes generic network, server, and unrelated errors', () => {
  const genericErrors = [
    new Error('Failed to fetch'),
    new Error('NetworkError when attempting to fetch resource.'),
    new Error('TypeError: fetch failed'),
    new Error('500 Internal Server Error'),
    new Error('42501: permission denied for table members'),
    new Error('PGRST116: JSON object requested, multiple (or no) rows returned'),
    new Error('ADMIN_APPROVAL_FORBIDDEN: الاعتماد حق إداري حصرياً.'),
    new Error('ADMIN_ONLY: الإجراء ده متاح للإدارة بس.'),
    new Error('TASK_NOT_FOUND: المهمة غير موجودة.'),
    new Error('MEMBER_NOT_FOUND: العضو غير موجود في قاعدة البيانات.'),
    new Error('معرفناش نتصل بالخادم. اتأكد من اتصالك بالإنترنت وجرّب تاني.'),
    new Error('معرفناش نحمّل مهامك.'),
    new Error('معرفناش نحمّل الإعلانات.'),
    null,
    undefined,
    '',
    {},
  ];

  for (const err of genericErrors) {
    assert.equal(
      isMemberDeviceSessionError(err),
      false,
      `Generic error must NOT trigger device session logout: ${err instanceof Error ? err.message : String(err)}`
    );
  }
});

test('BUG-04: toAppError preserves code property for all member session codes and maps them to clean Arabic', () => {
  const testCases = [
    {
      raw: { message: 'DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.', code: 'P0001' },
      expectedCode: 'DEVICE_REQUIRED',
      expectedMsg: 'رمز الجهاز مش صحيح. سجّل دخولك تاني.',
    },
    {
      raw: { message: 'INVALID_DEVICE_TOKEN: Device token signature mismatch', code: 'P0001' },
      expectedCode: 'INVALID_DEVICE_TOKEN',
      expectedMsg: 'رمز الجهاز غير صالح. سجّل دخولك تاني.',
    },
    {
      raw: { message: 'INVALID_MEMBER_SESSION: Member session revoked by system', code: 'P0001' },
      expectedCode: 'INVALID_MEMBER_SESSION',
      expectedMsg: 'جلسة العضو غير صالحة. سجّل دخولك تاني.',
    },
    {
      raw: { message: 'SESSION_EXPIRED: Token expired after 90 days of inactivity', code: 'P0001' },
      expectedCode: 'SESSION_EXPIRED',
      expectedMsg: 'جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.',
    },
  ];

  for (const tc of testCases) {
    const appErr = toAppError(tc.raw, 'fallback error');
    assert.equal(appErr.code, tc.expectedCode, `toAppError must preserve code ${tc.expectedCode}`);
    assert.equal(appErr.message, tc.expectedMsg, `toAppError must map clean Arabic message for ${tc.expectedCode}`);
    assert.equal(
      isMemberDeviceSessionError(appErr),
      true,
      `isMemberDeviceSessionError must recognize toAppError output for ${tc.expectedCode}`
    );
  }

  // Admin auth error isolation: Admin JWT expiration must NOT be classified as member device session error
  const adminAuthErrors = [
    toAppError(new Error('JWT expired'), 'auth error'),
    toAppError(new Error('invalid api key'), 'auth error'),
    toAppError(new Error('401 Unauthorized'), 'auth error'),
    toAppError(new Error('403 Forbidden: Invalid token'), 'auth error'),
  ];
  for (const adminErr of adminAuthErrors) {
    assert.equal(
      isMemberDeviceSessionError(adminErr),
      false,
      `Admin auth error (${adminErr.message}) must NOT trigger member device session expiration`
    );
  }
});

test('BUG-04: Valid device session remains authenticated when non-session errors occur', () => {
  const mockLocalStorage = createMockStorage();
  const mockSessionStorage = createMockStorage();

  let member = { id: 42, full_name: 'Member Name', email: 'member@test.com' };
  let token = 'device-token-abc-123';
  mockLocalStorage.setItem('wasla_member_session', JSON.stringify(member));
  mockLocalStorage.setItem('wasla_device_token', token);

  let logoutCalled = false;
  let navigateCalled = false;

  const manager = createSessionExpirationManager({
    getMember: () => member,
    getDeviceToken: () => token,
    logoutMember: () => {
      logoutCalled = true;
      member = null;
      token = null;
      mockLocalStorage.removeItem('wasla_member_session');
      mockLocalStorage.removeItem('wasla_device_token');
    },
    navigate: () => { navigateCalled = true; },
  });

  // Simulate network glitch error
  const networkError = new Error('Failed to fetch');
  if (isMemberDeviceSessionError(networkError)) {
    manager.expireSession();
  }

  assert.equal(logoutCalled, false, 'Logout must not be called on network glitch');
  assert.equal(navigateCalled, false, 'Navigation must not be triggered on network glitch');
  assert.ok(member !== null, 'Member must remain authenticated');
  assert.equal(mockLocalStorage.getItem('wasla_device_token'), 'device-token-abc-123');
});

test('BUG-04: Explicit invalid-device-session response triggers logout, storage cleanup, and redirect', () => {
  const mockLocalStorage = createMockStorage();
  const mockSessionStorage = createMockStorage();

  let member = { id: 101, full_name: 'Sara', email: 'sara@test.com' };
  let deviceToken = 'valid-token-xyz';
  let memberRemember = '1';

  // Seed storage
  mockLocalStorage.setItem('wasla_member_session', JSON.stringify(member));
  mockLocalStorage.setItem('wasla_device_token', deviceToken);
  mockLocalStorage.setItem('wasla_member_remember', memberRemember);
  mockSessionStorage.setItem('wasla_member_session', JSON.stringify(member));
  mockSessionStorage.setItem('wasla_device_token', deviceToken);
  mockSessionStorage.setItem('wasla_member_remember', memberRemember);

  // Preserve unrelated admin state
  mockLocalStorage.setItem('wasla_admin_remember', '1');
  mockLocalStorage.setItem('sb-test-auth-token', 'admin-token-123');

  let cancelledQueries = [];
  let removedQueries = [];
  let toastedMessage = null;
  let navigatedTo = null;

  const manager = createSessionExpirationManager({
    getMember: () => member,
    getDeviceToken: () => deviceToken,
    logoutMember: () => {
      member = null;
      deviceToken = null;
      mockLocalStorage.removeItem('wasla_member_session');
      mockLocalStorage.removeItem('wasla_device_token');
      mockLocalStorage.removeItem('wasla_member_remember');
      mockSessionStorage.removeItem('wasla_member_session');
      mockSessionStorage.removeItem('wasla_device_token');
      mockSessionStorage.removeItem('wasla_member_remember');
    },
    navigate: (path, opts) => {
      navigatedTo = { path, opts };
    },
    queryClient: {
      cancelQueries: (filter) => { cancelledQueries.push(filter.queryKey[0]); },
      removeQueries: (filter) => { removedQueries.push(filter.queryKey[0]); },
    },
    showToast: (msg) => { toastedMessage = msg; },
    getCurrentPath: () => '/portal',
  });

  const backendError = new Error('DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.');
  assert.equal(isMemberDeviceSessionError(backendError), true);

  const handled = manager.expireSession({ reason: 'DEVICE_REQUIRED' });
  assert.equal(handled, true, 'Handler should return true on successful session expiration');

  // Verify member state cleared
  assert.equal(member, null, 'Member state must be cleared');
  assert.equal(deviceToken, null, 'Device token must be cleared');

  // Verify member storage cleared in both localStorage and sessionStorage
  assert.equal(mockLocalStorage.getItem('wasla_member_session'), null);
  assert.equal(mockLocalStorage.getItem('wasla_device_token'), null);
  assert.equal(mockLocalStorage.getItem('wasla_member_remember'), null);
  assert.equal(mockSessionStorage.getItem('wasla_member_session'), null);
  assert.equal(mockSessionStorage.getItem('wasla_device_token'), null);
  assert.equal(mockSessionStorage.getItem('wasla_member_remember'), null);

  // Verify queries were cancelled and removed
  assert.ok(cancelledQueries.includes('member-tasks'));
  assert.ok(cancelledQueries.includes('member_portal_evaluations'));
  assert.ok(cancelledQueries.includes('member-bonus'));
  assert.ok(cancelledQueries.includes('member-bonus-infinite'));
  assert.ok(removedQueries.includes('member-tasks'));
  assert.ok(removedQueries.includes('member_portal_evaluations'));
  assert.ok(removedQueries.includes('member-bonus'));
  assert.ok(removedQueries.includes('member-bonus-infinite'));

  // Verify user notification
  assert.equal(toastedMessage, 'انتهت صلاحية جلسة هذا الجهاز — يرجى تسجيل الدخول مجدداً.');

  // Verify clean redirect to /login
  assert.deepEqual(navigatedTo, { path: '/login', opts: { replace: true } });

  // Verify admin state is completely preserved
  assert.equal(mockLocalStorage.getItem('wasla_admin_remember'), '1', 'Admin remember preference must be untouched');
  assert.equal(mockLocalStorage.getItem('sb-test-auth-token'), 'admin-token-123', 'Admin auth token must be untouched');
});

test('BUG-04: Repeated expiration responses do not create redirect loops (idempotency)', () => {
  let member = { id: 1, full_name: 'Test' };
  let token = 'token-1';
  let logoutCount = 0;
  let navigateCount = 0;
  let toastCount = 0;

  const manager = createSessionExpirationManager({
    getMember: () => member,
    getDeviceToken: () => token,
    logoutMember: () => {
      logoutCount++;
      member = null;
      token = null;
    },
    navigate: () => { navigateCount++; },
    showToast: () => { toastCount++; },
    getCurrentPath: () => '/portal',
  });

  // Fire 5 times concurrently / consecutively
  const r1 = manager.expireSession();
  const r2 = manager.expireSession();
  const r3 = manager.expireSession();
  const r4 = manager.expireSession();
  const r5 = manager.expireSession();

  assert.equal(r1, true, 'First expiration must succeed');
  assert.equal(r2, false, 'Immediate second call must be blocked');
  assert.equal(r3, false, 'Immediate third call must be blocked');
  assert.equal(r4, false, 'Immediate fourth call must be blocked');
  assert.equal(r5, false, 'Immediate fifth call must be blocked');

  assert.equal(logoutCount, 1, 'logoutMember must only be called once');
  assert.equal(navigateCount, 1, 'navigate must only be called once');
  assert.equal(toastCount, 1, 'toast must only be called once');
});

test('BUG-04: Expiration handler does not redirect if user is already at /login', () => {
  let member = { id: 1, full_name: 'Test' };
  let token = 'token-1';
  let navigateCount = 0;

  const manager = createSessionExpirationManager({
    getMember: () => member,
    getDeviceToken: () => token,
    logoutMember: () => {
      member = null;
      token = null;
    },
    navigate: () => { navigateCount++; },
    getCurrentPath: () => '/login', // User already on login screen
  });

  const handled = manager.expireSession();
  assert.equal(handled, true);
  assert.equal(navigateCount, 0, 'Must NOT trigger redirect when already on /login');
});

test('BUG-04: Source check - auth.ts purges wasla_member_remember and connects sessionExpiration', () => {
  const authCode = frontendSrc('src/store/auth.ts');

  // Verify logoutMember purges MEMBER_REMEMBER_KEY
  assert.match(
    authCode,
    /logoutMember:\s*\(\)\s*=>\s*\{[\s\S]*?removeFromBoth\(SAVED_MEMBER_KEY\);[\s\S]*?clearDeviceToken\(\);[\s\S]*?removeFromBoth\(MEMBER_REMEMBER_KEY\);[\s\S]*?set\(\{\s*currentMember:\s*null\s*\}\);/,
    'logoutMember must purge SAVED_MEMBER_KEY, DEVICE_TOKEN_KEY, and MEMBER_REMEMBER_KEY'
  );

  // Verify sessionExpiration exports
  assert.match(authCode, /export\s*\{\s*isMemberDeviceSessionError\s*\}/, 'auth.ts must export isMemberDeviceSessionError');
  assert.match(authCode, /export\s+const\s+handleMemberSessionExpiration/, 'auth.ts must export handleMemberSessionExpiration');
  assert.match(authCode, /export\s+const\s+setSessionExpirationNavigator/, 'auth.ts must export setSessionExpirationNavigator');
  assert.match(authCode, /export\s+const\s+setSessionExpirationQueryClient/, 'auth.ts must export setSessionExpirationQueryClient');
});

test('BUG-04: Source check - queryClient module configures QueryCache, MutationCache, retry override, and wiring', () => {
  const mainCode = frontendSrc('src/main.tsx');
  const queryClientCode = frontendSrc('src/lib/queryClient.ts');

  assert.match(
    queryClientCode,
    /queryCache:\s*new\s+QueryCache\(\{[\s\S]*?onError:\s*\(error\)\s*=>\s*\{[\s\S]*?isMemberDeviceSessionError\(error\)[\s\S]*?handleMemberSessionExpiration\(\)/,
    'queryClient.ts QueryCache must handle device session errors with handleMemberSessionExpiration'
  );

  assert.match(
    queryClientCode,
    /mutationCache:\s*new\s+MutationCache\(\{[\s\S]*?onError:\s*\(error\)\s*=>\s*\{[\s\S]*?isMemberDeviceSessionError\(error\)[\s\S]*?handleMemberSessionExpiration\(\)/,
    'queryClient.ts MutationCache must handle device session errors with handleMemberSessionExpiration'
  );

  assert.match(
    queryClientCode,
    /retry:\s*\(failureCount,\s*error\)\s*=>\s*\{[\s\S]*?if\s*\(isMemberDeviceSessionError\(error\)\)\s*\{?\s*return\s+false;/,
    'queryClient.ts must override retry callback to return false for device session errors'
  );

  assert.match(
    mainCode,
    /import\s*\{\s*queryClient\s*\}\s*from\s*'\.\/lib\/queryClient';/,
    'main.tsx must import the shared queryClient'
  );
  assert.match(
    mainCode,
    /setSessionExpirationQueryClient\(queryClient\);/,
    'main.tsx must register queryClient with session expiration manager'
  );

  assert.match(
    mainCode,
    /setSessionExpirationNavigator\(\(to,\s*opts\)\s*=>\s*\{[\s\S]*?router\.navigate\(to,\s*opts\);/,
    'main.tsx must register router navigator with session expiration manager'
  );
});

test('BUG-04: Source check - MemberPortalPage.tsx and MemberAnnouncements.tsx observe device session errors', () => {
  const portalCode = frontendSrc('src/features/portal/MemberPortalPage.tsx');
  const annCode = frontendSrc('src/features/portal/announcements/MemberAnnouncements.tsx');
  const evalApiCode = frontendSrc('src/features/evaluations/api.ts');
  const annApiCode = frontendSrc('src/lib/api/announcements.ts');
  const authCode = frontendSrc('src/store/auth.ts');

  // Verify query error observation effect in MemberPortalPage
  assert.match(
    portalCode,
    /useEffect\(\(\)\s*=>\s*\{[\s\S]*?const\s+errors\s*=\s*\[[\s\S]*?tasksQuery\.error,[\s\S]*?evaluationsQuery\.error,[\s\S]*?bonusQuery\.error,[\s\S]*?bonusInfiniteQuery\.error[\s\S]*?\];[\s\S]*?isMemberDeviceSessionError\(err\)[\s\S]*?handleMemberSessionExpiration\(\)/,
    'MemberPortalPage must observe tasksQuery, evaluationsQuery, bonusQuery, and bonusInfiniteQuery errors'
  );

  // Verify MemberAnnouncements handles session errors
  assert.match(
    annCode,
    /isMemberDeviceSessionError\(err\)[\s\S]*?handleMemberSessionExpiration\(\)/,
    'MemberAnnouncements must catch session errors and invoke handleMemberSessionExpiration'
  );

  // Verify auth.ts exports purgeMemberSessionAndQueries and MemberPortalPage uses it on manual logout
  assert.match(
    authCode,
    /export\s+const\s+purgeMemberSessionAndQueries\s*=/,
    'auth.ts must export purgeMemberSessionAndQueries'
  );
  assert.match(
    portalCode,
    /purgeMemberSessionAndQueries\(\);[\s\S]*?navigate\('\/login',\s*\{\s*replace:\s*true\s*\}\);/,
    'MemberPortalPage manual logout must call purgeMemberSessionAndQueries and navigate replace'
  );

  // Verify evaluations/api.ts propagates device session errors
  assert.match(
    evalApiCode,
    /isMemberDeviceSessionError\(nativeRes\.error\)[\s\S]*?throw toAppError\(nativeRes\.error/,
    'evaluations api must throw on nativeRes device session error'
  );

  // Verify announcements.ts propagates device session errors
  assert.match(
    annApiCode,
    /isMemberDeviceSessionError\(error\)[\s\S]*?throw toAppError\(error/,
    'announcements api must throw on get_member_announcements device session error'
  );
});

test('BUG-04: Admin authentication isolation - expiration preserves admin session, admin storage, and skips admin redirect', () => {
  const mockLocalStorage = createMockStorage();

  // Admin state setup
  const adminUser = { id: 'admin-uuid-999', email: 'admin@wasla.local', role: 'authenticated' };
  const adminSession = { access_token: 'admin-jwt-token-xyz', user: adminUser };
  mockLocalStorage.setItem('wasla_admin_remember', '1');
  mockLocalStorage.setItem('sb-test-auth-token', JSON.stringify(adminSession));

  // Member state setup
  let member = { id: 77, full_name: 'Member User', email: 'member@test.com' };
  let deviceToken = 'member-device-token-123';
  let memberRemember = '1';
  mockLocalStorage.setItem('wasla_member_session', JSON.stringify(member));
  mockLocalStorage.setItem('wasla_device_token', deviceToken);
  mockLocalStorage.setItem('wasla_member_remember', memberRemember);

  let navigatedTo = null;
  let toastedMessage = null;
  let cancelledQueries = [];
  let removedQueries = [];

  const manager = createSessionExpirationManager({
    getMember: () => member,
    getDeviceToken: () => deviceToken,
    isAdminAuthenticated: () => true, // Admin session is actively authenticated
    logoutMember: () => {
      member = null;
      deviceToken = null;
      mockLocalStorage.removeItem('wasla_member_session');
      mockLocalStorage.removeItem('wasla_device_token');
      mockLocalStorage.removeItem('wasla_member_remember');
    },
    navigate: (path, opts) => {
      navigatedTo = { path, opts };
    },
    queryClient: {
      cancelQueries: (filter) => { cancelledQueries.push(filter.queryKey[0]); },
      removeQueries: (filter) => { removedQueries.push(filter.queryKey[0]); },
    },
    showToast: (msg) => { toastedMessage = msg; },
    getCurrentPath: () => '/tasks', // Admin is on admin tasks route
  });

  const handled = manager.expireSession({ reason: 'SESSION_EXPIRED' });
  assert.equal(handled, true, 'expireSession should return true');

  // 1. Clears member session data
  assert.equal(member, null, 'Member state must be cleared');
  assert.equal(deviceToken, null, 'Device token must be cleared');
  assert.equal(mockLocalStorage.getItem('wasla_member_session'), null, 'Member session storage must be cleared');
  assert.equal(mockLocalStorage.getItem('wasla_device_token'), null, 'Device token storage must be cleared');
  assert.equal(mockLocalStorage.getItem('wasla_member_remember'), null, 'Member remember preference must be cleared');

  // 2. Preserves admin authentication state and admin storage
  assert.equal(mockLocalStorage.getItem('wasla_admin_remember'), '1', 'Admin remember preference must remain intact');
  assert.equal(mockLocalStorage.getItem('sb-test-auth-token'), JSON.stringify(adminSession), 'Admin auth session token must remain untouched');

  // 3. Does not redirect or log out an authenticated admin session
  assert.equal(navigatedTo, null, 'Must NOT redirect an authenticated admin session to /login');

  // 4. Stops member queries while keeping query isolation
  assert.ok(cancelledQueries.includes('member-tasks'));
  assert.ok(cancelledQueries.includes('member_portal_evaluations'));
  assert.ok(cancelledQueries.includes('member-bonus'));
  assert.ok(cancelledQueries.includes('member-bonus-infinite'));
  assert.equal(cancelledQueries.includes('tasks'), false, 'Admin tasks query must never be cancelled');
  assert.equal(cancelledQueries.includes('members'), false, 'Admin members query must never be cancelled');
});

test('BUG-04: React Query integration - device session error triggers expiration, cancels member queries, and preserves admin queries', async () => {
  let expirationTriggerCount = 0;

  const queryClient = createSessionAwareQueryClient(() => {
    expirationTriggerCount++;
  });

  // Seed cache with both member and admin data
  queryClient.setQueryData(['tasks'], [{ id: 1, title: 'Admin Task 1' }]);
  queryClient.setQueryData(['members'], [{ id: 1, name: 'Admin View Member' }]);
  queryClient.setQueryData(['member_portal_evaluations', 50], [{ id: 20, grade: 'A' }]);
  queryClient.setQueryData(['member-bonus', 50], 150);

  // Assert pre-conditions
  assert.ok(queryClient.getQueryData(['tasks']), 'Admin tasks query must exist');
  assert.ok(queryClient.getQueryData(['member_portal_evaluations', 50]), 'Member evaluations query must exist');

  // Execute member query that fails with explicit DEVICE_REQUIRED session error
  let caughtError = null;
  try {
    await queryClient.fetchQuery({
      queryKey: ['member-tasks', 50],
      queryFn: async () => {
        throw new Error('DEVICE_REQUIRED: جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.');
      },
    });
  } catch (err) {
    caughtError = err;
  }

  assert.ok(caughtError !== null, 'Query must throw error');
  assert.equal(expirationTriggerCount, 1, 'QueryCache.onError must invoke expiration handler on device session error');

  // Execute member query cleanup as performed by sessionExpirationManager
  queryClient.cancelQueries({ queryKey: ['member-tasks'] });
  queryClient.cancelQueries({ queryKey: ['member_portal_evaluations'] });
  queryClient.cancelQueries({ queryKey: ['member-bonus'] });
  queryClient.cancelQueries({ queryKey: ['member-bonus-infinite'] });
  queryClient.removeQueries({ queryKey: ['member-tasks'] });
  queryClient.removeQueries({ queryKey: ['member_portal_evaluations'] });
  queryClient.removeQueries({ queryKey: ['member-bonus'] });
  queryClient.removeQueries({ queryKey: ['member-bonus-infinite'] });

  // Member queries are removed and cancelled
  assert.equal(queryClient.getQueryData(['member-tasks', 50]), undefined, 'Member query data must be removed');
  assert.equal(queryClient.getQueryData(['member_portal_evaluations', 50]), undefined, 'Member evaluations data must be removed');
  assert.equal(queryClient.getQueryData(['member-bonus', 50]), undefined, 'Member bonus data must be removed');

  // Unrelated admin queries are completely preserved
  assert.deepEqual(queryClient.getQueryData(['tasks']), [{ id: 1, title: 'Admin Task 1' }], 'Admin tasks data must be intact');
  assert.deepEqual(queryClient.getQueryData(['members']), [{ id: 1, name: 'Admin View Member' }], 'Admin members data must be intact');
});

test('BUG-04: React Query integration - automatic retry is blocked for invalid session errors and allowed for generic network errors', async () => {
  let expirationCount = 0;
  const queryClient = createSessionAwareQueryClient(() => {
    expirationCount++;
  });

  // 1. Invalid session error: retry must NOT occur (queryFn runs exactly once)
  let sessionFailCount = 0;
  try {
    await queryClient.fetchQuery({
      queryKey: ['member-tasks', 99],
      queryFn: async () => {
        sessionFailCount++;
        throw new Error('INVALID_DEVICE_TOKEN: رمز الجهاز غير صالح.');
      },
    });
  } catch {
    // expected failure
  }

  assert.equal(sessionFailCount, 1, 'Invalid session query must NOT be retried (queryFn should be called once)');
  assert.equal(expirationCount, 1, 'Invalid session error must trigger expiration handler');

  // 2. Generic network error: retry must occur (failureCount < 1 allows 1 retry = 2 calls) and must NOT trigger expiration
  let networkFailCount = 0;
  try {
    await queryClient.fetchQuery({
      queryKey: ['tasks-generic-test'],
      queryFn: async () => {
        networkFailCount++;
        throw new Error('TypeError: Failed to fetch');
      },
      retryDelay: 5,
    });
  } catch {
    // expected failure
  }

  assert.equal(networkFailCount, 2, 'Generic network error must be retried once (queryFn called 2 times)');
  assert.equal(expirationCount, 1, 'Generic network error must NOT trigger session expiration');
});

test('BUG-04: React Query integration - MutationCache device session error triggers expiration handler', async () => {
  let expirationTriggerCount = 0;
  const queryClient = createSessionAwareQueryClient(() => {
    expirationTriggerCount++;
  });

  // Execute mutation that fails with DEVICE_REQUIRED
  let mutationError = null;
  try {
    await queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => {
        throw new Error('DEVICE_REQUIRED: سجّل دخولك من جديد للتحقق من جلسة الجهاز.');
      },
    }).execute();
  } catch (err) {
    mutationError = err;
  }

  assert.ok(mutationError !== null, 'Mutation must fail');
  assert.equal(expirationTriggerCount, 1, 'MutationCache.onError must trigger expiration handler on device session error');

  // Generic mutation error must NOT trigger expiration handler
  try {
    await queryClient.getMutationCache().build(queryClient, {
      mutationFn: async () => {
        throw new Error('500 Internal Server Error');
      },
    }).execute();
  } catch {
    // expected failure
  }

  assert.equal(expirationTriggerCount, 1, 'Generic mutation error must NOT trigger expiration handler');
});

test('BUG-04: Full frontend query key coverage and polling loop termination verification', () => {
  const portalCode = frontendSrc('src/features/portal/MemberPortalPage.tsx');
  const annCode = frontendSrc('src/features/portal/announcements/MemberAnnouncements.tsx');
  const notifCode = frontendSrc('src/features/portal/WhatsAppNotificationCenter.tsx');
  const tasksApiCode = frontendSrc('src/features/tasks/api.ts');
  const evalApiCode = frontendSrc('src/features/evaluations/api.ts');
  const bonusCode = frontendSrc('src/features/portal/useMemberBonus.ts');
  const sessionExpCode = frontendSrc('src/lib/auth/sessionExpiration.ts');

  // Verify all 4 member query keys are guarded with enabled checks:
  assert.match(tasksApiCode, /useMemberTasks[\s\S]*?enabled:\s*isPositiveId\(memberId\)/, 'useMemberTasks must be disabled when memberId is falsy');
  assert.match(evalApiCode, /useMemberEvaluations[\s\S]*?enabled\s*=\s*typeof\s+memberId\s*===\s*'number'\s*&&\s*memberId\s*>\s*0/, 'useMemberEvaluations must be disabled when memberId is falsy');
  assert.match(bonusCode, /useMemberBonus[\s\S]*?enabled\s*=\s*typeof\s+memberId\s*===\s*'number'\s*&&\s*memberId\s*>\s*0/, 'useMemberBonus must be disabled when memberId is falsy');
  assert.match(bonusCode, /useMemberInfiniteBonus[\s\S]*?enabled\s*=\s*typeof\s+memberId\s*===\s*'number'\s*&&\s*memberId\s*>\s*0/, 'useMemberInfiniteBonus must be disabled when memberId is falsy');

  // Verify all 4 keys are explicitly cancelled and removed on expiration:
  for (const key of ['member-tasks', 'member_portal_evaluations', 'member-bonus', 'member-bonus-infinite']) {
    assert.ok(
      sessionExpCode.includes(`config.queryClient.cancelQueries({ queryKey: ['${key}'] })`),
      `sessionExpiration must cancel query key: ${key}`
    );
    assert.ok(
      sessionExpCode.includes(`config.queryClient.removeQueries({ queryKey: ['${key}'] })`),
      `sessionExpiration must remove query key: ${key}`
    );
  }

  // Verify polling shutdown and cleanup:
  // 1. MemberPortalPage interval and live-sync cleanup
  assert.match(portalCode, /window\.clearInterval\(intervalId\)/, 'MemberPortalPage must clear polling interval');
  assert.match(portalCode, /window\.removeEventListener\('wasla-portal-live-sync',\s*onLiveSync\)/, 'MemberPortalPage must remove live sync listener');

  // 2. MemberAnnouncements interval and refresh cleanup
  assert.match(annCode, /window\.clearInterval\(intervalId\)/, 'MemberAnnouncements must clear polling interval');
  assert.match(annCode, /window\.removeEventListener\('wasla-announcements-updated',\s*onUpdated\)/, 'MemberAnnouncements must remove update listener');

  // 3. WhatsAppNotificationCenter interval and channel cleanup
  assert.match(notifCode, /window\.clearInterval\(intervalId\)/, 'WhatsAppNotificationCenter must clear polling interval');
  assert.match(notifCode, /supabase\.removeChannel\(dbChangesChannel\)/, 'WhatsAppNotificationCenter must unsubscribe db changes');

  // 4. WhatsAppNotificationCenter intercepts session errors during background poll
  assert.match(
    notifCode,
    /isMemberDeviceSessionError\(err\)[\s\S]*?handleMemberSessionExpiration\(\)/,
    'WhatsAppNotificationCenter background check must catch session errors and expire session'
  );
});
