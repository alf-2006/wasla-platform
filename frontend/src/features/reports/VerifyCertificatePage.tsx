import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Award, CheckCircle2, Search, ShieldAlert, TriangleAlert } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { BrandLogo } from '../platform/BrandLogo';
import { usePlatform } from '../platform/store';
import { verifyCertificateByCode, type VerifiedCertificateInfo } from './certificatesApi';

type VerificationState = 'idle' | 'loading' | 'valid' | 'invalid' | 'not-found' | 'error';

export default function VerifyCertificatePage() {
  const { locale } = useLocale();
  const { code: routeCode } = useParams();
  const platform = usePlatform();
  const [inputCode, setInputCode] = useState(routeCode ?? '');
  const [state, setState] = useState<VerificationState>(routeCode ? 'loading' : 'idle');
  const [result, setResult] = useState<VerifiedCertificateInfo | null>(null);

  const runVerify = async (codeToCheck: string) => {
    const clean = codeToCheck.trim().toUpperCase();
    setInputCode(clean);
    setResult(null);
    if (!clean) {
      setState('invalid');
      return;
    }
    if (clean.length < 8 || clean.length > 40) {
      setState('invalid');
      return;
    }
    setState('loading');
    try {
      const found = await verifyCertificateByCode(clean);
      setResult(found);
      setState(found ? 'valid' : 'not-found');
    } catch {
      setState('error');
    }
  };

  useEffect(() => {
    if (routeCode) {
      setInputCode(routeCode);
      void runVerify(routeCode);
    }
    // The route code is the only external trigger for an automatic verification.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeCode]);

  return (
    <main className="grid min-h-dvh place-items-center bg-[var(--bg)] p-4 print:block print:bg-white print:p-0" dir={localeDirection()}>
      <div className="grid w-full max-w-xl gap-5 print:max-w-none print:gap-0">
        <header className="flex flex-col items-center gap-2 text-center print:hidden">
          <BrandLogo size={52} />
          <h1 className="text-xl font-black text-[var(--text)]">{translate("التحقق من شهادة تقدير")}</h1>
          <p className="text-xs text-[var(--text-2)]">{platform.platform_name}</p>
        </header>
        <Card className="grid gap-4 print:border-0 print:bg-white print:p-0 print:shadow-none">
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void runVerify(inputCode);
            }}
            className="flex flex-col gap-2 sm:flex-row print:hidden"
          >
            <label htmlFor="certificate-code" className="sr-only">{translate("كود التحقق")}</label>
            <input
              id="certificate-code"
              type="text"
              dir="ltr"
              value={inputCode}
              onChange={(event) => setInputCode(event.target.value.toUpperCase())}
              placeholder="WSL-202611-XXXXXXXX"
              maxLength={40}
              autoComplete="off"
              spellCheck={false}
              aria-describedby="certificate-code-help"
              className="min-h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 font-mono text-sm uppercase text-[var(--text)]"
            />
            <Button type="submit" isLoading={state === 'loading'} loadingText={translate("جاري التحقق من الشهادة...")} icon={<Search size={15} />}>
              {translate("تحقق الآن")}
            </Button>
          </form>
          <p id="certificate-code-help" className="text-xs text-[var(--text-muted)] print:hidden">
            {translate("أدخل كود التحقق المطبوع على الشهادة للتحقق من أصالتها.")}
          </p>
          {state === 'loading' && (
            <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm font-bold text-[var(--text-2)]" role="status" aria-live="polite">
              <Search size={20} aria-hidden="true" className="animate-pulse" />
              <span>{translate("جاري التحقق من الشهادة...")}</span>
            </div>
          )}
          {state === 'valid' && result && (
            <section className="grid gap-3 rounded-2xl border border-emerald-300 bg-emerald-50/70 p-4 dark:border-emerald-800/60 dark:bg-emerald-950/30 print:border print:border-black print:bg-white" aria-labelledby="certificate-valid-title" aria-live="polite">
              <div className="flex items-center gap-2 text-sm font-extrabold text-emerald-800 dark:text-emerald-200 print:text-black">
                <CheckCircle2 size={20} aria-hidden="true" />
                <h2 id="certificate-valid-title">{translate("شهادة معتمدة وصحيحة")}</h2>
              </div>
              <div className="grid gap-1.5 text-sm">
                <p><strong className="text-[var(--text-muted)]">{translate("اسم العضو:")}</strong> <span className="font-extrabold text-[var(--text)]">{result.member_name}</span></p>
                <p><strong className="text-[var(--text-muted)]">{translate("اللقب / التكريم:")}</strong> <span className="font-bold text-[var(--text)]">{result.rank_title}</span></p>
                <p><strong className="text-[var(--text-muted)]">{translate("الفترة:")}</strong> <span className="font-bold text-[var(--text)]">{result.period_label}</span></p>
                <p className="mt-1 rounded-xl bg-[var(--surface)]/80 p-3 text-xs leading-relaxed text-[var(--text-2)] print:border print:border-[var(--border)] print:bg-white print:text-black">{result.citation}</p>
                <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                  <span>{translate("الجهة المعتمدة: {p0}", { p0: result.signature_label || platform.admin_signature })}</span>
                  <span className="font-mono" dir="ltr">{result.verification_code}</span>
                </div>
                <p className="text-xs text-[var(--text-muted)]">
                  {translate("تاريخ الإصدار: {p0}", {
                    p0: new Date(result.created_at).toLocaleDateString(locale === 'en' ? 'en-US' : 'ar-EG-u-nu-latn'),
                  })}
                </p>
              </div>
            </section>
          )}
          {state === 'invalid' && (
            <div className="flex items-center gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-4 text-sm font-bold text-amber-900 dark:border-amber-800/60 dark:bg-amber-950/30 dark:text-amber-100" role="alert">
              <TriangleAlert size={20} aria-hidden="true" />
              <span>{translate("كود التحقق غير صحيح. أدخل الكود المطبوع على الشهادة.")}</span>
            </div>
          )}
          {state === 'not-found' && (
            <div className="flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50/70 p-4 text-sm font-bold text-red-800 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-200" role="alert">
              <ShieldAlert size={20} aria-hidden="true" />
              <span>{translate("لم يتم العثور على شهادة بهذا الرمز. تأكد من صحة الكود وحاول مرة أخرى.")}</span>
            </div>
          )}
          {state === 'error' && (
            <div className="flex items-center gap-2.5 rounded-xl border border-red-300 bg-red-50/70 p-4 text-sm font-bold text-red-800 dark:border-red-800/60 dark:bg-red-950/30 dark:text-red-200" role="alert">
              <ShieldAlert size={20} aria-hidden="true" />
              <span>{translate("تعذر التحقق من الشهادة حالياً. حاول مرة أخرى.")}</span>
            </div>
          )}
        </Card>
        <footer className="text-center print:hidden">
          <Link to="/login" className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-[var(--primary-text)] hover:underline dark:text-[var(--link)]">
            <Award size={14} aria-hidden="true" />
            {translate("العودة إلى بوابة المنصة")}
          </Link>
        </footer>
      </div>
    </main>
  );
}
