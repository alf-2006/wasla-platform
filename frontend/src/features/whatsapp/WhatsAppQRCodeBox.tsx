import { translate, useLocale } from '../../i18n';
import { useEffect, useState } from 'react';
import { AlertCircle, Clock, RefreshCw } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '../../components/ui/Button';

interface WhatsAppQRCodeBoxProps {
  qr: string;
  qrExpiresAt: string | null;
  pending: boolean;
  isSimulated: boolean;
  /** يبلّغ الأب إن الرمز انتهت صلاحيته عشان الشارة والإجراءات تتحدّث */
  onExpiredChange?: (expired: boolean) => void;
  onRefresh: () => void;
  onSimulatePair: () => void;
}

export function WhatsAppQRCodeBox({
  qr,
  qrExpiresAt,
  pending,
  isSimulated,
  onExpiredChange,
  onRefresh,
  onSimulatePair,
}: WhatsAppQRCodeBoxProps) {
  useLocale();
  const [secondsRemaining, setSecondsRemaining] = useState<number>(60);

  useEffect(() => {
    if (!qrExpiresAt) {
      setSecondsRemaining(60);
      return;
    }
    const update = () => {
      const diff = Math.max(0, Math.floor((new Date(qrExpiresAt).getTime() - Date.now()) / 1000));
      setSecondsRemaining(diff);
    };
    update();
    const interval = setInterval(update, 1000);
    return () => clearInterval(interval);
  }, [qrExpiresAt]);

  const isExpired = secondsRemaining === 0;

  useEffect(() => {
    onExpiredChange?.(isExpired);
  }, [isExpired, onExpiredChange]);

  return (
    <div className="mx-auto flex w-full max-w-sm min-w-0 flex-col items-center gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-5 text-center text-[var(--text)]">
      {isExpired ? (
        <div role="alert" className="grid w-full min-w-0 justify-items-center gap-3 rounded-xl bg-[var(--surface)] p-4">
          <AlertCircle size={24} className="text-[var(--warning)]" aria-hidden="true" />
          <p className="text-sm font-bold">{translate("انتهت صلاحية الرمز")}</p>
          <p className="text-xs leading-5 text-[var(--text-muted)]">{translate("اطلب رمزًا جديدًا للمتابعة.")}</p>
          <Button type="button" variant="primary" icon={<RefreshCw size={15} aria-hidden="true" />} disabled={pending} onClick={onRefresh} fullOnMobile>{translate("حدّث الرمز")}</Button>
        </div>
      ) : (
        <>
          <QRCodeSVG
            value={qr}
            size={210}
            level="M"
            aria-label={isSimulated ? translate("رمز QR تجريبي لعرض الربط") : translate("رمز QR لربط واتساب")}
            className="block h-auto max-w-full"
          />
          <p className="flex min-w-0 items-start justify-center gap-2 text-xs font-bold leading-5 text-[var(--text-2)]">
            <Clock size={15} className="mt-0.5 shrink-0 text-[var(--primary-text)]" aria-hidden="true" />
            <span>{translate("الرمز صالح لمدة ")}{secondsRemaining}{translate(" ثانية")}</span>
          </p>
          <p className="text-xs leading-5 text-[var(--text-2)]">
            {isSimulated
              ? translate("الرمز للعرض التجريبي فقط. استخدم زر إتمام الربط لمحاكاة الاتصال.")
              : <>{translate("من واتساب: افتح ")}<strong>{translate("الأجهزة المرتبطة ← ربط جهاز")}</strong>{translate(" وامسح الرمز.")}</>}
          </p>
          <div className="flex w-full min-w-0 flex-wrap items-center justify-center gap-2 border-t border-[var(--border)] pt-3">
            <Button type="button" variant="secondary" icon={<RefreshCw size={15} aria-hidden="true" />} disabled={pending} onClick={onRefresh} className="text-xs" fullOnMobile>{translate("طلّع رمز جديد")}</Button>
            {isSimulated && (
              <Button type="button" variant="primary" disabled={pending} onClick={onSimulatePair} className="text-xs" fullOnMobile>{translate("إتمام الربط التجريبي")}</Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}
