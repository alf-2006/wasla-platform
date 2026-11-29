import { translate, useLocale } from '../../i18n';
import { useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertCircle } from 'lucide-react';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { Button } from '../../components/ui/Button';
import type { Member, NoteInsert } from '../../types/db';
import { useCreateNote } from './api';
import { getCairoDateISO } from './cairoDate';
import { getPlatformSettings } from '../platform/store';
import { toast } from '../../store/toast';

const NOTE_EDITOR_FORM_ID = 'note-editor-form';
const NOTE_TEXT_MAX = 2000;
const POSITIVE_POINTS = [1, 2, 3, 4, 5];
const NEGATIVE_POINTS = [-1, -2, -3, -4, -5];

interface FieldErrors {
  text?: string;
  member?: string;
}

export function NoteEditor({
  isOpen,
  members,
  membersLoading = false,
  membersError = false,
  onRetryMembers,
  onClose,
}: {
  isOpen: boolean;
  members: Member[];
  membersLoading?: boolean;
  membersError?: boolean;
  onRetryMembers?: () => void;
  onClose: () => void;
}) {
  useLocale();
  const defaultAuthor = getPlatformSettings().admin_signature;
  const [text, setText] = useState('');
  const [author, setAuthor] = useState(defaultAuthor);
  const [targetType, setTargetType] = useState<'all' | 'member'>('all');
  const [targetMemberId, setTargetMemberId] = useState<number | null>(null);
  const [points, setPoints] = useState<number>(0);
  const [formError, setFormError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [pendingClose, setPendingClose] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const memberRef = useRef<HTMLSelectElement>(null);
  const createNote = useCreateNote();
  const isDirty = Boolean(
    text.trim()
      || author !== defaultAuthor
      || targetType !== 'all'
      || targetMemberId !== null
      || points !== 0,
  );

  const reset = () => {
    setText('');
    setAuthor(defaultAuthor);
    setTargetType('all');
    setTargetMemberId(null);
    setPoints(0);
    setFormError('');
    setFieldErrors({});
    setPendingClose(false);
  };

  const closeEditor = () => {
    reset();
    onClose();
  };

  const pickPoints = (value: number) => {
    setPoints(value);
    // البونص يُحتسب لعضو محدد فقط — اختياره ينقل الاستهداف تلقائياً لعضو
    if (value !== 0) setTargetType('member');
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    // التحقق في React فقط (noValidate) حتى تظهر الرسائل العربية بدل فقاعة المتصفح.
    if (!text.trim()) {
      setFieldErrors({ text: translate("اكتب محتوى الملاحظة.") });
      setFormError('');
      textRef.current?.focus();
      return;
    }
    if (targetType === 'member' && targetMemberId == null) {
      setFieldErrors({ member: translate("اختار العضو المستهدف قبل حفظ الملاحظة.") });
      setFormError('');
      memberRef.current?.focus();
      return;
    }
    if (points !== 0 && targetMemberId == null) {
      setFieldErrors({ member: translate("البونص بيتسجّل لعضو محدد — اختار العضو المستهدف أو خلّي القيمة صفر.") });
      setFormError('');
      memberRef.current?.focus();
      return;
    }
    setFieldErrors({});
    const targetMember = members.find((member) => member.id === targetMemberId);
    // نفس صيغة النظام القديم: صفر = نص صافٍ، وغيره وسم [B:±N] يُحتسب في الترتيب
    const tag = points === 0 ? '' : points > 0 ? `[B:+${points}]` : `[B:${points}]`;
    const payload: NoteInsert = {
      text: tag ? `${text.trim()} ${tag}` : text.trim(),
      author: author.trim() || translate('الإدارة'),
      author_role: 'Admin',
      date: getCairoDateISO(),
      target_member_id: targetType === 'member' ? targetMemberId : null,
      target_name: targetType === 'member' ? targetMember?.full_name ?? null : null,
    };
    try {
      await createNote.mutateAsync(payload);
      toast.success(translate("اتحفظت الملاحظة."));
      reset();
      onClose();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : translate("معرفناش نحفظ الملاحظة."));
    }
  };

  return (
    <>
    <Modal
      isOpen={isOpen}
      onClose={closeEditor}
      title={translate("اكتب ملاحظة وتوجيه جديد")}
      maxWidth="md"
      dirty={isDirty}
      dirtyMessage={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={() => (isDirty ? setPendingClose(true) : closeEditor())} fullOnMobile>{translate("إلغاء")}</Button>
          <Button type="submit" form={NOTE_EDITOR_FORM_ID} isLoading={createNote.isPending} loadingText={translate("بنحفظ...")} fullOnMobile>{translate("حفظ الملاحظة")}</Button>
        </div>
      }
    >
      <form id={NOTE_EDITOR_FORM_ID} onSubmit={submit} className="grid gap-3" noValidate>
        {formError && <p id="note-editor-error" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100" role="alert"><AlertCircle size={18} aria-hidden="true" />{formError}</p>}
        <label className="grid gap-2 text-sm font-semibold" htmlFor="note-editor-text">
          {translate("اكتب الملاحظة والتوجيه *")}
          <textarea
            id="note-editor-text"
            ref={textRef}
            rows={4}
            maxLength={NOTE_TEXT_MAX}
            value={text}
            onChange={(event) => { setText(event.target.value); setFieldErrors((prev) => ({ ...prev, text: undefined })); }}
            placeholder={translate("اكتب التوجيه أو الملاحظة هنا بالتفصيل...")}
            aria-required="true"
            aria-invalid={Boolean(fieldErrors.text) || undefined}
            aria-describedby={fieldErrors.text ? 'note-editor-text-error' : undefined}
            className="min-h-32 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 leading-6 focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]"
          />
        </label>
        {fieldErrors.text && <p id="note-editor-text-error" role="alert" className="flex items-start gap-2 text-xs font-bold text-[var(--danger)]"><AlertCircle size={14} aria-hidden="true" />{fieldErrors.text}</p>}
        <div className="grid gap-3 md:grid-cols-2">
          <label className="grid gap-2 text-sm font-semibold">{translate("اسم الكاتب")}<input value={author} onChange={(event) => setAuthor(event.target.value)} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]" />
          </label>
          <label className="grid gap-2 text-sm font-semibold">{translate("وجّه الملاحظة لـ")}<select value={targetType} onChange={(event) => { const value = event.target.value as typeof targetType; setTargetType(value); if (value === 'all') { setTargetMemberId(null); setFieldErrors((prev) => ({ ...prev, member: undefined })); } }} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)]">
              <option value="all">{translate("كل الفريق")}</option><option value="member">{translate("عضو محدد")}</option>
            </select>
          </label>
        </div>
        {targetType === 'member' && (
          <div className="grid gap-2">
            <label className="grid gap-2 text-sm font-semibold" htmlFor="note-target-member">{translate("العضو اللي هيتوجّه له")}<select id="note-target-member" ref={memberRef} value={targetMemberId ?? ''} onChange={(event) => { setTargetMemberId(event.target.value ? Number(event.target.value) : null); setFieldErrors((prev) => ({ ...prev, member: undefined })); }} disabled={membersLoading || membersError} aria-required="true" aria-invalid={Boolean(fieldErrors.member) || undefined} aria-describedby={fieldErrors.member ? 'note-target-member-error' : undefined} className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] disabled:cursor-not-allowed disabled:opacity-60">
                <option value="">{membersLoading ? translate("بنحمّل الأعضاء...") : membersError ? translate("تعذر تحميل الأعضاء") : translate("اختار عضو")}</option>
                {members.map((member) => <option key={member.id} value={member.id}>{member.full_name}</option>)}
              </select>
            </label>
            {fieldErrors.member && <p id="note-target-member-error" role="alert" className="flex items-start gap-2 text-xs font-bold text-[var(--danger)]"><AlertCircle size={14} aria-hidden="true" />{fieldErrors.member}</p>}
            {membersError && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100" role="alert">
                <span className="flex min-w-0 flex-1 items-start gap-2"><AlertCircle size={18} className="mt-0.5 shrink-0" />{translate("معرفناش نحمّل قائمة الأعضاء.")}</span>
                {onRetryMembers && <Button type="button" variant="secondary" className="px-3" onClick={onRetryMembers}>{translate("إعادة المحاولة")}</Button>}
              </div>
            )}
          </div>
        )}
        <fieldset className="grid gap-2">
          <legend className="text-sm font-semibold">{translate("نقط البونص (اختياري — بتتحسب في الترتيب لما توجّهها لعضو)")}</legend>
          <div className="grid gap-2 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-start">
            <button type="button" aria-pressed={points === 0} onClick={() => pickPoints(0)} className={`min-h-11 rounded-xl px-3 text-sm font-semibold transition-colors ${points === 0 ? 'bg-[var(--primary)] text-primary-foreground' : 'border border-[var(--border)] bg-[var(--bg)] hover:border-[var(--primary)]'}`}>{translate("0 — بدون")}</button>
            <div className="grid gap-2">
              {/* مجموعتان منفصلتان (بونص أخضر / خصم أحمر) حتى لا يلتصق زر موجب بزر سالب */}
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={translate("نقط بونص موجبة")}>
                <span className="text-xs font-bold text-emerald-700 dark:text-emerald-300">{translate("بونص")}</span>
                {POSITIVE_POINTS.map((val) => (
                  <button type="button" key={`pos-${val}`} aria-pressed={points === val} onClick={() => pickPoints(val)} className={`min-h-11 min-w-11 rounded-xl px-3 text-sm font-semibold transition-colors ${points === val ? 'bg-emerald-700 text-white' : 'border border-[var(--border)] bg-[var(--bg)] hover:border-emerald-600'}`}>+{val}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)] pt-2" role="group" aria-label={translate("نقط خصم سالبة")}>
                <span className="text-xs font-bold text-red-700 dark:text-red-300">{translate("خصم")}</span>
                {NEGATIVE_POINTS.map((val) => (
                  <button type="button" key={`neg-${val}`} aria-pressed={points === val} onClick={() => pickPoints(val)} className={`min-h-11 min-w-11 rounded-xl px-3 text-sm font-semibold transition-colors ${points === val ? 'bg-red-700 text-white' : 'border border-[var(--border)] bg-[var(--bg)] hover:border-red-600'}`}>{val}</button>
                ))}
              </div>
            </div>
          </div>
          <p className="text-xs font-semibold text-[var(--text-muted)]">{points === 0 ? translate("ملاحظة للتوثيق من غير نقط.") : translate("الوسم {p0} هيتسجّل ويتحسب في ترتيب العضو.", {p0: (points > 0 ? `[B:+${points}]` : `[B:${points}]`) })}</p>
        </fieldset>
      </form>
    </Modal>
    {/* نفس حوار Modal الداخلي لكن لزر «إلغاء» في الفوتر — حوار واحد فقط، و«كمّل التعديل» هو الإجراء الأساسي */}
    <ConfirmDialog
      isOpen={pendingClose}
      onClose={() => setPendingClose(false)}
      onConfirm={() => { setPendingClose(false); closeEditor(); }}
      title={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      confirmLabel={translate("اقفل من غير حفظ")}
      cancelLabel={translate("كمّل التعديل")}
    />
    </>
  );
}
