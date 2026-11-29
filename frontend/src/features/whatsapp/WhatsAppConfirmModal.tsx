import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { Send, ShieldAlert } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { WhatsAppText } from '../messages/WhatsAppText';

interface WhatsAppConfirmModalProps {
  isOpen: boolean;
  onClose: () => void;
  taskTitle: string;
  recipientCount: number;
  previewMemberName: string;
  messagePreview: string;
  /** الرسالة متعدّلة للإرسال ده (مختلفة عن القالب الأساسي) */
  customized?: boolean;
  isSimulated: boolean;
  isPending: boolean;
  onConfirm: () => void;
}

export function WhatsAppConfirmModal({
  isOpen,
  onClose,
  taskTitle,
  recipientCount,
  previewMemberName,
  messagePreview,
  customized = false,
  isSimulated,
  isPending,
  onConfirm,
}: WhatsAppConfirmModalProps) {
  useLocale();
  const recipientSummary = translatePlural(recipientCount, {
    ar: {
      zero: 'مفيش مستلمين',
      one: 'مستلم واحد',
      two: 'مستلمان',
      few: '{count} مستلمين',
      many: '{count} مستلمًا',
      other: '{count} مستلم',
    },
    en: { zero: 'No recipients', one: '1 recipient', other: '{count} recipients' },
  });
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isSimulated ? translate("تأكيد الإرسال التجريبي") : translate("تأكيد إرسال الرسائل")}
      subtitle={`${recipientSummary} — ${taskTitle}`}
      maxWidth="lg"
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={onClose} disabled={isPending} fullOnMobile>{translate("إلغاء")}</Button>
          <Button variant="primary" icon={<Send size={16} aria-hidden="true" />} disabled={isPending} onClick={onConfirm} fullOnMobile>
            {isPending ? translate("جارٍ التنفيذ...") : isSimulated ? translate("تأكيد التجربة") : translate("تأكيد الإرسال")}
          </Button>
        </div>
      }
    >
      <div className="grid min-w-0 gap-4" dir={localeDirection()}>
        <div className="grid gap-1 rounded-xl border border-[var(--primary)]/25 bg-[var(--primary-soft)] p-4 text-sm leading-6">
          <strong className="text-[var(--text)]">{recipientSummary}</strong>
          <span className="break-words text-[var(--text-2)]">{translate("سيتم إرسال الرسائل للمستلمين المحددين. راجع الأسماء والمحتوى قبل التأكيد.")}</span>
        </div>
        <div className="min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4 text-sm leading-6">
          <div className="mb-2 flex min-w-0 flex-wrap items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-2 font-bold text-[var(--text)]">{translate("معاينة الرسالة")}{customized && <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] text-primary dark:text-link">{translate("معدّلة")}</span>}
            </span>
            <span className="break-words text-xs text-[var(--text-muted)]">{translate("المستلم: ")}{previewMemberName}</span>
          </div>
          <div role="group" tabIndex={0} aria-label={translate("معاينة الرسالة")} className="max-h-72 overflow-auto rounded-xl rounded-ss-sm border border-emerald-200 bg-emerald-50 p-3 font-sans whitespace-pre-wrap break-words text-sm leading-7 text-[var(--text)] [overflow-wrap:anywhere] dark:border-emerald-900 dark:bg-emerald-950/40">
            <WhatsAppText text={messagePreview} />
          </div>
          <p className="mt-1.5 text-[11px] leading-4 text-[var(--text-muted)]">{translate("كل عضو هيوصله نفس النص باسمه وبياناته.")}</p>
        </div>

        <p className="flex min-w-0 items-start gap-2 rounded-xl bg-[var(--surface-2)] p-3 text-xs leading-5 text-[var(--text-2)]">
          <ShieldAlert className="mt-0.5 shrink-0 text-primary dark:text-link" size={17} aria-hidden="true" />
          <span>{isSimulated ? translate("دي تجربة فقط؛ لن تُرسل الرسائل فعليًا على واتساب.") : translate("سيتم إرسال الرسائل للمستلمين المحددين. راجع الأسماء والمحتوى قبل التأكيد.")}</span>
        </p>

      </div>
    </Modal>
  );
}
