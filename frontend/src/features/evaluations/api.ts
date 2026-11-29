import { translate } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { toAppError } from '../../lib/supabase/errors';
import { getDeviceToken, isMemberDeviceSessionError } from '../../store/auth';
import { TABLES } from '../../types/db';
import type { Task } from '../../types/db';
import { isMissingRelationError } from '../members/customFieldsApi';
import { getPlatformSettings } from '../platform/store';

export const EVALUATIONS_QUERY_KEY = ['member_evaluations'] as const;
export const EVAL_CARRIER_PREFIX = '[[WASLA_EVAL]]';

export type EvaluationGrade =
  | 'excellent'
  | 'very_good'
  | 'good'
  | 'needs_improvement'
  | 'warning';

export const EVALUATION_GRADE_LABELS: Record<EvaluationGrade, string> = {
  excellent: 'ممتاز',
  very_good: 'جيد جداً',
  good: 'جيد',
  needs_improvement: 'يحتاج تحسين',
  warning: 'لفت نظر',
};

export interface MemberEvaluation {
  id: number;
  created_at: string;
  member_id: number;
  title: string;
  grade: EvaluationGrade;
  points: number;
  feedback: string;
  evaluator_name: string;
  /** معرّف صف `notes` المرتبط بالتقييم (من الإدراج المباشر أو من RPC التقييم الذي يعيد معرّف الملاحظة). */
  bonus_note_id: number | null;
  /** مصدر نقاط البونص المرتبطة: إدراج مباشر في notes أو عبر RPC admin_add_member_rating. */
  bonus_source: 'note' | 'rating' | null;
  viewed_at: string | null;
  read_at: string | null;
  mode: 'native' | 'fallback';
}

export interface CreateEvaluationInput {
  memberIds: number[];
  memberNamesMap: Record<number, string>;
  title: string;
  grade: EvaluationGrade;
  points: number;
  feedback: string;
  evaluatorName: string;
}

interface FallbackEvalContent {
  __wasla_eval: true;
  member_id: number;
  grade: EvaluationGrade;
  points: number;
  feedback: string;
  evaluator_name: string;
  bonus_note_id: number | null;
  bonus_source?: 'note' | 'rating' | null;
}

export interface CreateEvaluationsResult {
  created: number;
  failedMemberIds: number[];
  /** أعضاء بقيت لهم ملاحظة بونص بعد فشل حفظ التقييم وتعذّر التراجع عنها. */
  orphanBonusMemberIds: number[];
}

function normalizeBonusSource(value: unknown): 'note' | 'rating' | null {
  return value === 'note' || value === 'rating' ? value : null;
}

function normalizeGrade(val: unknown): EvaluationGrade {
  const valid: EvaluationGrade[] = ['excellent', 'very_good', 'good', 'needs_improvement', 'warning'];
  return valid.includes(val as EvaluationGrade) ? (val as EvaluationGrade) : 'very_good';
}

function parseFallbackTaskRow(task: Task): MemberEvaluation | null {
  if (!task.title.startsWith(EVAL_CARRIER_PREFIX)) return null;
  const cleanTitle = task.title.slice(EVAL_CARRIER_PREFIX.length).trim() || translate('تقييم أداء');
  let parsed: Partial<FallbackEvalContent> = {};
  try {
    parsed = JSON.parse(task.description ?? '{}') as Partial<FallbackEvalContent>;
  } catch {
    parsed = { feedback: task.description ?? '' };
  }

  const assignedArr = Array.isArray(task.assigned_to) ? task.assigned_to : [];
  const memberId = Number(parsed.member_id ?? assignedArr[0] ?? 0);
  if (!memberId) return null;

  const entry = (task.tracking ?? {})[String(memberId)];
  const status = entry?.status;
  const updatedAt = entry?.updated_at ?? null;

  const isRead = status === 'under_review' || status === 'approved';
  const isViewed = isRead || status === 'in_progress';

  return {
    id: task.id,
    created_at: task.created_at,
    member_id: memberId,
    title: cleanTitle,
    grade: normalizeGrade(parsed.grade),
    points: Number(parsed.points ?? 0),
    feedback: typeof parsed.feedback === 'string' ? parsed.feedback : '',
    evaluator_name:
      typeof parsed.evaluator_name === 'string' && parsed.evaluator_name.trim()
        ? parsed.evaluator_name.trim()
        : getPlatformSettings().admin_signature,
    bonus_note_id: typeof parsed.bonus_note_id === 'number' ? parsed.bonus_note_id : null,
    bonus_source: normalizeBonusSource(parsed.bonus_source),
    viewed_at: isViewed ? updatedAt || task.created_at : null,
    read_at: isRead ? updatedAt || task.created_at : null,
    mode: 'fallback',
  };
}

