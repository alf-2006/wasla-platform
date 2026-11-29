import { translate, localeDirection, useLocale } from '../../../i18n';
import { useState, useEffect, useMemo, useRef } from 'react';
import { Users, User, Send, AlertCircle, UsersRound } from 'lucide-react';
import AnnouncementsAPI from '../../../lib/api/announcements';
import { supabase } from '../../../lib/supabase/client';
import type { Announcement, AnnouncementInsert, AnnouncementPriority } from '../../../types/db';
import { sendWhatsAppAnnouncement, type WhatsAppMediaRef } from '../../whatsapp/api';
import { sendPushNotification } from '../../../lib/api/push';
import { Button } from '../../../components/ui/Button';
import { Modal } from '../../../components/ui/Modal';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { QuickDateField } from '../../../components/ui/QuickDateField';
import { toast } from '../../../store/toast';
import { useInternalTeams } from '../../teams/api';
import { TeamPicker } from '../../teams/TeamPicker';
import { buildTeamsWithMembers, formatTeamList, unionTeamMemberIds } from '../../teams/teamUtils';
import { AR, arCount } from '../../../lib/arabic';
import { APP_TIME_ZONE, combineLocalDateTime } from '../../../lib/dateUtils';
import { usePlatform } from '../../platform/store';
import { MessageComposer } from '../../messages/MessageComposer';
import { announcementMessageValues } from '../../messages/messageTemplate';
import { messageBrandOf, portalBaseUrl, SAMPLE_MEMBER_NAME } from '../../messages/preview';
import { useTemplateDraft } from '../../messages/useTemplateDraft';
import { useWhatsAppReadiness } from '../../whatsapp/useWhatsAppReadiness';
import { WhatsAppReadinessNotice } from '../../whatsapp/WhatsAppReadinessNotice';
import { WhatsAppGroupPicker } from '../../whatsapp/WhatsAppGroupPicker';
import { WhatsAppMediaAttachment } from '../../whatsapp/WhatsAppMediaAttachment';

type AudienceMode = 'all' | 'teams' | 'specific';

interface CreateAnnouncementModalProps {
  onClose: () => void;
  onSuccess: () => void;
  /** إعلان موجود — عند تمريره يعمل النموذج في وضع التعديل. */
  announcement?: Announcement;
}

const TITLE_MAX = 200;
const CONTENT_MAX = 4000;

/** يحوّل لحظة ISO إلى قيمة wall-clock بتوقيت القاهرة (YYYY-MM-DDTHH:mm) لحقل التاريخ. */
function toCairoWallClock(iso: string): string {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: APP_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date(iso));
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  const hour = values.hour === '24' ? '00' : values.hour;
  return `${values.year}-${values.month}-${values.day}T${hour}:${values.minute}`;
}

const fieldLabel = 'grid gap-2 text-sm font-semibold text-[var(--text-2)]';
const fieldInput =
  'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] transition-colors placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:bg-[var(--surface)] focus:outline-none focus:ring-2 focus:ring-[var(--primary)]/15';
const checkInput = 'size-5 shrink-0 accent-[var(--primary)]';

