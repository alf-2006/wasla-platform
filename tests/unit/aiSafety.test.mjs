import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadTs } from '../helpers/loadTs.mjs';

// Bundle the actual production logic to resolve Vite imports in Node.
const {
  resolveMemberTarget,
  isDestructiveAction,
  createActionConfirmationManager,
} = await loadTs(new URL('../../frontend/src/features/ai-assistant/actionValidation.ts', import.meta.url));

const mockMembers = [
  {
    id: 101,
    full_name: 'أحمد محمود',
    email: 'ahmed.m@example.com',
    device: 'لابتوب',
    can_go_alexandria: true,
  },
  {
    id: 102,
    full_name: 'أحمد علي',
    email: 'ahmed.a@example.com',
    device: 'كمبيوتر مكتبي (PC)',
    can_go_alexandria: false,
  },
  {
    id: 103,
    full_name: 'سارة خالد محمود',
    email: 'sara.k@example.com',
    device: 'لابتوب',
    can_go_alexandria: true,
  },
];

test('BUG-01: resolveMemberTarget resolves exact member by valid numeric ID and exact confirm_name', () => {
  const action = {
    type: 'delete_member',
    member_id: 102,
    confirm_name: 'أحمد علي',
  };

  const target = resolveMemberTarget(action, mockMembers);
  assert.equal(target.id, 102);
  assert.equal(target.full_name, 'أحمد علي');
  assert.equal(target.member.email, 'ahmed.a@example.com');
});

test('BUG-01: resolveMemberTarget accepts stringified safe integer ID', () => {
  const action = {
    type: 'update_member',
    member_id: '101',
    confirm_name: 'أحمد محمود',
  };

  const target = resolveMemberTarget(action, mockMembers);
  assert.equal(target.id, 101);
  assert.equal(target.full_name, 'أحمد محمود');
});

test('BUG-01: resolveMemberTarget rejects missing member_id', () => {
  const actionWithoutId = {
    type: 'delete_member',
    confirm_name: 'أحمد علي',
  };

  assert.throws(
    () => resolveMemberTarget(actionWithoutId, mockMembers),
    /INVALID_MEMBER_ID/
  );
});

test('BUG-01: resolveMemberTarget strictly mandates confirm_name and rejects missing name', () => {
  const actionWithoutName = {
    type: 'delete_member',
    member_id: 102,
  };

  assert.throws(
    () => resolveMemberTarget(actionWithoutName, mockMembers),
    /MISSING_CONFIRM_NAME/
  );
});

test('BUG-01: resolveMemberTarget rejects empty or whitespace-only confirm_name', () => {
  const actionWithEmptyName = {
    type: 'delete_member',
    member_id: 102,
    confirm_name: '   ',
  };

  assert.throws(
    () => resolveMemberTarget(actionWithEmptyName, mockMembers),
    /MISSING_CONFIRM_NAME/
  );
});

test('BUG-01: resolveMemberTarget enforces Number.isSafeInteger (rejects unsafe/float/zero/negative)', () => {
  // 0
  assert.throws(
    () => resolveMemberTarget({ type: 'delete_member', member_id: 0, confirm_name: 'أحمد علي' }, mockMembers),
    /INVALID_MEMBER_ID/
  );
  // Negative
  assert.throws(
    () => resolveMemberTarget({ type: 'delete_member', member_id: -5, confirm_name: 'أحمد علي' }, mockMembers),
    /INVALID_MEMBER_ID/
  );
  // Float
  assert.throws(
    () => resolveMemberTarget({ type: 'delete_member', member_id: 102.5, confirm_name: 'أحمد علي' }, mockMembers),
    /INVALID_MEMBER_ID/
  );
  // NaN / String garbage
  assert.throws(
    () => resolveMemberTarget({ type: 'delete_member', member_id: 'invalid', confirm_name: 'أحمد علي' }, mockMembers),
    /INVALID_MEMBER_ID/
  );
  // Unsafe integer > MAX_SAFE_INTEGER
  assert.throws(
    () => resolveMemberTarget({ type: 'delete_member', member_id: 9007199254740993, confirm_name: 'أحمد علي' }, mockMembers),
    /INVALID_MEMBER_ID/
  );
});

test('BUG-01: resolveMemberTarget rejects nonexistent member ID', () => {
  const actionNonExistent = {
    type: 'delete_member',
    member_id: 999,
    confirm_name: 'شخص غير موجود',
  };

  assert.throws(
    () => resolveMemberTarget(actionNonExistent, mockMembers),
    /MEMBER_NOT_FOUND/
  );
});

test('BUG-01: resolveMemberTarget strictly blocks first-name collision between different members', () => {
  // Attacker or hallucinating LLM targets ID 101 (أحمد محمود) but specifies name 'أحمد علي'
  const collisionAction = {
    type: 'delete_member',
    member_id: 101,
    confirm_name: 'أحمد علي',
  };

  assert.throws(
    () => resolveMemberTarget(collisionAction, mockMembers),
    /NAME_MISMATCH/
  );
});

