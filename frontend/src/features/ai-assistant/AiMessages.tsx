import { translate, localeDirection, useLocale } from '../../i18n';
import { useState } from 'react';
import type { RefObject } from 'react';
import { Bot, CheckCircle2, Clock3, Database, Laptop, ListTodo, MessageCircle, RotateCcw, ShieldCheck, Sparkles, Square, Trash2, UsersRound } from 'lucide-react';
import type { AiAction, AiMessage } from './api';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { getPlatformSettings } from '../platform/store';
import { formatDeadline } from '../../lib/dateUtils';

const suggestedPrompts = [
  { title: 'جاهزية الفريق', description: 'راجع الجاهزية والتوفر', prompt: 'قولّي جاهزية نزول الإسكندرية والميدان', icon: UsersRound },
  { title: 'المهام المتأخرة', description: 'اعرف ما يحتاج إلى متابعة', prompt: 'إيه المهام المتأخرة دلوقتي؟', icon: Clock3 },
  { title: 'الأعضاء والأجهزة', description: 'ابحث عن أعضاء حسب المتاح لديهم', prompt: 'مين الأعضاء المتاحين ومعاهم لابتوب؟', icon: Laptop },
  { title: 'توزيع مهمة', description: 'اطلب اقتراحًا لتكليف جديد', prompt: 'اقترحلي توزيع مهمة جديدة لتطوير الموقع', icon: ListTodo },
];

const actionTitles: Record<string, string> = {
  create_task: 'إنشاء مهمة', delete_task: 'حذف مهمة', add_note: 'إضافة ملاحظة',
  delete_note: 'حذف ملاحظة', create_member: 'إضافة عضو', update_member: 'تعديل بيانات عضو',
  delete_member: 'حذف عضو',
};

const memberPatchLabels: Record<string, string> = {
  phone: 'رقم الهاتف', device: 'الجهاز', bio: 'نبذة العضو', residence: 'محل الإقامة',
  work_conditions: 'ظروف العمل', gender: 'النوع', meeting_attendance: 'حضور الاجتماع',
  work_status: 'حالة العمل', can_go_alexandria: 'جاهزية الإسكندرية',
};

function formatActionValue(value: unknown): string {
  if (typeof value === 'string') {
    const text = value.trim();
    return text.toUpperCase() === 'ALL' ? translate('كل أعضاء الفريق') : text;
  }
  if (typeof value === 'number') return String(value);
  if (typeof value === 'boolean') return value ? translate('نعم') : translate('لا');
  if (Array.isArray(value)) return value.map(formatActionValue).filter(Boolean).join('، ');
  return '';
}

function getActionDetails(action: AiAction): { label: string; value: string }[] {
  const type = typeof action.type === 'string' ? action.type.trim().toLowerCase() : '';
  const payload = action.payload ?? {};
  const details: { label: string; value: string }[] = [];
  const add = (label: string, ...values: unknown[]) => {
    const value = values.map(formatActionValue).find(Boolean);
    if (value) details.push({ label, value });
  };

  if (type === 'create_task') {
    add('عنوان المهمة', action.title, payload.title);
    add('التفاصيل', action.description, payload.description);
    add('المكلّفون', payload.assigned_to);
    const deadline = formatActionValue(payload.deadline_date);
    if (deadline) details.push({ label: 'موعد التسليم', value: formatDeadline(deadline) });
  } else if (type === 'delete_task') {
    add('المهمة', action.title, payload.title, action.name, payload.name);
    add('رقم المهمة', action.id, payload.id);
  } else if (type === 'add_note') {
    add('نص الملاحظة', payload.text, action.description);
    add('موجّه إلى', payload.targetName);
  } else if (type === 'delete_note') {
    add('الملاحظة', action.title, payload.title, action.name, payload.name);
    add('رقم الملاحظة', action.id, payload.id);
  } else if (type === 'create_member') {
    add('اسم العضو', payload.full_name);
    add('البريد الإلكتروني', payload.email);
    add('رقم الهاتف', payload.phone);
    add('الجهاز', payload.device);
    add('نبذة العضو', payload.bio);
  } else if (type === 'update_member') {
    add('العضو', action.confirm_name, action.name, payload.confirm_name, payload.name);
    add('رقم العضو', action.member_id, payload.member_id, action.id, payload.id);
    const rawPatch = action.patch ?? payload.patch ?? payload;
    if (rawPatch && typeof rawPatch === 'object' && !Array.isArray(rawPatch)) {
      const patch = rawPatch as Record<string, unknown>;
      for (const [key, label] of Object.entries(memberPatchLabels)) {
        if (key in patch) add(label, patch[key]);
      }
    }
  } else if (type === 'delete_member') {
    add('العضو', action.confirm_name, action.name, payload.confirm_name, payload.name);
    add('رقم العضو', action.member_id, payload.member_id, action.id, payload.id);
  }

  return details;
}

