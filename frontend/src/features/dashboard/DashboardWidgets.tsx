import { translate, translatePlural, useLocale, formatList } from '../../i18n';
import { Trophy, TrendingDown, Clock, Activity, History, Laptop, BarChart3, Users, PieChart as PieChartIcon, ChevronLeft, ChevronDown, ChevronUp } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, AreaChart, Area, CartesianGrid, ReferenceLine } from 'recharts';
import type { Task } from '../../types/db';
import type { DashboardMetrics } from './metrics';
import { useThemeStore } from '../../store/theme';
import { usePlatformStore } from '../platform/store';
import { useAuthStore } from '../../store/auth';
import { formatDate, formatDateRange, formatRelativeTime, isolateBidi } from '../../lib/dateUtils';
import { formatSigned } from '../../lib/arabic';

/** ألوان الرسوم من الـ design tokens حتى تتبع الثيم (فاتح/داكن) */
function useChartColors() {
  // الاشتراك في الثيم وهوية المنصة يعيد الرسم عند التبديل فتبقى الألوان متزامنة
  useThemeStore((s) => s.theme);
  usePlatformStore((s) => s.settings);
  const css = (name: string) =>
    getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return {
    success: css('--success'),
    info: css('--info'),
    danger: css('--danger'),
    warning: css('--warning'),
    muted: css('--muted-foreground'),
    primary: css('--primary'),
  };
}

const tooltipStyle = { borderRadius: '12px', border: '1px solid var(--border)', background: 'var(--surface)', fontWeight: 'bold' } as const;

function Panel({ title, icon, action, tone = 'default', className = '', children, collapsed = false, onToggle, isCustomizing = false, onMoveUp, onMoveDown }: { title: string; icon: ReactNode; action?: { label: string; onClick: () => void }; tone?: 'default' | 'danger' | 'warning'; className?: string; children: ReactNode; collapsed?: boolean; onToggle?: () => void; isCustomizing?: boolean; onMoveUp?: () => void; onMoveDown?: () => void }) {
  useLocale();
  const tones = {
    default: 'border-border bg-card',
    danger: 'border-border bg-card',
    warning: 'border-border bg-card',
  };
  return (
    <section className={`flex min-w-0 flex-col rounded-xl border p-4 shadow-xs sm:p-5 ${tones[tone]} ${className}`}>
      <header className={`flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2.5 ${collapsed ? '' : 'mb-3'}`}>
        <h3 className="flex min-w-0 flex-1 items-center gap-2 font-extrabold text-foreground">{icon}<span className="min-w-0 break-words [overflow-wrap:anywhere]">{title}</span></h3>
        <div className="flex shrink-0 items-center gap-1">
          {action && <button type="button" onClick={action.onClick} className="inline-flex min-h-11 items-center gap-1 rounded-xl px-2.5 text-sm font-bold text-primary transition-colors hover:bg-accent dark:text-link">{translate(action.label)}<ChevronLeft size={16} aria-hidden="true" /></button>}
          {isCustomizing && <><button type="button" onClick={onMoveUp} className="inline-flex size-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" aria-label={translate('تحريك القسم لأعلى')} title={translate('تحريك القسم لأعلى')}><ChevronUp size={17} aria-hidden="true" /></button><button type="button" onClick={onMoveDown} className="inline-flex size-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground disabled:opacity-40" aria-label={translate('تحريك القسم لأسفل')} title={translate('تحريك القسم لأسفل')}><ChevronDown size={17} aria-hidden="true" /></button></>}
          {onToggle && <button type="button" onClick={onToggle} className="inline-flex size-11 items-center justify-center rounded-xl text-muted-foreground hover:bg-accent hover:text-foreground" aria-expanded={!collapsed} aria-label={translate(collapsed ? 'إظهار القسم' : 'إخفاء القسم')} title={translate(collapsed ? 'إظهار القسم' : 'إخفاء القسم')}><ChevronDown size={17} className={collapsed ? '' : 'rotate-180'} aria-hidden="true" /></button>}
        </div>
      </header>
      {!collapsed && children}
    </section>
  );
}

function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  useLocale();
  return <div className="grid min-h-32 flex-1 place-items-center content-center gap-2 text-center text-sm font-bold text-muted-foreground">{icon}<span>{translate(text)}</span></div>;
}

