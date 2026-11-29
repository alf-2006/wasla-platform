import { translate, localeDirection, useLocale } from '../../i18n';
import { useId, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, Eye, Info, PencilLine, Plus, RotateCcw, Save, Sparkles } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { useAiDraftMessage, type AiDraftTone } from '../ai-assistant/api';
import {
  findUnknownVariables,
  renderTemplate,
  resolveTemplate,
  TEMPLATE_MAX_LENGTH,
  TEMPLATE_VARIABLES,
  type MessageKind,
} from './messageTemplate';
import { WhatsAppText } from './WhatsAppText';

type View = 'preview' | 'edit';

export interface MessageComposerProps {
  kind: MessageKind;
  /** نص القالب اللي بيتعدّل (بالمتغيرات) */
  value: string;
  onChange: (value: string) => void;
  /** قيم المستلم اللي بنعاين له؛ null = لسه مفيش مستلم */
  previewValues: Readonly<Record<string, string>> | null;
  previewLabel?: ReactNode;
  /** مكان لاختيار المستلم اللي بنعاين له */
  previewControls?: ReactNode;
  /** القالب اللي زرار «رجّع» بيرجعله — وبيتستخدم لو النص اتمسح كله */
  resetTo: string;
  resetLabel?: string;
  /** tabs = معاينة/تعديل (للنوافذ) — split = الاتنين جنب بعض (للإعدادات) */
  layout?: 'tabs' | 'split';
  initialView?: View;
  /** «احفظه كقالب أساسي» — اختياري */
  onSaveAsBase?: () => void;
  saveAsBaseLabel?: string;
  saving?: boolean;
  /** تنبيه إضافي فوق المحرر (مثلاً: خدمة واتساب قديمة) */
  notice?: ReactNode;
  title?: string;
  /** نص صغير جنب العنوان لما الرسالة تبقى معدّلة */
  modifiedLabel?: string;
  /** سياق اختياري للمساعد الذكي عند طلب الصياغة */
  aiContext?: { title?: string; details?: string };
}

const chipClass =
  'inline-flex min-h-11 max-w-full items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] transition-colors hover:border-[var(--primary)] hover:text-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:hover:text-link';

function charCount(value: string): number {
  return Array.from(value).length;
}