function hasText(...values: unknown[]): boolean {
  return values.some((value) => typeof value === 'string' && value.trim().length > 0);
}

function hasPositiveId(...values: unknown[]): boolean {
  return values.some((value) => {
    const id = typeof value === 'number' ? value : Number(String(value ?? '').trim());
    return Number.isSafeInteger(id) && id > 0;
  });
}

function hasRequiredActionData(type: string, action: AiAction): boolean {
  const payload = action.payload ?? {};
  const memberIdPresent = hasPositiveId(action.member_id, payload.member_id, action.id, payload.id);
  const memberNamePresent = hasText(action.confirm_name, action.name, payload.confirm_name, payload.name);

  switch (type) {
    case 'create_task':
      return hasText(action.title, payload.title);
    case 'delete_task': {
      const rawId = action.id ?? payload.id;
      const idText = typeof rawId === 'number' ? String(rawId) : typeof rawId === 'string' ? rawId.trim() : '';
      if (idText) {
        const numericId = Number(idText);
        if (!Number.isNaN(numericId)) return Number.isSafeInteger(numericId) && numericId > 0;
      }
      return hasText(action.title, payload.title, action.name);
    }
    case 'add_note':
      return hasText(payload.text, action.description);
    case 'delete_note':
      return hasPositiveId(action.id, payload.id);
    case 'create_member':
      return hasText(payload.full_name) && hasText(payload.email);
    case 'update_member': {
      const patch = action.patch ?? payload.patch ?? payload;
      const allowedKeys = new Set(Object.keys(memberPatchLabels));
      const hasAllowedPatch = Boolean(
        patch && typeof patch === 'object' && !Array.isArray(patch) &&
        Object.entries(patch).some(([key, value]) => allowedKeys.has(key) && formatActionValue(value) !== '')
      );
      return memberIdPresent && memberNamePresent && hasAllowedPatch;
    }
    case 'delete_member':
      return memberIdPresent && memberNamePresent;
    default:
      return false;
  }
}

function describeConfirmation(action: AiAction | undefined, details: { label: string; value: string }[]): string {
  const type = typeof action?.type === 'string' ? action.type.trim().toLowerCase() : '';
  const base = type === 'delete_member'
    ? translate("هل أنت متأكد من مسح بيانات هذا العضو نهائياً؟ هذا الإجراء لا يمكن التراجع عنه.")
    : type === 'update_member'
      ? translate("هل أنت متأكد من تطبيق هذه التعديلات على سجل العضو في قاعدة البيانات؟")
      : type.startsWith('create')
        ? translate("هل أنت متأكد من إضافة هذا السجل في قاعدة البيانات؟")
        : translate("هل أنت متأكد من تنفيذ هذا الإجراء في قاعدة البيانات؟");
  if (details.length === 0) return base;
  const summary = details.map((detail) => `${translate(detail.label)}: ${detail.value}`).join(' · ');
  return `${base} ${translate("الملخص:")} ${summary}`;
}

