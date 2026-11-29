import { translate, localeDirection, useLocale } from '../../i18n';
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Activity, AlertTriangle, CheckCircle2, Copy, PlugZap, RefreshCw, XCircle } from 'lucide-react';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { supabase } from '../../lib/supabase/client';
import { toast } from '../../store/toast';
import { BRIDGE_MISCONFIGURED_MESSAGE, getBridgeDiagnostics, getBridgeUrl, type BridgeDiagnostics, type DiagCheck } from './api';

const STATUS_META: Record<DiagCheck['status'], { icon: typeof CheckCircle2; label: string; chip: string }> = {
  ok: { icon: CheckCircle2, label: 'سليم', chip: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' },
  warn: { icon: AlertTriangle, label: 'تحذير', chip: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  fail: { icon: XCircle, label: 'عطل', chip: 'bg-red-500/10 text-red-700 dark:text-red-300' },
};

const CATEGORY_LABELS: Record<DiagCheck['category'], string> = {
  env: 'إعدادات الخادم',
  network: 'الشبكة',
  auth: 'تسجيل الدخول',
  service: 'الخدمة',
  cloud: 'السحابة الرسمية',
};

function verdict(data: BridgeDiagnostics | undefined): string {
  if (!data) return '';
  const firstFail = data.checks.find((check) => check.status === 'fail');
  if (!firstFail) {
    return data.summary.warns > 0
      ? 'الجسر شغال — فيه تحذيرات بسيطة تحت.'
      : 'كل الفحوصات تمام — الجسر جاهز للربط والإرسال.';
  }
  return `أقرب سبب للعطل: ${firstFail.label} — ${firstFail.detail}`;
}

export default function WhatsAppDiagnostics() {
  useLocale();
  const [sessionOk, setSessionOk] = useState<boolean | null>(null);
  const queryKey = ['whatsapp-diagnostics'];
  const bridgeUrl = getBridgeUrl();
  const diag = useQuery({
    queryKey,
    queryFn: async () => {
      if (!bridgeUrl) throw new Error(BRIDGE_MISCONFIGURED_MESSAGE);
      const { data } = await supabase.auth.getSession();
      setSessionOk(Boolean(data.session?.access_token));
      return getBridgeDiagnostics();
    },
    retry: false,
  });

  const copyReport = async () => {
    if (!diag.data) return;
    const lines = [
      `تقرير فحص جسر واتساب — ${new Date(diag.data.generatedAt).toLocaleString('ar-EG-u-nu-latn')} (وضع ${diag.data.mode})`,
      `الملخص: ${diag.data.summary.total} فحص — أعطال ${diag.data.summary.fails} — تحذيرات ${diag.data.summary.warns}`,
      '',
      ...diag.data.checks.map((check) => `[${check.status === 'ok' ? 'سليم' : check.status === 'warn' ? 'تحذير' : 'عطل'}] ${check.label}: ${check.detail}${check.fix ? ` | الحل: ${check.fix}` : ''}`),
    ];
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      toast.success(translate("التقرير اتنسخ — مفيهوش أي أسرار."));
    } catch {
      toast.error(translate("منعرفناش ننسخ من المتصفح."));
    }
  };

  return (
    <section className="grid min-w-0 gap-4" dir={localeDirection()}>
      <header className="flex min-w-0 items-start gap-3">
        <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link">
          <Activity aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[var(--fs-xl)] font-bold text-[var(--text)]">{translate("فحص الجسر بالتفصيل")}</h2>
          <p className="mt-1 text-sm leading-6 text-[var(--text-muted)]">{translate("بيفحص كل طبقة (إعدادات، شبكة، تسجيل دخول، خدمة، سحابة) وبيحدد السبب بدقة — التقرير مفيهوش أي أسرار.")}</p>
        </div>
      </header>

      <Card className="flex min-w-0 flex-wrap items-center gap-3">
        <span className="flex min-w-0 max-w-full items-start gap-2 text-sm font-bold text-[var(--text-2)]">
          <PlugZap className="mt-0.5 shrink-0" size={16} aria-hidden="true" />
          {bridgeUrl ? <span dir="ltr" className="min-w-0 break-all font-mono text-xs">{bridgeUrl}</span> : <span className="break-words text-[var(--danger)]">{BRIDGE_MISCONFIGURED_MESSAGE}</span>}
        </span>
        <span className="text-xs text-[var(--text-muted)]">{translate("جلسة الإدارة: ")}{sessionOk === null ? '…' : sessionOk ? translate("موجودة") : translate("مش موجودة — سجّل الدخول")}</span>
        <span className="flex w-full flex-wrap gap-2 sm:ms-auto sm:w-auto">
          <Button variant="secondary" onClick={() => void diag.refetch()} isLoading={diag.isFetching} loadingText={translate("بنَفحص...")} icon={<RefreshCw size={16} aria-hidden="true" />} fullOnMobile>{translate("افحص تاني")}</Button>
          <Button variant="secondary" onClick={() => void copyReport()} disabled={!diag.data} icon={<Copy size={16} aria-hidden="true" />} fullOnMobile>{translate("نسخ التقرير")}</Button>
        </span>
      </Card>

      {diag.isPending ? (
        <Card><p className="text-sm text-[var(--text-muted)]" role="status">{translate("بنَفحص الجسر…")}</p></Card>
      ) : diag.isError ? (
        <Card>
          <p role="alert" className="flex min-w-0 items-start gap-2 text-sm font-bold text-[var(--danger)]">
            <XCircle size={18} className="mt-0.5 shrink-0" />
            <span className="break-words">{translate("منقدرناش نوصل للجسر: ")}{diag.error.message}</span>
          </p>
          <ul className="mt-3 grid gap-1.5 text-sm leading-6 text-[var(--text-2)]">
            <li>{translate("• لو الرسالة عن اتصال مرفوض: الجسر مطفي — شغّله على نفس العنوان اللي فوق.")}</li>
            <li>{translate("• لو كانت 401: الجسر شغال بس من غير مفاتيح تحقق — راجع `.env.local` وشغّله تاني.")}</li>
            <li>{translate("• لو كانت 403: جلستك صالحة بس إيميلك مش ضمن مديري الجسر.")}</li>
          </ul>
        </Card>
      ) : diag.data ? (
        <>
          <Card className={diag.data.summary.fails > 0 ? 'border-red-300' : 'border-emerald-300'}>
            <p className="text-sm font-bold leading-7">{verdict(diag.data)}</p>
          </Card>
          {(Object.keys(CATEGORY_LABELS) as Array<DiagCheck['category']>).map((category) => {
            const items = diag.data?.checks.filter((check) => check.category === category) ?? [];
            if (items.length === 0) return null;
            return (
              <Card key={category} className="grid min-w-0 gap-3">
                <h3 className="font-bold text-[var(--text)]">{CATEGORY_LABELS[category]}</h3>
                <ul className="grid gap-2">
                  {items.map((check) => {
                    const meta = STATUS_META[check.status];
                    const Icon = meta.icon;
                    return (
                      <li key={check.id} className="grid min-w-0 gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                        <p className="flex min-w-0 items-start gap-2 font-bold">
                          <Icon className="mt-0.5 shrink-0" size={17} aria-hidden="true" />
                          <span className="min-w-0 break-words">{check.label}</span>
                          <span className={`ms-auto shrink-0 rounded-full px-2 py-0.5 text-xs font-bold ${meta.chip}`}>{translate(meta.label)}</span>
                        </p>
                        <p className="text-sm leading-6 text-[var(--text-2)]">{check.detail}</p>
                        {check.fix && <p className="text-sm leading-6 font-bold text-primary dark:text-link">{translate("الحل: ")}{check.fix}</p>}
                      </li>
                    );
                  })}
                </ul>
              </Card>
            );
          })}
        </>
      ) : null}
    </section>
  );
}
