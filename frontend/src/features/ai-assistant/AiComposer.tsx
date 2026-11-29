import { translate, useLocale } from '../../i18n';
import { useRef, useState } from 'react';
import type { FormEvent, KeyboardEvent } from 'react';
import { Send, ShieldCheck } from 'lucide-react';
import { Button } from '../../components/ui/Button';

const MAX_QUESTION_LENGTH = 2000;
/** العدّاد بيظهر بس لما المستخدم يقرب من الحد */
const COUNTER_THRESHOLD = 0.8;

export function AiComposer({ isPending, onSend }: { isPending: boolean; onSend: (message: string) => void }) {
  useLocale();
  const [value, setValue] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!value.trim() || isPending) return;
    onSend(value);
    setValue('');
    if (textareaRef.current) textareaRef.current.style.height = 'auto';
  };

  // Enter يرسل، وShift+Enter سطر جديد (سلوك متوقع في لوحات المحادثة)
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (value.trim() && !isPending) {
        onSend(value);
        setValue('');
        event.currentTarget.style.height = 'auto';
      }
    }
  };

  const autoGrow = (element: HTMLTextAreaElement) => {
    element.style.height = 'auto';
    element.style.height = `${Math.min(element.scrollHeight, 200)}px`;
  };

  const showCounter = value.length >= MAX_QUESTION_LENGTH * COUNTER_THRESHOLD;

  return (
    <section className="rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)] sm:p-4" aria-labelledby="ai-composer-title">
      <div className="grid gap-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 id="ai-composer-title" className="text-sm font-bold text-[var(--text)]">{translate("اكتب سؤالك أو طلبك")}</h2>
            <p id="ai-question-help" className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{translate("استخدم بيانات الأعضاء والمهام لتحديد ما تريد معرفته. Enter يرسل، وShift+Enter سطر جديد.")}</p>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-muted)]">
            <ShieldCheck size={15} aria-hidden="true" />{translate("راجع الإجراء قبل تنفيذه")}</span>
        </div>

        <form onSubmit={submit} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end" aria-busy={isPending || undefined}>
          <label htmlFor="ai-question" className="grid min-w-0 gap-1.5">
            <span className="text-sm font-semibold text-[var(--text-2)]">{translate("اكتب سؤالك للمساعد")}</span>
            <textarea
              id="ai-question"
              ref={textareaRef}
              rows={2}
              value={value}
              onChange={(event) => { setValue(event.target.value); autoGrow(event.target); }}
              onKeyDown={onKeyDown}
              disabled={isPending}
              maxLength={MAX_QUESTION_LENGTH}
              aria-describedby={showCounter ? 'ai-question-help ai-question-count' : 'ai-question-help'}
              placeholder={translate("اسأل عن الفريق أو اطلب مني أعمل مهمة...")}
              className="block max-h-52 min-h-12 w-full min-w-0 resize-none rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-base leading-7 text-[var(--text)] placeholder:text-[var(--text-muted)] transition-colors focus:border-[var(--primary)] focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] disabled:cursor-not-allowed disabled:bg-[var(--surface-2)]"
            />
            {showCounter && (
              <span id="ai-question-count" className="text-end text-xs tabular-nums text-[var(--text-muted)]" aria-live="polite">
                {translate("الأحرف: {p0} من {p1}", { p0: value.length, p1: MAX_QUESTION_LENGTH })}
              </span>
            )}
          </label>
          <Button
            type="submit"
            disabled={!value.trim() || isPending}
            icon={<Send size={18} aria-hidden="true" />}
            fullOnMobile
            className="px-4"
          >{translate("إرسال السؤال")}</Button>
        </form>
      </div>
    </section>
  );
}
