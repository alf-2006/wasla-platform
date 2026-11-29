import { translate } from '../../i18n';
// =====================================================
// AI Assistant — استدعاء حقيقي للـ Edge Function أوضح فشله.
// حُذف "المحلل المحلي" الذي كان يؤلف ردوداً كأنها من الـ AI
// عند فشل الاتصال (خادم غير متصل، انقطاع شبكة، إلخ) —
// التظاهر بالذكاء خطأ تشغيلي: المدير يظن أن الإجابة حقيقية ويتخذ
// قراراً بناءً على رد مُركَّب من مطابقة كلمات مفتاحية.
// =====================================================
import { useMutation } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { getPlatformSettings } from '../platform/store';
import type { MessageKind } from '../messages/messageTemplate';

export interface AiAction {
  type: string;
  payload?: Record<string, unknown>;
  name?: string;
  member_id?: number;
  confirm_name?: string;
  title?: string;
  patch?: Record<string, unknown>;
  description?: string;
  id?: number | string;
}

/** دور محادثة واحد موجه لدى الـ Edge Function */
export interface AiChatTurn {
  role: 'user' | 'assistant';
  parts: { text: string }[];
}

export interface AiMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  timestamp: string;
  kind?: 'error' | 'notice';
  action?: AiAction | null;
  actionExecuted?: boolean;
  /** نص السؤال الأصلي — يسمح بإعادة المحاولة من فقاعة الخطأ */
  retryText?: string;
}

export interface AskAiInput {
  question: string;
  context: string;
  history?: AiChatTurn[];
}

export interface AskAiResult {
  answer: string;
  action?: AiAction | null;
  error?: string;
}

export interface WeeklyDigestAiResult {
  headline: string;
  highlights: string[];
  atRiskMembers: Array<{
    memberId?: number;
    name: string;
    reason: string;
    suggestedAction: string;
  }>;
  recommendations: string[];
}

export type AiDraftTone = 'formal' | 'friendly' | 'urgent' | 'improve';

export interface DraftMessageInput {
  kind: MessageKind;
  tone: AiDraftTone;
  title?: string;
  details?: string;
  currentText?: string;
  variables: readonly string[];
  locale: 'ar' | 'en';
}

async function invokeAi<T extends { error?: string }>(body: Record<string, unknown>): Promise<T> {
  let data: T | null = null;
  let invokeError: Error | null = null;

  try {
    const res = await supabase.functions.invoke<T>('wasla-ai', { body });
    invokeError = res.error ?? null;
    data = res.data ?? null;
  } catch (err) {
    invokeError = err instanceof Error ? err : new Error(String(err));
  }

  if (invokeError) {
    throw new Error(
      translate("معرفناش نوصل لـ{p0}. اتأكد إن الإنترنت شغال وإن الـ Edge Function شغالة، وجرّب تاني.", {
        p0: getPlatformSettings().assistant_name,
      }),
    );
  }
  if (!data || data.error) {
    throw new Error(data?.error || translate("رد المساعد الذكي مش مفهوم. جرّب تاني."));
  }
  return data;
}

/**
 * طلب محادثة واحد. بيرفض أي رد من غير `answer` بدل ما يعرض نص بديل
 * يوهم المدير إن الطلب اتنفّذ (contract violation → خطأ ظاهر).
 */
export async function askWaslaAi({ question, context, history }: AskAiInput): Promise<AskAiResult> {
  const res = await invokeAi<AskAiResult>({ mode: 'chat', question, context, history });
  if (typeof res.answer !== 'string' || !res.answer.trim()) {
    throw new Error(translate("المساعد رجّع رد ناقص مش مفهوم. جرّب تاني."));
  }
  return res;
}

export const useAskWaslaAi = () =>
  useMutation({
    mutationFn: askWaslaAi,
  });

export const useWeeklyAiDigest = () =>
  useMutation({
    mutationFn: async (context: string): Promise<{ digest: WeeklyDigestAiResult | null; answer: string }> => {
      const res = await invokeAi<{ digest?: WeeklyDigestAiResult | null; answer?: string; error?: string }>({
        mode: 'weekly_digest',
        context,
      });
      return { digest: res.digest ?? null, answer: res.answer ?? '' };
    },
  });

export const useAiDraftMessage = () =>
  useMutation({
    mutationFn: async (draft: DraftMessageInput): Promise<string> => {
      const res = await invokeAi<{ draft?: string; answer?: string; error?: string }>({
        mode: 'draft_message',
        draft,
      });
      const text = (res.draft ?? res.answer ?? '').trim();
      if (!text) throw new Error(translate("المساعد مرجّعش نص رسالة. جرّب تاني."));
      return text;
    },
  });