type WidgetId = 'tasks' | 'top' | 'devices' | 'lowest' | 'zero' | 'timeline' | 'late' | 'activity';
type WidgetLayout = { id: WidgetId; visible: boolean };
const defaultWidgetIds: WidgetId[] = ['tasks', 'top', 'devices', 'lowest', 'zero', 'timeline', 'late', 'activity'];
const widgetLabels: Record<WidgetId, string> = {
  tasks: 'حالة التكليفات',
  top: 'الأعلى نقاطًا',
  devices: 'جاهزية الأجهزة',
  lowest: 'محتاجين متابعة (الأقل نقاط)',
  zero: 'بدون نقاط بعد',
  timeline: 'صافي تغير البونص',
  late: 'متأخرين عن مواعيد التسليم',
  activity: 'أحدث النشاطات',
};
const defaultLayout = (): WidgetLayout[] => defaultWidgetIds.map((id) => ({ id, visible: true }));
function readLayout(userId: string | null): WidgetLayout[] {
  if (!userId || typeof window === 'undefined') return defaultLayout();
  try {
    const parsed = JSON.parse(window.localStorage.getItem(`wasla_dashboard_layout_v1:${userId}`) || 'null') as unknown;
    if (!Array.isArray(parsed)) return defaultLayout();
    const valid = parsed.filter((item): item is WidgetLayout => Boolean(item && typeof item === 'object' && defaultWidgetIds.includes((item as WidgetLayout).id) && typeof (item as WidgetLayout).visible === 'boolean'));
    const missing = defaultWidgetIds.filter((id) => !valid.some((item) => item.id === id)).map((id) => ({ id, visible: true }));
    return [...valid, ...missing];
  } catch {
    return defaultLayout();
  }
}

/** وصف نصي مختصر للرسم لقارئ الشاشة (الرسوم نفسها غير قابلة للوصول). */
function chartSummary(items: ReadonlyArray<{ name: string; value: number }>) {
  return formatList(items.map((item) => `${item.name}: ${item.value}`));
}

type WidgetDescriptor = {
  title: string;
  icon: ReactNode;
  tone?: 'default' | 'danger' | 'warning';
  className?: string;
  action?: { label: string; onClick: () => void };
  content: ReactNode;
};

