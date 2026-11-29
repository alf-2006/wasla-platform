import { translate, useLocale } from '../../i18n';
import { AlertCircle, Check, MessageSquareWarning } from 'lucide-react';
import type { FormEvent } from 'react';
import type { Task } from '../../types/db';
import { Modal } from '../../components/ui/Modal';
import { isValidUrl } from '../../lib/validators';
import { Button } from '../../components/ui/Button';

interface SubmissionModalProps {
  task: Task | null;
  memberId?: number;
  url: string;
  note: string;
  isSubmitting: boolean;
  onUrlChange: (value: string) => void;
  onNoteChange: (value: string) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}

export function SubmissionModal({ task, memberId, url, note, isSubmitting, onUrlChange, onNoteChange, onClose, onSubmit }: SubmissionModalProps) {
  useLocale();
  const trimmedUrl = url.trim();
  const urlError = trimmedUrl && !isValidUrl(trimmedUrl) ? 'الرابط مش صالح — لازم يبدأ بـ http:// أو https://' : '';
  const entry = task && memberId ? task.tracking?.[String(memberId)] : undefined;
  const isResubmit = entry?.status === 'revision_requested';
  const feedback = entry?.admin_feedback?.trim() || (isResubmit ? entry?.note : '');
  const isDirty = Boolean(trimmedUrl || note.trim());
  const canSubmit = Boolean(trimmedUrl) && !urlError && !isSubmitting;

  return (
    <Modal
      isOpen={!!task}
      onClose={onClose}
      title={isResubmit ? translate('إعادة تسليم المهمة بعد التعديل') : translate('تسليم المهمة للإدارة')}
      subtitle={task?.title}
      dirty={isDirty}
      dirtyMessage={translate('عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟')}
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} fullOnMobile>{translate('إلغاء')}</Button>
          <Button type="submit" form="member-submission-form" icon={<Check size={17} aria-hidden="true" />} isLoading={isSubmitting} loadingText={translate('بنبعت...')} disabled={!canSubmit} fullOnMobile className="disabled:bg-muted disabled:text-muted-foreground disabled:opacity-100 disabled:shadow-none">
            {isResubmit ? translate('تأكيد إعادة التسليم') : translate('تأكيد التسليم')}
          </Button>
        </div>
      )}
    >
      <form id="member-submission-form" onSubmit={onSubmit} className="grid gap-4" noValidate>
        {isResubmit && feedback && (
          <div className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100">
            <p className="mb-1 flex items-center gap-1.5 font-bold">
              <MessageSquareWarning size={16} aria-hidden="true" />
              {translate('توجيهات التعديل المطلوبة:')}
            </p>
            <p className="whitespace-pre-line">{feedback}</p>
          </div>
        )}
        <label htmlFor="member-submission-url" className="grid gap-2 text-sm font-bold text-foreground">
          {translate('رابط التسليم')}
          <input
            id="member-submission-url"
            type="url"
            dir="ltr"
            required
            placeholder={translate('https://drive.google.com/... أو https://github.com/...')}
            value={url}
            onChange={(event) => onUrlChange(event.target.value)}
            aria-invalid={Boolean(urlError) || undefined}
            aria-describedby={urlError ? 'member-submission-url-error' : 'member-submission-url-hint'}
            className="min-h-11 w-full rounded-xl border border-input bg-background/80 px-3 font-mono text-sm text-start focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        {urlError ? (
          <p id="member-submission-url-error" role="alert" className="flex items-start gap-1.5 text-xs font-bold text-red-700 dark:text-red-300">
            <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            {translate(urlError)}
          </p>
        ) : (
          <p id="member-submission-url-hint" className="-mt-2 text-xs font-medium text-muted-foreground">{translate('حط رابط مشاركة يبدأ بـ https://')}</p>
        )}
        <label htmlFor="member-submission-note" className="grid gap-2 text-sm font-bold text-foreground">
          {isResubmit ? translate('ماذا عدّلت في النسخة الجديدة؟') : translate('ملاحظات التسليم')}
          <textarea
            id="member-submission-note"
            rows={4}
            placeholder={isResubmit ? translate('اشرح التعديلات اللي نفذتها عشان تسهل المراجعة.') : translate('اكتب اللي أنجزته والتفاصيل اللي حابب تشاركها.')}
            value={note}
            onChange={(event) => onNoteChange(event.target.value)}
            className="min-h-28 w-full rounded-xl border border-input bg-background/80 p-3 leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </label>
        <p className="flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm leading-6 text-amber-950 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
          <AlertCircle size={18} className="mt-1 shrink-0" aria-hidden="true" />
          {translate('بعد الإرسال، المهمة هتبقى تحت المراجعة لحد ما الإدارة تعتمدها.')}
        </p>
        {!canSubmit && !isSubmitting && (
          <p id="member-submission-disabled-hint" className="flex items-start gap-1.5 text-xs font-bold text-muted-foreground">
            <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
            {translate('أدخل رابط تسليم صالح عشان زرار «تأكيد التسليم» يتفعّل.')}
          </p>
        )}
      </form>
    </Modal>
  );
}
