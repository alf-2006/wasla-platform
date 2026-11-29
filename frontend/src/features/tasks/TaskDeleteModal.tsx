import { translate, useLocale } from '../../i18n';
import type { Task } from '../../types/db';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';

export function TaskDeleteModal({ task, isDeleting, onClose, onConfirm }: { task: Task | null; isDeleting: boolean; onClose: () => void; onConfirm: () => void }) {
  useLocale();
  return (
    <Modal
      isOpen={Boolean(task)}
      onClose={onClose}
      title={translate('تأكيد مسح المهمة')}
      subtitle={task ? translate('المهمة «{p0}» هتتمسح نهائي من عند كل الأعضاء.', { p0: task.title }) : undefined}
      maxWidth="sm"
      footer={task && <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end"><Button variant="secondary" onClick={onClose} fullOnMobile>{translate('إلغاء')}</Button><Button variant="danger" isLoading={isDeleting} loadingText={translate('بنمسح...')} onClick={onConfirm} fullOnMobile>{translate('تأكيد المسح')}</Button></div>}
    >
      {task && <p className="text-sm leading-6">{translate('متأكد إنك عايز تمسح المهمة ')}<strong>{task.title}</strong>{translate(' نهائي؟')}</p>}
    </Modal>
  );
}
