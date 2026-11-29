import { getLocale, translate } from '../../i18n';
import { useCallback, useEffect, useRef, useState } from 'react';
import { askWaslaAi, type AiAction, type AiMessage } from './api';
import { resolveMemberTarget } from './actionValidation';
import { useCreateTask, useDeleteTask } from '../tasks/api';
import { useCreateNote, useDeleteNote } from '../notes/api';
import { useAddMember, useUpdateMember, useDeleteMember } from '../members/api';
import { toast } from '../../store/toast';
import type { Member, Task } from '../../types/db';
import { getPlatformSettings } from '../platform/store';

const STORAGE_KEY = 'wasla-ai-conversation-v1';
/** بعد المدة دي نطمّن المستخدم إن الطلب لسه شغال بدل ما يفضل معلّق */
const SLOW_REQUEST_MS = 8000;

function humanizeAiError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : String(cause ?? '');
  if (/429|rate.?limit|quota|too many|usage limit/i.test(raw)) {
    return translate("المساعد محتاج استراحة بسيطة دلوقتي بسبب حد الاستخدام. جرّب تاني بعد شوية.");
  }
  if (/ناقص|رد المساعد|Edge Function|نوصل/i.test(raw)) {
    return translate("رد المساعد مش مفهوم. جرّب تاني.");
  }
  return translate("حصلت مشكلة وإحنا بنعالج طلبك. راجع الاتصال وجرّب تاني.");
}

function nowTime(): string {
  return new Date().toLocaleTimeString(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { hour: '2-digit', minute: '2-digit' });
}

function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function isStoredMessage(value: unknown): value is AiMessage {
  if (!value || typeof value !== 'object') return false;
  const message = value as Partial<AiMessage>;
  return typeof message.id === 'string'
    && (message.sender === 'user' || message.sender === 'assistant')
    && typeof message.text === 'string'
    && typeof message.timestamp === 'string';
}

function readStoredMessages(): AiMessage[] {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter(isStoredMessage) : [];
  } catch {
    return [];
  }
}

