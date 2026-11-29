import { useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  GitCompare,
  Plus,
  ReceiptText,
  RefreshCcw,
  UsersRound,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { formatNumber, translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { toast } from '../../store/toast';
import { useMembers } from '../members/api';
import { usePlatform } from '../platform/store';
import { useTeamAnalytics } from './api';
import { BonusStatementPanel } from './BonusStatementPanel';
import { exportTeamAnalyticsExcel } from './exportStatement';
import './analytics.css';

type Tab = 'teams' | 'ledger';

const ON_LEAVE_FORMS = {
  ar: {
    zero: 'مفيش أعضاء في إجازة اليوم',
    one: 'عضو واحد في إجازة اليوم',
    two: 'عضوان في إجازة اليوم',
    few: '{p0} أعضاء في إجازة اليوم',
    many: '{p0} عضو في إجازة اليوم',
    other: '{p0} عضو في إجازة اليوم',
  },
  en: {
    zero: 'No members on leave today',
    one: '{p0} member on leave today',
    other: '{p0} members on leave today',
  },
};

/** تلميح الرسم بألوان الثيم: الافتراضي كان أبيض داخل الوضع الداكن بتباين 2.53:1. */
const CHART_TOOLTIP_PROPS = {
  contentStyle: {
    background: 'var(--card)',
    border: '1px solid var(--border)',
    borderRadius: 12,
    boxShadow: 'var(--shadow-sm)',
    color: 'var(--text)',
    fontSize: 12,
    direction: 'rtl' as const,
  },
  labelStyle: { color: 'var(--text)', fontWeight: 700, marginBlockEnd: 4 },
  itemStyle: { color: 'var(--text)' },
  cursor: { fill: 'color-mix(in srgb, var(--primary) 8%, transparent)' },
};

type TooltipPayloadEntry = { payload?: { fullName?: string } };

function fullTeamNameLabel(_label: unknown, payload: ReadonlyArray<TooltipPayloadEntry>): string {
  return payload?.[0]?.payload?.fullName ?? '';
}

function ChartDataTable({
  caption,
  rows,
  columns,
}: {
  caption: string;
  rows: Array<{ name: string; values: Array<string | number> }>;
  columns: string[];
}) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr><th scope="col">{translate("الفريق")}</th>{columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map((row) => <tr key={row.name}><th scope="row">{row.name}</th>{row.values.map((value, index) => <td key={`${row.name}-${index}`}>{value}</td>)}</tr>)}
        </tbody>
      </table>
    </div>
  );
}

