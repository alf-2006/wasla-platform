import { translate, useLocale } from '../../i18n';
import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, Link2, LogOut, PowerOff, QrCode, RefreshCw } from 'lucide-react';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { isolateBidi } from '../../lib/dateUtils';
import type { ConnectionState, WhatsAppStatus } from './api';
import { WhatsAppQRCodeBox } from './WhatsAppQRCodeBox';

interface WhatsAppQRViewerProps {
  status: WhatsAppStatus | undefined;
  loading: boolean;
  error?: string;
  pending: boolean;
  onConnect: () => void;
  onSimulatePair: () => void;
  onDisconnect: () => void;
  onRevoke: () => void;
  onRetry: () => void;
}

export function WhatsAppQRViewer({
  status,
  loading,
  error,
  pending,
  onConnect,
  onSimulatePair,
  onDisconnect,
  onRevoke,
  onRetry,
}: WhatsAppQRViewerProps) {
  useLocale();
  const [revokeOpen, setRevokeOpen] = useState(false);
  const [qrExpired, setQrExpired] = useState(false);
  const isSimulated = status?.isMock === true || status?.dryRun === true;
  const connectionState: ConnectionState =
    status?.state ??
    (status?.connected
      ? 'connected'
      : status?.qr
        ? 'qr_ready'
          : status?.enabled
            ? 'connecting'
            : 'disconnected');
  const simulationReady = isSimulated && status?.enabled && !status?.qr;
  const sessionActive = connectionState === 'connected' || simulationReady;
  const showQr = Boolean(status?.qr) && connectionState !== 'connected';
  const stateDescription = error && !status
    ? translate("تعذر التحقق من حالة الربط. جرّب إعادة المحاولة.")
    : connectionState === 'connected'
      ? translate("الرقم متصل دلوقتي وتقدر تبدأ الإرسال.")
      : simulationReady
        ? translate("الربط التجريبي جاهز؛ تقدر تراجع الإرسال من غير ما تبعت رسائل فعلية.")
        : connectionState === 'qr_ready'
          ? qrExpired
            ? translate("الرمز ده انتهت صلاحيته. طلّع رمز جديد من الأزرار تحت.")
            : translate("افتح واتساب على موبايلك، ومن الأجهزة المرتبطة اختار ربط جهاز وامسح الرمز.")
          : connectionState === 'connecting'
            ? translate("بنستنى خدمة الجسر تأكد الاتصال. لو فضلت الحالة كده، جرّب إعادة المحاولة.")
            : translate("مفيش رقم متوصل حاليًا. ابدأ الربط عشان يظهر رمز QR.");

  // رمز جديد (أو وقت انتهاء جديد) بيرجّع الحالة لـ "مش منتهي" تلقائياً
  useEffect(() => {
    setQrExpired(false);
  }, [status?.qr, status?.qrExpiresAt]);

  const handleExpiredChange = useCallback((expired: boolean) => setQrExpired(expired), []);

  return (
    <Card className="grid min-w-0 gap-4">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--surface-2)] text-[var(--text-muted)]">
            <QrCode size={20} aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-[var(--text)]">{translate("حالة الربط")}</h3>
              {loading ? (
                <Badge variant="neutral">{translate("بنراجع...")}</Badge>
              ) : error && !status ? (
                <Badge variant="warning">{translate("تعذر التحقق")}</Badge>
              ) : connectionState === 'connected' ? (
                <Badge variant="success">{isSimulated ? translate("متصل تجريبيًا") : translate("متصل")}</Badge>
              ) : simulationReady ? (
                <Badge variant="success">{translate("جاهز للمحاكاة")}</Badge>
              ) : connectionState === 'qr_ready' ? (
                qrExpired
                  ? <Badge variant="warning">{translate("انتهت صلاحية الرمز")}</Badge>
                  : <Badge variant="warning">{translate("الرمز جاهز")}</Badge>
              ) : connectionState === 'connecting' ? (
                <Badge variant="info">{translate("بنتصل...")}</Badge>
              ) : (
                <Badge variant="neutral">{translate("غير متصل")}</Badge>
              )}
            </div>
            {status?.phone && (
              <p className="mt-1 break-words text-xs text-[var(--text-muted)]">{translate("الرقم المرتبط: ")}<bdi dir="ltr">{status.phone}</bdi>
              </p>
            )}
            <p className="mt-1 max-w-xl break-words text-xs leading-5 text-[var(--text-muted)]">{stateDescription}</p>
          </div>
        </div>

        <div className="flex min-w-0 flex-wrap items-center gap-2" role="group" aria-label={translate("إجراءات الربط")}>
          {error && !status ? (
            <Button type="button" variant="secondary" icon={<RefreshCw size={17} aria-hidden="true" />} onClick={onRetry} disabled={loading || pending} fullOnMobile>{translate("إعادة المحاولة")}</Button>
          ) : showQr && qrExpired ? (
            <>
              <Button type="button" icon={<RefreshCw size={17} aria-hidden="true" />} disabled={pending} onClick={onConnect} fullOnMobile>{translate("طلّع رمز جديد")}</Button>
              <Button type="button" variant="secondary" icon={<PowerOff size={17} aria-hidden="true" />} disabled={pending} onClick={onDisconnect} fullOnMobile>{translate("إلغاء الربط")}</Button>
            </>
          ) : sessionActive || connectionState === 'connecting' ? (
            <>
              <Button type="button" variant="secondary" icon={<PowerOff size={17} aria-hidden="true" />} disabled={pending} onClick={onDisconnect} fullOnMobile>{translate("إيقاف الاتصال")}</Button>
              <Button type="button" variant="secondary" icon={<LogOut size={17} aria-hidden="true" />} disabled={pending} onClick={() => setRevokeOpen(true)} fullOnMobile>{translate("إلغاء الجلسة")}</Button>
            </>
          ) : status?.qr ? (
            <Button type="button" variant="secondary" icon={<PowerOff size={17} aria-hidden="true" />} disabled={pending} onClick={onDisconnect} fullOnMobile>{translate("إلغاء الربط")}</Button>
          ) : (
            <Button type="button" icon={<Link2 size={17} aria-hidden="true" />} disabled={pending || loading} onClick={onConnect} fullOnMobile>
              {isSimulated ? translate("بدء الربط التجريبي") : translate("بدء الربط")}
            </Button>
          )}
        </div>
      </div>

      {showQr && (
        <WhatsAppQRCodeBox
          qr={status?.qr ?? ''}
          qrExpiresAt={status?.qrExpiresAt ?? null}
          pending={pending}
          isSimulated={isSimulated}
          onExpiredChange={handleExpiredChange}
          onRefresh={onConnect}
          onSimulatePair={onSimulatePair}
        />
      )}

      {error && (
        <div role="alert" className="grid min-w-0 gap-1 text-sm text-[var(--danger)]">
          <p className="flex min-w-0 items-start gap-2">
            <AlertCircle className="mt-0.5 shrink-0" size={17} aria-hidden="true" />
            <span className="break-words">
              {/[؀-ۿ]/.test(error) ? error : translate("خدمة واتساب رجّعت خطأ ومقدرناش نكمل. جرّب إعادة المحاولة.")}
            </span>
          </p>
          {!/[؀-ۿ]/.test(error) && (
            <details className="ms-6 text-xs text-[var(--text-muted)]">
              <summary className="min-h-11 cursor-pointer py-2">{translate("تفاصيل تقنية للمطورين")}</summary>
              <code dir="ltr" className="block break-words font-mono">{error}</code>
            </details>
          )}
        </div>
      )}

      <ConfirmDialog
        isOpen={revokeOpen}
        onClose={() => setRevokeOpen(false)}
        onConfirm={() => { onRevoke(); setRevokeOpen(false); }}
        title={translate("إلغاء جلسة الربط؟")}
        // عزل بيدي للرقم عشان ميظهرش معكوس داخل الجملة العربية
        itemName={status?.phone ? isolateBidi(status.phone) : undefined}
        description={translate("هيتم فصل الرقم ومسح جلسة الربط. هتحتاج تبدأ ربطًا جديدًا عشان تستخدمه مرة تانية.")}
        confirmLabel={translate("فصل الرقم وإلغاء الجلسة")}
        isPending={pending}
      />
    </Card>
  );
}
