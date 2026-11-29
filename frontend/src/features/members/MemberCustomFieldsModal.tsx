import { translate, localeDirection, useLocale } from '../../i18n';
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Edit2, ListPlus, Plus, Trash2, X } from 'lucide-react';
import type { Member, MemberCustomField, MemberCustomFieldInsert, MemberCustomFieldType } from '../../types/db';
import {
  CUSTOM_FIELD_TYPE_LABELS,
  getMemberCustomFieldValue,
  useDeleteMemberCustomField,
  useSaveMemberCustomField,
} from './customFieldsApi';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';

interface Props {
  isOpen: boolean;
  fields: MemberCustomField[];
  /** أعضاء الدليل — لحساب عدد الأعضاء المتأثرين قبل حذف حقل نهائيًا */
  members?: Pick<Member, 'id' | 'custom_fields'>[];
  onClose: () => void;
}

const FIELD_TYPES: MemberCustomFieldType[] = [
  'short_text',
  'select',
  'number',
  'yes_no',
  'date',
  'long_text',
];

interface DraftState {
  id?: number;
  label: string;
  field_type: MemberCustomFieldType;
  optionsText: string;
  placeholder: string;
  show_in_card: boolean;
  is_required: boolean;
  sort_order: number;
}

const emptyDraft = (nextOrder = 0): DraftState => ({
  label: '',
  field_type: 'short_text',
  optionsText: '',
  placeholder: '',
  show_in_card: true,
  is_required: false,
  sort_order: nextOrder,
});

export function parseOptionsText(text: string): string[] {
  return [
    ...new Set(
      text
        .split(/[\n,،]+/)
        .map((item) => item.trim())
        .filter(Boolean),
    ),
  ];
}

const fieldInputClass =
  'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm font-normal text-[var(--text)] transition-colors focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30';

