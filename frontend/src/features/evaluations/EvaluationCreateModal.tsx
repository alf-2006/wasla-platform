import { translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { Award, Check, ClipboardCheck, Minus, Plus, Search, Users } from 'lucide-react';
import type { Member } from '../../types/db';
import {
  EVALUATION_GRADE_LABELS,
  useCreateEvaluations,
} from './api';
import type { EvaluationGrade } from './api';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';
import { sendPushNotification } from '../../lib/api/push';
import { getPlatformSettings } from '../platform/store';
import { formatSigned } from '../../lib/arabic';
import { isolateBidi } from '../../lib/dateUtils';

interface Props {
  isOpen: boolean;
  members: Member[];
  preselectedMemberId?: number | null;
  onClose: () => void;
}

const TITLE_PRESETS = [
  'تقييم الأداء الأسبوعي',
  'تقييم جودة تسليم المهام',
  'تقييم الالتزام والاجتماعات',
  'تقييم التعاون والمبادرة',
] as const;

const GRADES_ORDER: EvaluationGrade[] = [
  'excellent',
  'very_good',
  'good',
  'needs_improvement',
  'warning',
];

const POSITIVE_POINTS = [1, 2, 3, 5, 10] as const;
const NEGATIVE_POINTS = [-1, -2, -3, -5] as const;

const TITLE_MAX_LENGTH = 120;
const FEEDBACK_MAX_LENGTH = 2000;

const inputClassName =
  'w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm text-[var(--text)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-soft)]';

type FormErrors = {
  members?: string;
  title?: string;
  feedback?: string;
};

type FormSnapshot = {
  selectedIds: number[];
  title: string;
  grade: EvaluationGrade;
  points: number;
  feedback: string;
  evaluatorName: string;
};

const TARGET_MEMBER_FORMS = {
  ar: {
    zero: 'مفيش أعضاء مستهدفين بالتقييم',
    one: 'عضو واحد مستهدف بالتقييم',
    two: 'عضوان مستهدفان بالتقييم',
    few: '{count} أعضاء مستهدفين بالتقييم',
    many: '{count} عضو مستهدف بالتقييم',
    other: '{count} عضو مستهدف بالتقييم',
  },
  en: {
    zero: 'No members selected for evaluation',
    one: '{count} member selected for evaluation',
    other: '{count} members selected for evaluation',
  },
};

const EVALUATIONS_SENT_FORMS = {
  ar: {
    zero: 'مفيش تقييمات اتبعتت',
    one: 'تم إرسال التقييم للعضو بنجاح وهيظهر له فور دخوله.',
    two: 'تم إرسال التقييم لعضوين بنجاح وهيظهر لهم فور دخولهم.',
    few: 'تم إرسال التقييم لـ {count} أعضاء بنجاح وهيظهر لهم فور دخولهم.',
    many: 'تم إرسال التقييم لـ {count} عضو بنجاح وهيظهر لهم فور دخولهم.',
    other: 'تم إرسال التقييم لـ {count} عضو بنجاح وهيظهر لهم فور دخولهم.',
  },
  en: {
    zero: 'No evaluations were sent.',
    one: 'The evaluation was sent successfully and will appear when the member signs in.',
    other: 'The evaluation was sent to {count} members successfully and will appear when they sign in.',
  },
};

const PARTIAL_SENT_FORMS = {
  ar: {
    one: 'تم إرسال التقييم لعضو واحد من {p1}، وفشل إرساله لـ {p2} عضو. جرب ترسل تاني للأعضاء الفاضلين.',
    two: 'تم إرسال التقييم لعضوين من {p1}، وفشل إرساله لـ {p2} عضو. جرب ترسل تاني للأعضاء الفاضلين.',
    few: 'تم إرسال التقييم لـ {p0} أعضاء من {p1}، وفشل إرساله لـ {p2} عضو. جرب ترسل تاني للأعضاء الفاضلين.',
    many: 'تم إرسال التقييم لـ {p0} عضو من {p1}، وفشل إرساله لـ {p2} عضو. جرب ترسل تاني للأعضاء الفاضلين.',
    other: 'تم إرسال التقييم لـ {p0} عضو من {p1}، وفشل إرساله لـ {p2} عضو. جرب ترسل تاني للأعضاء الفاضلين.',
  },
  en: {
    one: 'The evaluation was sent to {p0} of {p1} members; {p2} failed. Try again for the remaining members.',
    other: 'The evaluation was sent to {p0} of {p1} members; {p2} failed. Try again for the remaining members.',
  },
};

function makeSnapshot(values: FormSnapshot): FormSnapshot {
  return { ...values, selectedIds: [...values.selectedIds].sort((a, b) => a - b) };
}

export function EvaluationCreateModal({
  isOpen,
  members,
  preselectedMemberId,
  onClose,
}: Props) {
  useLocale();
  const createEvaluations = useCreateEvaluations();

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [memberSearch, setMemberSearch] = useState('');
  const [title, setTitle] = useState('تقييم الأداء الأسبوعي');
  const [grade, setGrade] = useState<EvaluationGrade>('very_good');
  const [points, setPoints] = useState<number>(0);
  const [feedback, setFeedback] = useState('');
  const [evaluatorName, setEvaluatorName] = useState(() => getPlatformSettings().admin_signature);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [baseline, setBaseline] = useState<FormSnapshot | null>(null);
  const formId = `evaluation-create-form-${useId().replaceAll(':', '')}`;
  const titleInputRef = useRef<HTMLInputElement | null>(null);
  const feedbackInputRef = useRef<HTMLTextAreaElement | null>(null);
  const membersFieldsetRef = useRef<HTMLFieldSetElement | null>(null);
  /** آخر حالة فتح/عضو محدّد مسبقاً — نعيد التهيئة عند تغيّرهما فقط، لا مع أي refetch للأعضاء. */
  const lastInitKeyRef = useRef<string | null>(null);

  useEffect(() => {
    if (!isOpen) {
      setBaseline(null);
      lastInitKeyRef.current = null;
      return;
    }
    const initKey = `open:${preselectedMemberId ?? 'none'}`;
    if (lastInitKeyRef.current === initKey) return;
    lastInitKeyRef.current = initKey;

    // لا نختار عضواً تلقائياً عند الفتح من الزر العام — فقط عند الفتح من إجراء الصف.
    const firstMemberId = preselectedMemberId ?? null;
    const initialSnapshot = makeSnapshot({
      selectedIds: firstMemberId ? [firstMemberId] : [],
      title: 'تقييم الأداء الأسبوعي',
      grade: 'very_good',
      points: 0,
      feedback: '',
      evaluatorName: getPlatformSettings().admin_signature,
    });
    setSelectedIds(initialSnapshot.selectedIds);
    setMemberSearch('');
    setTitle(initialSnapshot.title);
    setGrade(initialSnapshot.grade);
    setPoints(initialSnapshot.points);
    setFeedback(initialSnapshot.feedback);
    setEvaluatorName(initialSnapshot.evaluatorName);
    setError('');
    setFieldErrors({});
    setBaseline(initialSnapshot);
  }, [isOpen, preselectedMemberId]);

  const filteredMembers = useMemo(() => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return members;
    return members.filter(
      (m) =>
        m.full_name.toLowerCase().includes(q) ||
        m.email.toLowerCase().includes(q),
    );
  }, [members, memberSearch]);

  const currentSnapshot = makeSnapshot({ selectedIds, title, grade, points, feedback, evaluatorName });
  const isDirty = Boolean(
    isOpen && baseline && JSON.stringify(currentSnapshot) !== JSON.stringify(baseline),
  );
  const clearFieldError = (field: keyof FormErrors) => {
    setFieldErrors((previous) => {
      if (!previous[field]) return previous;
      const next = { ...previous };
      delete next[field];
      return next;
    });
  };

  const toggleMember = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
    clearFieldError('members');
  };

  const selectAllFiltered = () => {
    const ids = filteredMembers.map((m) => m.id);
    setSelectedIds((prev) => [...new Set([...prev, ...ids])]);
    clearFieldError('members');
  };

  const clearSelection = () => {
    setSelectedIds([]);
    clearFieldError('members');
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    const nextErrors: FormErrors = {};
    if (selectedIds.length === 0) {
      nextErrors.members = translate("اختر عضواً واحداً على الأقل لإرسال التقييم له.");
    }
    if (!title.trim()) {
      nextErrors.title = translate("اكتب عنوان التقييم.");
    }
    if (!feedback.trim()) {
      nextErrors.feedback = translate("اكتب تفاصيل التقييم والرسالة التي ستظهر للعضو في بوابته.");
    }
    setFieldErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      // ننقل التركيز لأول حقل غير صالح حتى لا يبقى على زر الإرسال ورسالة الخطأ خارج الشاشة.
      const firstInvalid = nextErrors.members
        ? membersFieldsetRef.current
        : nextErrors.title
          ? titleInputRef.current
          : feedbackInputRef.current;
      firstInvalid?.focus();
      return;
    }

    const memberNamesMap: Record<number, string> = {};
    for (const m of members) {
      memberNamesMap[m.id] = m.full_name;
    }

    try {
      const result = await createEvaluations.mutateAsync({
        memberIds: selectedIds,
        memberNamesMap,
        title: title.trim(),
        grade,
        points,
        feedback: feedback.trim(),
        evaluatorName: evaluatorName.trim() || getPlatformSettings().admin_signature,
      });
      for (let i = 0; i < selectedIds.length; i += 50) {
        const chunk = selectedIds.slice(i, i + 50);
        void sendPushNotification(
          translate("تقييم جديد: {p0}", { p0: title.trim() }),
          feedback.trim().slice(0, 120),
          chunk,
          '/portal',
        ).catch(() => {});
      }

      if (result.failedMemberIds.length > 0) {
        const total = selectedIds.length;
        const failed = result.failedMemberIds.length;
        setSelectedIds(result.failedMemberIds);
        setError(
          translatePlural(result.created, PARTIAL_SENT_FORMS, {
            p0: result.created,
            p1: total,
            p2: failed,
          }) +
            (result.orphanBonusMemberIds.length > 0
              ? ` ${translate("ملاحظات البونص المرتبطة بـ {p0} عضو لم تتمكن من التراجع عنها، راجع سجل الملاحظات.", { p0: result.orphanBonusMemberIds.length })}`
              : ''),
        );
        if (result.created > 0) toast.success(translatePlural(result.created, EVALUATIONS_SENT_FORMS));
        return;
      }

      toast.success(translatePlural(result.created, EVALUATIONS_SENT_FORMS));
      onClose();
    } catch (cause) {
      setError(handleSupabaseError(cause).message);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("إضافة تقييم جديد للأعضاء")}
      subtitle={translate("اكتب ملاحظات عملية وواضحة، وحدد الأعضاء الذين سيظهر لهم التقييم في البوابة.")}
      icon={<ClipboardCheck size={20} />}
      maxWidth="xl"
      dirty={isDirty}
      footer={
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="secondary" onClick={onClose} fullOnMobile>{translate("إلغاء")}</Button>
          <Button
            type="submit"
            form={formId}
            isLoading={createEvaluations.isPending}
            loadingText={translate("بنحفظ ونبعت التقييم...")}
            fullOnMobile
          >{translate("إرسال وحفظ التقييم")}</Button>
        </div>
      }
    >
      <form id={formId} onSubmit={handleSubmit} className="grid gap-5 text-start" dir={localeDirection()} noValidate>
        {error && (
          <p
            className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold leading-6 text-red-900"
            role="alert"
          >
            {error}
          </p>
        )}

        {/* 1) اختيار الأعضاء */}
        <fieldset
          ref={membersFieldsetRef}
          tabIndex={-1}
          aria-invalid={Boolean(fieldErrors.members) || undefined}
          className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary-soft)]"
          aria-describedby={fieldErrors.members ? 'evaluation-members-error' : undefined}
        >
          <legend className="sr-only">{translate("الأعضاء المستهدفون بالتقييم")}</legend>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-sm font-bold text-[var(--text)]">
              <Users size={17} className="text-primary dark:text-link" aria-hidden="true" />
              <span>{translatePlural(selectedIds.length, TARGET_MEMBER_FORMS)}</span>
            </span>
            <div className="flex flex-wrap items-center gap-1 text-xs font-semibold">
              <button
                type="button"
                onClick={selectAllFiltered}
                className="min-h-[var(--touch)] rounded-lg px-2 text-primary dark:text-link transition-colors hover:bg-[var(--primary-soft)]"
              >{translate("تحديد الكل")}</button>
              <span className="text-[var(--border)]" aria-hidden="true">|</span>
              <button
                type="button"
                onClick={clearSelection}
                className="min-h-[var(--touch)] rounded-lg px-2 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface)] hover:text-[var(--text)]"
              >{translate("إلغاء التحديد")}</button>
            </div>
          </div>

          <label className="grid gap-1.5 text-sm font-semibold text-[var(--text)]" htmlFor="evaluation-member-search">{translate("البحث عن عضو")}<span className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="evaluation-member-search"
                type="search"
                placeholder={translate("بالاسم أو البريد الإلكتروني...")}
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                className={`${inputClassName} min-h-[var(--touch)] pe-3 ps-9`}
              />
            </span>
          </label>

          <div className="grid max-h-48 grid-cols-1 gap-2 overflow-y-auto pe-1 sm:grid-cols-2" aria-live="polite">
            {filteredMembers.length === 0 ? (
              <p className="col-span-full rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)] p-4 text-center text-sm text-[var(--text-muted)]">
                {members.length === 0 ? translate("لا يوجد أعضاء متاحون لاختيارهم.") : translate("مفيش أعضاء مطابقين للبحث الحالي.")}
              </p>
            ) : (
              filteredMembers.map((m) => {
                const checked = selectedIds.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => toggleMember(m.id)}
                    aria-pressed={checked}
                    className={`flex min-h-[var(--touch)] items-start justify-between gap-2 rounded-xl border px-3 py-2 text-start text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] ${
                      checked
                        ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--text)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:bg-[var(--bg)]'
                    }`}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block break-words leading-5">{m.full_name}</span>
                      <span className="mt-0.5 block break-all text-xs font-normal leading-4 text-[var(--text-muted)]" dir="ltr">
                        {m.email}
                      </span>
                    </span>
                    {checked && <Check size={16} className="mt-1 shrink-0 text-primary dark:text-link" aria-hidden="true" />}
                  </button>
                );
              })
            )}
          </div>
          {fieldErrors.members && <p id="evaluation-members-error" className="text-sm font-semibold leading-6 text-red-700 dark:text-red-300" role="alert">{fieldErrors.members}</p>}
        </fieldset>

        {/* 2) عنوان التقييم */}
        <div className="grid gap-2">
          <label className="text-sm font-bold text-[var(--text)]" htmlFor="eval-title-input">{translate("عنوان التقييم *")}</label>
          <input
            ref={titleInputRef}
            id="eval-title-input"
            type="text"
            required
            maxLength={TITLE_MAX_LENGTH}
            aria-invalid={Boolean(fieldErrors.title)}
            aria-describedby={fieldErrors.title ? 'evaluation-title-error' : undefined}
            placeholder={translate("مثال: تقييم الأداء الأسبوعي")}
            value={title}
            onChange={(e) => { setTitle(e.target.value); clearFieldError('title'); }}
            className={`${inputClassName} min-h-[var(--touch)] ${fieldErrors.title ? 'border-red-500 focus:border-red-600 focus:ring-red-200' : ''}`}
          />
          {fieldErrors.title && <p id="evaluation-title-error" className="text-sm font-semibold leading-6 text-red-700 dark:text-red-300" role="alert">{fieldErrors.title}</p>}
          <p className="text-xs font-semibold text-[var(--text-muted)]">
            {translate("{p0} من {p1} حرف", { p0: title.length, p1: TITLE_MAX_LENGTH })}
          </p>
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {TITLE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => { setTitle(preset); clearFieldError('title'); }}
                className={`min-h-[var(--touch)] rounded-xl border px-3 text-xs font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] ${
                  title === preset
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-primary dark:text-link'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] hover:text-[var(--text)]'
                }`}
              >
                {translate(preset)}
              </button>
            ))}
          </div>
        </div>

        {/* 3) التقدير العام */}
        <fieldset className="grid gap-2">
          <legend className="text-sm font-bold text-[var(--text)]">{translate("التقدير العام *")}</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            {GRADES_ORDER.map((g) => {
              const active = grade === g;
              return (
                <button
                  key={g}
                  type="button"
                  onClick={() => setGrade(g)}
                  aria-pressed={active}
                  className={`min-h-[var(--touch)] rounded-xl border px-2.5 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] ${
                    active
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[var(--primary)]'
                  }`}
                >
                  {translate(EVALUATION_GRADE_LABELS[g])}
                </button>
              );
            })}
          </div>
        </fieldset>

        {/* 4) نقاط البونص المصاحبة */}
        <fieldset className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
          <legend className="text-sm font-bold text-[var(--text)]">{translate("تعديل نقاط البونص المصاحبة للتقييم (تُحدّث رصيد العضو وترتيب الفريق عند اختيار قيمة)")}</legend>
          <div className="grid gap-2">
            <button
              type="button"
              onClick={() => setPoints(0)}
              aria-pressed={points === 0}
              className={`min-h-[var(--touch)] w-full justify-center rounded-xl px-3 text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] sm:w-auto ${
                points === 0
                  ? 'bg-[var(--primary)] text-white'
                  : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
              }`}
            >{translate("0 (بدون تغيير نقاط)")}</button>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex min-h-[var(--touch)] items-center gap-1 text-sm font-semibold text-[var(--success)]">
                <Plus size={14} aria-hidden="true" />{translate(" مكافأة:")}</span>
              {POSITIVE_POINTS.map((val) => (
                <button
                  key={`pos-${val}`}
                  type="button"
                  onClick={() => setPoints(val)}
                  aria-pressed={points === val}
                  aria-label={translate("مكافأة {p0} نقطة", { p0: val })}
                  className={`min-h-[var(--touch)] min-w-[var(--touch)] rounded-xl px-2.5 font-mono text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] ${
                    points === val
                      ? 'bg-[var(--primary)] text-white'
                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
                  }`}
                >
                  <bdi dir="ltr">{`+${val}`}</bdi>
                </button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex min-h-[var(--touch)] items-center gap-1 text-sm font-semibold text-[var(--danger)]">
                <Minus size={14} aria-hidden="true" />{translate(" خصم:")}</span>
              {NEGATIVE_POINTS.map((val) => (
                <button
                  key={`neg-${val}`}
                  type="button"
                  onClick={() => setPoints(val)}
                  aria-pressed={points === val}
                  aria-label={translate("خصم {p0} نقطة", { p0: Math.abs(val) })}
                  className={`min-h-[var(--touch)] min-w-[var(--touch)] rounded-xl px-2.5 font-mono text-sm font-semibold transition-colors focus:outline-none focus:ring-2 focus:ring-[var(--primary-soft)] ${
                    points === val
                      ? 'bg-[var(--primary)] text-white'
                      : 'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)]'
                  }`}
                >
                  <bdi dir="ltr">{formatSigned(val)}</bdi>
                </button>
              ))}
            </div>
          </div>
          <p className="flex items-start gap-1.5 text-sm leading-6 text-[var(--text-muted)]">
            <Award size={16} className="mt-1 shrink-0 text-primary dark:text-link" aria-hidden="true" />
            {points === 0
              ? translate("سيظهر التقييم للعضو كتقييم توجيهي ومعنوي بدون تعديل نقاط البونص.")
              : points > 0
              ? translate("سيحصل العضو على مكافأة +{p0} نقطة بونص فور حفظ التقييم.", {p0: isolateBidi(String(points))})
              : translate("سيتم خصم {p0} نقطة من رصيد البونص مع توثيق السبب.", {p0: (Math.abs(points))})}
          </p>
        </fieldset>

        {/* 5) نص التقييم التفصيلي */}
        <label className="grid gap-2 text-sm font-bold text-[var(--text)]" htmlFor="evaluation-feedback">{translate("رسالة وتفاصيل التقييم (تظهر للعضو مباشرة عند دخوله البوابة) *")}<textarea
            ref={feedbackInputRef}
            id="evaluation-feedback"
            required
            rows={5}
            maxLength={FEEDBACK_MAX_LENGTH}
            aria-invalid={Boolean(fieldErrors.feedback)}
            aria-describedby={fieldErrors.feedback ? 'evaluation-feedback-error' : undefined}
            placeholder={translate("اكتب نقاط القوة والتميز لدى العضو، وأي ملاحظات أو توجيهات للفترة الجاية...")}
            value={feedback}
            onChange={(e) => { setFeedback(e.target.value); clearFieldError('feedback'); }}
            className={`${inputClassName} min-h-32 resize-y p-3 leading-7 ${fieldErrors.feedback ? 'border-red-500 focus:border-red-600 focus:ring-red-200' : ''}`}
          />
          {fieldErrors.feedback && <span id="evaluation-feedback-error" className="text-sm font-semibold leading-6 text-red-700 dark:text-red-300" role="alert">{fieldErrors.feedback}</span>}
          <span className="text-xs font-semibold text-[var(--text-muted)]">
            {translate("{p0} من {p1} حرف", { p0: feedback.length, p1: FEEDBACK_MAX_LENGTH })}
          </span>
        </label>

        {/* 6) اسم المقيم */}
        <label className="grid gap-2 text-sm font-bold text-[var(--text)]" htmlFor="evaluation-evaluator">{translate("اسم المسؤول / المقيّم")}<input
            id="evaluation-evaluator"
            type="text"
            maxLength={100}
            value={evaluatorName}
            onChange={(e) => setEvaluatorName(e.target.value)}
            className={`${inputClassName} min-h-[var(--touch)]`}
          />
        </label>

      </form>
    </Modal>
  );
}
