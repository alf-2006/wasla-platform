import { useState } from 'react';
import { Award, CheckCircle2, Download, Image as ImageIcon, ShieldCheck } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { toast } from '../../store/toast';
import { resolvePublicWebOrigin } from '../../lib/capacitor';
import { usePlatform } from '../platform/store';
import { fileSlug } from '../platform/settings';
import {
  canvasesToPdfBlob,
  canvasToPngBlob,
  renderCertificateCanvas,
  saveOrShareBlob,
} from './certificateRenderer';
import { useMemberCertificates, type MemberCertificateRecord } from './certificatesApi';

export function MemberCertificatesSection({
  memberId,
  memberName,
}: {
  memberId: number;
  memberName: string;
}) {
  const { locale } = useLocale();
  const platform = usePlatform();
  const query = useMemberCertificates(memberId);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const items = query.data ?? [];

  const exportCert = async (cert: MemberCertificateRecord, format: 'pdf' | 'png') => {
    const key = `${cert.id}-${format}`;
    setBusyKey(key);
    try {
      const issueDate = new Date(cert.created_at).toLocaleDateString(
        locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn',
        { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' },
      );
      const canvas = await renderCertificateCanvas({
        recipientName: memberName,
        rankTitle: cert.rank_title,
        citation: cert.citation,
        periodLabel: cert.period_label,
        issueDate,
        locale,
        platform,
        templateTheme: cert.template_theme,
        signatureLabel: cert.signature_label || platform.admin_signature,
        verificationCode: cert.verification_code,
      });
      if (format === 'pdf') {
        const blob = await canvasesToPdfBlob([canvas], 'landscape');
        await saveOrShareBlob(blob, `${fileSlug(platform)}-certificate-${cert.verification_code}.pdf`);
      } else {
        const blob = await canvasToPngBlob(canvas);
        await saveOrShareBlob(blob, `${fileSlug(platform)}-certificate-${cert.verification_code}.png`);
      }
      toast.success(format === 'pdf' ? translate("تم تحميل الشهادة PDF.") : translate("تم تحميل الشهادة PNG."));
    } catch {
      toast.error(translate("تعذر تجهيز ملف الشهادة."));
    } finally {
      setBusyKey(null);
    }
  };

  if (query.isLoading) return <CardSkeletons count={2} />;
  if (query.isError) {
    return (
      <ErrorState
        message={translate("تعذر تحميل شهاداتك حالياً.")}
        onRetry={() => { void query.refetch(); }}
      />
    );
  }

  return (
    <section className="grid gap-4" dir={localeDirection()}>
      <div className="flex items-center gap-2.5">
        <span className="grid size-10 place-items-center rounded-xl bg-amber-100 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          <Award size={20} aria-hidden="true" />
        </span>
        <div>
          <h2 className="text-base font-extrabold text-[var(--text)]">{translate("شهادات التقدير الخاصة بي")}</h2>
          <p className="text-xs text-[var(--text-muted)]">
            {translate("جميع شهاداتك المعتمدة بكود تحقق رسمي وجاهزة للتحميل بأعلى جودة PDF / PNG.")}
          </p>
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title={translate("لا توجد شهادات تقدير مسجلة لك بعد")}
          description={translate("عندما تُصدر الإدارة لك شهادة تقدير ستظهر هنا تلقائياً لتتمكن من تحميلها ومشاركتها في أي وقت.")}
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {items.map((cert) => {
            const verifyUrl = `${resolvePublicWebOrigin()}/verify/${encodeURIComponent(cert.verification_code)}`;
            return (
              <Card key={cert.id} className="flex flex-col justify-between gap-4 border-amber-300/60 dark:border-amber-800/50">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-100 px-2.5 py-0.5 text-[11px] font-bold text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
                      <ShieldCheck size={12} aria-hidden="true" />
                      {cert.period_label}
                    </span>
                    <h3 className="mt-2 text-base font-extrabold text-[var(--text)]">{cert.rank_title}</h3>
                    <p className="mt-1 text-xs leading-relaxed text-[var(--text-2)]">{cert.citation}</p>
                    <p className="mt-2 font-mono text-[11px] font-bold text-[var(--text-muted)]" dir="ltr">
                      {cert.verification_code}
                    </p>
                    {cert.sent_via_whatsapp && (
                      <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 size={12} aria-hidden="true" />
                        {translate("تم إرسالها على واتساب")}
                      </p>
                    )}
                  </div>
                  <div className="shrink-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-1.5" title={verifyUrl}>
                    <QRCodeSVG value={verifyUrl} size={64} role="img" aria-label={translate('كود QR للتحقق من الشهادة')} />
                  </div>
                </div>

                <div className="flex flex-wrap justify-end gap-2 border-t border-[var(--border)] pt-3">
                  <Button
                    variant="secondary"
                    size="sm"
                    isLoading={busyKey === `${cert.id}-png`}
                    loadingText={translate("جاري التجهيز...")}
                    disabled={busyKey !== null}
                    icon={<ImageIcon size={14} />}
                    onClick={() => { void exportCert(cert, 'png'); }}
                  >
                    {translate("تحميل PNG")}
                  </Button>
                  <Button
                    size="sm"
                    isLoading={busyKey === `${cert.id}-pdf`}
                    loadingText={translate("جاري التجهيز...")}
                    disabled={busyKey !== null}
                    icon={<Download size={14} />}
                    onClick={() => { void exportCert(cert, 'pdf'); }}
                  >
                    {translate("تحميل PDF")}
                  </Button>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
