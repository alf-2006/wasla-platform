import { translate } from '../../i18n';
import type { Member } from '../../types/db';
import type { AiAction } from './api';

export interface ValidatedMemberTarget {
  id: number;
  full_name: string;
  member: Member;
}

/**
 * Resolves and strictly validates a target member for AI assistant actions.
 * Security enforcement:
 * 1. Requires a valid, positive integer member_id conforming to Number.isSafeInteger.
 * 2. Strictly queries the member by numeric ID.
 * 3. Never falls back to first-name token matching or fuzzy string matching.
 * 4. Mandates confirm_name: rejects missing, empty, or mismatched full names.
 */
export function resolveMemberTarget(action: AiAction, members: Member[]): ValidatedMemberTarget {
  const rawId = action.member_id ?? action.payload?.member_id ?? action.id ?? action.payload?.id;
  const memberId = typeof rawId === 'number' ? rawId : Number(String(rawId ?? '').trim());

  if (!Number.isSafeInteger(memberId) || memberId <= 0) {
    throw new Error(translate("INVALID_MEMBER_ID: الإجراء يتطلب رقم معرف عضو صحيح وموجب (Safe Integer)."));
  }

  const member = members.find((m) => m.id === memberId);
  if (!member) {
    throw new Error(translate("MEMBER_NOT_FOUND: مفيش عضو مسجل في النظام برقم المعرف #{p0}.", {p0: (memberId)}));
  }

  const rawExpectedName =
    action.confirm_name ??
    action.name ??
    (action.payload?.confirm_name as string | undefined) ??
    (action.payload?.name as string | undefined);

  if (typeof rawExpectedName !== 'string' || !rawExpectedName.trim()) {
    throw new Error(
      translate("MISSING_CONFIRM_NAME: الإجراء يتطلب تحديد وتأكيد الاسم الكامل للعضو (confirm_name) لمنع أي استهداف بالخطأ.")
    );
  }

  const normalizedExpected = rawExpectedName.trim().replace(/\s+/g, ' ');
  const normalizedActual = member.full_name.trim().replace(/\s+/g, ' ');

  if (normalizedActual !== normalizedExpected) {
    throw new Error(
      translate("NAME_MISMATCH: تعارض في البيانات — المعرف #{p0} يخص \"{p1}\" بينما الاسم الممرر هو \"{p2}\". تم إلغاء الإجراء منعاً للخطأ.", {p0: (memberId), p1: (normalizedActual), p2: (normalizedExpected)})
    );
  }

  return {
    id: member.id,
    full_name: member.full_name,
    member,
  };
}

/**
 * Determines whether an AI action is destructive or modifies database records.
 * Destructive/modifying actions require explicit user confirmation before dispatch.
 */
export function isDestructiveAction(action?: AiAction | null): boolean {
  if (!action?.type) return false;
  const type = action.type.trim().toLowerCase();
  return (
    type === 'delete_member' ||
    type === 'update_member' ||
    type === 'delete_task' ||
    type === 'delete_note'
  );
}

export interface ActionConfirmationState {
  pendingAction: { messageId: string; action: AiAction } | null;
  isOpen: boolean;
}

/**
 * Controller managing the user confirmation barrier for AI actions.
 * Guarantees destructive actions cannot execute without explicit confirmation.
 */
export function createActionConfirmationManager(
  onExecute: (messageId: string, action: AiAction) => void
) {
  let state: ActionConfirmationState = {
    pendingAction: null,
    isOpen: false,
  };

  return {
    getState: (): ActionConfirmationState => ({ ...state }),
    handleActionClick: (messageId: string, action: AiAction): boolean => {
      if (isDestructiveAction(action)) {
        state = {
          pendingAction: { messageId, action },
          isOpen: true,
        };
        return false; // Intercepted, not executed
      }
      onExecute(messageId, action);
      return true; // Executed immediately
    },
    handleConfirm: (): boolean => {
      if (state.pendingAction) {
        const { messageId, action } = state.pendingAction;
        state = { pendingAction: null, isOpen: false };
        onExecute(messageId, action);
        return true;
      }
      return false;
    },
    handleCancel: (): boolean => {
      state = { pendingAction: null, isOpen: false };
      return true;
    },
  };
}
