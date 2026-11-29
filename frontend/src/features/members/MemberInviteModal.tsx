import { getLocale, translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useEffect, useState } from 'react';
import { Check, Clock, Copy, KeyRound, Link2, ShieldCheck, Trash2 } from 'lucide-react';
import {
  useCreateMemberInvite,
  usePendingMemberInvites,
  useRevokeMemberInvite,
} from './memberInviteApi';
import type { CreatedMemberInvite } from './memberInviteApi';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { ErrorState } from '../../components/ui/ErrorState';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';
import { getPlatformSettings } from '../platform/store';

interface Props {
  isOpen: boolean;
  onClose: () => void;
}

const EXPIRY_OPTIONS = [
  { hours: 24, label: 'يوم واحد (24 ساعة)' },
  { hours: 72, label: '3 أيام' },
  { hours: 168, label: '7 أيام (الافتراضي)' },
  { hours: 720, label: '30 يوماً' },
] as const;

export function MemberInviteModal({ isOpen, onClose }: Props) {
  useLocale();
  const createInvite = useCreateMemberInvite();
  const pendingInvites = usePendingMemberInvites();
  const revokeInvite = useRevokeMemberInvite();

  const [note, setNote] = useState('');
  const [expiresInHours, setExpiresInHours] = useState<number>(168);
  const [createdInvite, setCreatedInvite] = useState<CreatedMemberInvite | null>(null);
  const [copiedType, setCopiedType] = useState<'url' | 'msg' | null>(null);
  const [error, setError] = useState('');
  const formId = 'member-invite-form';

  useEffect(() => {
    if (isOpen) return;
    setNote('');
    setExpiresInHours(168);
    setCreatedInvite(null);
    setCopiedType(null);
    setError('');
  }, [isOpen]);

  const handleGenerate = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    setCopiedType(null);

    try {
      const result = await createInvite.mutateAsync({
        note,
        expiresInHours,
      });
      setCreatedInvite(result);
      setNote('');
      toast.success(translate("تم توليد رابط التسجيل المحمي بنجاح."));
    } catch (cause) {
      setError(handleSupabaseError(cause).message);
    }
  };

  const copyText = async (text: string, type: 'url' | 'msg') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      toast.success(type === 'url' ? translate("تم نسخ الرابط.") : translate("تم نسخ رسالة الدعوة الجاهزة."));
      window.setTimeout(() => setCopiedType(null), 2500);
    } catch {
      toast.error(translate("معرفناش ننسخ تلقائياً — انسخ الرابط يدوياً من المربع."));
    }
  };

  const handleCopyInviteMessage = (invite: CreatedMemberInvite) => {
    const team = getPlatformSettings().team_name;
    const greeting = invite.note ? `أهلاً بك (${invite.note}) في ${team}،` : `أهلاً بك في ${team}،`;
    const message = [
      greeting,
      'ده رابط تسجيل محمي وخاص بيك عشان تسجّل بياناتك الكاملة في النظام بنفسك:',
      invite.url,
      'ملحوظة: الرابط ده صالح للاستخدام مرة واحدة فقط وبيقفل تلقائياً فور حفظ بياناتك.',
    ].join('\n\n');
    void copyText(message, 'msg');
  };

  const handleRevoke = async (id: number, mode: 'native' | 'fallback') => {
    try {
      await revokeInvite.mutateAsync({ id, mode });
      if (createdInvite?.id === id) {
        setCreatedInvite(null);
      }
      toast.success(translate("تم إلغاء رابط الدعوة فوراً."));
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message);
    }
  };

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(getLocale() === 'en' ? 'en-GB' : 'ar-EG', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const activeList = pendingInvites.data ?? [];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={translate("رابط تسجيل عضو جديد (دعوة محمية)")}
      maxWidth="lg"
      dirty={Boolean(note.trim() || expiresInHours !== 168)}
      footer={(
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose} fullOnMobile>{translate("إغلاق")}</Button>
          {createdInvite ? (
            <>
              <Button
                type="button"
                onClick={() => { void copyText(createdInvite.url, 'url'); }}
                icon={copiedType === 'url' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                fullOnMobile
              >{copiedType === 'url' ? translate("تم نسخ الرابط") : translate("نسخ الرابط فقط")}</Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => handleCopyInviteMessage(createdInvite)}
                icon={copiedType === 'msg' ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />}
                fullOnMobile
              >{copiedType === 'msg' ? translate("تم نسخ الرسالة") : translate("نسخ رسالة دعوة جاهزة للواتساب")}</Button>
            </>
          ) : (
            <Button
              type="submit"
              form={formId}
              isLoading={createInvite.isPending}
              loadingText={translate("بنولّد الرابط المشفر...")}
              icon={<KeyRound size={16} aria-hidden="true" />}
              fullOnMobile
            >{translate("توليد رابط تسجيل عشوائي محمي")}</Button>
          )}
        </div>
      )}
    >
      <div className="grid gap-4" dir={localeDirection()}>
        <div className="flex items-start gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
          <span
            className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link"
            aria-hidden="true"
          >
            <ShieldCheck size={20} />
          </span>
          <div className="min-w-0 text-xs leading-6 text-[var(--text-2)]">
            <p className="font-black text-[var(--text)]">{translate("كيف يعمل رابط التسجيل المحمي؟")}</p>
            <p>{translate("بدل إدخال بيانات العضو يدوياً، النظام يولّد رابطاً طويلاً وعشوائياً مشفراً تبعته للعضو الجديد. بمجرد أن يملأ العضو بياناته (بما فيها الحقول المخصصة مثل نوع الثانوية) ويضغط حفظ، يتم تسجيله في الفريق ويُقفل الرابط نهائياً بحيث لا يمكن استخدامه مرة ثانية.")}</p>
          </div>
        </div>

        <form id={formId} onSubmit={handleGenerate} aria-describedby={error ? 'member-invite-error' : undefined} className="grid gap-3 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
          {error && (
            <p id="member-invite-error" className="rounded-lg border border-red-300 bg-red-50 p-2.5 text-xs font-bold text-red-900" role="alert">
              {error}
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1.5 text-xs font-bold text-[var(--text-2)]">{translate("ملاحظة أو اسم العضو المدعو (اختياري للتنظيم)")}<input
                type="text"
                placeholder={translate("مثال: دعوة لـ أحمد محمد")}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)] transition-colors focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30"
              />
            </label>

            <label className="grid gap-1.5 text-xs font-bold text-[var(--text-2)]">{translate("مدة صلاحية الرابط")}<select
                value={expiresInHours}
                onChange={(e) => setExpiresInHours(Number(e.target.value))}
                className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)] transition-colors focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30"
              >
                {EXPIRY_OPTIONS.map((opt) => (
                  <option key={opt.hours} value={opt.hours}>
                    {translate(opt.label)}
                  </option>
                ))}
              </select>
            </label>
          </div>

        </form>

        {createdInvite && (
          <div className="grid gap-3 rounded-xl border-2 border-[var(--primary)] bg-[var(--primary-soft)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <Link2 size={18} className="text-primary dark:text-link" aria-hidden="true" />
                <span className="min-w-0 break-words text-sm font-black text-[var(--text)]">{translate("الرابط الجاهز للإرسال ")}{createdInvite.note ? `(${createdInvite.note})` : ''}
                </span>
              </div>
              <p className="rounded-md bg-[var(--surface)] px-2 py-1 text-[11px] font-bold leading-5 text-[var(--text-muted)]">
                {translate("صالح لمرة واحدة حتى ")}<bdi dir="auto">{formatDate(createdInvite.expires_at)}</bdi>
              </p>
            </div>

            <div
              dir="ltr"
              tabIndex={0}
              role="region"
              aria-label={translate("رابط الدعوة")}
              className="max-h-24 overflow-y-auto break-all rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3 font-mono text-xs leading-5 text-[var(--text)] select-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              {createdInvite.url}
            </div>

            <p className="text-xs font-bold text-[var(--text-2)]" role="status" aria-live="polite">
              {copiedType === 'url' ? translate("تم نسخ الرابط.") : copiedType === 'msg' ? translate("تم نسخ رسالة الدعوة الجاهزة.") : translate("انسخ الرابط فقط أو انسخ رسالة جاهزة لإرسالها على واتساب.")}
            </p>
          </div>
        )}

        <div className="grid gap-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-[var(--text)]">{translatePlural(activeList.length, {
              ar: { zero: 'مفيش روابط دعوة نشطة', one: 'رابط دعوة نشط واحد', two: 'رابطا دعوة نشطان', few: '{count} روابط دعوة نشطة', many: '{count} رابط دعوة نشط', other: '{count} رابط دعوة نشط' },
              en: { zero: 'No active invite links', one: '1 active invite link', other: '{count} active invite links' },
            })}</h3>
          </div>

          {pendingInvites.isLoading ? (
            <p className="py-3 text-center text-xs text-[var(--text-muted)]">{translate("بنحمّل الروابط النشطة...")}</p>
          ) : pendingInvites.isError ? (
            <ErrorState message={translate("معرفناش نحمّل روابط الدعوة النشطة.")} onRetry={() => void pendingInvites.refetch()} />
          ) : activeList.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] p-4 text-center text-xs text-[var(--text-muted)]">{translate("مفيش روابط دعوة معلقة حالياً. أي رابط تولّده هيظهر هنا لحد ما العضو يسجّل بيه أو تلغيه.")}</div>
          ) : (
            <div
              tabIndex={0}
              role="group"
              aria-label={translate("روابط الدعوة النشطة")}
              className="grid max-h-56 gap-2 overflow-y-auto pr-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]"
            >
              {activeList.map((item) => (
                <div
                  key={`${item.mode}-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-[var(--text)]">
                      {item.note || translate('دعوة عضو جديد (بدون ملاحظة)')}
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-[var(--text-muted)]">
                      <Clock size={13} aria-hidden="true" />
                      <span>{translate("ينتهي في: ")}{formatDate(item.expires_at)}</span>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void handleRevoke(item.id, item.mode);
                    }}
                    disabled={revokeInvite.isPending}
                    className="inline-flex min-h-11 items-center gap-1 rounded-lg border border-[var(--border)] px-2.5 text-xs font-bold text-[var(--danger)] hover:bg-red-50 disabled:opacity-50"
                  >
                    <Trash2 size={14} aria-hidden="true" />{translate("إلغاء الرابط")}</button>
                </div>
              ))}
            </div>
          )}
        </div>

      </div>
    </Modal>
  );
}
