import { translate, localeDirection, useLocale } from '../../i18n';
import { useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Paperclip, Send } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import type { Member, Task } from '../../types/db';
import type { WhatsAppMediaRef, WhatsAppSendResult } from './api';
import { WhatsAppConfirmModal } from './WhatsAppConfirmModal';
import { usePlatform } from '../platform/store';
import { BridgeOutdatedNotice, MessageComposer } from '../messages/MessageComposer';
import { renderTemplate, resolveTemplate, taskMessageValues } from '../messages/messageTemplate';
import { messageBrandOf, portalBaseUrl } from '../messages/preview';

interface Props {
  task: Task;
  members: Member[];
  selectedGroups?: Array<{ jid: string; name: string }>;
  media?: WhatsAppMediaRef | null;
  isConnected: boolean;
  /** سبب تعطيل الإرسال لو مش متوصل — يظهر تحت الزر */
  connectionHint?: string;
  isSimulated: boolean;
  isPending: boolean;
  result?: WhatsAppSendResult;
  error?: string;
  /** القالب اللي هيتبعت (بالمتغيرات) */
  template: string;
  onTemplateChange: (value: string) => void;
  /** القالب الأساسي (المحفوظ من الإعدادات أو المدمج) */
  baseTemplate: string;
  teamNames: readonly string[];
  /** رسالة تنبيه لو خدمة واتساب قديمة */
  outdatedMessage?: string;
  onSaveAsBase?: () => void;
  savingBase?: boolean;
  onSend: (confirmed: boolean) => void;
}

export function WhatsAppDispatch({
  task,
  members,
  selectedGroups = [],
  media,
  isConnected,
  connectionHint,
  isSimulated,
  isPending,
  result,
  error,
  template,
  onTemplateChange,
  baseTemplate,
  teamNames,
  outdatedMessage,
  onSaveAsBase,
  savingBase,
  onSend,
}: Props) {
  useLocale();
  const [openModal, setOpenModal] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const [previewMemberIndex, setPreviewMemberIndex] = useState(0);
  const brand = messageBrandOf(usePlatform());

  const totalRecipients = members.length + selectedGroups.length;
  const activeMember = members[previewMemberIndex] ?? members[0];
  const previewName = activeMember?.full_name ?? selectedGroups[0]?.name ?? '';
  const previewValues = previewName ? taskMessageValues(previewName, task, brand, portalBaseUrl(), teamNames) : null;
  const renderedPreview = previewValues ? renderTemplate(resolveTemplate('task', template, baseTemplate), previewValues) : '';
  const customized = template.trim() !== baseTemplate.trim();

  const handleOpenModal = () => {
    if (!consentConfirmed || totalRecipients === 0 || !isConnected || isPending) return;
    setOpenModal(true);
  };

  const handleConfirmSend = () => {
    onSend(true);
    setOpenModal(false);
  };

  return (
    <div className="grid min-w-0 gap-4 border-t border-[var(--border)] pt-4" dir={localeDirection()}>
      <MessageComposer
        kind="task"
        value={template}
        onChange={onTemplateChange}
        previewValues={previewValues}
        previewLabel={previewName ? <>{translate("معاينة رسالة: ")}<b className="break-words">{previewName}</b></> : translate("المعاينة")}
        previewControls={members.length > 1 ? (
          <label className="flex min-w-0 max-w-full flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
            <span>{translate("عاين لعضو تاني:")}</span>
            <select
              value={previewMemberIndex}
              onChange={(event) => setPreviewMemberIndex(Number(event.target.value))}
              className="min-h-11 min-w-0 max-w-full rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1 text-xs font-bold text-[var(--text)] sm:w-auto"
            >
              {members.map((member, index) => (
                <option key={member.id} value={index}>{member.full_name}</option>
              ))}
            </select>
          </label>
        ) : undefined}
        resetTo={baseTemplate}
        onSaveAsBase={onSaveAsBase}
        saving={savingBase}
        notice={outdatedMessage ? <BridgeOutdatedNotice message={outdatedMessage} /> : undefined}
        modifiedLabel={translate("معدّلة للإرسال ده")}
        aiContext={{ title: task.title, details: task.description ?? '' }}
      />

      {media && (
        <p className="flex items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs font-bold text-[var(--text-2)]">
          <Paperclip size={14} className="text-primary dark:text-link" aria-hidden="true" />
          <span>{translate("سيتم إرفاق الملف:")} {media.fileName}</span>
        </p>
      )}

      <label className="flex min-w-0 items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm leading-6 text-[var(--text-2)]">
        <input
          type="checkbox"
          className="mt-1 size-5 shrink-0 accent-[var(--primary)]"
          checked={consentConfirmed}
          onChange={(event) => setConsentConfirmed(event.target.checked)}
        />
        <span>{translate("بأكد موافقة الأعضاء مسبقًا على استلام إشعارات المهام المتسندة لهم على واتساب.")}</span>
      </label>

      <Button
        icon={<Send size={17} aria-hidden="true" />}
        disabled={totalRecipients === 0 || !isConnected || !consentConfirmed || isPending}
        onClick={handleOpenModal}
        fullOnMobile
      >
        {isSimulated ? translate("مراجعة الإرسال التجريبي") : translate("مراجعة الإرسال")} ({totalRecipients})
      </Button>

      {!isConnected && (
        <p className="text-sm leading-6 text-[var(--text-muted)]">{connectionHint ?? translate("تحقق من الربط أولًا للمتابعة.")}</p>
      )}

      {error && (
        <p role="alert" className="flex min-w-0 items-start gap-2 text-sm text-[var(--danger)]">
          <AlertCircle className="mt-0.5 shrink-0" size={17} aria-hidden="true" />
          <span className="break-words">{error}</span>
        </p>
      )}

      {result && (
        <div className="mt-2 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-6">
          <p className="mb-2 flex items-center gap-2 font-bold text-[var(--text)]">
            {result.queued ? (
              <><Clock size={18} className="text-amber-600" aria-hidden="true" /><span>{translate("الحملة دخلت طابور الإرسال الآمن:")}</span></>
            ) : (
              <><CheckCircle2 size={18} className="text-emerald-600" aria-hidden="true" /><span>{result.simulated ? translate("نتائج المحاكاة:") : translate("نتائج الإرسال:")}</span></>
            )}
          </p>
          {result.queued ? (
            <p className="text-xs text-[var(--text-muted)]">
              {translate("جاري الإرسال بفاصل زمني آمن لحماية الرقم (إجمالي {p0} مستلم). تابع التقدم من تبويب «سجل الإرسال».", { p0: result.total ?? totalRecipients })}
            </p>
          ) : (
            <ul className="list-inside list-disc">
              <li>
                {result.simulated ? translate("نجحت التجربة لـ:") : translate("تم الإرسال لـ:")} <b>{result.sent}</b>
              </li>
              <li>{translate("البعت فشل لـ: ")}<b>{result.failed}</b></li>
              {result.errors && result.errors.length > 0 && (
                <li className="break-words text-[var(--danger)]">{translate("الأخطاء: ")}{result.errors.join('، ')}</li>
              )}
            </ul>
          )}
        </div>
      )}

      {previewName && (
        <WhatsAppConfirmModal
          isOpen={openModal}
          onClose={() => setOpenModal(false)}
          taskTitle={task.title}
          recipientCount={totalRecipients}
          previewMemberName={previewName}
          messagePreview={renderedPreview}
          customized={customized}
          isSimulated={isSimulated}
          isPending={isPending}
          onConfirm={handleConfirmSend}
        />
      )}
    </div>
  );
}
