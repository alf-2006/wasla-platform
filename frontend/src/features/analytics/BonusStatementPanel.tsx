import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Gift, RotateCcw, TrendingDown, TrendingUp } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { toast } from '../../store/toast';
import { formatSigned } from '../../lib/arabic';
import { formatDate } from '../../lib/dateUtils';
import { usePlatform } from '../platform/store';
import { BONUS_SOURCE_LABELS, useMemberBonusStatement } from './api';
import { exportBonusStatementExcel, exportBonusStatementPdf } from './exportStatement';

/** الحد الأقصى للصفوف في استعلام الكشف — نُبلّغ المستخدم إذا وصلنا له بدل القص الصامت. */
const STATEMENT_ROW_LIMIT = 500;

export function BonusStatementPanel({
  memberId,
  memberName,
  memberEmail,
  asMemberPortal = false,
}: {
  memberId: number;
  memberName: string;
  memberEmail?: string;
  asMemberPortal?: boolean;
}) {
  const { locale } = useLocale();
  const platform = usePlatform();
  const [sourceFilter, setSourceFilter] = useState<string>('all');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [exportingPdf, setExportingPdf] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);

  // نطاق مقلوب (من > إلى) يعرض empty صامتاً بدون هذا التحقق.
  const rangeInvalid = Boolean(fromDate && toDate && toDate < fromDate);
  const hasFilters = sourceFilter !== 'all' || Boolean(fromDate) || Boolean(toDate);

  const query = useMemberBonusStatement({
    memberId,
    asMemberPortal,
    sourceType: sourceFilter,
    from: fromDate ? new Date(`${fromDate}T00:00:00`).toISOString() : null,
    to: toDate ? new Date(`${toDate}T23:59:59`).toISOString() : null,
    enabled: !rangeInvalid,
  });

  const rows = query.data ?? [];

  const summary = useMemo(() => {
    const added = rows.filter((r) => r.points > 0).reduce((s, r) => s + r.points, 0);
    const deducted = rows.filter((r) => r.points < 0).reduce((s, r) => s + r.points, 0);
    const current = rows[0]?.running_balance ?? added + deducted;
    return { added, deducted, current, count: rows.length };
  }, [rows]);

  const exportsDisabled = rows.length === 0 || query.isFetching;

  const resetFilters = () => {
    setSourceFilter('all');
    setFromDate('');
    setToDate('');
  };

  const handleExcel = async () => {
    if (exportsDisabled || exportingExcel) return;
    setExportingExcel(true);
    try {
      await exportBonusStatementExcel({ memberName, memberEmail, rows, platform, locale });
      toast.success(translate("تم تصدير كشف حساب البونص بصيغة Excel."));
    } catch {
      toast.error(translate("تعذر تصدير ملف Excel."));
    } finally {
      setExportingExcel(false);
    }
  };

  const handlePdf = async () => {
    if (exportsDisabled) return;
    setExportingPdf(true);
    try {
      await exportBonusStatementPdf({ memberName, memberEmail, rows, platform, locale });
      toast.success(translate("تم تصدير كشف حساب البونص بصيغة PDF."));
    } catch {
      toast.error(translate("تعذر تصدير ملف PDF."));
    } finally {
      setExportingPdf(false);
    }
  };

  if (query.isLoading) return <CardSkeletons count={2} />;
  if (query.isError) {
    return (
      <ErrorState
        message={translate("تعذر تحميل كشف حساب البونص. جرّب تاني بعد لحظات.")}
        onRetry={() => { void query.refetch(); }}
      />
    );
  }

  return (
    <div className="grid min-w-0 gap-4 text-start" dir={localeDirection()}>
      {/* Summary KPI Strip */}
      <div className="grid min-w-0 gap-3 sm:grid-cols-3">
        <Card className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[var(--text-muted)]">
              {hasFilters ? translate("الرصيد عند نهاية الفترة المعروضة") : translate("الرصيد التراكمي")}
            </span>
            <strong className="mt-1 block font-mono text-2xl font-black text-[var(--text)] tabular-nums">
              {formatSigned(summary.current)}
            </strong>
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]">
            <Gift size={18} aria-hidden="true" />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[var(--text-muted)]">{translate("إجمالي الإضافات")}</span>
            <strong className="mt-1 block font-mono text-2xl font-black text-emerald-700 dark:text-emerald-300 tabular-nums">
              <bdi dir="ltr">+{summary.added}</bdi>
            </strong>
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">
            <TrendingUp size={18} aria-hidden="true" />
          </span>
        </Card>
        <Card className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <span className="text-xs font-bold text-[var(--text-muted)]">{translate("الخصومات / الإلغاء")}</span>
            <strong className="mt-1 block font-mono text-2xl font-black text-red-700 dark:text-red-300 tabular-nums">
              {formatSigned(summary.deducted)}
            </strong>
          </div>
          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-red-100 text-red-700 dark:bg-red-950/40 dark:text-red-300">
            <TrendingDown size={18} aria-hidden="true" />
          </span>
        </Card>
      </div>
      {hasFilters && (
        <p className="-mt-1 text-xs font-semibold text-[var(--text-muted)]">
          {translate("الأرقام أعلاه محسوبة على الحركات المعروضة بعد تطبيق الفلاتر فقط.")}
        </p>
      )}

      {/* Filters & Export actions */}
      <div className="flex min-w-0 flex-wrap items-end justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3.5" role="group" aria-label={translate("كشف حساب البونص")}>
        <div className="flex min-w-0 flex-wrap items-end gap-2.5">
          <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]" htmlFor="statement-source-filter">
            <span>{translate("المصدر")}</span>
            <select
              id="statement-source-filter"
              value={sourceFilter}
              onChange={(e) => setSourceFilter(e.target.value)}
              className="min-h-11 max-w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--text)]"
            >
              <option value="all">{translate("الكل")}</option>
              <option value="task_approval">{translate("اعتماد مهمة")}</option>
              <option value="evaluation">{translate("تقييم رسمي")}</option>
              <option value="manual_rating">{translate("تقييم إداري")}</option>
              <option value="reversal">{translate("إلغاء اعتماد")}</option>
            </select>
          </label>
          <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]" htmlFor="statement-from-date">
            <span>{translate("من تاريخ")}</span>
            <input
              id="statement-from-date"
              type="date"
              lang={locale === 'en' ? 'en-GB' : 'ar-EG'}
              value={fromDate}
              aria-invalid={rangeInvalid || undefined}
              aria-describedby={rangeInvalid ? 'statement-range-error' : undefined}
              onChange={(e) => setFromDate(e.target.value)}
              className={`min-h-11 max-w-full rounded-xl border bg-[var(--surface-2)] px-3 text-xs text-[var(--text)] ${rangeInvalid ? 'border-red-500' : 'border-[var(--border)]'}`}
            />
          </label>
          <label className="grid gap-1 text-xs font-bold text-[var(--text-muted)]" htmlFor="statement-to-date">
            <span>{translate("إلى تاريخ")}</span>
            <input
              id="statement-to-date"
              type="date"
              lang={locale === 'en' ? 'en-GB' : 'ar-EG'}
              value={toDate}
              aria-invalid={rangeInvalid || undefined}
              aria-describedby={rangeInvalid ? 'statement-range-error' : undefined}
              onChange={(e) => setToDate(e.target.value)}
              className={`min-h-11 max-w-full rounded-xl border bg-[var(--surface-2)] px-3 text-xs text-[var(--text)] ${rangeInvalid ? 'border-red-500' : 'border-[var(--border)]'}`}
            />
          </label>
          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={resetFilters}
              icon={<RotateCcw size={14} aria-hidden="true" />}
              className="min-h-[var(--touch)] text-xs"
            >{translate("مسح الفلاتر")}</Button>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => { void handleExcel(); }}
            icon={<FileSpreadsheet size={15} aria-hidden="true" />}
            disabled={exportsDisabled}
            isLoading={exportingExcel}
            title={exportsDisabled ? translate("مفيش حركات معروضة للتصدير") : undefined}
          >
            {translate("تصدير Excel")}
          </Button>
          <Button
            size="sm"
            isLoading={exportingPdf}
            onClick={() => { void handlePdf(); }}
            icon={<Download size={15} aria-hidden="true" />}
            disabled={exportsDisabled}
            title={exportsDisabled ? translate("مفيش حركات معروضة للتصدير") : undefined}
          >
            {translate("تصدير PDF")}
          </Button>
        </div>
      </div>

      {rangeInvalid && (
        <p id="statement-range-error" role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3 text-sm font-semibold text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
          {translate("تاريخ البداية بعد تاريخ النهاية. صحّح الفترة لعرض الحركات.")}
        </p>
      )}
      {(fromDate || toDate) && !rangeInvalid && (
        <p className="text-xs font-semibold text-[var(--text-muted)]">
          {translate("الفترة: من {p0} إلى {p1}", {
            p0: fromDate ? formatDate(fromDate) : '—',
            p1: toDate ? formatDate(toDate) : '—',
          })}
        </p>
      )}

      {/* Statement Table */}
      {rangeInvalid ? null : rows.length === 0 ? (
        <EmptyState
          level={asMemberPortal ? 2 : 3}
          title={hasFilters ? translate("لا توجد حركات مطابقة للفلاتر") : translate("لا توجد حركات بونص مسجلة")}
          description={
            hasFilters
              ? translate("جرّب توسّع الفترة أو تلغي فلتر المصدر لعرض حركات تانية.")
              : translate("ستظهر هنا جميع نقاط البونص المضافة أو المخصومة مع الرصيد التراكمي وتاريخ كل حركة.")
          }
          action={hasFilters ? (
            <Button type="button" variant="secondary" onClick={resetFilters}>{translate("مسح الفلاتر")}</Button>
          ) : undefined}
        />
      ) : (
        <div className="grid min-w-0 gap-2">
          {rows.length >= STATEMENT_ROW_LIMIT && (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-xs font-semibold text-[var(--text-muted)]">
              {translate("بيتم عرض أحدث {p0} حركة فقط. ضيّق الفترة لعرض حركات أقدم.", { p0: STATEMENT_ROW_LIMIT })}
            </p>
          )}
          <div className="min-w-0 max-w-full overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <table className="data-table analytics-table w-full text-sm">
              <caption className="sr-only">{translate("كشف حساب البونص")}</caption>
              <thead>
                <tr>
                  <th scope="col">{translate("التاريخ")}</th>
                  <th scope="col">{translate("المصدر")}</th>
                  <th scope="col">{translate("التفاصيل / المهمة")}</th>
                  <th scope="col">{translate("المُصدر")}</th>
                  <th scope="col" className="text-center">{translate("النقاط")}</th>
                  <th scope="col" className="text-center">{translate("الرصيد")}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td data-label={translate("التاريخ")} className="whitespace-nowrap font-mono text-xs text-[var(--text-muted)]">
                      {formatDate(row.created_at, 'd MMM yyyy')}
                    </td>
                    <td data-label={translate("المصدر")}>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--text-2)]">
                        <FileText size={11} aria-hidden="true" />
                        {translate(BONUS_SOURCE_LABELS[row.source_type] ?? row.source_type)}
                      </span>
                    </td>
                    <td data-label={translate("التفاصيل / المهمة")} className="max-w-xs">
                      <p className="font-bold text-[var(--text)]">{row.reason || '—'}</p>
                      {(row.task_title || row.evaluation_title) && (
                        <p className="text-xs text-[var(--text-muted)]">{row.task_title || row.evaluation_title}</p>
                      )}
                    </td>
                    <td data-label={translate("المُصدر")} className="text-xs text-[var(--text-2)]">
                      {row.author_name || translate('الإدارة')}
                    </td>
                    <td data-label={translate("النقاط")} className="text-center font-mono font-extrabold tabular-nums">
                      <span className={row.points >= 0 ? 'text-emerald-700 dark:text-emerald-300' : 'text-red-700 dark:text-red-300'}>
                        {formatSigned(row.points)}
                      </span>
                    </td>
                    <td data-label={translate("الرصيد")} className="text-center font-mono font-black text-[var(--text)] tabular-nums">
                      {formatSigned(row.running_balance)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