export function MemberCustomFieldsModal({ isOpen, fields, members = [], onClose }: Props) {
  useLocale();
  const saveField = useSaveMemberCustomField();
  const deleteField = useDeleteMemberCustomField();
  const [draft, setDraft] = useState<DraftState>(() => emptyDraft(fields.length));
  const [error, setError] = useState('');
  const [pendingDelete, setPendingDelete] = useState<MemberCustomField | null>(null);
  const initialDraftRef = useRef(JSON.stringify(emptyDraft(fields.length)));
  const formId = 'member-custom-fields-form';

  useEffect(() => {
    if (!isOpen) return;
    const nextDraft = emptyDraft(fields.length);
    setDraft(nextDraft);
    setError('');
    initialDraftRef.current = JSON.stringify(nextDraft);
  }, [isOpen, fields.length]);

  const dirty = isOpen && JSON.stringify(draft) !== initialDraftRef.current;

  const resetDraft = () => {
    setDraft(emptyDraft(fields.length));
    setError('');
  };

  const startEdit = (field: MemberCustomField) => {
    setError('');
    setDraft({
      id: field.id,
      label: field.label,
      field_type: field.field_type,
      optionsText: (field.options ?? []).join('، '),
      placeholder: field.placeholder ?? '',
      show_in_card: field.show_in_card !== false,
      is_required: Boolean(field.is_required),
      sort_order: field.sort_order ?? 0,
    });
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');

    const cleanLabel = draft.label.trim();
    if (!cleanLabel) {
      setError(translate("اكتب اسم الحقل أو المعلومة الأول (مثال: نوع الثانوية)."));
      return;
    }
    if (fields.some((field) => field.id !== draft.id && field.label.trim().toLowerCase() === cleanLabel.toLowerCase())) {
      setError(translate("فيه حقل تاني بنفس الاسم. اختار اسم مختلف عشان البيانات متتداخلش."));
      return;
    }

    const options = draft.field_type === 'select' ? parseOptionsText(draft.optionsText) : [];
    if (draft.field_type === 'select' && options.length === 0) {
      setError(translate("اكتب اختيارين على الأقل لقائمة الاختيارات (افصل بينهم بفاصلة أو سطر جديد)."));
      return;
    }

    const payload: MemberCustomFieldInsert = {
      label: cleanLabel,
      field_type: draft.field_type,
      options,
      placeholder: draft.placeholder.trim(),
      show_in_card: draft.show_in_card,
      is_required: draft.is_required,
      is_active: true,
      sort_order: draft.id ? draft.sort_order : fields.length,
    };

    try {
      await saveField.mutateAsync({ id: draft.id, field: payload });
      toast.success(draft.id ? translate("اتحدّث الحقل المخصص بنجاح.") : translate("اتضاف حقل «{p0}» لكل الأعضاء.", {p0: (cleanLabel)}));
      resetDraft();
    } catch (cause) {
      setError(handleSupabaseError(cause).message);
    }
  };

  const affectedCount = (field: MemberCustomField) => members.filter((member) => {
    const value = getMemberCustomFieldValue(member, field);
    return value !== null && value !== undefined && value !== '';
  }).length;

  const handleRemove = async () => {
    const field = pendingDelete;
    if (!field) return;
    try {
      await deleteField.mutateAsync(field.id);
      if (draft.id === field.id) resetDraft();
      toast.success(translate("اتحذف حقل «{p0}».", {p0: (field.label)}));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message);
    } finally {
      setPendingDelete(null);
    }
  };

  const toggleActive = async (field: MemberCustomField) => {
    const nextActive = field.is_active === false;
    try {
      await saveField.mutateAsync({
        id: field.id,
        field: {
          label: field.label,
          field_type: field.field_type,
          options: field.options ?? [],
          placeholder: field.placeholder ?? '',
          show_in_card: field.show_in_card !== false,
          is_required: Boolean(field.is_required),
          is_active: nextActive,
          sort_order: field.sort_order ?? 0,
        },
      });
      toast.success(nextActive ? translate("اتفعّل الحقل «{p0}» تاني.", { p0: field.label }) : translate("اتعطّل الحقل «{p0}» — بياناته محفوظة ومش هيظهر في النماذج.", { p0: field.label }));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("إدارة الحقول المخصصة لبيانات الأعضاء")}
      maxWidth="2xl"
      dirty={dirty}
      footer={(
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} fullOnMobile>{translate("إغلاق")}</Button>
          <Button
            form={formId}
            type="submit"
            isLoading={saveField.isPending}
            loadingText={translate("بنحفظ...")}
            icon={<Plus size={16} aria-hidden="true" />}
            fullOnMobile
          >
            {draft.id ? translate("حفظ تعديل الحقل") : translate("إضافة الحقل للنظام")}
          </Button>
        </div>
      )}
    >
      <div className="grid gap-5" dir={localeDirection()}>
        <p className="text-sm leading-6 text-[var(--text-muted)]">{translate("أي حقل تضيفه هنا هيظهر تلقائيًا في نافذة «تعديل بيانات العضو» و«إضافة عضو» وفي ملف العضو وشيت الإكسيل، بدون أي تعديل في الكود.")}</p>

        {/* Form to add or edit a field */}
          <form
            id={formId}
          onSubmit={(e) => {
            void handleSubmit(e);
          }}
            aria-describedby={error ? 'member-custom-fields-error' : undefined}
            className="grid gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4"
          noValidate
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-black text-[var(--text)]">
              {draft.id ? translate("تعديل حقل: {p0}", {p0: (draft.label)}) : translate("إضافة معلومة / حقل جديد للأعضاء")}
            </h3>
            {draft.id && (
              <button
                type="button"
                onClick={resetDraft}
                className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-xs font-bold text-[var(--text-2)] hover:bg-[var(--bg)]"
              >
                <X size={14} aria-hidden="true" />{translate("إلغاء التعديل")}</button>
            )}
          </div>

          {error && (
            <p
              id="member-custom-fields-error"
              className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-bold text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100"
              role="alert"
            >
              {error}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-bold text-[var(--text-2)]">{translate("اسم المعلومة / الحقل")}<input
                type="text"
                required
                placeholder={translate("مثال: نوع الثانوية / الكلية / سنة التخرج")}
                value={draft.label}
                onChange={(e) => setDraft((curr) => ({ ...curr, label: e.target.value }))}
                className={fieldInputClass}
              />
            </label>

            <label className="grid gap-1.5 text-sm font-bold text-[var(--text-2)]">{translate("نوع الحقل")}<select
                value={draft.field_type}
                onChange={(e) =>
                  setDraft((curr) => ({ ...curr, field_type: e.target.value as MemberCustomFieldType }))
                }
                className={fieldInputClass}
              >
                {FIELD_TYPES.map((type) => (
                  <option key={type} value={type}>
                    {translate(CUSTOM_FIELD_TYPE_LABELS[type])}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {draft.field_type === 'select' ? (
            <label className="grid gap-1.5 text-sm font-bold text-[var(--text-2)]">{translate("الاختيارات المتاحة (افصل بين كل اختيار بفاصلة «،» أو سطر جديد)")}<input
                type="text"
                placeholder={translate("مثال: ثانوي عام، ثانوي أزهري، فني / صناعي، STEM")}
                value={draft.optionsText}
                onChange={(e) => setDraft((curr) => ({ ...curr, optionsText: e.target.value }))}
                className={fieldInputClass}
              />
            </label>
          ) : (
            <label className="grid gap-1.5 text-sm font-bold text-[var(--text-2)]">{translate("نص توضيحي داخل الخانة (اختياري)")}<input
                type="text"
                placeholder={translate("مثال: اكتب نوع الثانوية أو الشعبة...")}
                value={draft.placeholder}
                onChange={(e) => setDraft((curr) => ({ ...curr, placeholder: e.target.value }))}
                className={fieldInputClass}
              />
            </label>
          )}

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 pt-1">
            <label className="flex min-h-11 items-center gap-2.5 text-sm font-bold text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={draft.show_in_card}
                onChange={(e) => setDraft((curr) => ({ ...curr, show_in_card: e.target.checked }))}
              />{translate("إظهار هذه المعلومة في الكارت الخارجي للعضو")}</label>
            <label className="flex min-h-11 items-center gap-2.5 text-sm font-bold text-[var(--text-2)]">
              <input
                type="checkbox"
                checked={draft.is_required}
                onChange={(e) => setDraft((curr) => ({ ...curr, is_required: e.target.checked }))}
              />{translate("حقل مطلوب (لا يمكن حفظ العضو من غيره)")}</label>
          </div>
        </form>

        {/* Existing custom fields list */}
        <div className="grid gap-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-[var(--text)]">{translate("الحقول المضافة حالياً (")}{fields.length})</h3>
          </div>

          {fields.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-6 text-center text-sm text-[var(--text-muted)]">
              <ListPlus size={24} className="mx-auto mb-2 text-[var(--text-muted)]" aria-hidden="true" />{translate("مفيش حقول إضافية مضافة لسه. ضيف أي معلومة فوق (زي «نوع الثانوية») وهتظهر فوراً لكل الأعضاء.")}</div>
          ) : (
            <ul className="grid gap-2" aria-label={translate("قائمة الحقول المخصصة")}>
              {fields.map((field) => (
                <li
                  key={field.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong className="text-sm font-black text-[var(--text)]">{field.label}</strong>
                      <span className="rounded-md bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-bold text-primary dark:text-link">
                        {translate(CUSTOM_FIELD_TYPE_LABELS[field.field_type])}
                      </span>
                      {field.is_required && (
                        <span className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-xs font-semibold text-[var(--text-muted)]">{translate("مطلوب")}</span>
                      )}
                      {field.is_active === false && (
                        <span className="rounded-md border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">{translate("معطّل")}</span>
                      )}
                      {field.show_in_card && (
                        <span className="rounded-md border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-xs font-semibold text-[var(--text-muted)]">{translate("يظهر في الكارت")}</span>
                      )}
                    </div>
                    {field.field_type === 'select' && field.options.length > 0 && (
                      <p className="mt-1 truncate text-xs text-[var(--text-muted)]">{translate("الاختيارات: ")}{field.options.join(' ، ')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => { void toggleActive(field); }}
                      disabled={saveField.isPending}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-xs font-bold text-[var(--text-2)] hover:bg-[var(--primary-soft)] hover:text-primary disabled:opacity-50 dark:hover:text-link"
                      aria-label={field.is_active === false ? translate("فعّل حقل {p0}", {p0: (field.label)}) : translate("عطّل حقل {p0}", {p0: (field.label)})}
                    >
                      {field.is_active === false ? translate("تفعيل") : translate("تعطيل")}</button>
                    <button
                      type="button"
                      onClick={() => startEdit(field)}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-xs font-bold text-[var(--text-2)] hover:bg-[var(--primary-soft)] hover:text-primary dark:hover:text-link"
                      aria-label={translate("تعديل حقل {p0}", {p0: (field.label)})}
                    >
                      <Edit2 size={14} aria-hidden="true" />{translate("تعديل")}</button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(field)}
                      disabled={deleteField.isPending}
                      className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface-2)] px-2.5 text-xs font-bold text-[var(--danger)] hover:bg-red-50 dark:hover:bg-red-950/30"
                      aria-label={translate("مسح حقل {p0} نهائيًا", {p0: (field.label)})}
                    >
                      <Trash2 size={14} aria-hidden="true" />{translate("مسح نهائي")}</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

      </div>
      <ConfirmDialog
        isOpen={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        onConfirm={() => { void handleRemove(); }}
        title={translate("مسح الحقل نهائيًا")}
        itemName={pendingDelete?.label}
        description={pendingDelete
          ? translate("هيتمسح الحقل نهائيًا مع قيمه المخزّنة عند {p0} عضو. لو عايز تسيبه من غير ما يظهر في النماذج، استخدم «تعطيل» بدل المسح.", { p0: affectedCount(pendingDelete) })
          : undefined}
        confirmLabel={translate("مسح نهائي")}
        isPending={deleteField.isPending}
        pendingLabel={translate("بنمسح...")}
      />
    </Modal>
  );
}
