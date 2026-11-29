import { useEffect, useState } from 'react';
import { Award, CheckCircle2, Download, Image as ImageIcon, Send, ShieldCheck, Users } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { usePlatform } from '../platform/store';
import { fileSlug } from '../platform/settings';
import { sendWhatsAppMediaToMember, uploadWhatsAppMedia } from '../whatsapp/api';
import { currentMonthKey, formatMonthLabel } from './monthlyMetrics';
import {
  canvasesToPdfBlob,
  canvasToPngBlob,
  renderCertificateCanvas,
  saveOrShareBlob,
  type CertificateThemeId,
} from './certificateRenderer';
import {
  markCertificateWhatsAppSent,
  useIssueCertificate,
  type MemberCertificateRecord,
} from './certificatesApi';

export interface CertificateTarget {
  memberId: number;
  memberName: string;
  phone: string | null;
  rankIndex?: number;
}

const THEMES: Array<{ id: CertificateThemeId; label: string }> = [
  { id: 'royal', label: 'ملكي (هوية المنصة)' },
  { id: 'emerald', label: 'زمردي فاخر' },
  { id: 'gold', label: 'ذهبي شرفي' },
  { id: 'midnight', label: 'كحلي ليلي' },
];

export function CertificateModal({
  target,
  batchTargets,
  onClose,
}: {
  target: CertificateTarget | null;
  batchTargets?: CertificateTarget[];
  onClose: () => void;
}) {
  const { locale } = useLocale();
  const platform = usePlatform();
  const issueMutation = useIssueCertificate();

  const isBatch = Boolean(batchTargets && batchTargets.length > 0);
  const previewRecipient = target ?? batchTargets?.[0] ?? null;
  const isOpen = Boolean(target || isBatch);

  const [periodLabel, setPeriodLabel] = useState('');
  const [rankTitle, setRankTitle] = useState('');
  const [citation, setCitation] = useState('');
  const [signatureLabel, setSignatureLabel] = useState('');
  const [templateTheme, setTemplateTheme] = useState<CertificateThemeId>('royal');
  const [issuedRecord, setIssuedRecord] = useState<MemberCertificateRecord | null>(null);
  const [previewSrc, setPreviewSrc] = useState<string | null>(null);
  const [busy, setBusy] = useState<'pdf' | 'png' | 'whatsapp' | 'save' | 'batch' | null>(null);
  const [batchProgress, setBatchProgress] = useState<string>('');
  const [dirty, setDirty] = useState(false);
  const handleClose = () => {
    if (busy === null) onClose();
  };

  const defaultRankFor = (rankIndex: number | undefined, monthLabel: string) =>
    rankIndex === 1
      ? (locale === 'en' ? `1st Place — ${monthLabel}` : `المركز الأول — ${monthLabel}`)
      : rankIndex === 2
        ? (locale === 'en' ? `2nd Place — ${monthLabel}` : `المركز الثاني — ${monthLabel}`)
        : rankIndex === 3
          ? (locale === 'en' ? `3rd Place — ${monthLabel}` : `المركز الثالث — ${monthLabel}`)
          : (locale === 'en' ? `Outstanding Member — ${monthLabel}` : `عضو متميز — ${monthLabel}`);

  useEffect(() => {
    if (!previewRecipient) return;
    const monthLabel = formatMonthLabel(currentMonthKey(), locale);
    setPeriodLabel(monthLabel);
    setRankTitle(defaultRankFor(previewRecipient.rankIndex, monthLabel));
    setCitation(
      locale === 'en'
        ? `In recognition of outstanding dedication, reliability, and impactful contribution to ${platform.platform_name}.`
        : `تقديراً لجهودك المتميزة والتزامك الاستثنائي ومساهمتك الفعّالة في نجاح ${platform.platform_name}، متمنين لك دوام التوفيق والتميز.`,
    );
    setSignatureLabel(platform.admin_signature);
    setIssuedRecord(null);
    setBatchProgress('');
    setDirty(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewRecipient?.memberId, isBatch, locale, platform.platform_name, platform.admin_signature]);

  const issueDate = new Date().toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Africa/Cairo',
  });

  useEffect(() => {
    if (!previewRecipient) {
      setPreviewSrc(null);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void renderCertificateCanvas({
        recipientName: previewRecipient.memberName,
        rankTitle,
        citation,
        periodLabel,
        issueDate,
        locale,
        platform,
        templateTheme,
        signatureLabel,
        verificationCode: issuedRecord?.verification_code ?? 'WSL-PREVIEW',
      })
        .then((canvas) => {
          if (!cancelled) setPreviewSrc(canvas.toDataURL('image/png'));
        })
        .catch(() => {});
    }, 180);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [previewRecipient, rankTitle, citation, periodLabel, issueDate, locale, platform, templateTheme, signatureLabel, issuedRecord]);

  const ensurePersistedCertificate = async (recipient: CertificateTarget, customRank?: string): Promise<MemberCertificateRecord | null> => {
    if (!isBatch && issuedRecord && issuedRecord.member_id === recipient.memberId) {
      return issuedRecord;
    }
    try {
      const rec = await issueMutation.mutateAsync({
        memberId: recipient.memberId,
        rankTitle: (customRank ?? rankTitle).trim(),
        periodLabel: periodLabel.trim(),
        citation: citation.trim(),
        templateTheme,
        signatureLabel: signatureLabel.trim(),
        issuedByName: platform.admin_signature,
      });
      if (!isBatch) setIssuedRecord(rec);
      return rec;
    } catch {
      return null;
    }
  };
  const requirePersistedCertificate = async (recipient: CertificateTarget, customRank?: string): Promise<MemberCertificateRecord> => {
    const rec = await ensurePersistedCertificate(recipient, customRank);
    if (!rec) throw new Error(translate("تعذر حفظ الشهادة — تأكد من تطبيق هجرة 0037."));
    return rec;
  };

  const buildCanvas = async (recipient: CertificateTarget, code?: string, customRank?: string) =>
    renderCertificateCanvas({
      recipientName: recipient.memberName,
      rankTitle: customRank ?? rankTitle,
      citation,
      periodLabel,
      issueDate,
      locale,
      platform,
      templateTheme,
      signatureLabel,
      verificationCode: code,
    });

  const saveToPortalOnly = async () => {
    if (!target) return;
    setBusy('save');
    try {
      const rec = await ensurePersistedCertificate(target);
      if (rec) {
        setDirty(false);
        toast.success(translate("تم اعتماد الشهادة وحفظها في بوابة العضو برمز {p0}.", { p0: rec.verification_code }));
      } else {
        toast.error(translate("تعذر حفظ الشهادة — تأكد من تطبيق هجرة 0037."));
      }
    } finally {
      setBusy(null);
    }
  };

  const downloadPdf = async () => {
    if (!target) return;
    setBusy('pdf');
    try {
      const rec = await requirePersistedCertificate(target);
      const canvas = await buildCanvas(target, rec.verification_code);
      const blob = await canvasesToPdfBlob([canvas], 'landscape');
      await saveOrShareBlob(blob, `${fileSlug(platform)}-certificate-${rec.verification_code}.pdf`);
      setDirty(false);
      toast.success(translate("تم حفظ وتحميل شهادة التقدير PDF."));
    } catch {
      toast.error(translate("تعذر توليد ملف الشهادة PDF."));
    } finally {
      setBusy(null);
    }
  };

  const downloadPng = async () => {
    if (!target) return;
    setBusy('png');
    try {
      const rec = await requirePersistedCertificate(target);
      const canvas = await buildCanvas(target, rec.verification_code);
      const blob = await canvasToPngBlob(canvas);
      await saveOrShareBlob(blob, `${fileSlug(platform)}-certificate-${rec.verification_code}.png`);
      setDirty(false);
      toast.success(translate("تم حفظ وتحميل صورة الشهادة PNG."));
    } catch {
      toast.error(translate("تعذر توليد صورة الشهادة."));
    } finally {
      setBusy(null);
    }
  };

  const sendOnWhatsApp = async () => {
    if (!target) return;
    setBusy('whatsapp');
    try {
      const rec = await requirePersistedCertificate(target);
      const canvas = await buildCanvas(target, rec.verification_code);
      const blob = await canvasToPngBlob(canvas);
      const file = new File([blob], `certificate-${rec.verification_code}.png`, { type: 'image/png' });
      const media = await uploadWhatsAppMedia(file);
      const caption = translate("ألف مبروك يا {p0}! 🎉 تفضل شهادة التقدير الخاصة بك عن {p1} من {p2}.{p3}", {
        p0: target.memberName,
        p1: periodLabel,
        p2: signatureLabel || platform.admin_signature,
        p3: rec?.verification_code ? `\nرمز التحقق: ${rec.verification_code}` : '',
      });
      const res = await sendWhatsAppMediaToMember(target.memberId, media, caption, `شهادة تقدير: ${target.memberName}`);
      if (res.sent > 0) {
        if (rec) await markCertificateWhatsAppSent(rec.id, res.campaignId ?? null);
        setDirty(false);
        toast.success(translate("تم اعتماد الشهادة وإرسالها على واتساب لـ {p0}.", { p0: target.memberName }));
      } else {
        toast.error(res.errors?.[0] || translate("تعذر إرسال الشهادة على واتساب."));
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر إرسال الشهادة على واتساب."));
    } finally {
      setBusy(null);
    }
  };

  const runBatchIssue = async (alsoSendWhatsApp: boolean) => {
    if (!batchTargets || batchTargets.length === 0) return;
    setBusy('batch');
    let saved = 0;
    let sentWa = 0;
    try {
      for (let i = 0; i < batchTargets.length; i++) {
        const recTarget = batchTargets[i];
        setBatchProgress(
          translate("جاري معالجة {p0} من {p1}: {p2}...", {
            p0: i + 1,
            p1: batchTargets.length,
            p2: recTarget.memberName,
          }),
        );
        const itemRank = defaultRankFor(recTarget.rankIndex, periodLabel);
        const persisted = await ensurePersistedCertificate(recTarget, itemRank);
        if (!persisted) continue;
        saved += 1;

        if (alsoSendWhatsApp && recTarget.phone?.trim()) {
          try {
            const canvas = await buildCanvas(recTarget, persisted?.verification_code, itemRank);
            const blob = await canvasToPngBlob(canvas);
            const file = new File([blob], `certificate-${persisted?.verification_code ?? recTarget.memberId}.png`, { type: 'image/png' });
            const media = await uploadWhatsAppMedia(file);
            const caption = translate("ألف مبروك يا {p0}! 🎉 تفضل شهادة التقدير الخاصة بك عن {p1} من {p2}.", {
              p0: recTarget.memberName,
              p1: periodLabel,
              p2: signatureLabel || platform.admin_signature,
            });
            const res = await sendWhatsAppMediaToMember(recTarget.memberId, media, caption, `شهادة تقدير: ${recTarget.memberName}`);
            if (res.sent > 0) {
              sentWa += 1;
              if (persisted) await markCertificateWhatsAppSent(persisted.id, res.campaignId ?? null);
            }
          } catch {
            // continue with next recipient
          }
        }
      }
      toast.success(
        alsoSendWhatsApp
          ? translate("تم إصدار {p0} شهادة وإرسال {p1} منها عبر واتساب بنجاح!", { p0: saved, p1: sentWa })
          : translate("تم اعتماد وحفظ {p0} شهادة في بوابات الأعضاء بنجاح!", { p0: saved }),
      );
      setDirty(false);
      onClose();
    } finally {
      setBusy(null);
      setBatchProgress('');
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={isBatch ? translate("إصدار شهادات جماعي ({p0} أعضاء)", { p0: batchTargets?.length ?? 0 }) : translate("شهادة تقدير معتمدة")}
      subtitle={isBatch ? batchTargets?.map((b) => b.memberName).join(' · ') : target?.memberName}
      icon={<Award size={18} />}
      maxWidth="xl"
      dirty={dirty && busy === null}
      dirtyMessage={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      footer={isBatch ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={busy !== null}>{translate("إلغاء")}</Button>
          <Button type="button" variant="secondary" isLoading={busy === 'batch'} loadingText={translate("جاري الحفظ...")} disabled={busy !== null} icon={<Users size={15} />} onClick={() => void runBatchIssue(false)}>
            {translate("اعتماد وحفظ للجميع في بواباتهم")}
          </Button>
          <Button type="button" isLoading={busy === 'batch'} loadingText={translate("جاري الإرسال")} disabled={busy !== null} icon={<Send size={15} />} onClick={() => void runBatchIssue(true)}>
            {translate("إصدار وإرسال للجميع على واتساب")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={busy !== null}>{translate("إلغاء")}</Button>
          <Button type="button" variant="secondary" isLoading={busy === 'save'} loadingText={translate("جاري الحفظ...")} disabled={busy !== null} icon={<ShieldCheck size={15} />} onClick={() => void saveToPortalOnly()}>
            {translate("حفظ في بوابة العضو")}
          </Button>
          <Button type="button" variant="secondary" isLoading={busy === 'png'} loadingText={translate("جاري التجهيز...")} disabled={busy !== null} icon={<ImageIcon size={15} />} onClick={() => void downloadPng()}>
            {translate("تحميل PNG")}
          </Button>
          <Button type="button" variant="secondary" isLoading={busy === 'whatsapp'} loadingText={translate("جاري الإرسال")} disabled={busy !== null || !target?.phone?.trim()} title={!target?.phone?.trim() ? translate("العضو ليس له رقم هاتف مسجّل") : undefined} icon={<Send size={15} />} onClick={() => void sendOnWhatsApp()}>
            {translate("إرسال على واتساب")}
          </Button>
          <Button type="button" isLoading={busy === 'pdf'} loadingText={translate("جاري التجهيز...")} disabled={busy !== null} icon={<Download size={15} />} onClick={() => void downloadPdf()}>
            {translate("تحميل PDF")}
          </Button>
        </div>
      )}
    >
      {previewRecipient && (
        <div className="grid gap-4 text-sm" dir={localeDirection()}>
          {previewSrc && (
            <div className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2">
              <img src={previewSrc} alt={previewRecipient.memberName} className="w-full rounded-lg object-contain" />
            </div>
          )}

          {issuedRecord && !isBatch && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-300 bg-emerald-50/70 px-3 py-2 text-xs font-bold text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/30 dark:text-emerald-200">
              <span className="inline-flex items-center gap-1.5">
                <CheckCircle2 size={14} aria-hidden="true" />
                {translate("محفوظة في بوابة العضو (شهاداتي)")}
              </span>
              <span className="font-mono" dir="ltr">{issuedRecord.verification_code}</span>
            </div>
          )}

          <div className="grid gap-1.5">
            <span className="text-xs font-bold text-[var(--text-2)]">{translate("تصميم الشهادة")}</span>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {THEMES.map((th) => (
                <button
                  key={th.id}
                  type="button"
                  onClick={() => { setTemplateTheme(th.id); setDirty(true); }}
                  className={`min-h-11 rounded-xl border px-2.5 text-xs font-bold transition-colors ${
                    templateTheme === th.id
                      ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'
                  }`}
                >
                  {translate(th.label)}
                </button>
              ))}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            {!isBatch && (
              <label className="grid gap-1 font-bold">
                <span className="text-xs">{translate("لقب الإنجاز / المركز")}</span>
                <input
                  value={rankTitle}
                  onChange={(e) => { setRankTitle(e.target.value); setDirty(true); }}
                  maxLength={120}
                  className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)]"
                />
              </label>
            )}
            <label className="grid gap-1 font-bold">
              <span className="text-xs">{translate("الشهر / الفترة")}</span>
              <input
                value={periodLabel}
                onChange={(e) => { setPeriodLabel(e.target.value); setDirty(true); }}
                maxLength={80}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)]"
              />
            </label>
            <label className="grid gap-1 font-bold">
              <span className="text-xs">{translate("توقيع الإدارة")}</span>
              <input
                value={signatureLabel}
                onChange={(e) => { setSignatureLabel(e.target.value); setDirty(true); }}
                maxLength={120}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)]"
              />
            </label>
          </div>

          <label className="grid gap-1 font-bold">
            <span className="text-xs">{translate("نص التقدير")}</span>
            <textarea
              rows={2}
              value={citation}
              onChange={(e) => { setCitation(e.target.value); setDirty(true); }}
              maxLength={320}
              className="min-h-20 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-sm font-normal leading-6 text-[var(--text)]"
            />
          </label>

          {batchProgress && (
            <p className="rounded-xl bg-[var(--surface-2)] px-3 py-2 text-xs font-bold text-[var(--primary-text)]">
              {batchProgress}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