test('BUG-01: resolveMemberTarget strictly blocks partial substring name matching', () => {
  // Target 103 is 'سارة خالد محمود' — passing partial 'سارة خالد' must fail
  const partialNameAction = {
    type: 'delete_member',
    member_id: 103,
    confirm_name: 'سارة خالد',
  };

  assert.throws(
    () => resolveMemberTarget(partialNameAction, mockMembers),
    /NAME_MISMATCH/
  );
});

test('BUG-01: isDestructiveAction identifies destructive actions correctly', () => {
  assert.equal(isDestructiveAction({ type: 'delete_member' }), true);
  assert.equal(isDestructiveAction({ type: 'update_member' }), true);
  assert.equal(isDestructiveAction({ type: 'delete_task' }), true);
  assert.equal(isDestructiveAction({ type: 'delete_note' }), true);

  assert.equal(isDestructiveAction({ type: 'create_task' }), false);
  assert.equal(isDestructiveAction({ type: 'add_note' }), false);
  assert.equal(isDestructiveAction({ type: 'create_member' }), false);
  assert.equal(isDestructiveAction(null), false);
  assert.equal(isDestructiveAction(undefined), false);
});

test('BUG-01: Confirmation gate prevents destructive mutation before explicit user confirmation', () => {
  let executedCalls = [];
  const onExecuteMock = (messageId, action) => {
    executedCalls.push({ messageId, action });
  };

  const manager = createActionConfirmationManager(onExecuteMock);

  const destructiveAction = {
    type: 'delete_member',
    member_id: 102,
    confirm_name: 'أحمد علي',
  };

  // Step 1: User clicks "نفّذ الإجراء" on the message card
  const immediateExecuted = manager.handleActionClick('msg-1', destructiveAction);

  // Assertion: Must NOT execute immediately
  assert.equal(immediateExecuted, false, 'Destructive action must not execute immediately');
  assert.equal(executedCalls.length, 0, 'Mutation must not be called before confirmation');
  assert.equal(manager.getState().isOpen, true, 'Confirmation dialog must be open');
  assert.deepEqual(manager.getState().pendingAction, { messageId: 'msg-1', action: destructiveAction });

  // Step 2: User cancels the dialog
  manager.handleCancel();
  assert.equal(manager.getState().isOpen, false, 'Dialog must close on cancel');
  assert.equal(executedCalls.length, 0, 'Mutation must still be 0 after cancellation');

  // Step 3: User clicks "نفّذ الإجراء" again and confirms
  manager.handleActionClick('msg-2', destructiveAction);
  assert.equal(executedCalls.length, 0, 'Mutation still not called before confirm');

  const confirmResult = manager.handleConfirm();
  assert.equal(confirmResult, true);
  assert.equal(executedCalls.length, 1, 'Mutation called exactly once after confirmation');
  assert.equal(executedCalls[0].messageId, 'msg-2');
  assert.equal(executedCalls[0].action.member_id, 102);
  assert.equal(manager.getState().isOpen, false, 'Dialog must close after confirm');
});

test('BUG-01: Non-destructive actions execute immediately without requiring confirmation dialog', () => {
  let executedCalls = [];
  const onExecuteMock = (messageId, action) => {
    executedCalls.push({ messageId, action });
  };

  const manager = createActionConfirmationManager(onExecuteMock);
  const nonDestructiveAction = {
    type: 'create_task',
    payload: { title: 'مهمة مراجعة الكود' },
  };

  const immediateExecuted = manager.handleActionClick('msg-3', nonDestructiveAction);
  assert.equal(immediateExecuted, true, 'Non-destructive action executes immediately');
  assert.equal(executedCalls.length, 1);
  assert.equal(manager.getState().isOpen, false, 'Dialog must not open');
});

test('BUG-01: AST / source scan confirms zero first-name splitting and verifies execution boundary guard', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(here, '../../frontend/src/features/ai-assistant/useAiConversation.ts');
  const code = readFileSync(file, 'utf8');

  assert.equal(code.includes('split(/\\s+/)[0]'), false, 'Must not split names by whitespace token');
  assert.equal(code.includes('m.full_name.includes(normalized)'), false, 'Must not use fuzzy substring includes');
  assert.match(code, /resolveMemberTarget\(action, members\)/, 'Must call resolveMemberTarget');

  // Verify that update_member and delete_member both call resolveMemberTarget immediately at boundary
  const updateBlock = code.slice(code.indexOf("actionType === 'update_member'"));
  assert.match(updateBlock, /const target = resolveMemberTarget\(action, members\);/);

  const deleteBlock = code.slice(code.indexOf("actionType === 'delete_member'"));
  assert.match(deleteBlock, /const target = resolveMemberTarget\(action, members\);/);
});