export function AiMessages({
  messages,
  isPending,
  isSlow,
  executingId,
  onExecute,
  onSendPrompt,
  onStop,
  onRetry,
  onReset,
  canRunAction,
  logRef,
}: {
  messages: AiMessage[];
  isPending: boolean;
  isSlow: boolean;
  executingId: string | null;
  onExecute: (id: string, action: AiAction) => void;
  onSendPrompt: (message: string) => void;
  onStop: () => void;
  onRetry: (messageId: string) => void;
  onReset: () => void;
  /** فحص صلاحية تنفيذ نوع الإجراء قبل عرض زر التنفيذ */
  canRunAction: (actionType: string) => boolean;
  logRef: RefObject<HTMLDivElement | null>;
}) {
  useLocale();
  const dir = localeDirection();
  const [pendingAction, setPendingAction] = useState<{ messageId: string; action: AiAction } | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const executing = executingId !== null;
  // في العربية رسالة المستخدم على الشمال (زي واتساب)، وفي الإنجليزية على اليمين
  const userSide = dir === 'rtl' ? 'mr-auto items-start' : 'ml-auto items-end';
  const assistantSide = dir === 'rtl' ? 'ml-auto items-end' : 'mr-auto items-start';

  const handleActionClick = (messageId: string, action: AiAction) => {
    if (executing) return;
    setPendingAction({ messageId, action });
  };

  const handleConfirm = () => {
    if (pendingAction && !executing) {
      onExecute(pendingAction.messageId, pendingAction.action);
      setPendingAction(null);
    }
  };

  return (
    <div
      ref={logRef}
      className="flex min-h-72 min-w-0 flex-1 flex-col overflow-y-auto rounded-[20px] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)] sm:p-5"
      aria-label={translate("سجل المحادثة")}
      role="log"
      aria-live="polite"
      aria-relevant="additions text"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link" aria-hidden="true">
            <MessageCircle size={18} />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-bold text-[var(--text)]">{translate("المحادثة")}</h2>
            <p className="text-xs text-[var(--text-muted)]">{translate("إجابات المساعد وسجل الإجراءات المقترحة")}</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="hidden items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-xs font-semibold text-[var(--text-muted)] sm:inline-flex">
            <Database size={14} aria-hidden="true" />{translate("سياق الأعضاء والمهام")}</span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={() => setResetOpen(true)}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] transition-colors hover:border-[var(--primary)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
            >
              <Trash2 size={14} aria-hidden="true" />{translate("محادثة جديدة")}
            </button>
          )}
        </div>
      </div>

      {messages.length === 0 && !isPending && (
        <div className="my-auto w-full py-4 sm:py-6">
          <div className="mx-auto max-w-xl text-center">
            <span className="mx-auto grid size-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--primary-soft)] text-primary dark:text-link" aria-hidden="true">
              <Bot size={21} />
            </span>
            <h3 className="mt-3 text-base font-bold text-[var(--text)]">{translate("ما الذي تريد معرفته؟")}</h3>
            <p className="mx-auto mt-1 max-w-md text-sm leading-6 text-[var(--text-muted)]">{translate("اختر نقطة بداية أو اكتب سؤالك. ستظهر أي تفاصيل يقترحها المساعد لتراجعها قبل التنفيذ.")}</p>
          </div>
          <div className="mx-auto mt-5 grid max-w-2xl gap-2 sm:grid-cols-2">
            {suggestedPrompts.map(({ title, description, prompt, icon: Icon }) => (
              <button
                key={title}
                type="button"
                onClick={() => onSendPrompt(prompt)}
                disabled={isPending}
                className="flex min-h-16 min-w-0 items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2.5 text-start transition-colors hover:border-[var(--primary)] hover:bg-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-50"
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-primary dark:text-link" aria-hidden="true">
                  <Icon size={17} />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-bold text-[var(--text)]">{translate(title)}</span>
                  <span className="mt-0.5 block text-xs leading-5 text-[var(--text-muted)]">{translate(description)}</span>
                </span>
              </button>
            ))}
          </div>
          <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-[var(--text-muted)]">
            <ShieldCheck size={15} aria-hidden="true" />{translate("راجع الإجراء المقترح قبل تنفيذه")}</p>
        </div>
      )}

      {messages.map((message) => {
        const isUser = message.sender === 'user';
        const action = message.action;
        const actionType = typeof action?.type === 'string' ? action.type.trim().toLowerCase() : '';
        const actionTitle = Object.prototype.hasOwnProperty.call(actionTitles, actionType) ? actionTitles[actionType] : undefined;
        const actionDetails = action ? getActionDetails(action) : [];
        const canExecuteAction = Boolean(action && actionTitle && hasRequiredActionData(actionType, action));
        const actionAllowed = canExecuteAction && canRunAction(actionType);
        return (
          <article
            key={message.id}
            dir="ltr"
            className={`mb-4 flex w-fit min-w-0 max-w-[90%] flex-col gap-1.5 sm:max-w-[82%] ${isUser ? userSide : assistantSide}`}
          >
            <div dir={dir} className="flex min-w-0 items-center gap-1.5 px-1 text-xs font-semibold text-[var(--text-muted)]">
              {!isUser && <Bot size={14} aria-hidden="true" className="shrink-0" />}
              <span className="min-w-0 break-words">{isUser ? translate("أنت") : getPlatformSettings().assistant_name}</span>
              <time dir="ltr" className="shrink-0 whitespace-nowrap">{message.timestamp}</time>
            </div>
            <div
              dir={dir}
              role={message.kind === 'error' ? 'alert' : message.kind === 'notice' ? 'status' : undefined}
              className={`min-w-0 max-w-full rounded-2xl p-3 text-sm leading-7 sm:p-4 ${
                message.kind === 'error'
                  ? 'border border-red-300 bg-red-50 text-red-950 dark:border-red-900/70 dark:bg-red-950/30 dark:text-red-100'
                  : message.kind === 'notice'
                    ? 'border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)]'
                    : isUser
                      ? 'bg-[var(--primary)] text-white'
                      : 'border border-[var(--border)] bg-[var(--surface-2)] text-[var(--text)]'
              }`}
            >
              <p dir="auto" className="whitespace-pre-line text-start [overflow-wrap:anywhere]">{message.text}</p>
              {message.kind === 'error' && message.retryText && (
                <button
                  type="button"
                  onClick={() => onRetry(message.id)}
                  disabled={isPending}
                  className="mt-2 inline-flex min-h-11 items-center gap-1.5 rounded-lg border border-current/40 px-3 text-xs font-bold transition-colors hover:bg-white/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 dark:hover:bg-black/20"
                >
                  <RotateCcw size={14} aria-hidden="true" />{translate("جرّب تاني")}
                </button>
              )}
              {action && (
                <div className="mt-3 grid min-w-0 gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)] sm:p-4">
                  <div className="flex items-start gap-2">
                    <Sparkles size={17} aria-hidden="true" className="mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <p className="break-words text-sm font-bold text-primary dark:text-link">{actionTitle ? translate(actionTitle) : translate('إجراء مقترح')}</p>
                      <p className="mt-0.5 break-words text-xs leading-5 text-[var(--text-muted)]">{translate("راجع التفاصيل قبل اختيار التنفيذ.")}</p>
                    </div>
                  </div>
                  {actionDetails.length > 0 ? (
                    <dl className="grid min-w-0 gap-2 rounded-lg bg-[var(--surface-2)] p-3 sm:grid-cols-2">
                      {actionDetails.map((detail, index) => (
                        <div key={`${detail.label}-${index}`} className="min-w-0">
                          <dt className="text-xs font-semibold text-[var(--text-muted)]">{translate(detail.label)}</dt>
                          <dd className="mt-0.5 break-words text-sm leading-6 text-[var(--text)] [overflow-wrap:anywhere]" dir="auto">{detail.value}</dd>
                        </div>
                      ))}
                    </dl>
                  ) : (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900 dark:bg-amber-950/30 dark:text-amber-100" role="status">{translate("لا توجد تفاصيل كافية لعرض هذا الإجراء بوضوح، لذلك لن يظهر زر التنفيذ.")}</p>
                  )}
                  {message.actionExecuted ? (
                    <p className="flex items-center gap-2 text-sm font-bold text-emerald-800 dark:text-emerald-300" role="status">
                      <CheckCircle2 size={17} aria-hidden="true" />{translate("اتنفّذ الإجراء")}</p>
                  ) : actionAllowed ? (
                    <button
                      type="button"
                      onClick={() => handleActionClick(message.id, action)}
                      disabled={executing}
                      aria-busy={executingId === message.id || undefined}
                      className="min-h-11 w-full rounded-lg bg-[var(--primary)] px-4 text-sm font-bold text-white transition-colors hover:bg-[var(--primary-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto sm:justify-self-start"
                    >{executingId === message.id ? translate("بننفّذ الإجراء...") : translate("تنفيذ الإجراء")}</button>
                  ) : canExecuteAction ? (
                    <p className="text-xs font-semibold leading-5 text-[var(--text-muted)]">
                      {translate("معندكش صلاحية تنفيذ النوع ده من الإجراءات — اطلب من المالك يمنحك القسم المناسب.")}
                    </p>
                  ) : !message.actionExecuted ? (
                    <p className="text-xs font-semibold leading-5 text-[var(--text-muted)]">
                      {actionTitle
                        ? translate("بيانات التنفيذ المطلوبة غير مكتملة؛ راجع الطلب يدويًا من صفحة الإدارة المناسبة.")
                        : translate("هذا النوع من الإجراءات غير مدعوم للتنفيذ التلقائي؛ راجعه يدويًا من صفحة الإدارة المناسبة.")}
                    </p>
                  ) : null}
                </div>
              )}
            </div>
          </article>
        );
      })}

      {isPending && (
        <div className={`mt-2 flex min-h-11 w-fit max-w-full flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-1.5 text-sm text-[var(--text-muted)] ${assistantSide}`} role="status">
          <Bot size={17} aria-hidden="true" className="shrink-0 animate-pulse" />
          <span className="min-w-0 break-words">{getPlatformSettings().assistant_name}{translate(" بيحلّل بيانات الفريق...")}</span>
          <button
            type="button"
            onClick={onStop}
            className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] transition-colors hover:border-[var(--danger)] hover:text-[var(--danger)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          >
            <Square size={12} aria-hidden="true" />{translate("إيقاف")}
          </button>
          {isSlow && <span className="w-full text-xs leading-5">{translate("الطلب بياخد وقت أطول من المعتاد — تقدر تستنى أو توقف وتجرّب تاني.")}</span>}
        </div>
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingAction)}
        onClose={() => setPendingAction(null)}
        onConfirm={handleConfirm}
        title={
          pendingAction?.action.type === 'delete_member'
            ? translate("تأكيد مسح العضو")
            : pendingAction?.action.type === 'update_member'
              ? translate("تأكيد تعديل بيانات العضو")
              : pendingAction?.action.type === 'delete_task'
                ? translate("تأكيد مسح المهمة")
                : pendingAction?.action.type === 'delete_note'
                  ? translate("تأكيد مسح الملاحظة")
                  : translate("تأكيد تنفيذ الإجراء")
        }
        itemName={
          pendingAction?.action.confirm_name ||
          pendingAction?.action.name ||
          pendingAction?.action.title ||
          (pendingAction?.action.member_id ? translate("عضو رقم #{p0}", { p0: pendingAction.action.member_id }) : undefined)
        }
        description={describeConfirmation(pendingAction?.action, pendingAction ? getActionDetails(pendingAction.action) : [])}
        confirmLabel={
          pendingAction?.action.type?.startsWith('delete') ? translate("مسح نهائي") : translate("تأكيد التنفيذ")
        }
        destructive={pendingAction?.action.type?.startsWith('delete') ?? true}
        isPending={executing}
      />

      <ConfirmDialog
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => { onReset(); setResetOpen(false); }}
        title={translate("تبدأ محادثة جديدة؟")}
        description={translate("هيتشال سجل المحادثة الحالي من الجلسة دي. الإجراءات اللي اتنفّذت بالفعل في قاعدة البيانات مش هتتأثر.")}
        confirmLabel={translate("محادثة جديدة")}
        destructive={false}
      />
    </div>
  );
}