async function fetchAdminEvaluations(): Promise<MemberEvaluation[]> {
  const results: MemberEvaluation[] = [];

  const nativeRes = await supabase
    .from(TABLES.member_evaluations)
    .select('*')
    .order('created_at', { ascending: false });

  if (!nativeRes.error && Array.isArray(nativeRes.data)) {
    for (const row of nativeRes.data as Array<Record<string, unknown>>) {
      results.push({
        id: Number(row.id),
        created_at: String(row.created_at),
        member_id: Number(row.member_id),
        title: String(row.title ?? ''),
        grade: normalizeGrade(row.grade),
        points: Number(row.points ?? 0),
        feedback: String(row.feedback ?? ''),
        evaluator_name: String(row.evaluator_name ?? getPlatformSettings().admin_signature),
        bonus_note_id: typeof row.bonus_note_id === 'number' ? row.bonus_note_id : null,
        // الجدول الأصلي لا يخزّن مصدر البونص؛ المصدر يُستنتج عند الحذف بعد التحقق من ملكية الملاحظة.
        bonus_source: null,
        viewed_at: typeof row.viewed_at === 'string' ? row.viewed_at : null,
        read_at: typeof row.read_at === 'string' ? row.read_at : null,
        mode: 'native',
      });
    }
  } else if (nativeRes.error && !isMissingRelationError(nativeRes.error, 'member_evaluations')) {
    throw toAppError(nativeRes.error, translate("معرفناش نحمّل سجل التقييمات."));
  }

  // جلب التقييمات المحفوظة في قناة التوافق الفورية
  const fallbackRes = await supabase
    .from(TABLES.tasks)
    .select('*')
    .like('title', `${EVAL_CARRIER_PREFIX}%`)
    .order('created_at', { ascending: false });

  if (!fallbackRes.error && Array.isArray(fallbackRes.data)) {
    for (const row of fallbackRes.data as Task[]) {
      const parsed = parseFallbackTaskRow(row);
      if (parsed) {
        results.push(parsed);
      }
    }
  }

  return results.sort(
    (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );
}

export function useAdminEvaluations() {
  return useQuery({
    queryKey: EVALUATIONS_QUERY_KEY,
    queryFn: fetchAdminEvaluations,
  });
}

interface CreatedBonus {
  noteId: number;
  source: 'note' | 'rating';
}

async function createBonusNoteForEvaluation(
  memberId: number,
  memberName: string,
  title: string,
  grade: EvaluationGrade,
  points: number,
  feedback: string,
  evaluatorName: string,
): Promise<CreatedBonus | null> {
  if (!points || points === 0) return null;

  const cleanReason = feedback.replace(/\[B:[+-]?[0-9]{1,9}\]/gi, '').trim();
  const gradeLabel = EVALUATION_GRADE_LABELS[grade];
  const tag = points > 0 ? `[B:+${points}]` : `[B:${points}]`;
  const noteText = `${tag} تقييم (${gradeLabel}) — ${title}: ${cleanReason}`.slice(0, 950);
  const todayStr = new Date().toISOString().slice(0, 10);

  const { data, error } = await supabase
    .from(TABLES.notes)
    .insert({
      text: noteText,
      author: evaluatorName,
      author_role: 'Admin',
      date: todayStr,
      target_member_id: memberId,
      target_name: memberName || null,
    })
    .select('id')
    .single();

  if (!error && data?.id) {
    return { noteId: Number(data.id), source: 'note' };
  }

  if (points >= -5 && points <= 5) {
    const rpcRes = await supabase.rpc('admin_add_member_rating', {
      p_member_id: memberId,
      p_points: points,
      p_reason: `تقييم (${gradeLabel}) — ${title}: ${cleanReason}`.slice(0, 900),
      p_author: evaluatorName,
    });
    if (!rpcRes.error && typeof rpcRes.data === 'number') {
      // admin_add_member_rating يدرج صفاً في notes ويعيد معرّفه.
      return { noteId: rpcRes.data, source: 'rating' };
    }
  }

  return null;
}

/** تراجع تعويضي عن ملاحظة/نقاط أُنشئت قبل فشل حفظ التقييم نفسه. */
async function rollbackBonus(bonus: CreatedBonus | null, memberId: number): Promise<boolean> {
  if (!bonus) return true;
  const { error } = await supabase
    .from(TABLES.notes)
    .delete()
    .eq('id', bonus.noteId)
    .eq('target_member_id', memberId);
  return !error;
}

async function insertEvaluation(
  input: CreateEvaluationInput,
  memberId: number,
  cleanTitle: string,
  cleanFeedback: string,
  cleanEvaluator: string,
  bonus: CreatedBonus | null,
): Promise<void> {
  const nativeInsert = await supabase
    .from(TABLES.member_evaluations)
    .insert({
      member_id: memberId,
      title: cleanTitle,
      grade: input.grade,
      points: input.points,
      feedback: cleanFeedback,
      evaluator_name: cleanEvaluator,
      bonus_note_id: bonus?.noteId ?? null,
    });

  if (!nativeInsert.error) return;
  if (!isMissingRelationError(nativeInsert.error, 'member_evaluations')) {
    throw toAppError(nativeInsert.error, translate("معرفناش نحفظ التقييم."));
  }

  const contentPayload: FallbackEvalContent = {
    __wasla_eval: true,
    member_id: memberId,
    grade: input.grade,
    points: input.points,
    feedback: cleanFeedback,
    evaluator_name: cleanEvaluator,
    bonus_note_id: bonus?.noteId ?? null,
    bonus_source: bonus?.source ?? null,
  };

  const fallbackInsert = await supabase.from(TABLES.tasks).insert({
    title: `${EVAL_CARRIER_PREFIX}${cleanTitle}`,
    description: JSON.stringify(contentPayload),
    has_deadline: false,
    deadline_date: null,
    assigned_to: [String(memberId)],
    tracking: {
      [String(memberId)]: {
        status: 'pending',
      },
    },
    bonus_points: 0,
  });

  if (fallbackInsert.error) {
    throw toAppError(fallbackInsert.error, translate("معرفناش نحفظ التقييم."));
  }
}

export function useCreateEvaluations() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: CreateEvaluationInput): Promise<CreateEvaluationsResult> => {
      const cleanTitle = input.title.trim();
      const cleanFeedback = input.feedback.trim();
      const cleanEvaluator = input.evaluatorName.trim() || getPlatformSettings().admin_signature;
      const failedMemberIds: number[] = [];
      const orphanBonusMemberIds: number[] = [];
      let created = 0;
      let lastError: unknown = null;

      for (const memberId of input.memberIds) {
        const memberName = input.memberNamesMap[memberId] ?? '';
        let bonus: CreatedBonus | null = null;
        try {
          bonus = await createBonusNoteForEvaluation(
            memberId,
            memberName,
            cleanTitle,
            input.grade,
            input.points,
            cleanFeedback,
            cleanEvaluator,
          );
          await insertEvaluation(input, memberId, cleanTitle, cleanFeedback, cleanEvaluator, bonus);
          created += 1;
        } catch (cause) {
          // تراجع تعويضي: لا نترك ملاحظة بونص/نقاط بلا تقييم يقابلها.
          const rolledBack = await rollbackBonus(bonus, memberId);
          if (!rolledBack) orphanBonusMemberIds.push(memberId);
          failedMemberIds.push(memberId);
          lastError = cause;
        }
      }

      // فشل كامل: نرمي الخطأ الأصلي حتى تعرض النافذة رسالته.
      if (created === 0 && failedMemberIds.length > 0) throw lastError;

      return { created, failedMemberIds, orphanBonusMemberIds };
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: EVALUATIONS_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: ['notes'] });
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['ranking'] });
      void qc.invalidateQueries({ queryKey: ['member-bonus'] });
      void qc.invalidateQueries({ queryKey: ['member_portal_evaluations'] });
    },
  });
}

