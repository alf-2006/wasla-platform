import { translate, localeDirection, useLocale } from '../../i18n';
import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

interface ModalProps {
  /** هل النافذة ظاهرة؟ */
  isOpen: boolean;
  /** يُستدعى بعد الإغلاق النهائي للنافذة. */
  onClose: () => void;
  /** عنوان النافذة الظاهر والمستخدم كاسم للحوار. */
  title: string;
  /** وصف اختياري مرتبط بالحوار عبر aria-describedby. */
  subtitle?: string;
  /** أيقونة اختيارية بجوار العنوان. */
  icon?: React.ReactNode;
  /** محتوى النافذة القابل للتمرير. */
  children: React.ReactNode;
  /**
   * شريط إجراءات ثابت أسفل النافذة (خارج منطقة التمرير) — يبقى ظاهراً دائماً.
   * للنماذج: استخدم <Button type="submit" form={formId}>.
   */
  footer?: React.ReactNode;
  /** الحد الأقصى لعرض النافذة على الشاشات الكبيرة. */
  maxWidth?: 'sm' | 'md' | 'lg' | 'xl' | '2xl' | '3xl';
  /** هل توجد تعديلات لم تُحفظ ويجب تأكيد الإغلاق؟ */
  dirty?: boolean;
  /** رسالة تأكيد مخصصة عند محاولة إغلاق تعديلات غير محفوظة. */
  dirtyMessage?: string;
}

const maxWidths = {
  sm: 'md:max-w-sm',
  md: 'md:max-w-md',
  lg: 'md:max-w-lg',
  xl: 'md:max-w-xl',
  '2xl': 'md:max-w-2xl',
  '3xl': 'md:max-w-3xl',
};

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [contenteditable="true"], [tabindex]:not([tabindex="-1"])';
const DEFAULT_DIRTY_MESSAGE = 'عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟';

/**
 * مكدّس المودالات المفتوحة: فقط الأعلى يستجيب لمفتاح Escape،
 * حتى لا يُغلق مودال الملف الشخصي وكشف البونص فوقه بضغطة واحدة.
 */
const modalStack: symbol[] = [];

function trapTab(event: KeyboardEvent, root: HTMLElement | null) {
  const controls = root?.querySelectorAll<HTMLElement>(FOCUSABLE);
  if (!controls?.length) return;
  const first = controls.item(0);
  const last = controls.item(controls.length - 1);
  if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
  else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
}

