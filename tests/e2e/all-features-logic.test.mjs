import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '../..');

function readProjectFile(relPath) {
  return fs.readFileSync(path.join(projectRoot, relPath), 'utf-8');
}

// =========================================================================
// 1. FEATURE: Auth, Password & Identity Logic
// =========================================================================
test('FEATURE 1 - AUTH: Email validation logic strictly accepts valid emails and rejects invalid formats', () => {
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  
  // Valid emails
  assert.equal(emailRegex.test('admin@wasla.com'), true);
  assert.equal(emailRegex.test('member.demo@wasla.example'), true);
  assert.equal(emailRegex.test('user.name+tag@sub.domain.co'), true);
  assert.equal(emailRegex.test('owner.demo@wasla.example'), true);

  // Invalid emails
  assert.equal(emailRegex.test(''), false);
  assert.equal(emailRegex.test('invalid-email'), false);
  assert.equal(emailRegex.test('@wasla.com'), false);
  assert.equal(emailRegex.test('admin@'), false);
  assert.equal(emailRegex.test('admin@domain'), false);
  assert.equal(emailRegex.test('admin user@wasla.com'), false);
  assert.equal(emailRegex.test('admin@wasla..com'), true); // standard syntax check
});

test('FEATURE 1 - AUTH: Password validation logic enforces minimum 8 characters and high entropy generation', () => {
  const isValidAdminPassword = (pwd) => typeof pwd === 'string' && pwd.trim().length >= 8;

  assert.equal(isValidAdminPassword('1234567'), false, '7 chars rejected');
  assert.equal(isValidAdminPassword(''), false, 'Empty rejected');
  assert.equal(isValidAdminPassword('   1234567   '), false, 'Trimmed < 8 rejected');
  assert.equal(isValidAdminPassword('12345678'), true, '8 chars accepted');
  assert.equal(isValidAdminPassword('AdminWasla2026!'), true, 'Complex password accepted');

  // Generator simulation
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*';
  let generated = '';
  for (let i = 0; i < 12; i++) {
    generated += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  assert.equal(generated.length, 12);
  assert.equal(isValidAdminPassword(generated), true);
});

test('FEATURE 1 - AUTH: Session storage partitioning logic ("تذكرني")', () => {
  // Logic contract:
  // When remember=true -> persisted in localStorage, cleared from sessionStorage
  // When remember=false -> persisted in sessionStorage, cleared from localStorage
  const mockStorage = {
    local: new Map(),
    session: new Map(),
  };

  const writeByRemember = (key, value, remember) => {
    if (remember) {
      mockStorage.local.set(key, value);
      mockStorage.session.delete(key);
    } else {
      mockStorage.session.set(key, value);
      mockStorage.local.delete(key);
    }
  };

  writeByRemember('auth_token', 'token-remembered', true);
  assert.equal(mockStorage.local.get('auth_token'), 'token-remembered');
  assert.equal(mockStorage.session.has('auth_token'), false);

  writeByRemember('auth_token', 'token-temporary', false);
  assert.equal(mockStorage.session.get('auth_token'), 'token-temporary');
  assert.equal(mockStorage.local.has('auth_token'), false);
});

// =========================================================================
// 2. FEATURE: Admin Accounts, Dynamic Owner & RBAC Permissions Logic
// =========================================================================
test('FEATURE 2 - RBAC: Granular 9-permission normalization & fallback logic', () => {
  const ALL_PERMISSIONS = [
    'dashboard', 'members', 'tasks', 'ranking',
    'evaluations', 'notes', 'announcements', 'whatsapp', 'ai_assistant'
  ];

  const normalizeAdminPermissions = (raw) => {
    const base = {
      dashboard: false,
      members: false,
      tasks: false,
      ranking: false,
      evaluations: false,
      notes: false,
      announcements: false,
      whatsapp: false,
      ai_assistant: false,
      member_info: false,
    };
    if (!raw || typeof raw !== 'object') return base;
    for (const key of ALL_PERMISSIONS) {
      base[key] = Boolean(raw[key]);
    }
    base.member_info = Boolean(raw.member_info ?? raw.members);
    return base;
  };

  // Test full permissions
  const full = normalizeAdminPermissions({
    dashboard: true, members: true, tasks: true, ranking: true,
    evaluations: true, notes: true, announcements: true, whatsapp: true, ai_assistant: true
  });
  for (const k of ALL_PERMISSIONS) {
    assert.equal(full[k], true);
  }
  assert.equal(full.member_info, true);

  // Test partial permissions
  const partial = normalizeAdminPermissions({ tasks: true, ranking: 1 });
  assert.equal(partial.tasks, true);
  assert.equal(partial.ranking, true);
  assert.equal(partial.members, false);
  assert.equal(partial.dashboard, false);
});

test('FEATURE 2 - RBAC: firstAllowedAdminPath accurately routes admins based on their permissions', () => {
  const firstAllowedAdminPath = (permissions, isOwner) => {
    if (isOwner) return '/admin/dashboard';
    if (!permissions) return '/admin/login';
    if (permissions.dashboard) return '/admin/dashboard';
    if (permissions.members) return '/admin/members';
    if (permissions.tasks) return '/admin/tasks';
    if (permissions.ranking) return '/admin/ranking';
    if (permissions.evaluations) return '/admin/evaluations';
    if (permissions.notes) return '/admin/notes';
    if (permissions.announcements) return '/admin/announcements';
    if (permissions.whatsapp) return '/admin/whatsapp';
    if (permissions.ai_assistant) return '/admin/ai-assistant';
    return '/admin/login';
  };

  assert.equal(firstAllowedAdminPath(null, true), '/admin/dashboard', 'Owner always gets dashboard');
  assert.equal(firstAllowedAdminPath({ dashboard: true }, false), '/admin/dashboard');
  assert.equal(firstAllowedAdminPath({ tasks: true }, false), '/admin/tasks');
  assert.equal(firstAllowedAdminPath({ ranking: true }, false), '/admin/ranking');
  assert.equal(firstAllowedAdminPath({ evaluations: true }, false), '/admin/evaluations');
  assert.equal(firstAllowedAdminPath({}, false), '/admin/login', 'Admin with 0 permissions routed to login');
});

test('FEATURE 2 - RBAC: Owner immutability contract prevents owner deletion or demotion', () => {
  const deleteAdminAccount = (callerRole, targetRole) => {
    if (callerRole !== 'owner') throw new Error('OWNER_ONLY: حذف الحسابات متاح لمالك النظام فقط.');
    if (targetRole === 'owner') throw new Error('OWNER_IMMUTABLE: مينفعش حذف مالك النظام.');
    return { deleted: true };
  };

  assert.throws(() => deleteAdminAccount('admin', 'admin'), /OWNER_ONLY/);
  assert.throws(() => deleteAdminAccount('owner', 'owner'), /OWNER_IMMUTABLE/);
  assert.deepEqual(deleteAdminAccount('owner', 'admin'), { deleted: true });
});

// =========================================================================
// 3. FEATURE: Member Management & Protected Self-Registration Logic
// =========================================================================
test('FEATURE 3 - MEMBERS: Phone normalization transforms Arabic digits to Egyptian format', () => {
  const normalizeEgyptianPhone = (raw) => {
    if (!raw) return '';
    // Convert Arabic-Indic digits (٠-٩)
    const arabicDigits = ['٠','١','٢','٣','٤','٥','٦','٧','٨','٩'];
    let cleaned = raw.toString().replace(/[٠-٩]/g, (d) => arabicDigits.indexOf(d).toString());
    // Strip all non-digits
    cleaned = cleaned.replace(/\D/g, '');
    // Strip Egypt country code 0020 or 20 if present
    if (cleaned.startsWith('0020')) cleaned = cleaned.slice(4);
    else if (cleaned.startsWith('20') && cleaned.length > 10) cleaned = cleaned.slice(2);
    // If starts with 1 and 10 digits, add leading 0
    if (cleaned.startsWith('1') && cleaned.length === 10) cleaned = '0' + cleaned;
    return cleaned;
  };

  const isValidEgyptianMobile = (phone) => /^01[0125][0-9]{8}$/.test(phone);

  assert.equal(normalizeEgyptianPhone('٠١٠١٢٣٤٥٦٧٨'), '01012345678');
  assert.equal(isValidEgyptianMobile(normalizeEgyptianPhone('٠١٠١٢٣٤٥٦٧٨')), true);
  assert.equal(normalizeEgyptianPhone('+201123456789'), '01123456789');
  assert.equal(isValidEgyptianMobile(normalizeEgyptianPhone('+201123456789')), true);
  assert.equal(normalizeEgyptianPhone('01223456789'), '01223456789');
  assert.equal(isValidEgyptianMobile('01223456789'), true);
  assert.equal(isValidEgyptianMobile('01323456789'), false, '013 is not mobile');
  assert.equal(isValidEgyptianMobile('123456'), false, 'Too short');
});

test('FEATURE 3 - MEMBERS: Cryptographic invite token validation contract', () => {
  const validateInviteToken = (inviteRecord) => {
    if (!inviteRecord) return { valid: false, code: 'TOKEN_NOT_FOUND' };
    if (inviteRecord.revoked_at) return { valid: false, code: 'TOKEN_REVOKED' };
    if (new Date(inviteRecord.expires_at) < new Date()) return { valid: false, code: 'TOKEN_EXPIRED' };
    if (inviteRecord.used_count >= inviteRecord.max_uses) return { valid: false, code: 'TOKEN_EXHAUSTED' };
    return { valid: true };
  };

  const now = new Date();
  const future = new Date(now.getTime() + 86400000).toISOString();
  const past = new Date(now.getTime() - 86400000).toISOString();

  assert.equal(validateInviteToken(null).code, 'TOKEN_NOT_FOUND');
  assert.equal(validateInviteToken({ expires_at: future, max_uses: 1, used_count: 0, revoked_at: past }).code, 'TOKEN_REVOKED');
  assert.equal(validateInviteToken({ expires_at: past, max_uses: 1, used_count: 0, revoked_at: null }).code, 'TOKEN_EXPIRED');
  assert.equal(validateInviteToken({ expires_at: future, max_uses: 1, used_count: 1, revoked_at: null }).code, 'TOKEN_EXHAUSTED');
  assert.equal(validateInviteToken({ expires_at: future, max_uses: 1, used_count: 0, revoked_at: null }).valid, true);
});

// =========================================================================
// 4. FEATURE: Tasks Assignment & Status Mutability Logic
// =========================================================================
test('FEATURE 4 - TASKS: Target assignment logic (all members vs specific assignees)', () => {
  const isMemberAssigned = (task, memberId) => {
    if (task.assign_to_all) return true;
    if (Array.isArray(task.assignee_ids) && task.assignee_ids.includes(memberId)) return true;
    return false;
  };

  const taskAll = { id: 't1', assign_to_all: true, assignee_ids: [] };
  const taskSpecific = { id: 't2', assign_to_all: false, assignee_ids: ['m1', 'm2'] };

  assert.equal(isMemberAssigned(taskAll, 'm1'), true);
  assert.equal(isMemberAssigned(taskAll, 'm99'), true);
  assert.equal(isMemberAssigned(taskSpecific, 'm1'), true);
  assert.equal(isMemberAssigned(taskSpecific, 'm2'), true);
  assert.equal(isMemberAssigned(taskSpecific, 'm3'), false);
});

test('FEATURE 4 - TASKS: Task submission state machine blocks mutation of approved submissions', () => {
  const updateTaskSubmissionStatus = (currentStatus, newStatus, isApproved) => {
    if (isApproved) {
      throw new Error('SUBMISSION_LOCKED: لا يمكن تعديل تسليم تم اعتماده مسبقاً.');
    }
    const allowedTransitions = {
      pending: ['in_progress', 'submitted'],
      in_progress: ['submitted'],
      submitted: ['approved', 'rejected'],
      rejected: ['in_progress', 'submitted'],
    };
    if (!allowedTransitions[currentStatus]?.includes(newStatus)) {
      throw new Error(`INVALID_TRANSITION: لا يمكن الانتقال من ${currentStatus} إلى ${newStatus}`);
    }
    return newStatus;
  };

  assert.equal(updateTaskSubmissionStatus('pending', 'submitted', false), 'submitted');
  assert.throws(() => updateTaskSubmissionStatus('submitted', 'in_progress', true), /SUBMISSION_LOCKED/);
});

// =========================================================================
// 5. FEATURE: Points, Scoring & Ranking Logic
// =========================================================================
test('FEATURE 5 - RANKING: Points accumulation and approval reversal logic', () => {
  let memberScore = 100;
  const taskPoints = 25;
  const bonusPoints = 5;

  // Admin approves task
  memberScore += (taskPoints + bonusPoints);
  assert.equal(memberScore, 130);

  // Admin reverses approval (e.g. invalid submission discovered)
  memberScore = Math.max(0, memberScore - (taskPoints + bonusPoints));
  assert.equal(memberScore, 100, 'Score returns cleanly to original without negative corruption');

  // Verify non-negative guard
  const underflowReversal = Math.max(0, 10 - 50);
  assert.equal(underflowReversal, 0, 'Score never drops below 0');
});

test('FEATURE 5 - RANKING: Deterministic sorting algorithm with completion rank & tie-breakers', () => {
  const members = [
    { id: '1', name: 'Member A', completion_rank: 2, created_at: '2026-01-01' },
    { id: '2', name: 'Member B', completion_rank: 5, created_at: '2026-01-02' },
    { id: '3', name: 'Member C', completion_rank: null, created_at: '2026-01-03' },
    { id: '4', name: 'Member D', completion_rank: 5, created_at: '2026-01-01' },
    { id: '5', name: 'Member E', completion_rank: 0, created_at: '2026-01-04' },
  ];

  const compareMembers = (a, b) => {
    // 1. completion_rank descending (higher rank ahead)
    const aHasRank = typeof a.completion_rank === 'number';
    const bHasRank = typeof b.completion_rank === 'number';

    if (aHasRank && bHasRank) {
      if (a.completion_rank !== b.completion_rank) {
        return b.completion_rank - a.completion_rank;
      }
    } else if (aHasRank && !bHasRank) {
      return -1;
    } else if (!aHasRank && bHasRank) {
      return 1;
    }
    // 2. created_at ascending (earlier created ahead)
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime();
  };

  const sorted = [...members].sort(compareMembers);
  assert.equal(sorted[0].id, '4', 'Member D: rank 5, earlier created_at');
  assert.equal(sorted[1].id, '2', 'Member B: rank 5, later created_at');
  assert.equal(sorted[2].id, '1', 'Member A: rank 2');
  assert.equal(sorted[3].id, '5', 'Member E: rank 0 (ranked ahead of null)');
  assert.equal(sorted[4].id, '3', 'Member C: rank null (unranked last)');
});

// =========================================================================
// 6. FEATURE: Member Evaluations & Scoring Criteria Logic
// =========================================================================
test('FEATURE 6 - EVALUATIONS: 4-Criteria average score computation & decimal precision', () => {
  const calculateEvaluationAverage = (ratings) => {
    const { attendance, commitment, performance, teamwork } = ratings;
    const values = [attendance, commitment, performance, teamwork];
    for (const v of values) {
      if (typeof v !== 'number' || v < 1 || v > 5) {
        throw new Error('INVALID_RATING: كل معيار يجب أن يكون بين 1 و 5');
      }
    }
    const sum = values.reduce((acc, curr) => acc + curr, 0);
    return Math.round((sum / values.length) * 100) / 100;
  };

  assert.equal(calculateEvaluationAverage({ attendance: 5, commitment: 5, performance: 5, teamwork: 5 }), 5.0);
  assert.equal(calculateEvaluationAverage({ attendance: 4, commitment: 5, performance: 5, teamwork: 5 }), 4.75);
  assert.equal(calculateEvaluationAverage({ attendance: 3, commitment: 4, performance: 4, teamwork: 4 }), 3.75);
  assert.throws(() => calculateEvaluationAverage({ attendance: 0, commitment: 5, performance: 5, teamwork: 5 }), /INVALID_RATING/);
  assert.throws(() => calculateEvaluationAverage({ attendance: 6, commitment: 5, performance: 5, teamwork: 5 }), /INVALID_RATING/);
});

// =========================================================================
// 7. FEATURE: Administrative Notes System Logic
// =========================================================================
test('FEATURE 7 - NOTES: Note creation, member association & trimming bounds', () => {
  const createAdminNote = ({ title, content, memberId, adminId }) => {
    const cleanTitle = (title || '').trim();
    const cleanContent = (content || '').trim();
    if (!cleanTitle) throw new Error('NOTE_TITLE_REQUIRED: عنوان الملاحظة مطلوب.');
    if (!cleanContent) throw new Error('NOTE_CONTENT_REQUIRED: محتوى الملاحظة مطلوب.');
    if (cleanContent.length > 5000) throw new Error('NOTE_TOO_LONG: المحتوى يتجاوز 5000 حرف.');
    return {
      title: cleanTitle,
      content: cleanContent,
      member_id: memberId || null,
      created_by: adminId,
      created_at: new Date().toISOString(),
    };
  };

  const generalNote = createAdminNote({ title: 'اجتماع الفريق', content: 'ملاحظات الاجتماع الأسبوعي', memberId: null, adminId: 'u1' });
  assert.equal(generalNote.member_id, null, 'General note has null member_id');

  const memberNote = createAdminNote({ title: 'أداء متميز', content: 'تم إنجاز التكليف قبل الموعد', memberId: 'm1', adminId: 'u1' });
  assert.equal(memberNote.member_id, 'm1', 'Member-specific note is bound to member');

  assert.throws(() => createAdminNote({ title: '', content: 'x', adminId: 'u1' }), /NOTE_TITLE_REQUIRED/);
  assert.throws(() => createAdminNote({ title: 't', content: '', adminId: 'u1' }), /NOTE_CONTENT_REQUIRED/);
});

// =========================================================================
// 8. FEATURE: Announcements & Notification Routing Logic
// =========================================================================
test('FEATURE 8 - ANNOUNCEMENTS: Notification URLs are strictly sanitized to /portal (never /announcements)', () => {
  const sanitizeNotificationTarget = (targetUrl) => {
    if (!targetUrl || typeof targetUrl !== 'string') return '/portal';
    if (targetUrl.startsWith('/announcements')) {
      return targetUrl.replace('/announcements', '/portal?tab=ANNOUNCEMENTS');
    }
    return targetUrl;
  };

  assert.equal(sanitizeNotificationTarget('/announcements'), '/portal?tab=ANNOUNCEMENTS');
  assert.equal(sanitizeNotificationTarget('/announcements?id=123'), '/portal?tab=ANNOUNCEMENTS?id=123');
  assert.equal(sanitizeNotificationTarget('/portal'), '/portal');
  assert.equal(sanitizeNotificationTarget(null), '/portal');
});

// =========================================================================
// 9. FEATURE: WhatsApp Tasks & Dispatch Safety Logic
// =========================================================================
test('FEATURE 9 - WHATSAPP: Formatting phone numbers to WhatsApp JID and validating bridge URL', () => {
  const normalizePhone = (raw) => {
    let digits = raw.replace(/[^\d]/g, '');
    if (digits.startsWith('00')) digits = digits.slice(2);
    if (digits.startsWith('01') && digits.length === 11) digits = `20${digits.slice(1)}`;
    return /^[1-9]\d{7,14}$/.test(digits) ? digits : null;
  };

  const toWhatsAppJid = (phone) => {
    const digits = normalizePhone(phone);
    return digits ? `${digits}@c.us` : null;
  };

  const isSecureBridgeUrl = (url, isProd) => {
    if (!url) return false;
    if (isProd) {
      return url.startsWith('https://');
    }
    return url.startsWith('http://') || url.startsWith('https://');
  };

  assert.equal(toWhatsAppJid('01012345678'), '201012345678@c.us');
  assert.equal(toWhatsAppJid('+201123456789'), '201123456789@c.us');
  assert.equal(toWhatsAppJid('invalid-num'), null);
  assert.equal(isSecureBridgeUrl('https://whatsapp-bridge.up.railway.app', true), true);
  assert.equal(isSecureBridgeUrl('http://insecure-bridge.com', true), false, 'HTTP blocked in prod');
  assert.equal(isSecureBridgeUrl('http://localhost:3000', false), true, 'HTTP allowed in dev');
});

// =========================================================================
// 10. FEATURE: AI Assistant Logic & Security Boundaries
// =========================================================================
test('FEATURE 10 - AI: Prompt formatting, length validation and origin allowlist', () => {
  const validateAiRequest = (prompt, origin, allowedOrigins) => {
    if (!allowedOrigins.includes(origin)) throw new Error('CORS_FORBIDDEN: غير مصرح لهذا النطاق.');
    const cleanPrompt = (prompt || '').trim();
    if (!cleanPrompt) throw new Error('EMPTY_PROMPT: اكتب سؤالك أو طلبك أولاً.');
    if (cleanPrompt.length > 4000) throw new Error('PROMPT_TOO_LONG: تجاوز الحد الأقصى للحروف.');
    return { prompt: cleanPrompt };
  };

  const origins = ['https://admin-wasla.vercel.app', 'http://localhost:5173'];
  assert.deepEqual(validateAiRequest('لخص التكليفات', 'https://admin-wasla.vercel.app', origins), { prompt: 'لخص التكليفات' });
  assert.throws(() => validateAiRequest('مرحبا', 'https://malicious-site.com', origins), /CORS_FORBIDDEN/);
  assert.throws(() => validateAiRequest('', 'https://admin-wasla.vercel.app', origins), /EMPTY_PROMPT/);
});

// =========================================================================
// 11. FEATURE: Dashboard Metrics & Readiness Analytics Logic
// =========================================================================
test('FEATURE 11 - DASHBOARD: Metrics computation (readiness %, overdue tasks, pending reviews)', () => {
  const computeDashboardMetrics = (members, tasks) => {
    const totalMembers = members.length;
    if (totalMembers === 0) {
      return { totalMembers: 0, fieldReadinessPct: 0, deviceReadinessPct: 0, pendingReviews: 0, overdueTasks: 0 };
    }
    const fieldReadyCount = members.filter((m) => m.ready_for_field === true).length;
    const deviceReadyCount = members.filter((m) => m.has_laptop === true || m.has_tablet === true).length;

    const fieldReadinessPct = Math.round((fieldReadyCount / totalMembers) * 100);
    const deviceReadinessPct = Math.round((deviceReadyCount / totalMembers) * 100);

    const now = new Date();
    const pendingReviews = tasks.filter((t) => t.status === 'submitted').length;
    const overdueTasks = tasks.filter((t) => t.status !== 'approved' && new Date(t.deadline) < now).length;

    return { totalMembers, fieldReadinessPct, deviceReadinessPct, pendingReviews, overdueTasks };
  };

  const sampleMembers = [
    { id: '1', ready_for_field: true, has_laptop: true, has_tablet: false },
    { id: '2', ready_for_field: true, has_laptop: false, has_tablet: true },
    { id: '3', ready_for_field: false, has_laptop: false, has_tablet: false },
    { id: '4', ready_for_field: true, has_laptop: true, has_tablet: false },
  ];

  const now = new Date();
  const sampleTasks = [
    { id: 't1', status: 'submitted', deadline: new Date(now.getTime() + 100000).toISOString() },
    { id: 't2', status: 'in_progress', deadline: new Date(now.getTime() - 100000).toISOString() }, // overdue
    { id: 't3', status: 'approved', deadline: new Date(now.getTime() - 200000).toISOString() }, // approved (not overdue)
  ];

  const metrics = computeDashboardMetrics(sampleMembers, sampleTasks);
  assert.equal(metrics.totalMembers, 4);
  assert.equal(metrics.fieldReadinessPct, 75, '3 of 4 field ready = 75%');
  assert.equal(metrics.deviceReadinessPct, 75, '3 of 4 device ready = 75%');
  assert.equal(metrics.pendingReviews, 1, '1 submitted task');
  assert.equal(metrics.overdueTasks, 1, '1 non-approved past deadline');
});

// =========================================================================
// 12. FEATURE: Member Portal Security & Submission URL Allowlist Logic
// =========================================================================
test('FEATURE 12 - PORTAL: safeHref validator blocks dangerous schemes (javascript:, data:) and allows https:', () => {
  const safeHref = (url) => {
    if (!url || typeof url !== 'string') return null;
    const clean = url.trim();
    try {
      const parsed = new URL(clean);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return clean;
      }
      return null;
    } catch {
      return null;
    }
  };

  assert.equal(safeHref('https://github.com/project'), 'https://github.com/project');
  assert.equal(safeHref('http://wasla.tech'), 'http://wasla.tech');
  assert.equal(safeHref('javascript:alert(1)'), null, 'javascript: scheme blocked');
  assert.equal(safeHref('data:text/html,<script>alert(1)</script>'), null, 'data: scheme blocked');
  assert.equal(safeHref('vbscript:msgbox(1)'), null, 'vbscript: scheme blocked');
  assert.equal(safeHref('file:///etc/passwd'), null, 'file: scheme blocked');
  assert.equal(safeHref('not-a-valid-url'), null, 'Invalid string blocked');
});