export function DashboardWidgets({ metrics, tasks: _tasks }: { metrics: DashboardMetrics; tasks: Task[] }) {
  useLocale();
  const navigate = useNavigate();
  const userId = useAuthStore((state) => state.user?.id ?? null);
  const [layout, setLayout] = useState<WidgetLayout[]>(() => readLayout(userId));
  const [collapsed, setCollapsed] = useState<Partial<Record<WidgetId, boolean>>>({});
  const [isCustomizing, setIsCustomizing] = useState(false);
  useEffect(() => setLayout(readLayout(userId)), [userId]);
  useEffect(() => {
    if (!userId || typeof window === 'undefined') return;
    try { window.localStorage.setItem(`wasla_dashboard_layout_v1:${userId}`, JSON.stringify(layout)); } catch { /* storage is optional */ }
  }, [layout, userId]);
  const moveWidget = (id: WidgetId, direction: -1 | 1) => setLayout((current) => {
    const index = current.findIndex((item) => item.id === id);
    const nextIndex = index + direction;
    if (index < 0 || nextIndex < 0 || nextIndex >= current.length) return current;
    const next = [...current];
    [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
    return next;
  });
  const setWidgetVisible = (id: WidgetId, visible: boolean) => setLayout((current) => current.map((item) => item.id === id ? { ...item, visible } : item));
  const resetLayout = () => { setLayout(defaultLayout()); setCollapsed({}); };
  const chart = useChartColors();

  // اللون مربوط بالفئة نفسها (وليس بترتيبها بعد الفلترة) حتى لا تتبدل الألوان
  const taskSlices = [
    { name: translate('اتعتمدت'), value: metrics.approvedTasks ?? 0, color: chart.success, token: 'var(--success)' },
    { name: translate('تحت التنفيذ'), value: metrics.inProgress ?? 0, color: chart.info, token: 'var(--info)' },
    { name: translate('تحت المراجعة'), value: metrics.underReview ?? 0, color: chart.warning, token: 'var(--warning)' },
    { name: translate('متأخر'), value: metrics.overdue ?? 0, color: chart.danger, token: 'var(--danger)' },
    { name: translate('لسه مبدأش'), value: metrics.notStarted ?? 0, color: chart.muted, token: 'var(--muted-foreground)' },
  ];
  const tasksData = taskSlices.filter((slice) => slice.value > 0);
  const totalAssignments = taskSlices.reduce((sum, slice) => sum + slice.value, 0);

  const deviceData = [
    { name: translate('لابتوب'), count: metrics.laptopCount ?? 0, fill: chart.success },
    { name: translate('كمبيوتر'), count: metrics.pcCount ?? 0, fill: chart.info },
    { name: translate('تابلت/هاتف'), count: Math.max(0, (metrics.totalMembers ?? 0) - (metrics.laptopCount ?? 0) - (metrics.pcCount ?? 0)), fill: chart.warning },
  ];
  const timeline = metrics.timelineData ?? [];
  const hasTimeline = timeline.some((point) => Number(point.bonus) !== 0);
  const timelineRange = timeline.length > 0 ? formatDateRange(timeline[0]?.date, timeline.at(-1)?.date) : '';
  const activity = (metrics.recentActivity ?? []).slice(0, 6);

  const widgets: Record<WidgetId, WidgetDescriptor> = {
    // 1. حالة المهام
    tasks: {
      title: 'حالة التكليفات',
      icon: <PieChartIcon size={18} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />,
      action: { label: 'إدارة المهام', onClick: () => navigate('/admin/tasks') },
      content: tasksData.length > 0 ? (
        <>
          <div className="relative h-52 w-full" role="img" aria-label={`${translate('حالة التكليفات')}: ${chartSummary(tasksData)}`}>
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={tasksData} innerRadius={62} outerRadius={84} paddingAngle={3} dataKey="value" stroke="none" isAnimationActive={false}>
                  {tasksData.map((slice) => <Cell key={slice.name} fill={slice.color} />)}
                </Pie>
                <Tooltip contentStyle={tooltipStyle} itemStyle={{ color: 'var(--text)' }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 grid place-items-center content-center text-center">
              <span className="font-mono text-2xl font-extrabold tabular-nums">{totalAssignments}</span>
              <span className="text-xs font-bold text-muted-foreground">{translate("تكليف")}</span>
            </div>
          </div>
          <ul className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs font-bold text-foreground">
            {tasksData.map((slice) => (
              <li key={slice.name} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ backgroundColor: slice.token }} aria-hidden="true" />{slice.name} <span className="font-mono tabular-nums text-muted-foreground">{slice.value}</span></li>
            ))}
          </ul>
        </>
      ) : <Empty icon={<PieChartIcon size={28} className="opacity-40" aria-hidden="true" />} text="مفيش تكليفات لسه" />,
    },
    // 2. أعلى 3
    top: {
      title: 'الأعلى نقاطًا',
      icon: <Trophy size={18} className="shrink-0 text-amber-500" aria-hidden="true" />,
      action: { label: 'لوحة الترتيب', onClick: () => navigate('/admin/ranking') },
      content: (metrics.topMembers ?? []).length > 0 ? (
        <ol className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-2">
          {metrics.topMembers.map((m, i) => (
            <li key={m.id} className="min-w-0">
              <button type="button" onClick={() => navigate('/admin/ranking')} className="flex min-h-14 w-full min-w-0 items-center justify-between gap-3 rounded-xl border border-border bg-background/70 px-3 py-2 text-start transition-colors hover:border-primary/45 hover:bg-accent">
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span className={`grid size-9 shrink-0 place-items-center rounded-lg font-mono font-bold ${i === 0 ? 'bg-amber-500 text-slate-950' : i === 1 ? 'bg-slate-400 text-slate-950' : 'bg-amber-700 text-white'}`} aria-hidden="true">{String(i + 1).padStart(2, '0')}</span>
                  <span className="min-w-0 flex-1 break-words font-bold leading-5 text-foreground [overflow-wrap:anywhere]" dir="auto">{m.full_name}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1 rounded-lg border border-primary/25 bg-accent px-2.5 py-1 font-mono text-sm font-bold tabular-nums text-primary dark:text-link">
                  {m.bonus_infinite === true ? <span>{translate('غير محدود')}</span> : <span aria-label={translate('{p0} نقطة', {p0: (formatSigned(m.totalBonus))})}>{formatSigned(m.totalBonus)}</span>}
                </span>
              </button>
            </li>
          ))}
        </ol>
      ) : <Empty icon={<Trophy size={28} className="opacity-40" aria-hidden="true" />} text="لسه مفيش بونص متسجل" />,
    },
    // 3. الأجهزة
    devices: {
      title: 'جاهزية الأجهزة',
      icon: <Laptop size={18} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />,
      content: (
        <div className="h-44 w-full" role="img" aria-label={`${translate('جاهزية الأجهزة')}: ${chartSummary(deviceData.map((d) => ({ name: d.name, value: d.count })))}`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={deviceData} margin={{ top: 10, right: 0, left: -20, bottom: 0 }}>
              <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)', fontWeight: 600 }} />
              <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
              <Tooltip cursor={{ fill: 'transparent' }} contentStyle={tooltipStyle} itemStyle={{ color: 'var(--text)' }} formatter={(value) => [value, translate('عضو')]} />
              <Bar dataKey="count" radius={[6, 6, 0, 0]} barSize={40} isAnimationActive={false}>
                {deviceData.map((d) => <Cell key={d.name} fill={d.fill} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      ),
    },
    // 4. الأقل نقاطاً
    lowest: {
      title: 'محتاجين متابعة (الأقل نقاط)',
      tone: 'danger',
      icon: <TrendingDown size={18} className="shrink-0 text-red-600 dark:text-red-400" aria-hidden="true" />,
      content: (metrics.lowestMembers ?? []).length > 0 ? (
        <>
          <ul className="grid min-w-0 gap-1">
            {metrics.lowestMembers.map((m) => (
              <li key={m.id} className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-3 border-b border-dashed border-red-200 py-1.5 last:border-0 dark:border-red-900/50">
                <span className="flex min-w-0 flex-1 basis-[12rem] flex-wrap items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border border-red-200 bg-card font-bold text-red-600 dark:border-red-800" aria-hidden="true">{m.full_name.charAt(0)}</span>
                  <span className="min-w-0 flex-1 basis-[12ch] break-words font-bold leading-5" dir="auto">{m.full_name}</span>
                </span>
                <span className="shrink-0 rounded-md bg-card px-2 py-0.5 font-mono font-bold tabular-nums text-red-600 dark:text-red-400">{formatSigned(m.totalBonus)}</span>
              </li>
            ))}
          </ul>
          {metrics.needsFollowUpCount > metrics.lowestMembers.length && (
            <button type="button" onClick={() => navigate('/admin/members?filter=needs-follow-up')} className="mt-2 inline-flex min-h-11 items-center gap-1 self-start rounded-xl px-2.5 text-sm font-bold text-primary transition-colors hover:bg-accent dark:text-link">
              {translate('افتح القائمة')} {isolateBidi(`(${metrics.needsFollowUpCount})`)}
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          )}
        </>
      ) : <Empty icon={<TrendingDown size={28} className="text-muted-foreground opacity-60" aria-hidden="true" />} text="مفيش أعضاء في نطاق الخطر" />,
    },
    // 5. الرصيد الصفري — حالة محايدة وليست ضمن قائمة الخطر
    zero: {
      title: 'بدون نقاط بعد',
      icon: <Users size={18} className="shrink-0 text-muted-foreground" aria-hidden="true" />,
      content: (metrics.zeroBalanceMembers ?? []).length > 0 ? (
        <>
          <ul className="grid min-w-0 gap-1">
            {metrics.zeroBalanceMembers.map((member) => (
              <li key={member.id} className="flex min-h-11 min-w-0 flex-wrap items-center justify-between gap-3 border-b border-dashed border-border py-1.5 last:border-0">
                <span className="flex min-w-0 flex-1 basis-[12rem] flex-wrap items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full border border-border bg-sunken font-semibold text-muted-foreground" aria-hidden="true">{member.full_name.charAt(0)}</span>
                  <span className="min-w-0 flex-1 basis-[12ch] break-words font-semibold leading-5" dir="auto">{member.full_name}</span>
                </span>
                <span className="shrink-0 text-xs font-semibold text-muted-foreground">{member.created_at ? `${translate('تاريخ الانضمام')}: ${formatRelativeTime(member.created_at)}` : null}</span>
              </li>
            ))}
          </ul>
          {metrics.zeroBalanceCount > metrics.zeroBalanceMembers.length && (
            <button type="button" onClick={() => navigate('/admin/members')} className="mt-2 inline-flex min-h-11 items-center gap-1 self-start rounded-xl px-2.5 text-sm font-bold text-primary transition-colors hover:bg-accent dark:text-link">
              {translate('عرض كل الأعضاء')} {isolateBidi(`(${metrics.zeroBalanceCount})`)}
              <ChevronLeft size={16} aria-hidden="true" />
            </button>
          )}
        </>
      ) : <Empty icon={<Users size={28} className="opacity-40" aria-hidden="true" />} text="لا يوجد رصيد صفري لعرضه" />,
    },
    // 6. صافي تغير البونص عبر الوقت
    timeline: {
      title: 'صافي تغير البونص',
      className: 'lg:col-span-2',
      icon: <BarChart3 size={18} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />,
      content: hasTimeline ? (
        <div>
          <p className="mb-2 text-sm leading-6 text-muted-foreground">{translate("الموجب إضافة نقاط، والسالب خصم. الخط الأوسط هو خط الصفر المرجعي.")}</p>
          <p className="mb-3 text-xs font-semibold text-muted-foreground">{translate('الفترة:')} {isolateBidi(timelineRange)}</p>
          <div className="h-56 w-full" dir="ltr" role="img" aria-label={`${translate('صافي تغير البونص')}: ${chartSummary(timeline.map((point) => ({ name: formatDate(point.date, 'd MMM'), value: point.bonus })))}`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={timeline} margin={{ top: 10, right: 0, left: -25, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <ReferenceLine y={0} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                <XAxis dataKey="date" tickFormatter={(v) => typeof v === 'string' && v.includes('-') ? formatDate(v, 'd MMM') : v} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)', fontWeight: 600 }} dy={10} />
                <YAxis allowDecimals={false} axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: 'var(--muted-foreground)' }} />
                <Tooltip labelFormatter={(v) => typeof v === 'string' && v.includes('-') ? formatDate(v as string, 'd MMMM yyyy') : v} contentStyle={tooltipStyle} itemStyle={{ color: 'var(--text)' }} />
                <Area type="monotone" dataKey="bonus" name={translate('صافي تغير البونص')} stroke={chart.primary} strokeWidth={2.5} fill={chart.primary} fillOpacity={0.18} isAnimationActive={false} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      ) : <Empty icon={<BarChart3 size={28} className="opacity-40" aria-hidden="true" />} text="المنحنى هيظهر بعد تسجيل أول بونص أو خصم" />,
    },
    // 7. المتأخرون
    late: {
      title: 'متأخرين عن مواعيد التسليم',
      tone: 'warning',
      icon: <Clock size={18} className="shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />,
      action: { label: 'عرض المهام', onClick: () => navigate('/admin/tasks?status=late') },
      content: (metrics.lateMembers ?? []).length > 0 ? (
        <ul className="grid gap-1">
          {metrics.lateMembers.slice(0, 6).map((item, idx) => (
            <li key={`${item.member.id}-${idx}`} className="flex min-h-12 items-center justify-between gap-3 border-b border-dashed border-amber-200 py-1.5 last:border-0 dark:border-amber-900/50">
              <span className="grid min-w-0 leading-5">
                <span className="break-words font-bold leading-5" dir="auto">{item.member.full_name}</span>
                <span className="truncate text-xs text-muted-foreground">{item.taskTitle}</span>
              </span>
              <span className="shrink-0 rounded-full bg-red-100 px-2.5 py-0.5 font-mono text-xs font-bold text-red-700 dark:bg-red-900/50 dark:text-red-300">{translate("متأخر")}</span>
            </li>
          ))}
          {metrics.lateMembers.length > 6 && <li className="pt-1 text-xs font-bold text-muted-foreground">{translatePlural(metrics.lateMembers.length - 6, { ar: { one: '+{count} آخر', two: '+{count} آخرين', few: '+{count} آخرين', many: '+{count} آخرين', other: '+{count} آخرين' }, en: { one: '+{count} other', other: '+{count} others' } })}</li>}
        </ul>
      ) : <Empty icon={<Clock size={28} className="text-amber-600 opacity-50" aria-hidden="true" />} text="الكل ملتزم بالمواعيد" />,
    },
    // 8. أحدث النشاطات
    activity: {
      title: 'أحدث النشاطات',
      icon: <History size={18} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />,
      action: { label: 'عرض الكل', onClick: () => navigate('/admin/notes') },
      content: activity.length > 0 ? (
        <ol className="relative grid gap-3 before:absolute before:start-[15px] before:top-2 before:h-[calc(100%-20px)] before:w-0.5 before:bg-border">
          {activity.map((item) => (
            <li key={item.id} className="relative z-10 flex items-start gap-3">
              <span className={`grid size-8 shrink-0 place-items-center rounded-full border-2 border-card text-white ${item.type === 'note' ? 'bg-primary' : item.type === 'task' ? 'bg-[var(--info)]' : 'bg-[var(--success)]'}`} aria-hidden="true">
                {item.type === 'note' ? <Activity size={14} /> : item.type === 'task' ? <Clock size={14} /> : <Users size={14} />}
              </span>
              <div className="min-w-0 flex-1 rounded-xl border border-border bg-background/70 px-3 py-2.5">
                <p className="break-words text-sm font-bold leading-6">{item.title}</p>
                <p className="mt-0.5 flex items-center justify-between gap-2 text-xs font-semibold text-muted-foreground">
                  <span className="truncate">{item.meta}</span>
                  <span className="shrink-0 font-mono">{item.date instanceof Date ? formatRelativeTime(item.date.toISOString()) : translate("دلوقتي")}</span>
                </p>
              </div>
            </li>
          ))}
        </ol>
      ) : <Empty icon={<History size={28} className="opacity-40" aria-hidden="true" />} text="مفيش نشاطات متسجلة" />,
    },
  };

  // الترتيب من الـ layout مباشرة في الـ DOM (وليس عبر CSS order) حتى يتطابق ترتيب الكيبورد/قارئ الشاشة مع المرئي
  const visibleWidgets = layout.filter((item) => item.visible);

  return (
    <section aria-labelledby="dashboard-widgets-title">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="dashboard-widgets-title" className="text-lg font-extrabold text-foreground">{translate('لوحة التحليلات')}</h2>
        <button type="button" onClick={() => setIsCustomizing((value) => !value)} aria-pressed={isCustomizing} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-border bg-card px-3.5 text-sm font-bold text-foreground shadow-xs hover:border-primary/45 hover:bg-accent">
          {translate(isCustomizing ? 'خلصت التخصيص' : 'خصّص اللوحة')}
        </button>
      </div>
      {isCustomizing && <div className="mb-4 rounded-xl border border-primary/20 bg-accent/50 p-3" role="region" aria-label={translate('تخصيص لوحة التحليلات')}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm font-bold text-foreground">{translate('اختار اللي يظهر ورتّبه زي ما يناسبك.')}</p>
          <button type="button" onClick={resetLayout} className="min-h-11 rounded-xl px-3 text-sm font-bold text-primary hover:bg-accent dark:text-link">{translate('رجّع الترتيب الافتراضي')}</button>
        </div>
        <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
          {layout.map((item, index) => (
            <li key={item.id} className="flex min-h-11 items-center gap-1 rounded-lg border border-border bg-card px-2">
              <button
                type="button"
                onClick={() => setWidgetVisible(item.id, !item.visible)}
                aria-pressed={item.visible}
                title={translate(widgetLabels[item.id])}
                className="line-clamp-2 min-w-0 flex-1 px-2 py-1 text-start text-sm font-bold leading-5 text-foreground"
              >
                {translate(widgetLabels[item.id])}
              </button>
              <button type="button" onClick={() => moveWidget(item.id, -1)} disabled={index === 0} aria-label={translate('تحريك القسم لأعلى')} className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-40"><ChevronUp size={16} aria-hidden="true" /></button>
              <button type="button" onClick={() => moveWidget(item.id, 1)} disabled={index === layout.length - 1} aria-label={translate('تحريك القسم لأسفل')} className="inline-flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent disabled:opacity-40"><ChevronDown size={16} aria-hidden="true" /></button>
            </li>
          ))}
        </ul>
      </div>}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
        {visibleWidgets.map(({ id }) => {
          const widget = widgets[id];
          return (
            <Panel
              key={id}
              title={translate(widget.title)}
              icon={widget.icon}
              tone={widget.tone}
              className={widget.className}
              action={widget.action}
              collapsed={collapsed[id]}
              onToggle={() => setCollapsed((state) => ({ ...state, [id]: !state[id] }))}
              isCustomizing={isCustomizing}
              onMoveUp={() => moveWidget(id, -1)}
              onMoveDown={() => moveWidget(id, 1)}
            >
              {widget.content}
            </Panel>
          );
        })}
      </div>
    </section>
  );
}
