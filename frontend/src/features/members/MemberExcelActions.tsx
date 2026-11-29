import { translate, translatePlural, useLocale } from '../../i18n';
import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileUp, Upload } from 'lucide-react';
import type { Member, MemberCustomField, MemberInsert } from '../../types/db';
import { useBulkUpsertMembers } from './api';
import { parseMemberWorkbook, downloadMembersWorkbook, downloadMembersTemplate } from './memberExcel';
import { Modal } from '../../components/ui/Modal';
import { toast } from '../../store/toast';
import { Button } from '../../components/ui/Button';
import { isMemberActive } from './memberDisplay';

export function MemberExcelActions({
  members,
  customFields = [],
}: {
  members: Member[];
  customFields?: MemberCustomField[];
}) {
  useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const importMembers = useBulkUpsertMembers();
  const [isOpen, setIsOpen] = useState(false);
  const [rows, setRows] = useState<MemberInsert[]>([]);
  const [message, setMessage] = useState('');
  const [fileName, setFileName] = useState('');
  const [issues, setIssues] = useState<Array<{ row: number; reason: string }>>([]);
  const formId = 'member-excel-import-form';

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const parsed = await parseMemberWorkbook(await file.arrayBuffer(), members, customFields);
      setRows(parsed.members);
      setIssues(parsed.skippedRows);
      setMessage(translatePlural(parsed.members.length, {
        ar: { zero: 'مفيش صفوف جاهزة للاستيراد.', one: 'اتجهز عضو واحد للاستيراد.', two: 'اتجهز عضوان للاستيراد.', few: 'اتجهز {count} أعضاء للاستيراد.', many: 'اتجهز {count} عضواً للاستيراد.', other: 'اتجهز {count} عضو للاستيراد.' },
        en: { zero: 'No rows are ready to import.', one: '1 member is ready to import.', other: '{count} members are ready to import.' },
      }));
    } catch (cause) {
      setIssues([]);
      setMessage(cause instanceof Error ? cause.message : translate('معرفناش نقرا ملف Excel.'));
    }
  };

  const confirmImport = async () => {
    try {
      await importMembers.mutateAsync(rows);
      setRows([]);
      setIssues([]);
      setIsOpen(false);
      setMessage('');
      toast.success(translate("بيانات الأعضاء اتستوردت بنجاح."));
    } catch (cause) {
      const msg = cause instanceof Error ? cause.message : translate('حصلت مشكلة في الاستيراد.');
      setMessage(msg);
      toast.error(msg);
    }
  };

  return (
    <>
      <Button
        variant="secondary"
        onClick={() => {
          setIsOpen(true);
          setRows([]);
          setMessage('');
          setIssues([]);
          setFileName('');
        }}
        icon={<Upload size={17} />}
        fullOnMobile
        className="whitespace-nowrap"
      >{translate("استيراد بيانات")}</Button>
      <Button
        variant="secondary"
        onClick={() => {
          if (!members.length) {
            toast.warning(translate("مفيش بيانات نصدّرها."));
            return;
          }
          void downloadMembersWorkbook(members, customFields).catch((err) => {
            toast.error(err instanceof Error ? err.message : translate("فشل تصدير ملف Excel."));
          });
        }}
        icon={<Download size={17} />}
        fullOnMobile
        className="whitespace-nowrap"
      >{translate("تصدير Excel")}</Button>
      <Modal
        isOpen={isOpen}
        onClose={() => setIsOpen(false)}
        title={translate("استيراد بيانات الأعضاء من Excel")}
        maxWidth="xl"
        dirty={rows.length > 0}
        footer={(
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => setIsOpen(false)} fullOnMobile>{translate("إلغاء")}</Button>
            <Button
              form={formId}
              type="submit"
              disabled={!rows.length}
              isLoading={importMembers.isPending}
              loadingText={translate("بنستورد...")}
              fullOnMobile
            >{translate("تأكيد الاستيراد")}</Button>
          </div>
        )}
      >
        <form
          id={formId}
          onSubmit={(event) => {
            event.preventDefault();
            void confirmImport();
          }}
          className="grid gap-4"
        >
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
            <h3 className="text-sm font-black text-[var(--text)]">{translate("خطوات الاستيراد")}</h3>
            <ol className="mt-2 grid gap-1.5 ps-5 text-sm leading-6 text-[var(--text-2)]">
              <li>{translate("اختار ملف Excel أو CSV فيه صف العناوين في أول سطر.")}</li>
              <li>{translate("راجع المعاينة والصفوف المستبعدة قبل التأكيد.")}</li>
              <li>{translate("اضغط تأكيد الاستيراد لتحديث المطابق وإضافة الجديد.")}</li>
            </ol>
          </div>
          <label className="grid cursor-pointer gap-3 rounded-2xl border-2 border-dashed border-[var(--border)] bg-[var(--bg)] p-5 text-center transition-colors hover:border-[var(--primary)] focus-within:border-[var(--primary)] focus-within:ring-2 focus-within:ring-[var(--primary)]/30">
            <FileSpreadsheet size={34} className="mx-auto text-primary dark:text-link" aria-hidden="true" />
            <span className="text-sm font-bold">{translate("اختار ملف Excel أو CSV")}</span>
            <span className="mx-auto inline-flex min-h-11 max-w-full items-center justify-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-bold text-primary dark:text-link">
              <FileUp size={16} className="shrink-0" aria-hidden="true" />
              <span className="truncate">{fileName || translate("اختار ملف من جهازك")}</span>
            </span>
            <input
              ref={inputRef}
              type="file"
              accept=".xlsx,.xls,.csv"
              onChange={(event) => {
                setFileName(event.target.files?.[0]?.name ?? '');
                void chooseFile(event.target.files?.[0]);
              }}
              className="sr-only"
            />
          </label>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-[var(--text-muted)]">{translate("الأعمدة المطلوبة: الاسم الكامل والبريد الإلكتروني. الباقي اختياري.")}</p>
            <button
              type="button"
              onClick={() => {
                void downloadMembersTemplate(customFields).catch((cause: unknown) => toast.error(cause instanceof Error ? cause.message : translate("معرفناش ننزّل القالب.")));
              }}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm font-bold text-[var(--primary-text)] hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] dark:text-link"
            >
              <Download size={16} aria-hidden="true" />{translate("تنزيل قالب Excel")}
            </button>
          </div>
          {message && (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm" role="status">
              {message}
            </p>
          )}
          {issues.length > 0 && (
            <div className="grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-100" role="status">
              <h3 className="font-black">{translate("صفوف اتسابَت للمراجعة")}</h3>
              <ul className="grid gap-1 ps-5" dir="auto">
                {issues.slice(0, 12).map((issue) => <li key={`${issue.row}-${issue.reason}`}>{translate("الصف {p0}: {p1}", { p0: String(issue.row), p1: issue.reason })}</li>)}
              </ul>
              {issues.length > 12 && <p className="text-xs font-bold">{translate("فيه صفوف مستبعدة أكتر، راجع الملف الأصلي لو محتاج تفاصيلها.")}</p>}
            </div>
          )}
          {rows.length > 0 && (
            <>
              <div className="max-h-64 overflow-auto rounded-xl border border-[var(--border)]">
                <table className="data-table w-full text-start text-sm">
                  <caption className="sr-only">{translate("معاينة أول 10 أعضاء جاهزين للاستيراد")}</caption>
                  <thead>
                    <tr>
                      <th>{translate("الاسم")}</th>
                      <th>{translate("البريد الإلكتروني")}</th>
                      <th>{translate("حالة العمل")}</th>
                      <th>{translate("الجهاز")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, 10).map((row) => (
                      <tr key={row.email}>
                        <td data-label={translate("الاسم")}>{row.full_name}</td>
                        <td data-label={translate("البريد الإلكتروني")} dir="ltr">
                          {row.email}
                        </td>
                        <td data-label={translate("حالة العمل")}>{row.work_status ? (isMemberActive(row.work_status) ? translate('نشط') : translate('غير نشط')) : translate('—')}</td>
                        <td data-label={translate("الجهاز")}>{row.device || translate('—')}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="text-sm text-[var(--text-muted)]">{translate("هيتحدّث الأعضاء المطابقين للإيميل، وهينضاف الأعضاء الجدد.")}</p>
            </>
          )}
          {rows.length === 0 && (
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("زر «تأكيد الاستيراد» بيتفعّل بعد ما تختار ملف فيه صفوف صالحة.")}</p>
          )}
        </form>
      </Modal>
    </>
  );
}