export function useAiConversation(members: Member[], tasks: Task[]) {
  const createTask = useCreateTask();
  const deleteTask = useDeleteTask();
  const createNote = useCreateNote();
  const deleteNote = useDeleteNote();
  const addMember = useAddMember();
  const updateMember = useUpdateMember();
  const deleteMember = useDeleteMember();
  const [messages, setMessages] = useState<AiMessage[]>(readStoredMessages);
  const [isPending, setIsPending] = useState(false);
  const [isSlow, setIsSlow] = useState(false);
  const [executingId, setExecutingId] = useState<string | null>(null);
  /** حاوية المحادثة نفسها — التمرير بيتنفّذ جواها بدل نافذة المتصفح */
  const logRef = useRef<HTMLDivElement>(null);
  const requestToken = useRef(0);
  const pendingRef = useRef(false);
  const executingRef = useRef(false);

  // التمرير داخل سجل المحادثة فقط، ومن غير تمرير عند أول تحميل (قبل أي رسالة)
  useEffect(() => {
    const element = logRef.current;
    if (!element || messages.length === 0) return;
    element.scrollTo({ top: element.scrollHeight, behavior: 'smooth' });
  }, [messages, isPending]);

  // الاحتفاظ بالمحادثة عبر التنقل بين الصفحات داخل نفس الجلسة
  useEffect(() => {
    try {
      if (messages.length === 0) window.sessionStorage.removeItem(STORAGE_KEY);
      else window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages));
    } catch {
      // التخزين مقفول أو ممتلئ — المحادثة تفضل شغالة في الذاكرة
    }
  }, [messages]);

  const buildContext = () => JSON.stringify({
    metrics: {
      totalMembers: members.length,
      laptopCount: members.filter((member) => member.device?.includes('لابتوب')).length,
      alexandriaReadinessCount: members.filter((member) => member.can_go_alexandria).length,
      activeTasksCount: tasks.filter((task) => Object.values(task.tracking ?? {}).some((entry) => entry.status !== 'approved')).length,
    },
    members: members.slice(0, 50).map((member) => ({
      id: member.id, name: member.full_name, email: member.email,
      device: member.device, can_go_alexandria: member.can_go_alexandria,
      bio: (member.bio ?? '').slice(0, 200),
    })),
    tasks: tasks.slice(0, 20).map((task) => ({ id: task.id, title: task.title, deadline: task.deadline_date, tracking: task.tracking })),
  });

  const sendMessage = useCallback(async (value: string) => {
    const text = value.trim();
    if (!text || pendingRef.current) return;
    const token = requestToken.current + 1;
    requestToken.current = token;
    pendingRef.current = true;
    setIsPending(true);
    setIsSlow(false);
    const slowTimer = window.setTimeout(() => {
      if (requestToken.current === token) setIsSlow(true);
    }, SLOW_REQUEST_MS);
    const history = messages.slice(-10).map((m) => ({
      role: m.sender,
      parts: [{ text: m.text }],
    }));
    setMessages((current) => [...current, {
      id: newId(), sender: 'user', text, timestamp: nowTime(),
    }]);
    try {
      const response = await askWaslaAi({ question: text, context: buildContext(), history });
      if (requestToken.current !== token) return;
      setMessages((current) => [...current, {
        id: newId(), sender: 'assistant', text: response.answer,
        timestamp: nowTime(),
        action: response.action || null, actionExecuted: false,
      }]);
    } catch (cause) {
      if (requestToken.current !== token) return;
      setMessages((current) => [...current, {
        id: newId(), sender: 'assistant',
        kind: 'error',
        text: humanizeAiError(cause),
        retryText: text,
        timestamp: nowTime(),
      }]);
    } finally {
      window.clearTimeout(slowTimer);
      if (requestToken.current === token) {
        pendingRef.current = false;
        setIsPending(false);
        setIsSlow(false);
      }
    }
    // السياق بيتقرأ من أحدث نسخة من members/tasks وقت الإرسال
  }, [messages, members, tasks]);

  /** إيقاف انتظار الرد الحالي — أي رد متأخر بيتم تجاهله */
  const stop = useCallback(() => {
    if (!pendingRef.current) return;
    requestToken.current += 1;
    pendingRef.current = false;
    setIsPending(false);
    setIsSlow(false);
    setMessages((current) => [...current, {
      id: newId(), sender: 'assistant', kind: 'notice',
      text: translate("وقفت الانتظار. تقدر تجرّب تاني أو تعيد صياغة السؤال."),
      timestamp: nowTime(),
    }]);
  }, []);

  const retry = useCallback((messageId: string) => {
    const target = messages.find((message) => message.id === messageId);
    if (!target?.retryText || pendingRef.current) return;
    setMessages((current) => current.filter((message) => message.id !== messageId));
    void sendMessage(target.retryText);
  }, [messages, sendMessage]);

  /** تفريغ المحادثة (زر «محادثة جديدة») */
  const reset = useCallback(() => {
    requestToken.current += 1;
    pendingRef.current = false;
    setIsPending(false);
    setIsSlow(false);
    setMessages([]);
  }, []);

  const executeAction = async (messageId: string, action: AiAction) => {
    if (executingRef.current) return;
    executingRef.current = true;
    setExecutingId(messageId);
    const payload = action.payload ?? {};
    const actionType = typeof action.type === 'string' ? action.type.trim().toLowerCase() : '';
    const stringValue = (value: unknown): string | null => typeof value === 'string' && value.trim() ? value.trim() : null;
    try {
      if (actionType === 'create_task') {
        const rawAssigned = payload.assigned_to;
        const assignedTo: string[] | string = Array.isArray(rawAssigned) ? rawAssigned.map(String) : stringValue(rawAssigned) ?? 'ALL';
        await createTask.mutateAsync({
          title: stringValue(payload.title) ?? stringValue(action.title) ?? translate("مهمة جديدة من المساعد الذكي"),
          description: stringValue(payload.description) ?? stringValue(action.description),
          has_deadline: Boolean(payload.deadline_date),
          deadline_date: stringValue(payload.deadline_date),
          assigned_to: assignedTo,
          tracking: {},
        });
      } else if (actionType === 'delete_task') {
        const taskIdStr = stringValue(action.id) ?? stringValue(payload.id);
        const taskId = Number(taskIdStr);
        if (!taskIdStr || isNaN(taskId)) {
          // Try finding by title if id is not provided
          const title = stringValue(action.title) ?? stringValue(payload.title) ?? action.name;
          const task = tasks.find((t) => t.title === title);
          if (!task) throw new Error(translate("ملقيناش المهمة عشان نمسحها."));
          await deleteTask.mutateAsync(task.id);
        } else {
          await deleteTask.mutateAsync(taskId);
        }
      } else if (actionType === 'add_note') {
        await createNote.mutateAsync({
          text: stringValue(payload.text) ?? stringValue(action.description) ?? translate("ملاحظة من {p0} (بدون نص).", { p0: getPlatformSettings().assistant_name }),
          author: `${getPlatformSettings().assistant_name} (AI)`, author_role: 'AI Assistant',
          date: new Date().toLocaleDateString(getLocale() === 'en' ? 'en-GB' : 'ar-EG-u-nu-latn', { dateStyle: 'medium' }),
          target_member_id: null,
          target_name: stringValue(payload.targetName),
        });
      } else if (actionType === 'delete_note') {
        const noteId = Number(stringValue(action.id) ?? stringValue(payload.id));
        if (isNaN(noteId)) throw new Error(translate("رقم الملاحظة مش صحيح."));
        await deleteNote.mutateAsync(noteId);
      } else if (actionType === 'create_member') {
        const fullName = stringValue(payload.full_name);
        const email = stringValue(payload.email)?.toLowerCase();
        if (!fullName || !email) throw new Error(translate("اكتب الاسم والبريد عشان نعمل عضو."));
        await addMember.mutateAsync({
          full_name: fullName,
          email,
          phone: stringValue(payload.phone),
          device: stringValue(payload.device) ?? 'بدون',
          bio: stringValue(payload.bio),
          completion_rank: 0,
          team_notes: null,
          residence: null,
          work_conditions: null,
          gender: null,
          meeting_attendance: null,
          work_status: 'active',
          can_go_alexandria: false,
        });
      } else if (actionType === 'update_member') {
        const target = resolveMemberTarget(action, members);
        const patch = (action.patch ?? payload.patch ?? payload) as Record<string, unknown>;
        if (!patch || typeof patch !== 'object' || Object.keys(patch).length === 0) {
          throw new Error(translate("بيانات التعديل ناقصة في رد المساعد."));
        }

        const safePatch: Record<string, unknown> = {};
        const allowedKeys = [
          'phone', 'device', 'bio', 'residence', 'work_conditions',
          'gender', 'meeting_attendance', 'work_status', 'can_go_alexandria'
        ];
        for (const key of allowedKeys) {
          if (key in patch && patch[key] !== undefined) {
            safePatch[key] = patch[key];
          }
        }

        if (Object.keys(safePatch).length === 0) {
          throw new Error(translate("مفيش حقول صالحة للتعديل في بيانات الإجراء."));
        }

        await updateMember.mutateAsync({
          id: target.id,
          ...safePatch,
        });
      } else if (actionType === 'delete_member') {
        const target = resolveMemberTarget(action, members);
        await deleteMember.mutateAsync(target.id);
      } else {
        toast.warning(translate("نوع الإجراء \"{p0}\" مش مدعوم للتنفيذ التلقائي دلوقتي — نفّذ التعديل يدويًا من صفحات الإدارة.", {p0: (action.type)}));
        return;
      }
      setMessages((current) => current.map((message) => message.id === messageId ? { ...message, actionExecuted: true } : message));
      toast.success(translate("اتنفّذ الإجراء فعليًا في قاعدة البيانات."));
    } catch (cause) {
      toast.error(translate("معرفناش ننفّذ الإجراء: {p0} — مفيش حاجة اتكتبت في قاعدة البيانات.", {p0: (cause instanceof Error ? cause.message : translate('مشكلة مش معروفة'))}));
    } finally {
      executingRef.current = false;
      setExecutingId(null);
    }
  };

  return {
    messages,
    logRef,
    isPending,
    isSlow,
    executingId,
    sendMessage,
    stop,
    retry,
    reset,
    executeAction,
  };
}
