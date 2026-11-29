import { formatNumber, translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  CheckCheck,
  ClipboardCheck,
  Clock,
  Eye,
  ListFilter,
  Plus,
  Search,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { useMembers } from '../members/api';
import {
  EVALUATION_GRADE_LABELS,
  useAdminEvaluations,
  useDeleteEvaluation,
} from './api';
import type { EvaluationGrade, MemberEvaluation } from './api';
import { EvaluationCreateModal } from './EvaluationCreateModal';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { ChipGroup, FilterChip } from '../../components/ui/FilterChip';
import { PageHeader } from '../../components/ui/PageHeader';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { formatSigned } from '../../lib/arabic';
import { formatDateTime } from '../../lib/dateUtils';
import { handleSupabaseError } from '../../lib/errorHandler';
import { toast } from '../../store/toast';
import './evaluations.css';

type ReadStatusFilter = 'ALL' | 'READ' | 'UNREAD';

const PAGE_SIZE = 10;

const GRADE_SCORES: Record<EvaluationGrade, number> = {
  excellent: 5,
  very_good: 4,
  good: 3,
  needs_improvement: 2,
  warning: 1,
};

const FILTER_RESULT_FORMS = {
  ar: {
    zero: 'مفيش تقييمات ظاهرة دلوقتي',
    one: 'تقييم واحد ظاهر دلوقتي',
    two: 'تقييمان ظاهران دلوقتي',
    few: '{count} تقييمات ظاهرة دلوقتي',
    many: '{count} تقييماً ظاهراً دلوقتي',
    other: '{count} تقييم ظاهر دلوقتي',
  },
  en: {
    zero: 'No evaluations shown',
    one: '{count} evaluation shown',
    other: '{count} evaluations shown',
  },
};

const PAGE_INFO_FORMS = {
  ar: {
    one: 'صفحة واحدة',
    other: 'صفحة {p0} من {p1}',
  },
  en: {
    one: 'Page 1 of 1',
    other: 'Page {p0} of {p1}',
  },
};

function ScoreMeter({ grade }: { grade: EvaluationGrade }) {
  const score = GRADE_SCORES[grade];
  return (
    <span
      className="inline-flex min-h-7 items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-1"
      role="img"
      aria-label={translate('التقدير: {p0} من 5', { p0: score })}
    >
      {Array.from({ length: 5 }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={`size-2 rounded-full ${index < score ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`}
        />
      ))}
      <span className="font-mono text-[11px] font-bold tabular-nums text-[var(--text-muted)]" aria-hidden="true">
        {score}/5
      </span>
    </span>
  );
}

function fallbackMemberName(memberId: number, memberName?: string) {
  return memberName ?? translate('عضو رقم {p0}', { p0: memberId });
}