export default function CreateAnnouncementModal({
  onClose,
  onSuccess,
  announcement,
}: CreateAnnouncementModalProps) {
  useLocale();
  const editingAudience = announcement?.target_audience;
  const initialAudienceMode: AudienceMode = editingAudience?.type === 'specific'
    ? (editingAudience.team_ids && editingAudience.team_ids.length > 0 ? 'teams' : 'specific')
    : 'all';
  const [formData, setFormData] = useState<AnnouncementInsert>(() => (announcement ? {
    title: announcement.title,
    content: announcement.content,
    target_audience: announcement.target_audience,
    priority: announcement.priority,
    send_push: announcement.send_push,
    send_whatsapp: announcement.send_whatsapp,
    expires_at: announcement.expires_at ? toCairoWallClock(announcement.expires_at) : null,
    is_active: announcement.is_active,
    created_by: announcement.created_by ?? null,
  } : {
    title: '',
    content: '',
    target_audience: { type: 'all' },
    priority: 'normal',
    send_push: true,
    send_whatsapp: false,
    expires_at: null,
    is_active: true,
    created_by: null
  }));

  const [members, setMembers] = useState<Array<{ id: number; full_name: string; email: string; residence: string | null }>>([]);
  const [selectedMembers, setSelectedMembers] = useState<number[]>(editingAudience?.type === 'specific' ? editingAudience.member_ids ?? [] : []);
  const [memberSearch, setMemberSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingClose, setPendingClose] = useState(false);
  const [membersLoading, setMembersLoading] = useState(false);
  const [membersLoadError, setMembersLoadError] = useState<string | null>(null);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>(initialAudienceMode);
  const [selectedTeams, setSelectedTeams] = useState<number[]>(editingAudience?.type === 'specific' ? editingAudience.team_ids ?? [] : []);
  const [waGroups, setWaGroups] = useState<Array<{ jid: string; name: string }>>([]);
  const [waMedia, setWaMedia] = useState<WhatsAppMediaRef | null>(null);
  const formId = 'create-announcement-form';
  const teamsQuery = useInternalTeams();
  const teams = useMemo(
    () => buildTeamsWithMembers(teamsQuery.data?.teams ?? [], teamsQuery.data?.memberships ?? [], members),
    [teamsQuery.data, members],
  );
  const selectedTeamsValid = selectedTeams.filter((id) => teams.some((team) => team.id === id));
  const teamMemberIds = unionTeamMemberIds(teams, selectedTeamsValid);
  const brand = messageBrandOf(usePlatform());
  const waDraft = useTemplateDraft('announcement', formData.send_whatsapp);
  const waReadiness = useWhatsAppReadiness(formData.send_whatsapp);
  // مقارنة بلقطة أولية: تعمل في وضع الإنشاء ووضع التعديل (تعديل إعلان موجود لا يبدأ "متسخاً").
  const initialDirtyRef = useRef(JSON.stringify({ formData, audienceMode, selectedMembers, selectedTeams }));
  const isDirty = JSON.stringify({ formData, audienceMode, selectedMembers, selectedTeams }) !== initialDirtyRef.current
    || waGroups.length > 0
    || Boolean(waMedia)
    || waDraft.customized;
  // المعاينة باسم أول مستلم فعلي لو معروف، غير كده باسم مثال
  const previewMemberId = audienceMode === 'specific' ? selectedMembers[0] : audienceMode === 'teams' ? teamMemberIds[0] : undefined;
  const previewMember = previewMemberId ? members.find((m) => m.id === previewMemberId) : undefined;
  const previewValues = announcementMessageValues(
    previewMember?.full_name ?? SAMPLE_MEMBER_NAME,
    { title: formData.title.trim() || 'عنوان الإعلان', content: formData.content.trim() || 'نص الإعلان هيظهر هنا.', priority: formData.priority },
    brand,
    portalBaseUrl(),
  );

  // جلب قائمة الأعضاء عند اختيار "أعضاء محددين" أو "فرق داخلية" (لأسماء المسؤولين)
  const loadMembers = async () => {
    if (audienceMode === 'all' || members.length > 0) return;

    try {
      setMembersLoading(true);
      setMembersLoadError(null);
      const { data, error: membersError } = await supabase
        .from('members')
        .select('id, full_name, email, residence')
        .order('full_name');

      if (membersError) throw membersError;
      setMembers(data ?? []);
    } catch (err) {
      setMembersLoadError(err instanceof Error ? err.message : translate('معرفناش نحمّل الأعضاء. جرّب تاني.'));
    } finally {
      setMembersLoading(false);
    }
  };

  useEffect(() => {
    void loadMembers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audienceMode]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (loading) return;

    if (!formData.title.trim() || !formData.content.trim()) {
      setError(translate("اكتب كل البيانات المطلوبة"));
      return;
    }

    if (audienceMode === 'specific' && selectedMembers.length === 0) {
      setError(translate("اختار عضو واحد على الأقل"));
      return;
    }
    if (audienceMode === 'teams' && selectedTeamsValid.length === 0) {
      setError(teams.length ? translate("اختار فريق واحد على الأقل") : translate("مفيش فرق داخلية لسه — اعمل فريق الأول أو اختار أعضاء بالاسم."));
      return;
    }
    if (audienceMode === 'teams' && teamMemberIds.length === 0) {
      setError(translate("الفرق اللي اخترتها لسه مفيهاش أعضاء — ضيف أعضاء للفريق الأول."));
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const dataToSubmit: AnnouncementInsert = {
        ...formData,
        // الفرق: الخادم (0026) يوسّع team_ids لأعضاء ويضيف أي عضو ينضم بعدين
        target_audience: audienceMode === 'specific'
          ? { type: 'specific', member_ids: selectedMembers }
          : audienceMode === 'teams'
            ? { type: 'specific', member_ids: teamMemberIds, team_ids: selectedTeamsValid }
            : { type: 'all' },
        // تاريخ الانتهاء يُرسل لحظة ISO بتوقيت القاهرة بدل wall-clock بلا إزاحة
        expires_at: formData.expires_at
          ? combineLocalDateTime(formData.expires_at.slice(0, 10), formData.expires_at.slice(11, 16) || '23:59')
          : null
      };

      if (announcement) {
        await AnnouncementsAPI.updateAnnouncement(announcement.id, dataToSubmit);
        toast.success(translate("الإعلان اتحدّث."));
        onSuccess();
        return;
      }

      const created = await AnnouncementsAPI.createAnnouncement(dataToSubmit);
      // نعتمد على الصف الراجع من الخادم (ممكن يضيف أعضاء فرق مش ظاهرين عند العميل)
      const createdAudience = created.target_audience ?? dataToSubmit.target_audience;
      let mIds = createdAudience.type === 'specific'
        ? (Array.isArray(createdAudience.member_ids) ? createdAudience.member_ids.map(Number).filter((id) => Number.isInteger(id) && id > 0) : selectedMembers)
        : members.map(m => m.id);
      if (dataToSubmit.target_audience.type !== 'specific' && mIds.length === 0) {
        // قائمة الأعضاء لا تُحمّل في وضع "الكل" — اجلب المعرفات للـ Push فقط
        try {
          const { data: allMembers, error: allMembersError } = await supabase.from('members').select('id').limit(500);
          if (allMembersError) throw allMembersError;
          mIds = (allMembers ?? []).map((m: { id: number }) => m.id);
        } catch {
          mIds = [];
        }
        if (mIds.length === 0) {
          throw new Error(translate("معرفناش نحدد الأعضاء اللي هيوصلهم الإعلان (القائمة فاضية) — اعمل إعادة تحميل للصفحة وجرّب تاني."));
        }
      }

      if (dataToSubmit.send_push) {
        try {
          // push-notify حدها 50 عضو للطلب — نقسم الدفعات ونجمع النتيجة
          // (الدالة تُرجع 200 حتى مع sent=0، فلا بد من قراءة الأرقام لا الاكتفاء بعدم الخطأ)
          let pushSent = 0;
          let pushFailed = 0;
          let pushNote = '';
          for (let i = 0; i < mIds.length; i += 50) {
            const chunk = mIds.slice(i, i + 50);
            const res = await sendPushNotification(translate("إعلان جديد: {p0}", { p0: dataToSubmit.title }), dataToSubmit.content.substring(0, 140), chunk, '/portal', `ann_${created.id}`) as { sent?: number; failed?: number; message?: string } | null;
            pushSent += Number(res?.sent ?? 0);
            pushFailed += Number(res?.failed ?? 0);
            if (typeof res?.message === 'string' && res.message && !pushNote) pushNote = res.message;
          }
          if (pushSent > 0 && pushFailed === 0) {
            toast.success(translate("الإشعار الفوري وصل لـ {p0} عضو.", {p0: (pushSent)}));
          } else if (pushSent > 0) {
            toast.warning(translate("الإشعار الفوري وصل لـ {p0} عضو ومجاش لـ {p1}.", {p0: (pushSent), p1: (pushFailed)}));
          } else if (pushFailed > 0) {
            toast.error(translate("الإشعار الفوري موصلش لأي عضو ({p0}). {p1}", {p0: (pushFailed), p1: (pushNote)}));
          } else {
            toast.warning(pushNote || translate("مفيش أعضاء مفعّلين للإشعارات الفورية — اطلب من الأعضاء يفعّلوها من بوابتهم وبعدين ابعت الإعلان تاني."));
          }
        } catch (pushErr) {
          toast.error(translate("الإشعارات ما اتبعتتش: {p0}", { p0: ((pushErr instanceof Error ? pushErr.message : '')) }));
        }
      }

      if (dataToSubmit.send_whatsapp) {
        try {
          const waResult = await sendWhatsAppAnnouncement(created.id, mIds, waDraft.message, {
            groups: waGroups,
            media: waMedia,
            async: mIds.length + waGroups.length > 3,
          });
          const sent = waResult?.sent ?? 0;
          const failed = waResult?.failed ?? 0;
          const waErrors = Array.isArray(waResult?.errors) ? waResult.errors.slice(0, 10) : [];
          // وثّق نتيجة الإرسال على صف الإعلان حتى تظهر في "الإحصائيات" لاحقاً
          try {
            await AnnouncementsAPI.updateAnnouncement(created.id, {
              whatsapp_sent_at: new Date().toISOString(),
              whatsapp_sent_count: sent,
              whatsapp_errors: waErrors,
            } as Partial<AnnouncementInsert>);
          } catch {
            // توثيق النتيجة ثانوي — لا يحجب رسالة النتيجة نفسها
          }
          if (waResult?.queued) {
            toast.success(translate("الإعلان اتنشر، وحملة واتساب دخلت طابور الإرسال الآمن ({p0} مستلم). تابعها من صفحة واتساب.", { p0: waResult.total ?? (mIds.length + waGroups.length) }));
          } else if (sent > 0 && failed === 0) {
            toast.success(translate("الإعلان اتم نشره واتبعث على واتساب لـ {p0} عضو بنجاح.", {p0: (sent)}));
          } else if (sent > 0) {
            toast.warning(translate("الإعلان اتم نشره، وواتساب وصل لـ {p0} عضو ومجاش لـ {p1}. راجع \"الإحصائيات\" للتفاصيل: {p2}", {p0: (sent), p1: (failed), p2: (waErrors.slice(0, 2).join('؛ '))}));
          } else {
            toast.error(translate("الإعلان اتم نشره، بس رسالة الواتساب موصلتش لأي عضو (فشل {p0}). السبب: {p1}", {p0: (failed), p1: (waErrors.slice(0, 2).join('؛ ') || 'مش معروف — راجع اتصال الواتساب وأرقام التليفونات.')}));
          }
        } catch (whatsappErr) {
          toast.error(translate("الإعلان اتم نشره بنجاح، بس حصلت مشكلة وإحنا بنبعت على واتساب: {p0}", { p0: ((whatsappErr instanceof Error ? whatsappErr.message : '')) }));
        }
      } else {
        toast.success(translate("الإعلان اتم نشره بنجاح."));
      }
      onSuccess();
    } catch (err) {
      setError(err instanceof Error ? err.message : translate("حصلت مشكلة مش معروفة"));
    } finally {
      setLoading(false);
    }
  };

  const handleTargetAudienceChange = (mode: AudienceMode) => {
    setAudienceMode(mode);
    setFormData((prev) => ({
      ...prev,
      target_audience: mode === 'all' ? { type: 'all' } : { type: 'specific', member_ids: [] },
    }));
    setSelectedMembers([]);
    setSelectedTeams([]);
    setMemberSearch('');
    setError(null);
  };
  const audienceOptions: Array<{ value: AudienceMode; title: string; hint: string; Icon: typeof Users }> = [
    { value: 'all', title: translate('كل الأعضاء'), hint: translate('الإعلان يوصل للكل'), Icon: Users },
    { value: 'teams', title: translate('فرق داخلية'), hint: teamsQuery.isLoading ? translate('بنحمّل...') : selectedTeamsValid.length ? `${formatTeamList(teams.filter((t) => selectedTeamsValid.includes(t.id)).map((t) => t.name), 1)} · ${arCount(teamMemberIds.length, AR.member)}` : teams.length ? arCount(teams.length, AR.team) : translate('مفيش فرق لسه'), Icon: UsersRound },
    { value: 'specific', title: translate('أعضاء معينين'), hint: selectedMembers.length ? translate('اتحدد {p0}', { p0: arCount(selectedMembers.length, AR.memberGen) }) : translate('اختار بالاسم'), Icon: User },
  ];

  const handleMemberToggle = (memberId: number) => {
    setSelectedMembers(prev =>
      prev.includes(memberId)
        ? prev.filter(id => id !== memberId)
        : [...prev, memberId]
    );
  };

  const visibleMembers = members.filter((m) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return true;
    return m.full_name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
  });

  return (
    <>
    <Modal
      isOpen
      onClose={onClose}
      title={announcement ? translate("تعديل الإعلان") : translate("اعمل إعلان جديد")}
      icon={<Send size={19} />}
      maxWidth="lg"
      dirty={isDirty}
      dirtyMessage={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="secondary" onClick={() => (isDirty ? setPendingClose(true) : onClose())} fullOnMobile>{translate("إلغاء")}</Button>
        <Button type="submit" form={formId} isLoading={loading} loadingText={translate("بنحفظ...")} icon={<Send size={16} aria-hidden="true" />} fullOnMobile>{announcement ? translate("احفظ التعديل") : translate("انشر الإعلان")}</Button>
      </div>}
    >
      <form id={formId} onSubmit={handleSubmit} className="grid gap-5" dir={localeDirection()} noValidate>
        {error && (
          <p className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold leading-6 text-red-900 dark:border-red-800 dark:bg-red-950/50 dark:text-red-100" role="alert">
            <AlertCircle size={20} aria-hidden="true" className="mt-0.5 shrink-0" />
            <span>{error}</span>
          </p>
        )}

        <label className={fieldLabel}>{translate("عنوان الإعلان *")}<input
            type="text"
            value={formData.title}
            onChange={(e) => setFormData(prev => ({ ...prev, title: e.target.value }))}
            className={fieldInput}
            placeholder={translate("اكتب عنوان الإعلان")}
            required
            maxLength={TITLE_MAX}
            aria-describedby="announcement-title-count"
            data-autofocus
          />
          <span id="announcement-title-count" className="text-end text-xs font-semibold tabular-nums text-[var(--text-muted)]">{formData.title.length}/{TITLE_MAX}</span>
        </label>

        <label className={fieldLabel}>{translate("نص الإعلان *")}<textarea
            value={formData.content}
            onChange={(e) => setFormData(prev => ({ ...prev, content: e.target.value }))}
            rows={4}
            className={`${fieldInput} min-h-28 p-3 leading-7`}
            placeholder={translate("اكتب محتوى الإعلان هنا...")}
            required
            maxLength={CONTENT_MAX}
            aria-describedby="announcement-content-count"
          />
          <span id="announcement-content-count" className="text-end text-xs font-semibold tabular-nums text-[var(--text-muted)]">{formData.content.length}/{CONTENT_MAX}</span>
        </label>

        <label className={fieldLabel}>{translate("درجة الأولوية")}<select
            value={formData.priority}
            onChange={(e) => setFormData((prev) => ({ ...prev, priority: e.target.value as AnnouncementPriority }))}
            className={fieldInput}
          >
            <option value="low">{translate("منخفضة")}</option>
            <option value="normal">{translate("عادية")}</option>
            <option value="high">{translate("عالية")}</option>
            <option value="urgent">{translate("عاجلة")}</option>
          </select>
        </label>

        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold text-[var(--text-2)]">{translate("الجمهور المستهدف")}</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {audienceOptions.map(({ value, title, hint, Icon }) => (
              <label
                key={value}
                className="flex min-h-14 min-w-0 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 transition-colors hover:border-[var(--primary)] has-[:checked]:border-[var(--primary)] has-[:checked]:bg-[var(--primary-soft)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring"
              >
                <input type="radio" name="audience" value={value} checked={audienceMode === value} onChange={() => handleTargetAudienceChange(value)} className="sr-only" />
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--surface-2)] text-primary dark:text-link" aria-hidden="true"><Icon size={18} /></span>
                <span className="grid min-w-0 leading-5">
                  <span className="text-sm font-bold text-[var(--text)]">{title}</span>
                  <span className="truncate text-xs text-[var(--text-2)]">{hint}</span>
                </span>
              </label>
            ))}
          </div>

          {audienceMode === 'teams' && (
            <TeamPicker
              teams={teams}
              selected={selectedTeamsValid}
              onChange={setSelectedTeams}
              loading={teamsQuery.isLoading}
              error={teamsQuery.isError ? 'معرفناش نحمّل الفرق الداخلية.' : null}
              onRetry={() => { void teamsQuery.refetch(); }}
              context="announcement"
            />
          )}

          {audienceMode === 'specific' && (
            <div className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
              <label className="block">
                <span className="sr-only">{translate("دور على عضو")}</span>
                <input
                  type="search"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder={translate("دور بالاسم أو الإيميل...")}
                  className={fieldInput}
                />
              </label>
              {membersLoading ? (
                <p className="py-4 text-center text-sm text-[var(--text-muted)]" role="status">{translate("بنحمّل الأعضاء...")}</p>
              ) : membersLoadError ? (
                <div className="grid gap-2 rounded-xl border border-[var(--border)] p-3">
                  <p className="break-words text-sm text-[var(--danger)]" role="alert">{membersLoadError}</p>
                  <Button type="button" variant="secondary" onClick={() => void loadMembers()}>{translate("إعادة تحميل الأعضاء")}</Button>
                </div>
              ) : members.length === 0 ? (
                <p className="py-4 text-center text-sm text-[var(--text-muted)]">{translate("مفيش أعضاء متاحين")}</p>
              ) : (
                <div className="grid gap-1">
                  <p className="border-b border-[var(--border)] pb-2 text-sm font-semibold text-[var(--text-2)]">{translate("اختار الأعضاء (")}{selectedMembers.length}{translate(" متحدد)")}</p>
                  <div
                    className="grid max-h-60 gap-1 overflow-y-auto rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
                    role="region"
                    aria-label={translate("قائمة الأعضاء")}
                    tabIndex={0}
                  >
                    {visibleMembers.map((member) => (
                      <label
                        key={member.id}
                        className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-2 transition-colors hover:bg-[var(--surface)]"
                      >
                        <input
                          type="checkbox"
                          checked={selectedMembers.includes(member.id)}
                          onChange={() => handleMemberToggle(member.id)}
                          className={checkInput}
                          aria-label={translate("اختار {p0}", {p0: (member.full_name)})}
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block break-words font-semibold text-[var(--text)] [overflow-wrap:anywhere]">{member.full_name}</span>
                          <span className="block truncate text-sm text-[var(--text-muted)]">
                            <span className="block truncate" dir="ltr">{member.email}</span>
                            {member.residence && <span className="block truncate text-xs" dir="rtl">{member.residence}</span>}
                          </span>
                        </span>
                      </label>
                    ))}
                    {visibleMembers.length === 0 && (
                      <p className="py-4 text-center text-sm text-[var(--text-muted)]">{translate("مفيش نتائج مطابقة للبحث.")}</p>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}
        </fieldset>

        <fieldset className="grid gap-3">
          <legend className="text-sm font-semibold text-[var(--text-2)]">{translate("طرق الإرسال")}</legend>
          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm font-semibold transition-colors hover:bg-[var(--surface-2)]">
            <input
              type="checkbox"
              checked={formData.send_push}
              onChange={(e) => setFormData(prev => ({ ...prev, send_push: e.target.checked }))}
              className={checkInput}
            />{translate("إشعار فوري في التطبيق")}</label>

          <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3 text-sm font-semibold transition-colors hover:bg-[var(--surface-2)]">
            <input
              type="checkbox"
              checked={formData.send_whatsapp}
              onChange={(e) => setFormData(prev => ({ ...prev, send_whatsapp: e.target.checked }))}
              className={checkInput}
            />{translate("رسالة واتساب")}</label>

          {formData.send_whatsapp && (
            <div className="grid min-w-0 gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 sm:p-4">
              <WhatsAppReadinessNotice readiness={waReadiness} action={translate("الإعلان هيتنشر عادي")} />
              <WhatsAppGroupPicker
                enabled={waReadiness.ready}
                selectedJids={waGroups.map((g) => g.jid)}
                onChange={setWaGroups}
              />
              <WhatsAppMediaAttachment
                value={waMedia}
                onChange={setWaMedia}
                disabled={loading}
              />
              <MessageComposer
                kind="announcement"
                value={waDraft.template}
                onChange={waDraft.setTemplate}
                previewValues={previewValues}
                previewLabel={previewMember ? translate("معاينة لـ {p0}", { p0: previewMember.full_name }) : translate("معاينة (اسم مثال: {p0})", { p0: SAMPLE_MEMBER_NAME })}
                resetTo={waDraft.baseTemplate}
                onSaveAsBase={waDraft.saveAsBase}
                saving={waDraft.saving}
                title={translate("نص رسالة واتساب")}
                modifiedLabel={translate("معدّلة للإعلان ده")}
                aiContext={{ title: formData.title, details: formData.content }}
              />
              <p className="text-xs leading-5 text-[var(--text-muted)]">{translate("كل عضو هيوصله نفس النص باسمه. التعديل هنا للإعلان ده بس — القالب الأساسي بيتغير من الإعدادات أو من «احفظه كقالب أساسي».")}</p>
            </div>
          )}
        </fieldset>

        <QuickDateField
          id="announcement-expires-at"
          label={translate("تاريخ انتهاء الصلاحية (اختياري)")}
          value={formData.expires_at || ''}
          onChange={(value) => setFormData((prev) => ({ ...prev, expires_at: value || null }))}
          mode="datetime"
          defaultTime="23:59"
          hint={translate("سيبه فاضي لو الإعلان دائم")}
        />
      </form>
    </Modal>
    <ConfirmDialog
      isOpen={pendingClose}
      onClose={() => setPendingClose(false)}
      onConfirm={() => { setPendingClose(false); onClose(); }}
      title={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      confirmLabel={translate("اقفل من غير حفظ")}
      cancelLabel={translate("كمّل التعديل")}
    />
    </>
  );
}
