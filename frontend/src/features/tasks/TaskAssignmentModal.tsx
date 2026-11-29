import { translate, useLocale } from '../../i18n';
import { useEffect, useId, useMemo, useState, type FormEvent } from 'react';
import { AlertCircle, CheckSquare, Gift, Search, UserCheck, Users, UsersRound, X } from 'lucide-react';
import type { Member, TaskInsert, TaskTrackingEntry } from '../../types/db';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { addDaysISO, combineLocalDateTime, daysRemaining, formatDeadline, hoursRemaining } from '../../lib/dateUtils';
import { AR, arCount, arDaysPhrase, arDurationPhrase, formatSigned, normalizeArabic } from '../../lib/arabic';
import { useCreateTask } from './api';
import { TeamPicker } from '../teams/TeamPicker';
import type { TeamWithMembers } from '../teams/teamUtils';
import { formatTeamList, unionTeamMemberIds } from '../teams/teamUtils';
import { Switch } from '../platform/controls';
import { MessageComposer } from '../messages/MessageComposer';
import { taskMessageValues } from '../messages/messageTemplate';
import { messageBrandOf, portalBaseUrl, SAMPLE_MEMBER_NAME } from '../messages/preview';
import { useTemplateDraft } from '../messages/useTemplateDraft';
import { sendWhatsAppTask } from '../whatsapp/api';
import { useWhatsAppReadiness } from '../whatsapp/useWhatsAppReadiness';
import { WhatsAppReadinessNotice } from '../whatsapp/WhatsAppReadinessNotice';
import { usePlatform } from '../platform/store';

const TITLE_MIN = 3;
const TITLE_MAX = 120;
const DESC_MAX = 2000;
const BONUS_MAX = 50;
const QUICK_BONUS = [0, 5, 10, 15, 20];

type AssignMode = 'all' | 'teams' | 'specific';
type FieldErrors = Partial<Record<'title' | 'deadline' | 'bonus' | 'assignees', string>>;

const QUICK_DEADLINES: Array<{ label: string; days: number | null }> = [
  { label: 'بدون موعد', days: null },
  { label: 'النهارده', days: 0 },
  { label: 'بكرة', days: 1 },
  { label: 'بعد 3 أيام', days: 3 },
  { label: 'بعد أسبوع', days: 7 },
];

const fieldClass = (invalid: boolean) =>
  `w-full rounded-xl border bg-[var(--bg)] px-3 text-base text-[var(--text)] placeholder:text-[var(--text-muted)] transition-[border-color,box-shadow] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] ${invalid ? 'border-[var(--danger)] focus:border-[var(--danger)]' : 'border-[var(--border)] focus:border-[var(--primary)]'}`;

function FieldError({ id, children }: { id: string; children: string }) {
  useLocale();
  return (
    <p id={id} className="flex items-start gap-1.5 text-xs font-bold leading-5 text-[var(--danger)]">
      <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
      {children}
    </p>
  );
}

function initialsOf(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return (parts[0]?.[0] ?? '؟') + (parts[1]?.[0] ?? '');
}

/** القيمة المخزنة: تاريخ فقط (= نهاية اليوم) أو تاريخ + ساعة بإزاحة المنطقة */
function deadlineValue(date: string, time: string): string {
  return time ? combineLocalDateTime(date, time) : date;
}

function deadlineHint(date: string, time: string): string {
  const value = deadlineValue(date, time);
  const days = daysRemaining(value);
  const hours = hoursRemaining(value);
  const when = time && hours !== null && hours > 0 && hours < 24
    ? translate('خلال {p0}', { p0: arDurationPhrase(hours) })
    : days === 0 ? translate('النهارده') : days === 1 ? translate('بكرة') : days !== null && days > 1 ? translate('بعد {p0}', { p0: arDaysPhrase(days) }) : '';
  const label = formatDeadline(value, { weekday: true, year: 'always' });
  const base = translate(time ? 'موعدها يوم {p0}' : 'موعدها آخر يوم {p0}', { p0: label });
  return when ? translate('{p0} — {p1}.', { p0: base, p1: when }) : translate('{p0}.', { p0: base });
}

/** "10" → 10 ؛ فارغ → 0 ؛ غير صالح → NaN */
function parseBonus(input: string): number {
  const clean = input.trim();
  if (!clean) return 0;
  return /^\d+$/.test(clean) ? Number(clean) : Number.NaN;
}