function MemberAvatar({ name, size = 'md' }: { name: string; size?: 'md' | 'lg' }) {
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-sm font-bold text-primary dark:text-link ${size === 'lg' ? 'size-11' : 'size-10'}`}
    >
      {name.trim().charAt(0) || translate('ع')}
    </span>
  );
}

/** معرّف فريد للصف يعمل في الجدول والكارت (المعرّفات تتكرر بين الجداول المصدرية). */
function rowKey(ev: MemberEvaluation) {
  return `${ev.mode}-${ev.id}`;
}

export function getGradeBadgeVariant(
  grade: EvaluationGrade,
): 'success' | 'info' | 'neutral' | 'warning' | 'danger' {
  switch (grade) {
    case 'excellent':
      return 'success';
    case 'very_good':
      return 'info';
    case 'good':
      return 'neutral';
    case 'needs_improvement':
      return 'warning';
    case 'warning':
      return 'danger';
  }
}

function SummaryCard({
  icon,
  label,
  value,
  description,
}: {
  icon: ReactNode;
  label: string;
  value: number;
  description: string;
}) {
  useLocale();
  return (
    <Card className="flex items-start gap-3 rounded-2xl p-4 sm:p-5">
      <span
        className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-primary dark:text-link"
        aria-hidden="true"
      >
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-sm font-semibold text-[var(--text-muted)]">{translate(label)}</p>
        <p className="mt-1 font-mono text-3xl font-bold leading-none tabular-nums text-[var(--text)]">{formatNumber(value)}</p>
        <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">{description}</p>
      </div>
    </Card>
  );
}

/** شارة النقاط معزولة الاتجاه حتى لا تظهر «8+» أو «3-» في RTL. */
function PointsBadge({ points }: { points: number }) {
  if (points === 0) return null;
  return (
    <Badge variant={points > 0 ? 'success' : 'danger'}>
      <bdi dir="ltr" className="font-mono">{formatSigned(points)}</bdi>{' '}
      {points > 0 ? translate('بونص') : translate('خصم')}
    </Badge>
  );
}

export default function EvaluationsPage() {
  useLocale();
  const evaluationsQuery = useAdminEvaluations();
  const membersQuery = useMembers();
  const deleteEval = useDeleteEvaluation();

  const [createOpen, setCreateOpen] = useState(false);
  const [preselectedMemberId, setPreselectedMemberId] = useState<number | null>(null);
  const [evalToDelete, setEvalToDelete] = useState<MemberEvaluation | null>(null);
  const [expandedRows, setExpandedRows] = useState<string[]>([]);

  const [search, setSearch] = useState('');
  const [memberFilter, setMemberFilter] = useState<string>('ALL');
  const [gradeFilter, setGradeFilter] = useState<string>('ALL');
  const [readFilter, setReadFilter] = useState<ReadStatusFilter>('ALL');
  const [page, setPage] = useState(1);

  const members = membersQuery.data ?? [];
  const evaluations = evaluationsQuery.data ?? [];

  const memberNameMap = useMemo(() => {
    const map: Record<number, string> = {};
    for (const m of members) {
      map[m.id] = m.full_name;
    }
    return map;
  }, [members]);

  const stats = useMemo(() => {
    const total = evaluations.length;
    const readOrViewed = evaluations.filter((e) => Boolean(e.read_at || e.viewed_at)).length;
    const unread = total - readOrViewed;
    return { total, readOrViewed, unread };
  }, [evaluations]);

  const filteredEvaluations = useMemo(() => {
    const q = search.trim().toLowerCase();
    return evaluations.filter((ev) => {
      const mName = fallbackMemberName(ev.member_id, memberNameMap[ev.member_id]).toLowerCase();
      const matchSearch =
        !q ||
        mName.includes(q) ||
        ev.title.toLowerCase().includes(q) ||
        ev.feedback.toLowerCase().includes(q);
      const matchMember =
        memberFilter === 'ALL' || String(ev.member_id) === memberFilter;
      const matchGrade =
        gradeFilter === 'ALL' || ev.grade === gradeFilter;
      const isRead = Boolean(ev.read_at || ev.viewed_at);
      const matchRead =
        readFilter === 'ALL' ||
        (readFilter === 'READ' && isRead) ||
        (readFilter === 'UNREAD' && !isRead);
      return matchSearch && matchMember && matchGrade && matchRead;
    });
  }, [evaluations, memberNameMap, search, memberFilter, gradeFilter, readFilter]);

  const pageCount = Math.max(1, Math.ceil(filteredEvaluations.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const pagedEvaluations = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE;
    return filteredEvaluations.slice(start, start + PAGE_SIZE);
  }, [filteredEvaluations, currentPage]);

  const hasActiveFilters = Boolean(
    search.trim() || memberFilter !== 'ALL' || gradeFilter !== 'ALL' || readFilter !== 'ALL',
  );

  useEffect(() => {
    setPage(1);
  }, [search, memberFilter, gradeFilter, readFilter]);

  const handleOpenCreate = (memberId?: number) => {
    setPreselectedMemberId(memberId ?? null);
    setCreateOpen(true);
  };

  const handleConfirmDelete = async () => {
    if (!evalToDelete) return;
    try {
      await deleteEval.mutateAsync(evalToDelete);
      toast.success(translate("تم حذف التقييم بنجاح."));
      setEvalToDelete(null);
    } catch (cause) {
      toast.error(handleSupabaseError(cause).message);
    }
  };

  const formatDate = (iso: string) => formatDateTime(iso);

  const resetFilters = () => {
    setSearch('');
    setMemberFilter('ALL');
    setGradeFilter('ALL');
    setReadFilter('ALL');
  };

  const toggleExpanded = (key: string) => {
    setExpandedRows((prev) => (prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]));
  };

  const showMemberHistory = (memberId: number) => {
    setMemberFilter(String(memberId));
    setPage(1);
    document.getElementById('evaluations-filters')?.scrollIntoView({ block: 'start', behavior: 'smooth' });
  };

  const readStatusLabel = (ev: MemberEvaluation) => {
    if (ev.read_at) {
      return translate("أكد العضو قراءة التقييم ({p0})", { p0: formatDate(ev.read_at) });
    }
    if (ev.viewed_at) {
      return translate("شاهد التقييم في البوابة ({p0})", { p0: formatDate(ev.viewed_at) });
    }
    return translate("لم يفتحه العضو بعد");
  };

  if (evaluationsQuery.isLoading || membersQuery.isLoading) {
    return (
      <div className="grid gap-4" dir={localeDirection()}>
        <CardSkeletons count={4} />
      </div>
    );
  }

  if (evaluationsQuery.isError) {
    return (
      <div className="grid gap-4" dir={localeDirection()}>
        <ErrorState
          message={translate("معرفناش نحمّل سجل التقييمات.")}
          onRetry={() => {
            void evaluationsQuery.refetch();
          }}
        />
      </div>
    );
  }

  if (membersQuery.isError) {
    return (
      <div className="grid gap-4" dir={localeDirection()}>
        <ErrorState
          message={translate("معرفناش نحمّل قائمة الأعضاء.")}
          onRetry={() => {
            void membersQuery.refetch();
          }}
        />
      </div>
    );
  }

  const pagination = filteredEvaluations.length > PAGE_SIZE ? (
    <nav
      className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3"
      aria-label={translate("صفحات سجل التقييمات")}
    >
      <p className="text-xs font-bold text-[var(--text-muted)]" aria-live="polite">
        {translatePlural(pageCount, PAGE_INFO_FORMS, { p0: formatNumber(currentPage), p1: formatNumber(pageCount) })}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={currentPage <= 1}
          onClick={() => setPage(Math.max(1, currentPage - 1))}
          className="min-h-[var(--touch)]"
        >{translate("السابق")}</Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={currentPage >= pageCount}
          onClick={() => setPage(Math.min(pageCount, currentPage + 1))}
          className="min-h-[var(--touch)]"
        >{translate("التالي")}</Button>
      </div>
    </nav>
  ) : null;

  return (
    <section className="flex min-w-0 w-full flex-col gap-5" dir={localeDirection()}>
      <PageHeader
        icon={<ClipboardCheck size={24} />}
        title={translate("تقييمات الأعضاء ومتابعة الاطلاع")}
        description={translate("أرسل تقييمات الأداء والملاحظات للأعضاء لتظهر لهم مباشرة في بوابتهم بجانب المهام والإعلانات.")}
        actions={
          <Button
            onClick={() => handleOpenCreate()}
            icon={<Plus size={18} aria-hidden="true" />}
            fullOnMobile
            className="shrink-0 whitespace-nowrap"
          >{translate("إضافة تقييم جديد")}</Button>
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <SummaryCard
          icon={<ClipboardCheck size={20} />}
          label={translate("إجمالي التقييمات المرسلة")}
          value={stats.total}
          description={translate("كل التقييمات المسجلة قبل تطبيق الفلاتر")}
        />
        <SummaryCard
          icon={<CheckCheck size={20} />}
          label={translate("اطّلع عليها الأعضاء")}
          value={stats.readOrViewed}
          description={translate("تمت مشاهدتها أو تأكيد قراءتها")}
        />
        <SummaryCard
          icon={<Clock size={20} />}
          label={translate("بانتظار اطلاع العضو")}
          value={stats.unread}
          description={translate("تحتاج متابعة اطلاع العضو عليها")}
        />
      </div>

      <Card id="evaluations-filters" className="grid scroll-mt-24 gap-3 rounded-[20px] p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[var(--text)]">{translate("تصفية سجل التقييمات")}</h2>
            <p className="mt-1 text-xs leading-5 text-[var(--text-muted)]">{translate("اختَر ما تريد مراجعته بدون تغيير البيانات المحفوظة.")}</p>
          </div>
          {hasActiveFilters && (
            <Button type="button" variant="ghost" onClick={resetFilters} className="min-h-[var(--touch)] px-3 text-xs">{translate("مسح الفلاتر")}</Button>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="grid gap-1.5 text-sm font-semibold text-[var(--text)]" htmlFor="evaluations-search">{translate("بحث")}<span className="relative">
              <Search
                size={16}
                className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]"
                aria-hidden="true"
              />
              <input
                id="evaluations-search"
                type="search"
                placeholder={translate("بالاسم أو عنوان التقييم...")}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="min-h-[var(--touch)] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-3 ps-9 text-sm font-normal text-[var(--text)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-soft)]"
              />
            </span>
          </label>

          <label className="grid gap-1.5 text-sm font-semibold text-[var(--text)]" htmlFor="evaluations-member-filter">{translate("العضو")}<select
              id="evaluations-member-filter"
              value={memberFilter}
              onChange={(e) => setMemberFilter(e.target.value)}
              className="min-h-[var(--touch)] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-soft)]"
            >
              <option value="ALL">{translate("كل الأعضاء ({p0})", { p0: formatNumber(members.length) })}</option>
              {members.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {m.full_name}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-sm font-semibold text-[var(--text)]" htmlFor="evaluations-grade-filter">{translate("التقدير")}<select
              id="evaluations-grade-filter"
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="min-h-[var(--touch)] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-soft)]"
            >
              <option value="ALL">{translate("كل التقديرات")}</option>
              {(Object.keys(EVALUATION_GRADE_LABELS) as EvaluationGrade[]).map((g) => (
                <option key={g} value={g}>
                  {translate(EVALUATION_GRADE_LABELS[g])}
                </option>
              ))}
            </select>
          </label>

          <label className="grid gap-1.5 text-sm font-semibold text-[var(--text)]" htmlFor="evaluations-read-filter">{translate("حالة الاطلاع")}<select
              id="evaluations-read-filter"
              value={readFilter}
              onChange={(e) => setReadFilter(e.target.value as ReadStatusFilter)}
              className="min-h-[var(--touch)] w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-normal text-[var(--text)] outline-none transition-colors focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary-soft)]"
            >
              <option value="ALL">{translate("كل حالات الاطلاع")}</option>
              <option value="READ">{translate("اطّلع عليه العضو")}</option>
              <option value="UNREAD">{translate("لم يطلع عليه بعد")}</option>
            </select>
          </label>
        </div>
      </Card>

      {hasActiveFilters && (
        <ChipGroup onClearAll={resetFilters} ariaLabel="الفلاتر المطبقة">
          {search && <FilterChip label={`${translate("بحث")}: ${search}`} onRemove={() => setSearch('')} />}
          {memberFilter !== 'ALL' && (
            <FilterChip
              label={`${translate("العضو")}: ${memberNameMap[Number(memberFilter)] ?? fallbackMemberName(Number(memberFilter))}`}
              onRemove={() => setMemberFilter('ALL')}
            />
          )}
          {gradeFilter !== 'ALL' && (
            <FilterChip
              label={`${translate("التقدير")}: ${translate(EVALUATION_GRADE_LABELS[gradeFilter as EvaluationGrade])}`}
              onRemove={() => setGradeFilter('ALL')}
            />
          )}
          {readFilter !== 'ALL' && (
            <FilterChip
              label={`${translate("حالة الاطلاع")}: ${translate(readFilter === 'READ' ? 'اطّلع عليه العضو' : 'لم يطلع عليه بعد')}`}
              onRemove={() => setReadFilter('ALL')}
            />
          )}
        </ChipGroup>
      )}
      <p className="text-sm font-semibold text-[var(--text)]" aria-live="polite">
        {translatePlural(filteredEvaluations.length, FILTER_RESULT_FORMS)}
      </p>
      {filteredEvaluations.length === 0 ? (
        <div className="py-4">
          <EmptyState
            level={3}
            title={hasActiveFilters ? translate("مفيش تقييمات مطابقة") : translate("مفيش تقييمات مسجلة")}
            description={
              hasActiveFilters
                ? translate("جرّب تغيّر كلمات البحث أو الفلاتر علشان تظهر لك التقييمات المناسبة.")
                : translate("اضغط «إضافة تقييم جديد» لإرسال أول تقييم لأي عضو في الفريق ليظهر له في بوابته.")
            }
            action={
              <div className="flex flex-wrap justify-center gap-2">
                {hasActiveFilters && (
                  <Button type="button" variant="secondary" onClick={resetFilters}>{translate("إظهار كل التقييمات")}</Button>
                )}
                <Button type="button" onClick={() => handleOpenCreate()}>{translate("إضافة تقييم جديد")}</Button>
              </div>
            }
          />
        </div>
      ) : (
        <>
        <div className="data-table evaluations-table hidden overflow-x-auto rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[var(--shadow-sm)] md:block">
          <table className="w-full text-start">
            <caption className="sr-only">{translate("سجل تقييمات الأعضاء")}</caption>
            <thead className="border-b border-[var(--border)] bg-[var(--surface-2)] text-xs font-bold text-[var(--text-muted)]">
              <tr>
                <th scope="col" className="px-4 py-3 text-start">{translate("العضو")}</th>
                <th scope="col" className="px-4 py-3 text-start">{translate("التقييم")}</th>
                <th scope="col" className="px-4 py-3 text-start">{translate("التقدير")}</th>
                <th scope="col" className="px-4 py-3 text-start">{translate("حالة الاطلاع")}</th>
                <th scope="col" className="px-4 py-3 text-start">{translate("الإجراء")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {pagedEvaluations.map((ev) => {
                const memberName = fallbackMemberName(ev.member_id, memberNameMap[ev.member_id]);
                const isRead = Boolean(ev.read_at || ev.viewed_at);
                const key = rowKey(ev);
                const expanded = expandedRows.includes(key);
                return (
                  <tr key={`desktop-${key}`} className="align-top transition-colors hover:bg-[var(--surface-2)]">
                    <td className="px-4 py-4">
                      <div className="flex min-w-44 items-center gap-3">
                        <MemberAvatar name={memberName} />
                        <div className="min-w-0">
                          <Link
                            to={`/admin/members?q=${encodeURIComponent(memberName)}`}
                            className="inline-flex min-h-[var(--touch)] items-center break-words font-bold text-[var(--text)] underline-offset-4 hover:text-primary hover:underline dark:hover:text-link"
                            title={translate("افتح ملف العضو في دليل الأعضاء")}
                          >{memberName}</Link>
                          <time className="mt-1 block font-mono text-xs text-[var(--text-muted)]">{formatDate(ev.created_at)}</time>
                        </div>
                      </div>
                    </td>
                    <td className="max-w-[24rem] px-4 py-4">
                      <div className="break-words font-semibold text-[var(--text)]">{ev.title}</div>
                      <p
                        className={`mt-1 whitespace-pre-wrap text-sm leading-6 text-[var(--text-muted)] ${expanded ? '' : 'line-clamp-2'}`}
                        title={ev.feedback}
                      >{ev.feedback}</p>
                      {ev.feedback.length > 90 && (
                        <button
                          type="button"
                          onClick={() => toggleExpanded(key)}
                          aria-expanded={expanded}
                          className="mt-1 min-h-[var(--touch)] rounded-lg px-2 text-xs font-bold text-primary underline underline-offset-4 dark:text-link"
                        >
                          {expanded ? translate("عرض أقل") : translate("عرض النص الكامل")}
                        </button>
                      )}
                      <p className="mt-1 text-xs text-[var(--text-muted)]">{translate(" — بواسطة: ")}{ev.evaluator_name}</p>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={getGradeBadgeVariant(ev.grade)}>{translate(EVALUATION_GRADE_LABELS[ev.grade])}</Badge>
                        <ScoreMeter grade={ev.grade} />
                        <PointsBadge points={ev.points} />
                      </div>
                    </td>
                    <td className="px-4 py-4">
                      <span className={`inline-flex min-h-7 items-center gap-1.5 text-xs font-semibold ${isRead ? 'text-[var(--success)]' : 'text-[var(--text-muted)]'}`}>
                        {isRead ? <CheckCheck size={16} aria-hidden="true" /> : <Clock size={16} aria-hidden="true" />}
                        {readStatusLabel(ev)}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          variant="secondary"
                          onClick={() => handleOpenCreate(ev.member_id)}
                          icon={<UserPlus size={16} aria-hidden="true" />}
                          className="min-h-[var(--touch)] text-xs"
                        >{translate("تقييم جديد للعضو")}</Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => showMemberHistory(ev.member_id)}
                          aria-label={translate("اعرض كل تقييمات {p0}", { p0: memberName })}
                          title={translate("سجل العضو")}
                          className="size-11 min-h-[var(--touch)] min-w-[var(--touch)] px-0 text-[var(--text-muted)]"
                        >
                          <ListFilter size={17} aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setEvalToDelete(ev)}
                          aria-label={translate("احذف تقييم {p0}: {p1}", { p0: memberName, p1: ev.title })}
                          title={translate("حذف")}
                          className="size-11 min-h-[var(--touch)] min-w-[var(--touch)] px-0 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                        >
                          <Trash2 size={17} aria-hidden="true" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="grid gap-3 md:hidden">
          {pagedEvaluations.map((ev) => {
            const memberName = fallbackMemberName(ev.member_id, memberNameMap[ev.member_id]);
            return (
              <article
                key={rowKey(ev)}
                className="card-glow lift grid gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <MemberAvatar name={memberName} size="lg" />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="break-words text-base font-bold text-[var(--text)]">
                          <Link
                            to={`/admin/members?q=${encodeURIComponent(memberName)}`}
                            className="inline-flex min-h-[var(--touch)] items-center underline-offset-4 hover:text-primary hover:underline dark:hover:text-link"
                          >{memberName}</Link>
                        </h3>
                        <Badge variant={getGradeBadgeVariant(ev.grade)}>
                          {translate(EVALUATION_GRADE_LABELS[ev.grade])}
                        </Badge>
                        <ScoreMeter grade={ev.grade} />
                        <PointsBadge points={ev.points} />
                      </div>
                      <p className="mt-1 break-words text-xs font-semibold leading-5 text-[var(--text-muted)]">
                        {ev.title}{translate(" — بواسطة: ")}{ev.evaluator_name}
                      </p>
                    </div>
                  </div>

                  <time className="shrink-0 font-mono text-xs text-[var(--text-muted)]">
                    {formatDate(ev.created_at)}
                  </time>
                </div>

                <p className="whitespace-pre-wrap rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm leading-7 text-[var(--text)]">
                  {ev.feedback}
                </p>

                <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex min-w-0 items-start gap-2 text-xs font-semibold leading-5">
                    {ev.read_at ? (
                      <span className="inline-flex min-w-0 items-start gap-1.5 text-[var(--success)]">
                        <CheckCheck size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{readStatusLabel(ev)}</span>
                      </span>
                    ) : ev.viewed_at ? (
                      <span className="inline-flex min-w-0 items-start gap-1.5 text-primary dark:text-link">
                        <Eye size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{readStatusLabel(ev)}</span>
                      </span>
                    ) : (
                      <span className="inline-flex min-w-0 items-start gap-1.5 text-[var(--text-muted)]">
                        <Clock size={16} className="mt-0.5 shrink-0" aria-hidden="true" />
                        <span>{readStatusLabel(ev)}</span>
                      </span>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => handleOpenCreate(ev.member_id)}
                      icon={<UserPlus size={16} aria-hidden="true" />}
                      className="min-h-[var(--touch)] flex-1 text-xs sm:flex-none"
                    >{translate("تقييم جديد للعضو")}</Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => showMemberHistory(ev.member_id)}
                      aria-label={translate("اعرض كل تقييمات {p0}", { p0: memberName })}
                      title={translate("سجل العضو")}
                      className="size-11 min-h-[var(--touch)] min-w-[var(--touch)] px-0 text-[var(--text-muted)]"
                    >
                      <ListFilter size={17} aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setEvalToDelete(ev)}
                      aria-label={translate("احذف تقييم {p0}: {p1}", { p0: memberName, p1: ev.title })}
                      title={translate("حذف")}
                      className="size-11 min-h-[var(--touch)] min-w-[var(--touch)] px-0 text-[var(--danger)] hover:bg-[color-mix(in_srgb,var(--danger)_12%,transparent)]"
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {pagination}
        </>
      )}


      <EvaluationCreateModal
        isOpen={createOpen}
        members={members}
        preselectedMemberId={preselectedMemberId}
        onClose={() => setCreateOpen(false)}
      />

      <ConfirmDialog
        isOpen={Boolean(evalToDelete)}
        onClose={() => setEvalToDelete(null)}
        onConfirm={() => {
          void handleConfirmDelete();
        }}
        title={translate("تأكيد حذف التقييم")}
        itemName={evalToDelete?.title}
        description={translate("سيتم حذف هذا التقييم من بوابة العضو، وإذا كان مرتبطاً بنقاط بونص فسيتم إلغاء النقاط المرتبطة به أيضاً.")}
        confirmLabel={translate("حذف التقييم")}
        isPending={deleteEval.isPending}
        pendingLabel={translate("بنحذف...")}
      />
    </section>
  );
}
