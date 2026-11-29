import { translate, localeDirection, useLocale } from '../../i18n';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, History, Info, MessageCircle, Send } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { ScrollTabs, tabPanelProps } from '../../components/ui/ScrollTabs';
import { useMembers } from '../members/api';
import { useTasks } from '../tasks/api';
import { useInternalTeams } from '../teams/api';
import { useTemplateDraft } from '../messages/useTemplateDraft';
import {
  bridgeOutdatedText,
  bridgeSupportsFeature,
  bridgeSupportsTemplates,
  connectWhatsApp,
  disconnectWhatsApp,
  getWhatsAppStatus,
  revokeWhatsAppSession,
  sendWhatsAppTask,
  simulatePairWhatsApp,
  type WhatsAppMediaRef,
} from './api';
import { WhatsAppDispatch } from './WhatsAppDispatch';
import { WhatsAppMemberPicker } from './WhatsAppMemberPicker';
import { WhatsAppQRViewer } from './WhatsAppQRViewer';
import { WhatsAppGroupPicker } from './WhatsAppGroupPicker';
import { WhatsAppMediaAttachment } from './WhatsAppMediaAttachment';
import { WhatsAppDeliveryHistory } from './WhatsAppDeliveryHistory';
import { ReminderSettingsCard } from './ReminderSettingsCard';

type PageTab = 'dispatch' | 'history' | 'reminders';