export function TaskAssignmentModal({
  isOpen,
  initialMemberIds = [],
  members,
  membersLoading = false,
  teams = [],
  teamsLoading = false,
  teamsError = null,
  onRetryTeams,
  onClose,
}: {
  isOpen: boolean;
  initialMemberIds?: string[];
  members: Member[];
  membersLoading?: boolean;
  teams?: TeamWithMembers[];
  teamsLoading?: boolean;
  teamsError?: string | null;
  onRetryTeams?: () => void;
  onClose: () => void;
}) {
  const { locale } = useLocale();
  const create = useCreateTask();
  const [sendWhatsApp, setSendWhatsApp] = useState(false);
  const [consentConfirmed, setConsentConfirmed] = useState(false);
  const waDraft = useTemplateDraft('task', sendWhatsApp);
  const waReadiness = useWhatsAppReadiness(sendWhatsApp);
  const brand = messageBrandOf(usePlatform());
  const formId = useId();
  const ids = {
    title: `${formId}-title`,
    titleError: `${formId}-title-error`,
    description: `${formId}-description`,
    deadline: `${formId}-deadline`,
    deadlineHint: `${formId}-deadline-hint`,
    deadlineFormat: `${formId}-deadline-format`,
    deadlineError: `${formId}-deadline-error`,
    time: `${formId}-time`,
    bonus: `${formId}-bonus`,
    bonusHint: `${formId}-bonus-hint`,
    bonusError: `${formId}-bonus-error`,
    search: `${formId}-search`,
    teams: `${formId}-teams`,
    assigneesError: `${formId}-assignees-error`,
  };

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [deadline, setDeadline] = useState('');
  const [deadlineTime, setDeadlineTime] = useState('');
  const [bonusInput, setBonusInput] = useState('0');
  const [mode, setMode] = useState<AssignMode>('all');
  const [selected, setSelected] = useState<string[]>([]);
  const [selectedTeams, setSelectedTeams] = useState<number[]>([]);
  const [query, setQuery] = useState('');
  const [attempted, setAttempted] = useState(false);
  const [serverError, setServerError] = useState('');
  const [initialMode, setInitialMode] = useState<AssignMode>('all');
  const [initialSelectionKey, setInitialSelectionKey] = useState('');

  // فتح جديد = رسائل نظيفة (المسودة نفسها تبقى حتى لا يضيع ما كُتب بإغلاق عرضي)
  useEffect(() => {
    if (isOpen) { setAttempted(false); setServerError(''); }
  }, [isOpen]);

  // أعضاء حُذفوا من الفريق لا يبقون مختارين
  const memberIds = useMemo(() => new Set(members.map((member) => String(member.id))), [members]);
  const selectedValid = useMemo(() => selected.filter((id) => memberIds.has(id)), [selected, memberIds]);
  // فرق اتمسحت أثناء فتح النافذة لا تبقى مختارة؛ أعضاء الفريق = المسجلين حاليًا فقط
  const selectedTeamsValid = useMemo(() => selectedTeams.filter((id) => teams.some((team) => team.id === id)), [selectedTeams, teams]);
  const teamMemberIds = useMemo(
    () => unionTeamMemberIds(teams, selectedTeamsValid).map(String).filter((id) => memberIds.has(id)),
    [teams, selectedTeamsValid, memberIds],
  );
  const selectedTeamNames = useMemo(
    () => teams.filter((team) => selectedTeamsValid.includes(team.id)).map((team) => team.name),
    [teams, selectedTeamsValid],
  );

  useEffect(() => {
    if (!isOpen || initialMemberIds.length === 0) return;
    const validIds = initialMemberIds.filter((id) => memberIds.has(id));
    if (validIds.length === 0) return;
    setMode('specific');
    setSelected(validIds);
    setInitialMode('specific');
    setInitialSelectionKey(validIds.join(','));
  }, [initialMemberIds, isOpen, memberIds]);

  const today = addDaysISO(0);
  const filtered = useMemo(() => {
    const needle = normalizeArabic(query);
    if (!needle) return members;
    return members.filter((member) => normalizeArabic(`${member.full_name} ${member.residence ?? ''}`).includes(needle));
  }, [members, query]);

  const validate = (): FieldErrors => {
    const errors: FieldErrors = {};
    const cleanTitle = title.trim();
    if (!cleanTitle) errors.title = translate('اكتب عنوان واضح للمهمة.');
    else if (cleanTitle.length < TITLE_MIN) errors.title = translate('العنوان قصير قوي — {p0} حروف على الأقل.', { p0: TITLE_MIN });
    if (deadline && deadline < today) errors.deadline = translate('مينفعش تختار تاريخ فات — اختار النهارده أو تاريخ بعد كده.');
    else if (deadline && deadlineTime && (hoursRemaining(deadlineValue(deadline, deadlineTime)) ?? 1) <= 0) errors.deadline = translate('الساعة دي عدّت — اختار وقت بعد كده النهارده أو يوم تاني.');
    const bonusValue = parseBonus(bonusInput);
    if (Number.isNaN(bonusValue) || bonusValue < 0 || bonusValue > BONUS_MAX) errors.bonus = translate('البونص لازم يكون رقم صحيح من 0 لـ {p0}.', { p0: BONUS_MAX });
    if (!membersLoading && members.length === 0) errors.assignees = translate('مفيش أعضاء في الفريق لسه — ضيف أعضاء من صفحة الأعضاء الأول.');
    else if (mode === 'specific' && selectedValid.length === 0) errors.assignees = translate('اختار عضو واحد على الأقل، أو ادّي المهمة لكل الفريق.');
    else if (mode === 'teams' && !teamsLoading && teams.length === 0) errors.assignees = translate('مفيش فرق داخلية لسه — اعمل فريق الأول أو اختار أعضاء بالاسم.');
    else if (mode === 'teams' && selectedTeamsValid.length === 0) errors.assignees = translate('اختار فريق واحد على الأقل.');
    else if (mode === 'teams' && teamMemberIds.length === 0) errors.assignees = translate('الفرق اللي اخترتها لسه مفيهاش أعضاء — ضيف أعضاء للفريق الأول.');
    return errors;
  };
  const errors = attempted ? validate() : {};
  const errorCount = Object.keys(errors).length;

  const assigneeCount = mode === 'all' ? members.length : mode === 'teams' ? teamMemberIds.length : selectedValid.length;
  const summary = membersLoading
    ? translate('بنحمّل قائمة الأعضاء...')
    : mode === 'all'
      ? translate('هتتسند لكل الفريق ({p0}).', { p0: arCount(members.length, AR.member) })
      : mode === 'teams'
        ? selectedTeamsValid.length
          ? translate('هتتسند لـ {p0} ({p1}).', { p0: formatTeamList(selectedTeamNames), p1: arCount(teamMemberIds.length, AR.member) })
          : translate('لسه ما اخترتش أي فريق.')
        : selectedValid.length
          ? translate('هتتسند لـ {p0}.', { p0: arCount(selectedValid.length, AR.memberGen) })
          : translate('لسه ما اخترتش أي عضو.');

  const toggleMember = (id: string) =>
    setSelected((current) => current.includes(id) ? current.filter((value) => value !== id) : [...current, id]);
  const filteredIds = filtered.map((member) => String(member.id));
  const allFilteredSelected = filteredIds.length > 0 && filteredIds.every((id) => selectedValid.includes(id));
  const toggleAllFiltered = () =>
    setSelected((current) => allFilteredSelected
      ? current.filter((id) => !filteredIds.includes(id))
      : Array.from(new Set([...current, ...filteredIds])));

  const resetForm = () => {
    setTitle(''); setDescription(''); setDeadline(''); setDeadlineTime(''); setBonusInput('0'); setMode('all'); setSelected([]); setSelectedTeams([]); setQuery('');
    setAttempted(false); setServerError(''); setSendWhatsApp(false); setConsentConfirmed(false); setInitialMode('all'); setInitialSelectionKey(''); waDraft.reset();
  };

  const dirty = Boolean(
    title.trim() || description.trim() || deadline || deadlineTime || parseBonus(bonusInput) > 0
      || mode !== initialMode || selectedValid.join(',') !== initialSelectionKey || selectedTeamsValid.length > 0
      || query || sendWhatsApp || consentConfirmed || waDraft.template !== waDraft.baseTemplate,
  );

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (create.isPending) return;
    setAttempted(true);
    setServerError('');
    const found = validate();
    const firstInvalid = found.title ? ids.title : found.deadline ? ids.deadline : found.bonus ? ids.bonus : found.assignees ? (mode === 'specific' && members.length ? ids.search : null) : null;
    if (Object.keys(found).length) {
      const target = firstInvalid ? document.getElementById(firstInvalid) : found.assignees && mode === 'teams' ? document.getElementById(ids.teams) : null;
      if (target) {
        // وسط منطقة التمرير حتى لا تختفي رسالة الخطأ تحت الفوتر الثابت على الموبايل
        const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
        target.scrollIntoView({ block: 'center', behavior: reduceMotion ? 'auto' : 'smooth' });
        target.focus({ preventScroll: true });
      }
      return;
    }

    const cleanTitle = title.trim();
    const bonus = parseBonus(bonusInput);
    const assignees = mode === 'all' ? members.map((member) => String(member.id)) : mode === 'teams' ? teamMemberIds : selectedValid;
    const now = new Date().toISOString();
    const tracking: Record<string, TaskTrackingEntry> = Object.fromEntries(
      assignees.map((id) => [id, { status: 'pending', updated_at: now, note: '', submission_url: '' }]),
    );
    const payload: TaskInsert = {
      title: cleanTitle,
      description: description.trim() || null,
      has_deadline: Boolean(deadline),
      deadline_date: deadline ? deadlineValue(deadline, deadlineTime) : null,
      assigned_to: mode === 'all' ? 'ALL' : assignees,
      tracking,
      bonus_points: bonus,
      // الخادم (0026) يضيف أي عضو في الفرق دي لسه ما وصلش للعميل، ويزامن الانضمام لاحقًا
      ...(mode === 'teams' ? { target_team_ids: selectedTeamsValid } : {}),
    };
    try {
      const result = await create.mutateAsync(payload);
      const finalCount = result.assigned_to === 'ALL' ? assignees.length : Array.isArray(result.assigned_to) ? result.assigned_to.length : assignees.length;
      const audience = mode === 'all'
        ? translate('كل الفريق')
        : mode === 'teams'
          ? translate('{p0} ({p1})', { p0: formatTeamList(selectedTeamNames), p1: arCount(finalCount, AR.member) })
          : arCount(assignees.length, AR.memberGen);
      const bonusText = bonus > 0 && !result.bonusSkipped ? translate(' ببونص {p0}', { p0: formatSigned(bonus) }) : '';
      toast.success(translate("اتعملت «{p0}»{p1} واتسندت لـ {p2}.", {p0: (cleanTitle), p1: (bonusText), p2: (audience)}));
      if (bonus > 0 && result.bonusSkipped) toast.warning(translate("اتعملت المهمة من غير بونص: قاعدة البيانات محتاجة تحديث 0012 الأول."));
      if (sendWhatsApp && consentConfirmed && waReadiness.ready) {
        try {
          const waIds = members.filter((member) => assignees.includes(String(member.id)) && member.phone?.trim() && member.work_status !== 'inactive').map((member) => member.id);
          if (waIds.length) {
            const wa = await sendWhatsAppTask(result.id, waIds, true, waDraft.message);
            const sent = wa?.sent ?? 0; const failed = wa?.failed ?? 0;
            if (sent && !failed) toast.success(translate("رسالة واتساب وصلت لـ {p0} عضو.", {p0: (sent)}));
            else if (sent) toast.warning(translate("واتساب وصل لـ {p0} عضو ومجاش لـ {p1}.", {p0: (sent), p1: (failed)}));
            else toast.error(translate("المهمة اتعملت، بس رسالة واتساب موصلتش ({p0} فشل).", {p0: (failed)}));
          } else toast.warning(translate("المهمة اتعملت، لكن مفيش أرقام واتساب صالحة للمكلّفين."));
        } catch (waError) { toast.error(translate("المهمة اتعملت، لكن واتساب فشل: {p0}", {p0: (waError instanceof Error ? waError.message : translate('خطأ غير معروف'))})); }
      }
      resetForm();
      onClose();
    } catch (cause) {
      setServerError(handleSupabaseError(cause).message || translate('معرفناش نعمل المهمة، ومفيش حاجة اتحفظت. جرّب تاني.'));
    }
  };

  const modeOptions: Array<{ value: AssignMode; title: string; hint: string; Icon: typeof Users }> = [
    { value: 'all', title: 'كل الفريق', hint: membersLoading ? translate('بنحمّل...') : arCount(members.length, AR.member), Icon: Users },
    { value: 'teams', title: 'فرق داخلية', hint: teamsLoading ? translate('بنحمّل...') : selectedTeamsValid.length ? translate('اتحدد {p0}', { p0: arCount(selectedTeamsValid.length, AR.teamGen) }) : teams.length ? arCount(teams.length, AR.team) : translate('مفيش فرق لسه'), Icon: UsersRound },
    { value: 'specific', title: 'أعضاء محددين', hint: selectedValid.length ? translate('اتحدد {p0}', { p0: arCount(selectedValid.length, AR.memberGen) }) : translate('اختار بالاسم'), Icon: UserCheck },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("تكليف مهمة جديدة")}
      subtitle={translate("حدّد المهمة وموعدها واختار مين هينفذها.")}
      icon={<CheckSquare size={20} />}
      maxWidth="xl"
      dirty={isOpen && dirty}
      footer={
        <div className="grid gap-2.5 sm:flex sm:items-center sm:justify-between sm:gap-4">
          <p className={`text-xs font-bold leading-5 ${!membersLoading && assigneeCount === 0 ? 'text-[var(--danger)]' : 'text-[var(--text-muted)]'}`} aria-live="polite">{summary}</p>
          <div className="grid grid-cols-[auto_1fr] gap-2 sm:flex sm:shrink-0">
            <Button type="button" variant="secondary" onClick={onClose}>{translate("إلغاء")}</Button>
            <Button type="submit" form={formId} isLoading={create.isPending} loadingText={translate("بنعمل...")} disabled={membersLoading}>{translate("اعمل المهمة")}</Button>
          </div>
        </div>
      }
    >
      <form id={formId} onSubmit={(event) => void submit(event)} noValidate className="grid gap-5">
        {serverError && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-bold leading-6 text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100">
            <AlertCircle size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
            <span>{serverError}</span>
          </div>
        )}
        {errorCount > 0 && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-[var(--danger)]/40 bg-[var(--surface-2)] p-3 text-sm font-bold leading-6 text-[var(--text)]">
            <AlertCircle size={18} className="mt-0.5 shrink-0 text-[var(--danger)]" aria-hidden="true" />
            <span>{translate('فيه {p0} أخطاء محتاجة تصحيح قبل ما نعمل المهمة.', { p0: errorCount })}</span>
          </div>
        )}

        {/* العنوان */}
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={ids.title} className="text-sm font-bold">{translate("عنوان المهمة ")}<span className="text-[var(--danger)]" aria-hidden="true">*</span>
            </label>
            <span className={`text-xs tabular-nums ${title.length >= TITLE_MAX - 10 ? 'font-bold text-amber-700 dark:text-amber-300' : 'text-[var(--text-muted)]'}`}>{title.length}/{TITLE_MAX}</span>
          </div>
          <input
            id={ids.title}
            data-autofocus
            value={title}
            maxLength={TITLE_MAX}
            autoComplete="off"
            enterKeyHint="next"
            onChange={(event) => setTitle(event.target.value)}
            placeholder={translate("مثال: تجهيز تصاميم حملة نوفمبر")}
            aria-required="true"
            aria-invalid={Boolean(errors.title) || undefined}
            aria-describedby={errors.title ? ids.titleError : undefined}
            className={`min-h-12 ${fieldClass(Boolean(errors.title))}`}
          />
          {errors.title && <FieldError id={ids.titleError}>{errors.title}</FieldError>}
        </div>

        {/* التفاصيل */}
        <div className="grid gap-1.5">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={ids.description} className="text-sm font-bold">{translate("التفاصيل ")}<span className="text-xs font-medium text-[var(--text-muted)]">{translate("(اختياري)")}</span>
            </label>
            {description.length > 0 && <span className="text-xs tabular-nums text-[var(--text-muted)]">{description.length}/{DESC_MAX}</span>}
          </div>
          <textarea
            id={ids.description}
            rows={3}
            value={description}
            maxLength={DESC_MAX}
            onChange={(event) => setDescription(event.target.value)}
            placeholder={translate("اكتب المطلوب بالضبط، والروابط المرجعية، ومعايير القبول...")}
            className={`min-h-24 resize-y py-2.5 leading-7 ${fieldClass(false)}`}
          />
        </div>

        {/* الموعد النهائي */}
        <div className="grid gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <label htmlFor={ids.deadline} className="text-sm font-bold">{translate("الموعد النهائي ")}<span className="text-xs font-medium text-[var(--text-muted)]">{translate("(اختياري)")}</span>
            </label>
          </div>
          <div className="flex flex-wrap gap-2" role="group" aria-label={translate("اختار الموعد النهائي بسرعة")}>
            {QUICK_DEADLINES.map((option) => {
              const value = option.days === null ? '' : addDaysISO(option.days);
              const active = deadline === value;
              return (
                <button
                  key={option.label}
                  type="button"
                  aria-pressed={active}
                  onClick={() => { setDeadline(value); if (!value) setDeadlineTime(''); }}
                  className={`min-h-11 rounded-full border px-3.5 text-xs font-bold transition-colors ${active ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)] hover:text-primary dark:hover:text-link'}`}
                >
                  {translate(option.label)}
                </button>
              );
            })}
          </div>
          <div className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] gap-2 sm:max-w-md">
            <input
              id={ids.deadline}
              type="date"
              lang={locale}
              min={today}
              value={deadline}
              onChange={(event) => { setDeadline(event.target.value); if (!event.target.value) setDeadlineTime(''); }}
              aria-invalid={Boolean(errors.deadline) || undefined}
              aria-describedby={errors.deadline ? `${ids.deadlineError} ${ids.deadlineFormat}` : `${ids.deadlineFormat} ${ids.deadlineHint}`}
              className={`min-h-11 ${fieldClass(Boolean(errors.deadline))}`}
            />
            <div className="relative">
              <label htmlFor={ids.time} className="sr-only">{translate("وقت التسليم (اختياري)")}</label>
              <input
                id={ids.time}
                type="time"
                lang={locale}
                step={300}
                value={deadlineTime}
                disabled={!deadline}
                onChange={(event) => setDeadlineTime(event.target.value)}
                aria-describedby={ids.deadlineHint}
                className={`min-h-11 disabled:cursor-not-allowed disabled:opacity-50 ${fieldClass(Boolean(errors.deadline) && Boolean(deadlineTime))}`}
              />
            </div>
          </div>
          <p id={ids.deadlineFormat} className="text-xs leading-5 text-[var(--text-muted)]">{translate('صيغة حقل التاريخ: يوم/شهر/سنة — والموعد بيتحفظ ويظهر بالعربي كامل تحت.')}</p>
          {deadline && (
            <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={translate("اختار وقت التسليم بسرعة")}>
              {[{ label: 'آخر النهار', value: '' }, { label: '12 الضهر', value: '12:00' }, { label: '6 المسا', value: '18:00' }, { label: '9 بالليل', value: '21:00' }].map((option) => {
                const active = deadlineTime === option.value;
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDeadlineTime(option.value)}
                    className={`min-h-11 rounded-full border px-3 text-xs font-bold transition-colors ${active ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-primary dark:text-link' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)] hover:text-primary dark:hover:text-link'}`}
                  >
                    {translate(option.label)}
                  </button>
                );
              })}
            </div>
          )}
          {errors.deadline
            ? <FieldError id={ids.deadlineError}>{errors.deadline}</FieldError>
            : <p id={ids.deadlineHint} className="text-xs leading-5 text-[var(--text-muted)]">{deadline ? deadlineHint(deadline, deadlineTime) : translate("من غير موعد نهائي — المهمة مش هتظهر متأخرة.")}</p>}
        </div>

        {/* البونص */}
        <div className="grid gap-2">
          <label htmlFor={ids.bonus} className="flex items-center gap-1.5 text-sm font-bold">
            <Gift size={16} className="text-amber-600 dark:text-amber-300" aria-hidden="true" />{translate("بونص المهمة ")}<span className="text-xs font-medium text-[var(--text-muted)]">{translate("(اختياري)")}</span>
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label={translate("اختيار سريع للبونص")}>
              {QUICK_BONUS.map((value) => {
                const active = parseBonus(bonusInput) === value;
                return (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setBonusInput(String(value))}
                    className={`min-h-11 min-w-12 rounded-full border px-3 font-mono text-xs font-black tabular-nums transition-colors ${active ? 'border-amber-500 bg-amber-500 text-amber-950 dark:border-amber-400 dark:bg-amber-400 dark:text-amber-950' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-amber-500 hover:text-amber-700 dark:hover:text-amber-300'}`}
                  >
                    {value === 0 ? translate("بدون") : formatSigned(value)}
                  </button>
                );
              })}
            </div>
            <input
              id={ids.bonus}
              type="number"
              inputMode="numeric"
              min={0}
              max={BONUS_MAX}
              step={1}
              value={bonusInput}
              onChange={(event) => setBonusInput(event.target.value)}
              aria-invalid={Boolean(errors.bonus) || undefined}
              aria-describedby={errors.bonus ? ids.bonusError : ids.bonusHint}
              aria-label={translate("قيمة بونص مخصصة من 0 لـ {p0}", {p0: (BONUS_MAX)})}
              className={`min-h-11 !w-24 shrink-0 text-center font-mono tabular-nums ${fieldClass(Boolean(errors.bonus))}`}
            />
          </div>
          {errors.bonus
            ? <FieldError id={ids.bonusError}>{errors.bonus}</FieldError>
            : <p id={ids.bonusHint} className="text-xs leading-5 text-[var(--text-muted)]">
                {parseBonus(bonusInput) > 0
                  ? translate("كل عضو هياخد {p0} بونص تلقائيًا لما تسليمه يتعتمد، وهيظهر في الترتيب.", {p0: (formatSigned(parseBonus(bonusInput)))})
                  : translate("من غير بونص — العضو هياخد نقاط الاعتماد العادية بس.")}
              </p>}
        </div>

        <section className="task-assignment-whatsapp grid min-w-0 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-3 sm:p-4">
          <Switch id={`${formId}-whatsapp`} label={translate("ابعت رسالة واتساب للمكلّفين")} description={translate("تقدر تعدّل نص الرسالة قبل إنشاء المهمة.")} checked={sendWhatsApp} onChange={setSendWhatsApp} />
          {sendWhatsApp && <>
            <WhatsAppReadinessNotice readiness={waReadiness} action={translate("المهمة هتتعمل عادي")} />
            <label className="flex min-h-11 cursor-pointer items-center gap-2 text-sm font-semibold"><input type="checkbox" checked={consentConfirmed} onChange={(e) => setConsentConfirmed(e.target.checked)} className="size-5 accent-[var(--primary)]" />{translate(" بأكد موافقة الأعضاء مسبقًا على استلام الرسالة على واتساب.")}</label>
            <MessageComposer kind="task" value={waDraft.template} onChange={waDraft.setTemplate} resetTo={waDraft.baseTemplate} previewValues={taskMessageValues(SAMPLE_MEMBER_NAME, { title: title || translate('عنوان المهمة'), description: description || translate('تفاصيل المهمة هتظهر هنا.'), has_deadline: Boolean(deadline), deadline_date: deadline ? deadlineValue(deadline, deadlineTime) : null, bonus_points: parseBonus(bonusInput) }, brand, portalBaseUrl(), selectedTeamNames)} previewLabel={translate('معاينة (اسم مثال: {p0})', { p0: SAMPLE_MEMBER_NAME })} onSaveAsBase={waDraft.saveAsBase} saving={waDraft.saving} title={translate("نص رسالة واتساب")} modifiedLabel={translate("معدّلة للمهمة دي")} />
          </>}
        </section>

        {/* الإسناد */}
        <fieldset className="grid gap-3" aria-describedby={errors.assignees ? ids.assigneesError : undefined}>
          <legend className="mb-2 text-sm font-bold">{translate("المهمة دي لمين؟ ")}<span className="text-[var(--danger)]" aria-hidden="true">*</span>
          </legend>
          <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
            {modeOptions.map(({ value, title: optionTitle, hint, Icon }) => (
              <label
                key={value}
                className="flex min-h-[4.5rem] min-w-0 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-2 text-center transition-colors hover:border-[var(--primary)] has-[:checked]:border-[var(--primary)] has-[:checked]:bg-[var(--primary-soft)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring sm:min-h-16 sm:flex-row sm:justify-start sm:gap-3 sm:p-3 sm:text-start"
              >
                <input
                  type="radio"
                  name={`${formId}-mode`}
                  value={value}
                  checked={mode === value}
                  onChange={() => setMode(value)}
                  className="sr-only"
                />
                <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-primary dark:text-link sm:size-10" aria-hidden="true"><Icon size={18} /></span>
                <span className="grid w-full min-w-0 leading-5 sm:w-auto">
                  <span className="text-[13px] font-black leading-5 sm:text-sm">{translate(optionTitle)}</span>
                  <span className="truncate text-[11px] text-[var(--text-muted)] sm:text-xs">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {membersLoading ? (
            <div className="grid gap-2 rounded-xl border border-[var(--border)] p-3" aria-busy="true">
              {[0, 1, 2].map((row) => <div key={row} className="h-10 animate-pulse rounded-lg bg-[var(--surface-2)]" />)}
            </div>
          ) : mode === 'teams' ? (
            <div id={ids.teams}>
              <TeamPicker
                teams={teams}
                selected={selectedTeamsValid}
                onChange={setSelectedTeams}
                loading={teamsLoading}
                error={teamsError}
                onRetry={onRetryTeams}
                context="task"
                invalid={Boolean(errors.assignees)}
                describedBy={errors.assignees ? ids.assigneesError : undefined}
              />
            </div>
          ) : mode === 'specific' && members.length > 0 && (
            <div className="grid gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2 sm:p-3">
              <div className="relative">
                <Search size={17} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" aria-hidden="true" />
                <input
                  id={ids.search}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder={translate("دوّر بالاسم أو المحافظة...")}
                  aria-label={translate("دور على عضو")}
                  className={`min-h-11 ps-10 pe-10 ${fieldClass(false)} bg-[var(--surface)]`}
                />
                {query && (
                  <button type="button" onClick={() => setQuery('')} className="absolute inset-y-0 end-1 my-auto grid size-11 min-h-0 min-w-0 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)]" aria-label={translate("امسح البحث")}>
                    <X size={16} aria-hidden="true" />
                  </button>
                )}
              </div>
              <div className="flex items-center justify-between gap-2 px-1">
                <span className="text-xs font-bold text-[var(--text-muted)]" aria-live="polite">
                  {selectedValid.length ? translate("المحدد: {p0} من {p1}", {p0: (selectedValid.length), p1: (members.length)}) : translate("{p0} في الفريق", {p0: (arCount(members.length, AR.member))})}
                </span>
                <div className="flex gap-1">
                  {filteredIds.length > 0 && (
                    <button type="button" onClick={toggleAllFiltered} className="min-h-11 rounded-lg px-2.5 text-xs font-bold text-primary dark:text-link hover:bg-[var(--primary-soft)]">
                      {allFilteredSelected ? translate("شيل تحديد الظاهر") : query ? translate("حدد نتائج البحث") : translate("حدد الكل")}
                    </button>
                  )}
                  {selectedValid.length > 0 && !allFilteredSelected && (
                    <button type="button" onClick={() => setSelected([])} className="min-h-11 rounded-lg px-2.5 text-xs font-bold text-[var(--text-muted)] hover:bg-[var(--surface-2)]">{translate("امسح الاختيار")}</button>
                  )}
                </div>
              </div>
              <ul className="grid max-h-64 gap-1 overflow-y-auto overscroll-contain pe-1" aria-label={translate("أعضاء الفريق")}>
                {filtered.length === 0 && (
                  <li className="rounded-lg p-4 text-center text-sm text-[var(--text-muted)]">{translate("مفيش عضو مطابق لـ «")}{query}».</li>
                )}
                {filtered.map((member) => {
                  const id = String(member.id);
                  const checked = selectedValid.includes(id);
                  return (
                    <li key={id}>
                      <label className={`flex min-h-12 cursor-pointer items-center gap-3 rounded-lg border px-2.5 py-1.5 transition-colors ${checked ? 'border-[var(--primary)] bg-[var(--primary-soft)]' : 'border-transparent hover:bg-[var(--surface-2)]'}`}>
                        <input type="checkbox" checked={checked} onChange={() => toggleMember(id)} className="size-[18px] shrink-0 cursor-pointer" />
                        <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[var(--surface-2)] text-xs font-black text-primary dark:text-link" aria-hidden="true">{initialsOf(member.full_name)}</span>
                        <span className="grid min-w-0 flex-1 leading-5">
                          <span className="break-words text-sm font-bold [overflow-wrap:anywhere]" dir="auto">{member.full_name}</span>
                          {member.residence && <span className="break-words text-xs text-[var(--text-muted)]">{member.residence}</span>}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
          {errors.assignees && <FieldError id={ids.assigneesError}>{errors.assignees}</FieldError>}
        </fieldset>
      </form>
    </Modal>
  );
}
