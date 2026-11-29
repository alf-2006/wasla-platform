import { translate, useLocale } from '../../i18n';
import { Link } from 'react-router-dom';
import { AlertTriangle, CheckCircle2, Loader2 } from 'lucide-react';
import { bridgeOutdatedText } from './api';
import type { WhatsAppReadiness } from './useWhatsAppReadiness';

const warnClass =
  'flex min-w-0 items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold leading-5 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-100';

/** سطر حالة واحد فوق محرر الرسالة: جاهز / محاكاة / مش متوصل / نسخة قديمة */
export function WhatsAppReadinessNotice({ readiness, action }: { readiness: WhatsAppReadiness; action: string }) {
  useLocale();
  if (readiness.loading) {
    return (
      <p role="status" className="flex min-w-0 items-center gap-2 text-xs leading-5 text-[var(--text-muted)]">
        <Loader2 size={14} className="shrink-0 animate-spin" aria-hidden="true" />{translate("بنتأكد من اتصال واتساب...")}</p>
    );
  }
  if (readiness.error) {
    return (
      <p role="status" className={warnClass}>
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{translate("مش قادرين نوصل لخدمة واتساب دلوقتي ({p0}). {p1} ممكن يكمل، لكن رسالة واتساب ممكن متتبعتش.", { p0: readiness.error, p1: action })}</span>
      </p>
    );
  }
  if (!readiness.ready) {
    return (
      <p role="status" className={warnClass}>
        <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">{translate("واتساب مش متوصل دلوقتي. {p0} ممكن يكمل، لكن رسالة واتساب مش هتتبعت.", { p0: action })}{' '}
          <Link to="/admin/whatsapp" className="inline-flex min-h-11 items-center underline underline-offset-2">{translate("اربط واتساب")}</Link>
        </span>
      </p>
    );
  }
  return (
    <div className="grid min-w-0 gap-2">
      <p role="status" className="flex min-w-0 items-center gap-2 text-xs font-bold leading-5 text-emerald-700 dark:text-emerald-300">
        <CheckCircle2 size={15} className="shrink-0" aria-hidden="true" />
        {readiness.simulated ? translate("واتساب في وضع المحاكاة — مفيش رسائل هتتبعت فعليًا.") : translate("واتساب متوصل وجاهز للإرسال.")}
      </p>
      {readiness.outdated && (
        <p role="status" className={warnClass}>
          <AlertTriangle size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 break-words">{bridgeOutdatedText()}</span>
        </p>
      )}
    </div>
  );
}