export function MessageComposer({
  kind,
  value,
  onChange,
  previewValues,
  previewLabel,
  previewControls,
  resetTo,
  resetLabel: resetLabelProp,
  layout = 'tabs',
  initialView = 'preview',
  onSaveAsBase,
  saveAsBaseLabel: saveAsBaseLabelProp,
  saving = false,
  notice,
  title: titleProp,
  modifiedLabel: modifiedLabelProp,
  aiContext,
}: MessageComposerProps) {
  const { locale } = useLocale();
  const resetLabel = translate(resetLabelProp ?? 'رجّع للقالب الأساسي');
  const saveAsBaseLabel = translate(saveAsBaseLabelProp ?? 'احفظه كقالب أساسي');
  const title = translate(titleProp ?? 'رسالة واتساب');
  const modifiedLabel = translate(modifiedLabelProp ?? 'معدّلة');
  const baseId = useId();
  const textareaId = `${baseId}-text`;
  const hintId = `${baseId}-hint`;
  const panelId = `${baseId}-panel`;
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [view, setView] = useState<View>(initialView);
  const [aiTone, setAiTone] = useState<AiDraftTone>('friendly');
  const aiDraft = useAiDraftMessage();

  const template = resolveTemplate(kind, value, resetTo);
  const rendered = previewValues ? renderTemplate(template, previewValues) : '';
  const unknown = findUnknownVariables(kind, value);
  const length = charCount(value);
  const modified = value.trim() !== resetTo.trim();
  const variables = TEMPLATE_VARIABLES[kind];
  const optionalHints = variables.filter((v) => v.optional).map((v) => translate(v.label)).join(locale === 'en' ? ', ' : '، ');

  const handleAiDraft = async () => {
    try {
      const drafted = await aiDraft.mutateAsync({
        kind,
        tone: aiTone,
        title: aiContext?.title,
        details: aiContext?.details,
        currentText: value.trim() || resetTo,
        variables: variables.map((v) => v.key),
        locale,
      });
      onChange(drafted);
      toast.success(translate("تمت الصياغة بالذكاء الاصطناعي — راجع النص قبل الإرسال."));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر الصياغة بالذكاء الاصطناعي حالياً."));
    }
  };

  const insertVariable = (key: string) => {
    const el = textareaRef.current;
    const token = `{${key}}`;
    const start = el?.selectionStart ?? value.length;
    const end = el?.selectionEnd ?? value.length;
    const next = `${value.slice(0, start)}${token}${value.slice(end)}`;
    if (charCount(next) > TEMPLATE_MAX_LENGTH) return;
    onChange(next);
    requestAnimationFrame(() => {
      const target = textareaRef.current;
      if (!target) return;
      const caret = start + token.length;
      target.focus();
      target.setSelectionRange(caret, caret);
    });
  };

  const editor = (
    <div className="grid min-w-0 content-start gap-2.5">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <label htmlFor={textareaId} className="text-sm font-bold text-[var(--text)]">{translate("نص الرسالة")}</label>
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            aria-label={translate("نبرة الصياغة")}
            value={aiTone}
            onChange={(e) => setAiTone(e.target.value as AiDraftTone)}
            className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 text-xs font-bold text-[var(--text)]"
          >
            <option value="friendly">{translate("نبرة ودودة")}</option>
            <option value="formal">{translate("نبرة رسمية")}</option>
            <option value="urgent">{translate("نبرة عاجلة")}</option>
            <option value="improve">{translate("تحسين الصياغة")}</option>
          </select>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            isLoading={aiDraft.isPending}
            loadingText={translate("بنصيغ...")}
            icon={<Sparkles size={14} aria-hidden="true" />}
            onClick={() => void handleAiDraft()}
          >
            {translate("صياغة بالذكاء الاصطناعي")}
          </Button>
          <span className={`font-mono text-[11px] tabular-nums ${length > TEMPLATE_MAX_LENGTH - 100 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`} aria-hidden="true">
            {length}/{TEMPLATE_MAX_LENGTH}
          </span>
        </div>
      </div>

      <div className="grid min-w-0 gap-1.5">
        <span className="text-xs font-bold text-[var(--text-muted)]" id={`${baseId}-vars`}>{translate("دوس على متغير يتحط مكان المؤشر:")}</span>
        <div role="group" aria-labelledby={`${baseId}-vars`} className="flex min-w-0 flex-wrap gap-1.5">
          {variables.map((variable) => (
            <button
              key={variable.key}
              type="button"
              className={chipClass}
              onClick={() => insertVariable(variable.key)}
              title={`{${variable.key}}${variable.optional ? translate(' — السطر بيختفي {p0}', { p0: translate(variable.optional) }) : ''}`}
              aria-label={translate("ضيف {p0}", {p0: (variable.label)})}
            >
              <Plus size={13} aria-hidden="true" className="shrink-0 opacity-70" />
              <span className="min-w-0 truncate">{translate(variable.label)}</span>
            </button>
          ))}
        </div>
        <details className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 py-2 text-xs leading-5 text-[var(--text-2)]">
          <summary className="min-h-11 cursor-pointer content-center font-bold text-[var(--text)]">{translate("شرح المتغيرات")}</summary>
          <div className="grid gap-2 border-t border-[var(--border)] pt-2">
            <p>{translate("المتغيرات مكتوبة بالعربي عمدًا؛ النظام بيستبدلها تلقائيًا داخل الرسالة قبل الإرسال.")}</p>
            <ul className="grid gap-1.5" aria-label={translate("معاني متغيرات الرسالة")}>
              {variables.map((variable) => (
                <li key={variable.key} className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                  <code dir="ltr" className="rounded bg-[var(--surface)] px-1.5 font-mono text-[11px] text-[var(--text)]">{'{' + variable.key + '}'}</code>
                  <span>{translate(variable.label)}</span>
                  {variable.optional && <span className="text-[var(--text-muted)]">({translate(variable.optional)})</span>}
                </li>
              ))}
            </ul>
          </div>
        </details>
      </div>

      <textarea
        id={textareaId}
        ref={textareaRef}
        value={value}
        rows={layout === 'split' ? 16 : 11}
        maxLength={TEMPLATE_MAX_LENGTH}
        dir={localeDirection()}
        onChange={(event) => onChange(event.target.value)}
        aria-describedby={hintId}
        placeholder={translate("اكتب نص الرسالة… مثال: أهلًا {الاسم} 👋 عندك مهمة جديدة: {عنوان_المهمة}")}
        className="min-h-48 w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-sans text-sm leading-7 text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
      />

      <p id={hintId} className="flex min-w-0 items-start gap-1.5 text-xs leading-5 text-[var(--text-muted)]">
        <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span>{translate("المتغيرات بين ")}{'{ }'}{translate(" بتتملي لكل عضو لوحده. أي سطر فيه متغير قيمته فاضية بيتشال لوحده (")}{optionalHints}{translate("). تنسيق واتساب شغال: ")}<b>{translate("*عريض*")}</b>{translate(" و ")}<i>{translate("_مائل_")}</i>.
          {!value.trim() && translate(" النص فاضي — هيتبعت القالب الأساسي.")}
        </span>
      </p>

      {unknown.length > 0 && (
        <p role="status" className="flex min-w-0 items-start gap-1.5 rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-xs font-bold leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
          <AlertTriangle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{translate("المتغيرات دي مش معروفة وهتوصل زي ما هي: ")}{unknown.map((key) => `{${key}}`).join('، ')}
          </span>
        </p>
      )}

      {(modified || onSaveAsBase) && (
        <div className="flex min-w-0 flex-wrap gap-2">
          <Button type="button" variant="secondary" icon={<RotateCcw size={15} aria-hidden="true" />} disabled={!modified || saving} onClick={() => onChange(resetTo)}>
            {resetLabel}
          </Button>
          {onSaveAsBase && (
            <Button type="button" variant="ghost" icon={<Save size={15} aria-hidden="true" />} disabled={!modified || saving || !value.trim()} isLoading={saving} loadingText={translate("بنحفظ...")} onClick={onSaveAsBase}>
              {saveAsBaseLabel}
            </Button>
          )}
        </div>
      )}
    </div>
  );

  const preview = (
    <div className="grid min-w-0 content-start gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5 text-sm font-bold text-[var(--text)]">
          <Eye size={16} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />
          <span className="min-w-0 break-words">{previewLabel ?? translate('المعاينة')}</span>
        </span>
        {previewControls}
      </div>
      <div className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-2.5 sm:p-3">
        {rendered ? (
          <div
            className="max-h-96 min-w-0 overflow-y-auto rounded-xl rounded-ss-sm border border-emerald-200 bg-emerald-50 px-3 py-2.5 font-sans text-sm leading-7 whitespace-pre-wrap break-words text-[var(--text)] shadow-xs [overflow-wrap:anywhere] dark:border-emerald-900 dark:bg-emerald-950/40"
            dir={localeDirection()}
            role="group"
            tabIndex={0}
            aria-label={translate("نص الرسالة زي ما هيوصل")}
          >
            <WhatsAppText text={rendered} />
          </div>
        ) : (
          <p className="p-3 text-center text-xs leading-5 text-[var(--text-muted)]">
            {previewValues ? translate("الرسالة فاضية بعد ملء المتغيرات — ضيف نص.") : translate("اختار مستلم عشان تشوف الرسالة.")}
          </p>
        )}
        {rendered && (
          <p className="mt-1.5 px-1 text-[11px] leading-4 text-[var(--text-muted)]">{translate("دي بالظبط الرسالة اللي هتوصل (")}{charCount(rendered)}{translate(" حرف).")}</p>
        )}
      </div>
    </div>
  );

  return (
    <div className="grid min-w-0 gap-3" dir={localeDirection()}>
      {layout === 'tabs' && (
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <span className="flex min-w-0 items-center gap-2 text-sm font-bold text-[var(--text)]">
            <span className="min-w-0 break-words">{title}</span>
            {modified && (
              <span className="shrink-0 rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-primary dark:text-link">{modifiedLabel}</span>
            )}
          </span>
          <div role="tablist" aria-label={translate("عرض الرسالة")} className="inline-flex shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-0.5">
            {([
              { id: 'preview' as const, label: 'المعاينة', Icon: Eye },
              { id: 'edit' as const, label: 'عدّل النص', Icon: PencilLine },
            ]).map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={view === id}
                aria-controls={panelId}
                onClick={() => setView(id)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-[10px] px-3 text-xs font-bold transition-colors ${view === id ? 'bg-[var(--surface)] text-primary shadow-xs dark:text-link' : 'text-[var(--text-muted)] hover:text-[var(--text)]'}`}
              >
                <Icon size={14} aria-hidden="true" />
                {translate(label)}
              </button>
            ))}
          </div>
        </div>
      )}

      {notice}

      {layout === 'split' ? (
        <div className="grid min-w-0 grid-cols-1 gap-4 lg:grid-cols-2">
          {editor}
          {preview}
        </div>
      ) : (
        <div id={panelId} role="tabpanel" className="min-w-0">
          {view === 'edit' ? editor : preview}
        </div>
      )}
    </div>
  );
}

/** تنبيه موحّد لما خدمة واتساب تكون بنسخة قديمة مش بتدعم القوالب */
export function BridgeOutdatedNotice({ message }: { message: string }) {
  useLocale();
  return (
    <p role="status" className="flex min-w-0 items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100">
      <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
      <span className="min-w-0 break-words">{message}</span>
    </p>
  );
}