export const Modal: React.FC<ModalProps> = ({
  isOpen,
  onClose,
  title,
  subtitle,
  icon,
  children,
  footer,
  maxWidth = 'md',
  dirty = false,
  dirtyMessage,
}) => {
  useLocale();
  const dialogRef = useRef<HTMLElement>(null);
  const confirmRef = useRef<HTMLDivElement>(null);
  const continueButtonRef = useRef<HTMLButtonElement>(null);
  const titleId = useId();
  const subtitleId = useId();
  const dirtyTitleId = useId();
  const [showDirtyConfirmation, setShowDirtyConfirmation] = useState(false);
  const instanceRef = useRef<symbol | null>(null);
  if (!instanceRef.current) instanceRef.current = Symbol('modal');
  const confirmOpenRef = useRef(false);
  // نحتفظ بأحدث onClose دون إعادة تشغيل التأثير (يمنع سرقة التركيز عند كل render)
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    confirmOpenRef.current = showDirtyConfirmation;
  }, [showDirtyConfirmation]);

  const requestClose = () => {
    if (dirty) {
      setShowDirtyConfirmation(true);
      return;
    }
    onCloseRef.current();
  };

  useEffect(() => {
    if (!isOpen) return;
    const instance = instanceRef.current ?? Symbol('modal');
    modalStack.push(instance);
    const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const previousOverflow = document.body.style.overflow;
    const handleKey = (event: KeyboardEvent) => {
      // فقط المودال الأعلى يتعامل مع المفاتيح (المودالات المتداخلة)
      if (modalStack[modalStack.length - 1] !== instance) return;
      if (event.key === 'Escape') {
        event.stopPropagation();
        // حوار تأكيد التعديلات يُغلق أولاً ويعيد التركيز لزر «كمّل التعديل»
        if (confirmOpenRef.current) { setShowDirtyConfirmation(false); continueButtonRef.current?.focus({ preventScroll: true }); return; }
        requestClose();
        return;
      }
      if (event.key !== 'Tab') return;
      trapTab(event, confirmOpenRef.current ? confirmRef.current : dialogRef.current);
    };
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = dirtyMessage ?? DEFAULT_DIRTY_MESSAGE;
    };
    document.body.style.overflow = 'hidden';
    // التركيز الأولي (مؤشر دقيق/ماوس): [data-autofocus] ← أول حقل إدخال ← زر الإغلاق.
    // على اللمس نركّز النافذة نفسها — فتح الكيبورد تلقائياً يغطي نصف الشاشة.
    const frame = window.requestAnimationFrame(() => {
      const root = dialogRef.current;
      if (!root) return;
      const finePointer = window.matchMedia?.('(pointer: fine)').matches ?? true;
      if (!finePointer) { root.focus({ preventScroll: true }); return; }
      const target = root.querySelector<HTMLElement>('[data-autofocus]')
        ?? root.querySelector<HTMLElement>('input:not([type="hidden"]):not([disabled]):not(.sr-only), textarea:not([disabled]), select:not([disabled])')
        ?? root.querySelector<HTMLElement>('button');
      target?.focus({ preventScroll: true });
    });
    window.addEventListener('keydown', handleKey);
    if (dirty) window.addEventListener('beforeunload', handleBeforeUnload);
    return () => {
      window.cancelAnimationFrame(frame);
      const index = modalStack.indexOf(instance);
      if (index !== -1) modalStack.splice(index, 1);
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

  return createPortal(
    <div className="fixed inset-0 z-[var(--z-modal)] flex items-end justify-center md:items-center md:p-4" role="presentation" dir={localeDirection()}>
      <button
        type="button"
        tabIndex={-1}
        className="absolute inset-0 cursor-default bg-slate-950/55 backdrop-blur-[2px]"
        style={{ animation: 'app-scrim-in 160ms ease-out' }}
        onClick={requestClose}
        aria-label={translate('اقفل النافذة')}
      />
      <section
        ref={dialogRef}
        tabIndex={-1}
        className={`card-glow relative z-10 flex max-h-[92dvh] w-full flex-col overflow-hidden rounded-t-2xl border border-border bg-card/95 text-foreground shadow-lg backdrop-blur-xl outline-none dark:border-primary/25 md:max-h-[calc(100dvh-3rem)] md:rounded-2xl ${maxWidths[maxWidth]}`}
        style={{ animation: 'app-modal-in 200ms cubic-bezier(0.2, 0.8, 0.2, 1)' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={subtitle ? subtitleId : undefined}
      >
        <div className="flex shrink-0 flex-wrap items-start justify-between gap-x-3 gap-y-1 border-b border-border px-4 py-3.5 sm:px-6 sm:py-4">
          <div className="flex min-w-0 flex-1 items-start gap-3">
            {icon && <span className="mt-0.5 hidden size-10 shrink-0 place-items-center rounded-xl border border-primary/25 bg-accent text-primary dark:text-link sm:grid" aria-hidden="true">{icon}</span>}
            <div className="min-w-0">
              <h2 id={titleId} className="break-words text-base font-extrabold leading-7 text-foreground sm:text-lg">{title}</h2>
            </div>
          </div>
          <button
            type="button"
            onClick={requestClose}
            className="grid size-11 shrink-0 cursor-pointer place-items-center rounded-xl border border-border bg-background/60 text-muted-foreground transition-colors hover:border-primary/40 hover:bg-accent hover:text-foreground"
            aria-label={translate('اقفل')}
          >
            <X size={20} aria-hidden="true" />
          </button>
          {subtitle && <p id={subtitleId} className="min-w-0 basis-full break-words text-sm leading-6 text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6" inert={showDirtyConfirmation || undefined}>{children}</div>
        {footer && (
          <div inert={showDirtyConfirmation || undefined} className="overlay-footer sticky bottom-0 z-10 shrink-0 border-t border-border bg-card/95 px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-8px_18px_-16px_var(--shadow-ink)] sm:px-6 sm:pb-4 sm:pt-4">
            {footer}
          </div>
        )}
        {showDirtyConfirmation && (
          <div className="absolute inset-0 z-20 grid place-items-center bg-slate-950/40 p-4 backdrop-blur-sm" role="alertdialog" aria-modal="true" aria-labelledby={dirtyTitleId}>
            <div ref={confirmRef} className="grid w-full max-w-sm gap-5 rounded-2xl border border-border bg-card p-5 text-center shadow-lg sm:p-6">
              <h3 id={dirtyTitleId} className="text-base font-extrabold leading-7 text-foreground">{translate(dirtyMessage ?? DEFAULT_DIRTY_MESSAGE)}</h3>
              <div className="grid gap-2 sm:flex sm:flex-row sm:justify-center">
                <button
                  ref={continueButtonRef}
                  type="button"
                  className="min-h-[var(--touch)] rounded-xl border border-transparent bg-primary px-4 py-2.5 text-sm font-bold text-primary-foreground shadow-sm hover:bg-primary-hover"
                  onClick={() => setShowDirtyConfirmation(false)}
                >
                  {translate('كمّل التعديل')}
                </button>
                <button
                  type="button"
                  className="min-h-[var(--touch)] rounded-xl border border-transparent bg-destructive px-4 py-2.5 text-sm font-bold text-destructive-foreground shadow-sm hover:bg-red-700"
                  onClick={() => { setShowDirtyConfirmation(false); onCloseRef.current(); }}
                >
                  {translate('اقفل من غير حفظ')}
                </button>
              </div>
            </div>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
};