/**
 * حذف ملاحظة البونص المرتبطة بتقييم بعد التحقق من أنها ملاحظة فعلية تخص نفس العضو.
 * الحماية ضرورية لأن معرّف `bonus_note_id` قد يأتي من مسارين (إدراج مباشر أو RPC)
 * ولا نريد أن يحذف حذف تقييمٍ ما صفَّ ملاحظةٍ لغير هذا العضو.
 */
async function deleteLinkedBonusNote(
  evaluation: Pick<MemberEvaluation, 'bonus_note_id' | 'member_id'>,
): Promise<void> {
  const noteId = evaluation.bonus_note_id;
  if (!noteId) return;

  const { data, error } = await supabase
    .from(TABLES.notes)
    .select('id, target_member_id')
    .eq('id', noteId)
    .maybeSingle();

  if (error) {
    throw toAppError(error, translate("معرفناش نتحقق من ملاحظة البونص المرتبطة بالتقييم."));
  }
  if (!data) return; // لا توجد ملاحظة بهذا المعرّف — لا نحذف شيئاً آخر بالخطأ.

  const targetMemberId = (data as { target_member_id?: number | null }).target_member_id;
  if (targetMemberId != null && Number(targetMemberId) !== evaluation.member_id) return;

  const deleteQuery = supabase.from(TABLES.notes).delete().eq('id', noteId);
  const scopedQuery = targetMemberId != null ? deleteQuery.eq('target_member_id', evaluation.member_id) : deleteQuery;
  const { error: deleteError } = await scopedQuery;
  if (deleteError) {
    throw toAppError(deleteError, translate("تم حذف التقييم لكن تعذّر حذف ملاحظة البونص المرتبطة به."));
  }
}

