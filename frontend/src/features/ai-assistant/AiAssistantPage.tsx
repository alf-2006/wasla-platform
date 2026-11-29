import { translate, localeDirection, useLocale } from '../../i18n';
import { AlertCircle, Bot } from 'lucide-react';
import { PageHeader } from '../../components/ui/PageHeader';
import { useMembers } from '../members/api';
import { useTasks } from '../tasks/api';
import { useNotes } from '../notes/api';
import { useAdminAccess } from '../admin/access/api';
import { useAuthStore } from '../../store/auth';
import { AiComposer } from './AiComposer';
import { AiMessages } from './AiMessages';
import { WeeklyDigestCard } from './WeeklyDigestCard';
import { useAiConversation } from './useAiConversation';
import { getPlatformSettings } from '../platform/store';
import type { AdminPermission } from '../../types/db';

/** كل نوع إجراء في المساعد بيرتبط بالقسم اللي بيغطيه في صلاحيات المشرف */
const ACTION_PERMISSION: Record<string, AdminPermission> = {
  create_task: 'tasks',
  delete_task: 'tasks',
  add_note: 'notes',
  delete_note: 'notes',
  create_member: 'members',
  update_member: 'members',
  delete_member: 'members',
};

export default function AiAssistantPage() {
  useLocale();
  const membersQuery = useMembers();
  const tasksQuery = useTasks();
  const notesQuery = useNotes();
  const members = membersQuery.data ?? [];
  const tasks = tasksQuery.data ?? [];
  const notes = notesQuery.data ?? [];
  const conversation = useAiConversation(members, tasks);
  const contextError = membersQuery.isError || tasksQuery.isError;
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const access = useAdminAccess(userId);

  // نفس قواعد الصلاحيات المطبقة على صفحات الإدارة — بدونها يبقى التنفيذ معتمد على RLS فقط
  const canRunAction = (actionType: string): boolean => {
    const required = ACTION_PERMISSION[actionType];
    if (!required) return false;
    if (access.data?.is_owner) return true;
    if (!access.data) return false;
    return access.data.permissions?.[required] === true;
  };

  return (
    <section
      id="page-ai-assistant"
      className="flex min-h-[calc(100dvh-8rem)] min-w-0 flex-col gap-4"
      dir={localeDirection()}
    >
      <PageHeader
        icon={<Bot size={24} aria-hidden="true" />}
        title={getPlatformSettings().assistant_name}
        description={translate("اسأل عن الأعضاء والمهام، أو اطلب ملخص الأسبوع الذكي واكتشاف الأعضاء اللي تفاعلهم قلّ.")}
      />

      {contextError && (
        <div
          className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-950 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-100"
          role="status"
        >
          <AlertCircle className="mt-0.5 shrink-0" size={19} aria-hidden="true" />
          <div className="min-w-0">
            <p className="text-sm font-bold">{translate("بيانات السياق غير مكتملة")}</p>
            <p className="mt-1 text-sm leading-6 text-amber-900/80 dark:text-amber-100/80">{translate("معرفناش نحمّل بعض بيانات الفريق؛ ممكن إجابات المساعد تكون ناقصة.")}</p>
          </div>
        </div>
      )}

      <WeeklyDigestCard members={members} tasks={tasks} notes={notes} />

      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <AiMessages
          messages={conversation.messages}
          isPending={conversation.isPending}
          isSlow={conversation.isSlow}
          executingId={conversation.executingId}
          onExecute={conversation.executeAction}
          onSendPrompt={conversation.sendMessage}
          onStop={conversation.stop}
          onRetry={conversation.retry}
          onReset={conversation.reset}
          canRunAction={canRunAction}
          logRef={conversation.logRef}
        />
        <AiComposer isPending={conversation.isPending} onSend={conversation.sendMessage} />
      </div>
    </section>
  );
}