export default function WhatsAppQRPage() {
  useLocale();
  const [activeTab, setActiveTab] = useState<PageTab>('dispatch');
  const [taskId, setTaskId] = useState('');
  const [memberIds, setMemberIds] = useState<number[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<Array<{ jid: string; name: string }>>([]);
  const [media, setMedia] = useState<WhatsAppMediaRef | null>(null);
  const tabsRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const draft = useTemplateDraft('task', true);
  const teamsQuery = useInternalTeams();

  const status = useQuery({
    queryKey: ['whatsapp-status'],
    queryFn: getWhatsAppStatus,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.enabled && !query.state.data.connected ? 2000 : false,
  });

  // `state` هو المصدر الأساسي؛ غياب isMock/dryRun معناه جسر حقيقي (live) مش "بنتحقق" للأبد
  const isSimulated = status.data?.isMock === true || status.data?.dryRun === true;
  const mode: 'checking' | 'simulation' | 'live' = !status.data
    ? 'checking'
    : isSimulated
      ? 'simulation'
      : 'live';

  const isConnected = Boolean(
    status.data?.enabled
    && (status.data.connected || status.data.state === 'connected' || isSimulated),
  );

  const connectionHint = mode === 'checking'
    ? translate("بنستنى رد خدمة واتساب على حالة الربط. جرّب إعادة المحاولة لو الحالة فضلت كده.")
    : translate("مفيش رقم واتساب متوصل دلوقتي — اربط الرقم من بطاقة «حالة الربط» فوق، وبعدها تقدر تراجع الإرسال.");

  const tasks = useTasks();
  const members = useMembers();

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['whatsapp-status'] });

  const connect = useMutation({ mutationFn: connectWhatsApp, onSuccess: refresh });
  const simulatePair = useMutation({ mutationFn: simulatePairWhatsApp, onSuccess: refresh });
  const disconnect = useMutation({ mutationFn: disconnectWhatsApp, onSuccess: refresh });
  const revoke = useMutation({ mutationFn: revokeWhatsAppSession, onSuccess: refresh });
  const dispatch = useMutation({
    mutationFn: (confirmed: boolean) =>
      sendWhatsAppTask(Number(taskId), memberIds, confirmed, draft.message, {
        groups: selectedGroups,
        media,
        async: memberIds.length + selectedGroups.length > 3,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-campaigns'] });
    },
  });

  const task = tasks.data?.find((item) => String(item.id) === taskId);
  const teamNames = useMemo(() => {
    const ids = Array.isArray(task?.target_team_ids) ? task.target_team_ids.map(Number) : [];
    const all = teamsQuery.data?.teams ?? [];
    return ids.map((id) => all.find((team) => team.id === id)?.name).filter((name): name is string => Boolean(name));
  }, [task, teamsQuery.data]);
  const outdated = bridgeSupportsTemplates(status.data) === false;
  const supportsGroups = bridgeSupportsFeature(status.data, 'groups');
  const supportsMedia = bridgeSupportsFeature(status.data, 'media-attachments');

  const eligible = useMemo(() => {
    if (!task || !members.data) return [];
    const assigned =
      task.assigned_to === 'ALL'
        ? null
        : new Set((Array.isArray(task.assigned_to) ? task.assigned_to : []).map(String));
    return members.data.filter(
      (member) =>
        member.phone?.trim() &&
        (!assigned || assigned.has(String(member.id))) &&
        member.work_status !== 'inactive'
    );
  }, [members.data, task]);

  const actionPending =
    connect.isPending || simulatePair.isPending || disconnect.isPending || revoke.isPending;
  const actionError = connect.error ?? simulatePair.error ?? disconnect.error ?? revoke.error;

  const toggleMember = (id: number) => {
    setMemberIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
    dispatch.reset();
  };

  /** تبديل التبويب بيرجّع شريط التبويبات لأول الشاشة بدل موضع تمرير عشوائي */
  const changeTab = (id: string) => {
    setActiveTab(id as PageTab);
    window.requestAnimationFrame(() => {
      tabsRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  };

  const tabs: Array<{ id: PageTab; label: string; icon: typeof Send }> = [
    { id: 'dispatch', label: 'إرسال المهام', icon: Send },
    { id: 'history', label: 'سجل الإرسال', icon: History },
    { id: 'reminders', label: 'التذكيرات التلقائية', icon: Bell },
  ];

  return (
    <section className="grid min-w-0 gap-4" dir={localeDirection()}>
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
          <MessageCircle aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[var(--fs-xl)] font-bold text-[var(--text)]">{translate("إرسال مهام واتساب")}</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">{translate("اختار المهمة والمستلمين أو المجموعات، وراجع الرسالة والمرفق قبل التأكيد.")}</p>
        </div>
      </header>

      <p role="note" className="flex min-w-0 items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm leading-6 text-[var(--text-2)]">
        <Info size={17} className="mt-0.5 shrink-0 text-primary dark:text-link" aria-hidden="true" />
        <span>
          {mode === 'simulation'
            ? <><strong>{translate("وضع محاكاة:")}</strong>{translate(" لا تُرسل رسائل فعلية على واتساب.")}</>
            : mode === 'live'
              ? <><strong>{translate("ربط QR غير رسمي:")}</strong>{translate(" استخدمه بموافقة المستلمين فقط؛ الإرسال بيتم بطابور وفاصل زمني آمن لحماية الرقم.")}</>
              : translate("بنتحقق من وضع خدمة واتساب قبل تفعيل الإرسال.")}
        </span>
      </p>

      <WhatsAppQRViewer
        status={status.data}
        loading={status.isLoading}
        error={status.isError
          ? (status.error instanceof Error ? status.error.message : translate("منقدرناش نتصل بخدمة واتساب."))
          : actionError instanceof Error ? actionError.message : undefined}
        pending={actionPending}
        onConnect={() => connect.mutate()}
        onSimulatePair={() => simulatePair.mutate()}
        onDisconnect={() => disconnect.mutate()}
        onRevoke={() => revoke.mutate()}
        onRetry={() => void status.refetch()}
      />

      <div
        ref={tabsRef}
        className="min-w-0 scroll-mt-[calc(var(--header-h)+12px)] [&_.wasla-scroll-hint]:hidden sm:[&_.wasla-scroll-hint]:!size-11 [&_.wasla-scroll-tab]:gap-1.5 [&_.wasla-scroll-tab]:px-3 [&_.wasla-scroll-tab]:text-xs sm:[&_.wasla-scroll-tab]:gap-[7px] sm:[&_.wasla-scroll-tab]:px-[13px] sm:[&_.wasla-scroll-tab]:text-sm [&_.wasla-scroll-tab>svg]:hidden sm:[&_.wasla-scroll-tab>svg]:inline-block"
      >
        <ScrollTabs tabs={tabs} value={activeTab} onChange={changeTab} ariaLabel={translate("تبويبات واتساب")} idPrefix="whatsapp-tabs" />
      </div>

      <div {...tabPanelProps('whatsapp-tabs', activeTab)}>
        {activeTab === 'history' && <WhatsAppDeliveryHistory isConnected={isConnected} />}

        {activeTab === 'reminders' && (
          <ReminderSettingsCard schedulerReady={status.data?.reminderSchedulerReady} />
        )}

        {activeTab === 'dispatch' && (
          <Card className="grid min-w-0 gap-4">
          <label className="grid min-w-0 w-full gap-2 text-sm font-bold">
            <span>{translate("اختار المهمة")}</span>
            <span className="block min-w-0 w-full max-w-full">
              <select
                className="block min-h-11 w-full max-w-full min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--text)]"
                value={taskId}
                onChange={(event) => {
                  setTaskId(event.target.value);
                  setMemberIds([]);
                  setSelectedGroups([]);
                  dispatch.reset();
                }}
              >
                <option value="">{translate("اختار مهمة...")}</option>
                {(tasks.data ?? []).map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.title}
                  </option>
                ))}
              </select>
            </span>
            {task && <p className="break-words text-xs font-normal leading-5 text-[var(--text-muted)]">{translate("المهمة المحددة بالكامل:")} <b className="text-[var(--text)]">{task.title}</b></p>}
          </label>

          {tasks.isLoading && (
            <p role="status" className="text-sm text-[var(--text-muted)]">{translate("بنحمّل المهام...")}</p>
          )}
          {!tasks.isLoading && !tasks.isError && tasks.data?.length === 0 && (
            <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("مفيش مهام متاحة للاختيار دلوقتي.")}</p>
          )}
          {tasks.isError && (
            <p role="alert" className="text-sm text-[var(--danger)]">{translate("منعرفناش نحمّل المهام.")}{' '}
              <button type="button" className="min-h-11 underline" onClick={() => void tasks.refetch()}>{translate("جرّب تاني")}</button>
            </p>
          )}

          {task && (
            <>
              <WhatsAppMemberPicker
                eligible={eligible}
                memberIds={memberIds}
                loading={members.isLoading}
                error={members.isError ? (members.error instanceof Error ? members.error.message : translate("منعرفناش نحمّل الأعضاء.")) : undefined}
                onToggle={toggleMember}
                onSelectAll={() => setMemberIds(eligible.map((item) => item.id))}
                onDeselectAll={() => setMemberIds([])}
              />

              {supportsGroups && (
                <WhatsAppGroupPicker
                  enabled={isConnected}
                  selectedJids={selectedGroups.map((g) => g.jid)}
                  onChange={(groups) => {
                    setSelectedGroups(groups);
                    dispatch.reset();
                  }}
                />
              )}

              {supportsMedia && (
                <WhatsAppMediaAttachment
                  value={media}
                  onChange={(next) => {
                    setMedia(next);
                    dispatch.reset();
                  }}
                  disabled={dispatch.isPending}
                />
              )}

              <WhatsAppDispatch
                task={task}
                members={eligible.filter((item) => memberIds.includes(item.id))}
                selectedGroups={selectedGroups}
                media={media}
                isConnected={isConnected}
                connectionHint={isConnected ? undefined : connectionHint}
                isSimulated={mode === 'simulation'}
                isPending={dispatch.isPending}
                result={dispatch.data}
                error={dispatch.error instanceof Error ? dispatch.error.message : undefined}
                template={draft.template}
                onTemplateChange={(value) => { draft.setTemplate(value); dispatch.reset(); }}
                baseTemplate={draft.baseTemplate}
                teamNames={teamNames}
                outdatedMessage={outdated ? bridgeOutdatedText() : undefined}
                onSaveAsBase={draft.saveAsBase}
                savingBase={draft.saving}
                onSend={(confirmed) => dispatch.mutate(confirmed)}
              />
            </>
          )}
          </Card>
        )}
      </div>
    </section>
  );
}