export default function AnalyticsPage() {
  const { locale } = useLocale();
  const navigate = useNavigate();
  const platform = usePlatform();
  const [tab, setTab] = useState<Tab>('teams');
  const [selectedMemberId, setSelectedMemberId] = useState<number | null>(null);
  const [exportingTeams, setExportingTeams] = useState(false);
  const tabTeamsRef = useRef<HTMLButtonElement | null>(null);
  const tabLedgerRef = useRef<HTMLButtonElement | null>(null);

  const teamsQuery = useTeamAnalytics();
  const membersQuery = useMembers();

  const teams = teamsQuery.data ?? [];
  const members = membersQuery.data ?? [];

  const activeMember = useMemo(
    () => members.find((m) => m.id === selectedMemberId) ?? members[0] ?? null,
    [members, selectedMemberId],
  );

  const highlights = useMemo(() => {
    const withOnTime = teams.filter((t) => t.on_time_rate !== null);
    const bestOnTime = [...withOnTime].sort((a, b) => (b.on_time_rate ?? 0) - (a.on_time_rate ?? 0))[0] ?? null;
    const bestBonus = [...teams].sort((a, b) => b.avg_bonus_per_member - a.avg_bonus_per_member)[0] ?? null;
    const lowestRev = [...teams]
      .filter((t) => t.total_assignments > 0)
      .sort((a, b) => a.avg_revisions_per_task - b.avg_revisions_per_task)[0] ?? null;
    const totalOnLeave = teams.reduce((s, t) => s + t.on_leave_count, 0);
    return { bestOnTime, bestBonus, lowestRev, totalOnLeave };
  }, [teams]);

  const chartData = useMemo(
    () =>
      teams.map((t) => ({
        name: t.team_name.length > 14 ? `${t.team_name.slice(0, 14)}…` : t.team_name,
        fullName: t.team_name,
        // null = لا توجد مهام مسلَّمة (ليس 0%) — الرسم يترك فجوة والجدول يعرض «—».
        onTime: t.on_time_rate,
        approval: t.approval_rate ?? null,
        avgBonus: Number(t.avg_bonus_per_member ?? 0),
        revisions: t.total_revisions,
      })),
    [teams],
  );

  const handleExportTeams = async () => {
    if (teams.length === 0 || exportingTeams) return;
    setExportingTeams(true);
    try {
      await exportTeamAnalyticsExcel({ teams, platform, locale });
      toast.success(translate("تم تصدير مقارنة أداء الفرق بصيغة Excel."));
    } catch {
      toast.error(translate("تعذر تصدير ملف Excel."));
    } finally {
      setExportingTeams(false);
    }
  };

  const focusTab = (next: Tab) => {
    window.requestAnimationFrame(() => {
      (next === 'teams' ? tabTeamsRef : tabLedgerRef).current?.focus();
    });
  };

  const selectTab = (next: Tab) => {
    setTab(next);
    focusTab(next);
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const order: Tab[] = ['teams', 'ledger'];
    const index = order.indexOf(tab);
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      event.preventDefault();
      selectTab(order[(index + 1) % order.length]);
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      event.preventDefault();
      selectTab(order[(index - 1 + order.length) % order.length]);
    } else if (event.key === 'Home') {
      event.preventDefault();
      selectTab('teams');
    } else if (event.key === 'End') {
      event.preventDefault();
      selectTab('ledger');
    }
  };

  return (
    <div className="analytics-page grid min-w-0 gap-6 text-start" dir={localeDirection()}>
      <PageHeader
        icon={<BarChart3 size={24} />}
        title={translate("تحليلات الفرق وكشف حساب البونص")}
        description={translate("مقارنة شاملة لأداء الفرق الداخلية (الالتزام بالموعد، التعديلات، متوسط النقاط) + كشف حساب بونص تفصيلي لكل عضو مع تصدير Excel/PDF.")}
        actions={
          tab === 'teams' && teams.length > 0 ? (
            <Button
              variant="secondary"
              onClick={() => { void handleExportTeams(); }}
              icon={<FileSpreadsheet size={16} />}
              isLoading={exportingTeams}
              loadingText={translate("بنصدّر...")}
              fullOnMobile
            >
              {translate("تصدير مقارنة الفرق Excel")}
            </Button>
          ) : undefined
        }
      />

      {/* Tab Switcher */}
      <div className="grid grid-cols-2 gap-2 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-1.5 sm:inline-grid sm:w-fit" role="tablist" aria-label={translate("مقارنة أداء الفرق")}>
        <button
          ref={tabTeamsRef}
          id="analytics-teams-tab"
          type="button"
          onClick={() => setTab('teams')}
          onKeyDown={handleTabKeyDown}
          role="tab"
          aria-selected={tab === 'teams'}
          aria-controls="analytics-teams-panel"
          tabIndex={tab === 'teams' ? 0 : -1}
          className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
            tab === 'teams'
              ? 'bg-[var(--primary)] text-white'
              : 'text-[var(--text-2)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <GitCompare size={15} aria-hidden="true" />
          {translate("مقارنة أداء الفرق")}
        </button>
        <button
          ref={tabLedgerRef}
          id="analytics-ledger-tab"
          type="button"
          onClick={() => setTab('ledger')}
          onKeyDown={handleTabKeyDown}
          role="tab"
          aria-selected={tab === 'ledger'}
          aria-controls="analytics-ledger-panel"
          tabIndex={tab === 'ledger' ? 0 : -1}
          className={`flex min-h-11 items-center justify-center gap-2 rounded-xl px-4 text-xs font-extrabold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${
            tab === 'ledger'
              ? 'bg-[var(--primary)] text-white'
              : 'text-[var(--text-2)] hover:bg-[var(--surface-2)]'
          }`}
        >
          <ReceiptText size={15} aria-hidden="true" />
          {translate("كشف حساب البونص")}
        </button>
      </div>

      {tab === 'teams' ? (
        teamsQuery.isLoading ? (
          <CardSkeletons count={3} />
        ) : teamsQuery.isError ? (
          <ErrorState
            message={translate("تعذر تحميل تحليلات الفرق. جرّب تاني بعد لحظات.")}
            onRetry={() => { void teamsQuery.refetch(); }}
          />
        ) : teams.length === 0 ? (
          <div id="analytics-teams-panel" className="grid gap-5" role="tabpanel" aria-labelledby="analytics-teams-tab">
            <h2 className="sr-only">{translate("مقارنة أداء الفرق")}</h2>
            <EmptyState
              title={translate("لا توجد فرق داخلية بعد")}
              description={translate("أنشئ فرقاً داخلية وأضف لها أعضاء لعرض مقارنة الأداء هنا.")}
              action={<Button onClick={() => navigate('/admin/teams')} icon={<Plus size={17} />} fullOnMobile>{translate("أضف أول فريق")}</Button>}
            />
          </div>
        ) : (
          <div id="analytics-teams-panel" className="grid min-w-0 gap-5" role="tabpanel" aria-labelledby="analytics-teams-tab">
            <h2 className="sr-only">{translate("مقارنة أداء الفرق")}</h2>
            {/* Highlight KPI Cards */}
            <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Card className="grid min-w-0 gap-1">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)]">
                  <Clock size={14} className="text-emerald-600" aria-hidden="true" />
                  {translate("الأعلى التزاماً بالموعد")}
                </span>
                <strong className="truncate text-base font-black text-[var(--text)]">
                  {highlights.bestOnTime ? highlights.bestOnTime.team_name : '—'}
                </strong>
                <span className="font-mono text-xs font-bold text-emerald-700 dark:text-emerald-300">
                  {highlights.bestOnTime?.on_time_rate != null ? `${highlights.bestOnTime.on_time_rate}%` : '—'}
                </span>
              </Card>
              <Card className="grid min-w-0 gap-1">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)]">
                  <Award size={14} className="text-amber-600" aria-hidden="true" />
                  {translate("الأعلى متوسط بونص")}
                </span>
                <strong className="truncate text-base font-black text-[var(--text)]">
                  {highlights.bestBonus ? highlights.bestBonus.team_name : '—'}
                </strong>
                <span className="font-mono text-xs font-bold text-amber-700 dark:text-amber-300">
                  {highlights.bestBonus ? translate("{p0} نقطة/عضو", { p0: highlights.bestBonus.avg_bonus_per_member }) : '—'}
                </span>
              </Card>
              <Card className="grid min-w-0 gap-1">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)]">
                  <RefreshCcw size={14} className="text-[var(--primary-text)]" aria-hidden="true" />
                  {translate("الأقل متوسط تعديلات")}
                </span>
                <strong className="truncate text-base font-black text-[var(--text)]">
                  {highlights.lowestRev ? highlights.lowestRev.team_name : '—'}
                </strong>
                <span className="font-mono text-xs font-bold text-[var(--text-2)]">
                  {highlights.lowestRev ? translate("{p0} تعديل/مهمة", { p0: highlights.lowestRev.avg_revisions_per_task }) : '—'}
                </span>
              </Card>
              <Card className="grid min-w-0 gap-1">
                <span className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-muted)]">
                  <UsersRound size={14} className="text-violet-600" aria-hidden="true" />
                  {translate("الفرق النشطة / المجازين")}
                </span>
                <strong className="font-mono text-xl font-black text-[var(--text)] tabular-nums">
                  {formatNumber(teams.length)}
                </strong>
                <span className="text-xs font-bold text-[var(--text-muted)]">
                  {translatePlural(highlights.totalOnLeave, ON_LEAVE_FORMS, { p0: formatNumber(highlights.totalOnLeave) })}
                </span>
              </Card>
            </div>

            {/* Interactive Charts */}
            <div className="grid min-w-0 gap-4 lg:grid-cols-2">
              <Card className="grid min-w-0 gap-3">
                <figure className="grid min-w-0 gap-3" aria-labelledby="analytics-on-time-title" aria-describedby="analytics-on-time-description">
                <h3 id="analytics-on-time-title" className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <CheckCircle2 size={16} className="text-emerald-600" aria-hidden="true" />
                  {translate("نسبة التسليم في الموعد والإنجاز (%)")}
                </h3>
                <p id="analytics-on-time-description" className="sr-only">{translate("البيانات المعروضة في الرسم البياني لنسبة التسليم في الموعد والاعتماد.")} {translate("اعرض أرقام الرسم البياني في جدول نصي أسفل الرسم للمقارنة بسهولة.")}</p>
                <div className="h-64 w-full min-w-0" dir="ltr" role="img" aria-label={translate("نسبة التسليم في الموعد والإنجاز (%)")}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                      <Tooltip
                        {...CHART_TOOLTIP_PROPS}
                        formatter={(value) => (value == null ? '—' : `${value}%`)}
                        labelFormatter={fullTeamNameLabel}
                      />
                      <Legend />
                      <Bar dataKey="onTime" name={translate("في الموعد")} fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="approval" name={translate("نسبة الاعتماد")} fill="#c8412b" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <ChartDataTable
                  caption={translate("نسبة التسليم في الموعد والإنجاز (%)")}
                  columns={[translate("في الموعد %"), translate("نسبة الاعتماد %")]}
                  rows={chartData.map((row) => ({
                    name: row.name,
                    values: [
                      row.onTime == null ? '—' : `${row.onTime}%`,
                      row.approval == null ? '—' : `${row.approval}%`,
                    ],
                  }))}
                />
                </figure>
              </Card>

              <Card className="grid min-w-0 gap-3">
                <figure className="grid min-w-0 gap-3" aria-labelledby="analytics-bonus-title" aria-describedby="analytics-bonus-description">
                <h3 id="analytics-bonus-title" className="flex items-center gap-2 text-sm font-extrabold text-[var(--text)]">
                  <Award size={16} className="text-amber-600" aria-hidden="true" />
                  {translate("متوسط النقاط للعضو وإجمالي التعديلات")}
                </h3>
                <p id="analytics-bonus-description" className="sr-only">{translate("البيانات المعروضة في الرسم البياني لمتوسط النقاط وعدد التعديلات.")} {translate("اعرض أرقام الرسم البياني في جدول نصي أسفل الرسم للمقارنة بسهولة.")}</p>
                <div className="h-64 w-full min-w-0" dir="ltr" role="img" aria-label={translate("متوسط النقاط للعضو وإجمالي التعديلات")}>
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={chartData} margin={{ top: 8, right: 12, left: 0, bottom: 8 }}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.25} />
                      <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                      <YAxis tick={{ fontSize: 11 }} />
                      <Tooltip
                        {...CHART_TOOLTIP_PROPS}
                        labelFormatter={fullTeamNameLabel}
                      />
                      <Legend />
                      <Bar dataKey="avgBonus" name={translate("متوسط البونص")} fill="#d97706" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="revisions" name={translate("عدد التعديلات")} fill="#8b5cf6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <ChartDataTable
                  caption={translate("متوسط النقاط للعضو وإجمالي التعديلات")}
                  columns={[translate("متوسط البونص"), translate("عدد التعديلات")]}
                  rows={chartData.map((row) => ({ name: row.name, values: [row.avgBonus, row.revisions] }))}
                />
                </figure>
              </Card>
            </div>

            {/* Detailed Team Comparison Table */}
            <div className="min-w-0 max-w-full overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
              <table className="data-table analytics-table w-full text-sm">
                <caption className="sr-only">{translate("مقارنة أداء الفرق")}</caption>
                <thead>
                  <tr>
                    <th scope="col">{translate("الفريق")}</th>
                    <th scope="col" className="text-center">{translate("الأعضاء")}</th>
                    <th scope="col" className="text-center">{translate("الإنجاز")}</th>
                    <th scope="col" className="text-center">{translate("في الموعد")}</th>
                    <th scope="col" className="text-center">{translate("التعديلات")}</th>
                    <th scope="col" className="text-center">{translate("متوسط النقاط")}</th>
                    <th scope="col" className="text-center">{translate("التقييم")}</th>
                  </tr>
                </thead>
                <tbody>
                  {teams.map((t) => (
                    <tr key={t.team_id}>
                      <td data-label={translate("الفريق")}>
                        <strong className="block font-extrabold text-[var(--text)]">{t.team_name}</strong>
                        {t.lead_name && (
                          <span className="text-xs text-[var(--text-muted)]">{translate("المسؤول: {p0}", { p0: t.lead_name })}</span>
                        )}
                      </td>
                      <td data-label={translate("الأعضاء")} className="text-center font-mono tabular-nums">
                        {t.member_count}
                        {t.on_leave_count > 0 && (
                          <span className="ms-1 rounded-full bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-200">
                            {t.on_leave_count} {translate("إجازة")}
                          </span>
                        )}
                      </td>
                      <td data-label={translate("الإنجاز")} className="text-center font-mono font-bold tabular-nums">
                        <bdi dir="ltr">{t.approved_assignments}/{t.total_assignments}</bdi>{' '}
                        <bdi dir="ltr">({t.approval_rate}%)</bdi>
                      </td>
                      <td data-label={translate("في الموعد")} className="text-center font-mono font-extrabold tabular-nums">
                        <span className={t.on_time_rate != null && t.on_time_rate >= 80 ? 'text-emerald-700 dark:text-emerald-300' : 'text-[var(--text)]'}>
                          {t.on_time_rate != null ? <bdi dir="ltr">{t.on_time_rate}%</bdi> : '—'}
                        </span>
                      </td>
                      <td data-label={translate("التعديلات")} className="text-center font-mono tabular-nums">
                        <bdi dir="ltr">{t.total_revisions}</bdi>{' '}
                        <span className="text-xs text-[var(--text-muted)]"><bdi dir="ltr">({t.avg_revisions_per_task})</bdi></span>
                      </td>
                      <td data-label={translate("متوسط النقاط")} className="text-center font-mono font-extrabold text-[var(--primary-text)] dark:text-[var(--link)] tabular-nums">
                        {t.avg_bonus_per_member}
                      </td>
                      <td data-label={translate("التقييم")} className="text-center font-mono tabular-nums">
                        {t.avg_evaluation_score != null ? <bdi dir="ltr">{t.avg_evaluation_score}%</bdi> : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : (
        <div id="analytics-ledger-panel" className="grid min-w-0 gap-4" role="tabpanel" aria-labelledby="analytics-ledger-tab">
          <h2 className="sr-only">{translate("كشف حساب البونص")}</h2>
          <Card className="flex min-w-0 flex-wrap items-center justify-between gap-3">
            <label className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5 text-sm font-bold text-[var(--text)]" htmlFor="analytics-member-select">
              <span>{translate("اختر العضو لعرض كشف حساب البونص:")}</span>
              <select
                id="analytics-member-select"
                value={activeMember?.id ?? ''}
                onChange={(e) => setSelectedMemberId(Number(e.target.value))}
                disabled={members.length === 0}
                className="min-h-11 w-full min-w-0 max-w-full flex-1 truncate rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)] sm:max-w-sm"
              >
                {members.map((m) => (
                  <option key={m.id} value={m.id}>{m.full_name}</option>
                ))}
              </select>
            </label>
          </Card>

          {membersQuery.isLoading ? (
            <CardSkeletons count={2} />
          ) : membersQuery.isError ? (
            <ErrorState
              message={translate("تعذر تحميل قائمة الأعضاء. جرّب تاني بعد لحظات.")}
              onRetry={() => { void membersQuery.refetch(); }}
            />
          ) : activeMember ? (
            <BonusStatementPanel
              memberId={activeMember.id}
              memberName={activeMember.full_name}
              memberEmail={activeMember.email}
            />
          ) : (
            <EmptyState level={3} title={translate("لا يوجد أعضاء")} description={translate("أضف أعضاء أولاً لعرض كشف حساب البونص.")} />
          )}
        </div>
      )}
    </div>
  );
}
