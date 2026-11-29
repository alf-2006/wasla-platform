import { useLocale } from '../../i18n';
import { Modal } from './Modal';
import { Button } from './Button';

export interface ConfirmDialogProps {
  /** هل الحوار ظاهر؟ */
  isOpen: boolean;
  /** يُستدعى عند الإلغاء أو الإغلاق. */
  onClose: () => void;
  /** يُستدعى بعد تأكيد الإجراء. */
  onConfirm: () => void;
  /** عنوان حوار التأكيد. */
  title: string;
  /** اسم العنصر الذي يظهر كعنوان فرعي اختياري. */
  itemName?: string;
  /** شرح اختياري للإجراء. */
  description?: string;
  /** نص زر التأكيد، مع الحفاظ على الافتراضي القديم. */
  confirmLabel?: string;
  /** نص زر الإلغاء. */
  cancelLabel?: string;
  /** هل زر التأكيد تدميري؟ الافتراضي نعم للحفاظ على سلوك الحوارات الحالية. */
  destructive?: boolean;
  /** هل الإجراء قيد التنفيذ؟ */
  isPending?: boolean;
  /** النص الظاهر أثناء التنفيذ. */
  pendingLabel?: string;
}

/** حوار تأكيد موحد يعرض أزراره في شريط Modal ثابت أسفل المحتوى. */
export function ConfirmDialog({
  isOpen,
  onClose,
  onConfirm,
  title,
  itemName,
  description,
  confirmLabel = 'تأكيد',
  cancelLabel = 'إلغاء',
  destructive = true,
  isPending = false,
  pendingLabel = 'بننفذ...',
}: ConfirmDialogProps) {
  const { t } = useLocale();
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={title}
      subtitle={itemName ? `${itemName}` : undefined}
      maxWidth="sm"
      footer={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose} fullOnMobile>{t(cancelLabel)}</Button>
          <Button variant={destructive ? 'danger' : 'primary'} onClick={onConfirm} isLoading={isPending} loadingText={t(pendingLabel)} fullOnMobile>
            {t(confirmLabel)}
          </Button>
        </div>
      }
    >
      {description && <p className="text-sm leading-7 text-[var(--text-2)]">{description}</p>}
    </Modal>
  );
}