export function useDeleteEvaluation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (
      evaluation: Pick<MemberEvaluation, 'id' | 'mode' | 'bonus_note_id' | 'member_id'>,
    ) => {
      if (evaluation.mode === 'fallback') {
        const { error } = await supabase
          .from(TABLES.tasks)
          .delete()
          .eq('id', evaluation.id);
        if (error) throw toAppError(error, translate("معرفناش نمسح التقييم."));
      } else {
        const { error } = await supabase
          .from(TABLES.member_evaluations)
          .delete()
          .eq('id', evaluation.id);
        if (error) throw toAppError(error, translate("معرفناش نمسح التقييم."));
      }

      await deleteLinkedBonusNote(evaluation);

      return evaluation.id;
    },
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: EVALUATIONS_QUERY_KEY });
      void qc.invalidateQueries({ queryKey: ['notes'] });
      void qc.invalidateQueries({ queryKey: ['members'] });
      void qc.invalidateQueries({ queryKey: ['ranking'] });
      void qc.invalidateQueries({ queryKey: ['member-bonus'] });
      void qc.invalidateQueries({ queryKey: ['member_portal_evaluations'] });
    },
  });
}

// =====================================================
// بوابة العضو (Member Portal)
// =====================================================

export function useMemberEvaluations(memberId: number | null | undefined) {
  const enabled = typeof memberId === 'number' && memberId > 0;
  return useQuery({
    queryKey: ['member_portal_evaluations', memberId],
    enabled,
    queryFn: async (): Promise<MemberEvaluation[]> => {
      const targetId = memberId as number;
      const deviceToken = getDeviceToken();
      if (!deviceToken) {
        throw new Error(translate("DEVICE_REQUIRED: سجّل دخولك من جديد للتحقق من جلسة الجهاز."));
      }
      const results: MemberEvaluation[] = [];

      const nativeRes = await supabase.rpc('get_member_evaluations', {
        p_member_id: targetId,
        p_device_token: deviceToken,
      });

      if (nativeRes.error && isMemberDeviceSessionError(nativeRes.error)) {
        throw toAppError(nativeRes.error, translate("انتهت صلاحية جلسة هذا الجهاز."));
      }

      if (!nativeRes.error && Array.isArray(nativeRes.data)) {
        for (const row of nativeRes.data as Array<Record<string, unknown>>) {
          results.push({
            id: Number(row.id),
            created_at: String(row.created_at),
            member_id: Number(row.member_id ?? targetId),
            title: String(row.title ?? ''),
            grade: normalizeGrade(row.grade),
            points: Number(row.points ?? 0),
            feedback: String(row.feedback ?? ''),
            evaluator_name: String(row.evaluator_name ?? getPlatformSettings().admin_signature),
            bonus_note_id: null,
            bonus_source: null,
            viewed_at: typeof row.viewed_at === 'string' ? row.viewed_at : null,
            read_at: typeof row.read_at === 'string' ? row.read_at : null,
            mode: 'native',
          });
        }
      }

      // جلب التقييمات المحفوظة في قناة التوافق عبر get_member_tasks (VOLATILE)
      const tasksRes = await supabase.rpc('get_member_tasks', {
        p_member_id: targetId,
        p_device_token: deviceToken,
      });

      if (tasksRes.error && isMemberDeviceSessionError(tasksRes.error)) {
        throw toAppError(tasksRes.error, translate("انتهت صلاحية جلسة هذا الجهاز."));
      }

      if (!tasksRes.error && Array.isArray(tasksRes.data)) {
        for (const task of tasksRes.data as Task[]) {
          const parsed = parseFallbackTaskRow(task);
          if (parsed) {
            results.push(parsed);
            if (!parsed.viewed_at) {
              void supabase
                .rpc('submit_task_status', {
                  p_task_id: task.id,
                  p_member_id: targetId,
                  p_device_token: deviceToken,
                  p_status: 'in_progress',
                  p_note: 'VIEWED',
                  p_submission_url: '',
                })
                .then(() => undefined, () => undefined);
            }
          }
        }
      }

      return results.sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      );
    },
  });
}

export function useMarkEvaluationRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      evaluationId,
      memberId,
      mode,
    }: {
      evaluationId: number;
      memberId: number;
      mode: 'native' | 'fallback';
    }) => {
      const deviceToken = getDeviceToken() ?? '';
      if (mode === 'fallback') {
        const { error } = await supabase.rpc('submit_task_status', {
          p_task_id: evaluationId,
          p_member_id: memberId,
          p_device_token: deviceToken,
          p_status: 'under_review',
          p_note: 'READ',
          p_submission_url: '',
        });
        if (error) throw toAppError(error, translate("معرفناش نسجّل قراءة التقييم."));
        return evaluationId;
      }

      const { error } = await supabase.rpc('mark_member_evaluation_read', {
        p_evaluation_id: evaluationId,
        p_member_id: memberId,
        p_device_token: deviceToken,
      });
      if (error) throw toAppError(error, translate("معرفناش نسجّل قراءة التقييم."));
      return evaluationId;
    },
    onSettled: (_data, _err, vars) => {
      void qc.invalidateQueries({ queryKey: ['member_portal_evaluations', vars.memberId] });
      void qc.invalidateQueries({ queryKey: EVALUATIONS_QUERY_KEY });
    },
  });
}
