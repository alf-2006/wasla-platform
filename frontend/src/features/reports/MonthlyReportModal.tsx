import { useMemo, useState } from 'react';
import { Download, FileSpreadsheet, FileText } from 'lucide-react';
import { translate, useLocale } from '../../i18n';
import { Modal } from '../../components/ui/Modal';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import type { Member, Note, Task } from '../../types/db';
import { usePlatform } from '../platform/store';
import { useInternalTeams } from '../teams/api';
import { buildTeamsWithMembers } from '../teams/teamUtils';
import { buildMonthlyReport, currentMonthKey, formatMonthLabel, listRecentMonths } from './monthlyMetrics';
import { exportMonthlyReportExcel, exportMonthlyReportPdf } from './monthlyReportPdf';

export function MonthlyReportModal({
  isOpen,
  onClose,
  members,
  tasks,
  notes,
}: {
  isOpen: boolean;
  onClose: () => void;
  members: Member[];
  tasks: Task[];
  notes: Note[];
}) {
  const { locale } = useLocale();
  const platform = usePlatform();
  const teamsQuery = useInternalTeams();
  const months = useMemo(() => listRecentMonths(12), []);
  const [monthKey, setMonthKey] = useState(currentMonthKey());
  const [teamId, setTeamId] = useState<string>('');
  const [exporting, setExporting] = useState<'pdf' | 'excel' | null>(null);
  const [dirty, setDirty] = useState(false);
  const handleClose = () => {
    if (exporting === null) onClose();
  };

  const teams = useMemo(
    () => buildTeamsWithMembers(teamsQuery.data?.teams ?? [], teamsQuery.data?.memberships ?? [], members),
    [teamsQuery.data, members],
  );

  const selectedTeam = teams.find((t) => String(t.id) === teamId) ?? null;
  const report = useMemo(
    () =>
      buildMonthlyReport(
        members,
        tasks,
        notes,
        monthKey,
        selectedTeam
          ? { teamId: selectedTeam.id, teamName: selectedTeam.name, memberIds: selectedTeam.members.map((m) => m.id) }
          : null,
      ),
    [members, tasks, notes, monthKey, selectedTeam],
  );

  const handlePdf = async () => {
    setExporting('pdf');
    try {
      await exportMonthlyReportPdf(report, platform, locale);
      toast.success(translate("تم تصدير التقرير الشهري PDF."));
    } catch {
      toast.error(translate("تعذر تصدير التقرير PDF."));
    } finally {
      setExporting(null);
    }
  };

  const handleExcel = async () => {
    setExporting('excel');
    try {
      await exportMonthlyReportExcel(report, platform, locale);
      toast.success(translate("تم تصدير التقرير الشهري Excel."));
    } catch {
      toast.error(translate("تعذر تصدير ملف Excel."));
    } finally {
      setExporting(null);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title={translate("تقرير الأداء الشهري")}
      subtitle={formatMonthLabel(monthKey, locale)}
      icon={<FileText size={18} />}
      maxWidth="lg"
      dirty={dirty && exporting === null}
      dirtyMessage={translate("عندك تعديلات مش محفوظة. تقفل من غير ما تحفظ؟")}
      footer={(
        <div className="flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="secondary" onClick={handleClose} disabled={exporting !== null}>
            {translate("إلغاء")}
          </Button>
          <Button type="button" variant="secondary" isLoading={exporting === 'excel'} loadingText={translate("جاري التجهيز...")} disabled={exporting !== null} icon={<FileSpreadsheet size={15} />} onClick={() => void handleExcel()}>
            {translate("تصدير Excel")}
          </Button>
          <Button type="button" isLoading={exporting === 'pdf'} loadingText={translate("جاري التجهيز...")} disabled={exporting !== null} icon={<Download size={15} />} onClick={() => void handlePdf()}>
            {translate("تحميل التقرير PDF")}
          </Button>
        </div>
      )}
    >
      <div className="grid gap-4 text-sm">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="grid gap-1 font-bold">
            <span>{translate("الشهر")}</span>
            <select
              value={monthKey}
              onChange={(e) => { setMonthKey(e.target.value); setDirty(true); }}
              className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-bold text-[var(--text)]"
            >
              {months.map((m) => (
                <option key={m} value={m}>{formatMonthLabel(m, locale)}</option>
              ))}
            </select>
          </label>
          <label className="grid gap-1 font-bold">
            <span>{translate("الفريق (اختياري)")}</span>
            <select
              value={teamId}
              onChange={(e) => { setTeamId(e.target.value); setDirty(true); }}
              className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-bold text-[var(--text)]"
            >
              <option value="">{translate("كل الفريق")}</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("الأعضاء النشطون")}</p>
            <p className="mt-1 font-mono text-lg font-black">{report.activeMembersCount}</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("نسبة الإنجاز")}</p>
            <p className="mt-1 font-mono text-lg font-black">{report.completionRate}%</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("الالتزام بالموعد")}</p>
            <p className="mt-1 font-mono text-lg font-black">{report.onTimeRate}%</p>
          </div>
          <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("بونص الشهر")}</p>
            <p className="mt-1 font-mono text-lg font-black text-primary dark:text-link">
              {report.totalMonthlyBonus >= 0 ? `+${report.totalMonthlyBonus}` : report.totalMonthlyBonus}
            </p>
          </div>
        </div>

        {report.topPerformers.length > 0 && (
          <div className="grid gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3">
            <p className="text-xs font-bold text-[var(--text-muted)]">{translate("أوائل الشهر:")}</p>
            {report.topPerformers.slice(0, 3).map((m, idx) => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-xs">
                <span className="font-bold text-[var(--text)]">#{idx + 1} {m.fullName}</span>
                <span className="font-mono text-[var(--text-muted)]">
                  {m.approvedTasks}/{m.assignedTasks} · {m.bonusInfinite ? '∞' : `${m.monthlyBonus >= 0 ? '+' : ''}${m.monthlyBonus}`}
                </span>
              </div>
            ))}
          </div>
        )}

      </div>
    </Modal>
  );
}
