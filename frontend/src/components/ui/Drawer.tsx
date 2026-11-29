import { localeDirection, useLocale } from '../../i18n';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';

export type DrawerSide = 'start' | 'end' | 'bottom';

export interface DrawerProps {
  /** هل الدرج ظاهر؟ */
  isOpen: boolean;
  /** يُستدعى بعد الإغلاق النهائي للدرج. */
  onClose: () => void;
  /** عنوان الدرج الظاهر والمستخدم كاسم للحوار. */
  title: string;
  /** محتوى الدرج القابل للتمرير. */
  children: ReactNode;
  /** اسم بديل اختياري للحوار؛ عند غيابه يُستخدم العنوان. */
  label?: string;
  /** جهة الفتح: inline-start أو inline-end، أو شيت سفلي. الافتراضي inline-end للحفاظ على السلوك الحالي. */
  side?: DrawerSide;
  /** عرض اللوحة الجانبية: md افتراضيًا، وlg للمحتوى الكثيف مثل تفاصيل المهمة. */
  size?: 'md' | 'lg';
  /** شريط إجراءات ثابت أسفل المحتوى. */
  footer?: ReactNode;
  /** هل توجد تعديلات لم تُحفظ ويجب تأكيد الإغلاق؟ */
  dirty?: boolean;
  /** رسالة تأكيد مخصصة عند محاولة إغلاق تعديلات غير محفوظة. */
  dirtyMessage?: string;
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const DEFAULT_DIRTY_MESSAGE = 'عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟';

/**
 * درج جانبي أو شيت سفلي — يحبس التركيز ويقفل تمرير الخلفية أثناء فتحه.
 */
export function Drawer({
  isOpen,
  onClose,
  title,
  children,
  label,
  side = 'end',
  size = 'md',
  footer,
  dirty = false,
  dirtyMessage,
}: DrawerProps) {
  const { t } = useLocale();
  const panelRef = useRef<HTMLElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const continueButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const dirtyTitleId = useId();
  const [showDirtyConfirmation, setShowDirtyConfirmation] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  const requestClose = () => {
    if (dirty) {
      setShowDirtyConfirmation(true);
      return;
    }
    onCloseRef.current();
  };

  useEffect(() => {
    if (!isOpen) return;
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.stopPropagation(); requestClose(); return; }
      if (event.key !== 'Tab') return;
      const controls = panelRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (!controls?.length) return;
      const first = controls.item(0);
      const last = controls.item(controls.length - 1);
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = dirtyMessage ?? DEFAULT_DIRTY_MESSAGE;
    };
    document.body.style.overflow = 'hidden';
    closeButtonRef.current?.focus({ preventScroll: true });
    window.addEventListener('keydown', handleKey);
    if (dirty) window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', handleKey);
      window.removeEventListener('beforeunload', handleBeforeUnload);
      previousFocus?.focus();
    };
  }, [isOpen, dirty, dirtyMessage]);

  useEffect(() => {
    if (!showDirtyConfirmation) return;
    const frame = window.requestAnimationFrame(() => continueButtonRef.current?.focus({ preventScroll: true }));
    return () => window.cancelAnimationFrame(frame);
  }, [showDirtyConfirmation]);

  useEffect(() => {
    if (!isOpen) setShowDirtyConfirmation(false);
  }, [isOpen]);

  if (!isOpen) return null;

  const isBottom = side === 'bottom';
  const panelPosition = isBottom
    ? 'inset-x-0 bottom-0 max-h-[85dvh] rounded-t-3xl border-t'
    : side === 'start'
      ? 'inset-y-0 start-0 border-e'
      : 'inset-y-0 end-0 border-s';
  const panelAnimation = isBottom ? 'app-drawer-bottom-in 220ms cubic-bezier(0.2, 0.8, 0.2, 1)' : 'app-drawer-in 180ms ease';

  return (
    <div className="fixed inset-0 z-[var(--z-modal)]" role="presentation" dir={localeDirection()}>
      <button type="button" tabIndex={-1} className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]" onClick={requestClose} aria-label={t('اقفل القائمة الجانبية')} />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-label={label ? t(label) : undefined}
        aria-labelledby={label ? undefined : titleId}
        className={`card-glow absolute flex w-full min-w-0 flex-col overflow-hidden bg-card/95 text-foreground shadow-lg backdrop-blur-xl dark:border-primary/25 ${panelPosition} ${isBottom ? 'border-border' : size === 'lg' ? 'max-w-lg border-border' : 'max-w-md border-border'}`}
        style={{ animation: panelAnimation }}
      >
        {isBottom && <span className="mx-auto mt-2.5 h-1.5 w-12 shrink-0 rounded-full bg-muted-foreground/45" aria-hidden="true" />}
        <div className={`flex min-h-16 shrink-0 items-center justify-between gap-4 border-b border-border px-4 pb-3 ${isBottom ? 'pt-3' : 'pt-[max(0.75rem,env(safe-area-inset-top))]'}`}>
          <h2 id={titleId} className="min-w-0 flex-1 break-words text-base font-extrabold leading-snug text-foreground" title={title}>
            {title}
          </h2>
          <button
            type="button"
            ref={closeButtonRef}
            onClick={requestClose}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-border bg-background/60 text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            aria-label={t('اقفل')}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <div className={`min-h-0 flex-1 overflow-y-auto overflow-x-hidden p-4 sm:p-6 ${isBottom ? 'pb-[max(1rem,env(safe-area-inset-bottom))]' : 'pb-[max(1rem,env(safe-area-inset-bottom))]'}`}>{children}</div>
        {footer && (
          <footer className="overlay-footer sticky bottom-0 z-10 shrink-0 border-t border-border bg-card/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_18px_-16px_var(--shadow-ink)] sm:px-6 sm:pb-4 sm:pt-4">
            {footer}
          </footer>
        )}
        {showDirtyConfirmation && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-card/95 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby={dirtyTitleId}>
            <div className="grid w-full max-w-sm gap-5 rounded-2xl border border-border bg-card p-5 text-center shadow-lg sm:p-6">
              <h3 id={dirtyTitleId} className="text-base font-extrabold leading-7 text-foreground">{t(dirtyMessage ?? DEFAULT_DIRTY_MESSAGE)}</h3>
              <div className="grid gap-2 sm:flex sm:flex-row-reverse sm:justify-center">
                <button
                  ref={continueButtonRef}
                  type="button"
                  className="min-h-[var(--touch)] rounded-xl border border-transparent bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-sm hover:bg-primary-hover"
                  onClick={() => setShowDirtyConfirmation(false)}
                >
                  {t('كمّل التعديل')}
                </button>
                <button
                  type="button"
                  className="min-h-[var(--touch)] rounded-xl border border-transparent bg-destructive px-4 py-2.5 text-sm font-bold text-destructive-foreground shadow-sm hover:bg-red-700"
                  onClick={() => { setShowDirtyConfirmation(false); onCloseRef.current(); }}
                >
                  {t('اقفل من غير حفظ')}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
