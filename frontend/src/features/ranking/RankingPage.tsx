import { formatNumber, translate, translatePlural, localeDirection, useLocale } from '../../i18n';
import { useMemo, useState } from 'react';
import { Trophy, Search, Filter, Plus, Users, Award, FileText } from 'lucide-react';
import type { Member } from '../../types/db';
import { useRanking } from './useRanking';
import { RankingPodium } from './RankingPodium';
import { RankingTable } from './RankingTable';
import { BonusAdjustmentModal } from './BonusAdjustmentModal';
import { MemberProfileModal } from '../members/MemberProfileModal';
import { useMemberCustomFields } from '../members/customFieldsApi';
import { useTasks } from '../tasks/api';
import { Button } from '../../components/ui/Button';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { ErrorState } from '../../components/ui/ErrorState';
import { PageHeader } from '../../components/ui/PageHeader';
import { OverflowMenu } from '../../components/ui/OverflowMenu';
import { useAuthStore } from '../../store/auth';
import { useAdminAccess } from '../admin/access/api';
import { CertificateModal, type CertificateTarget } from '../reports/CertificateModal';
import { MonthlyReportModal } from '../reports/MonthlyReportModal';
import { useAllMemberBadges } from '../badges/api';
import { EarnedBadgesInline } from '../badges/BadgesShowcase';
import './ranking.css';

const TEAM_SIZE_FORMS = {
  ar: {
    zero: 'مفيش أعضاء في الفريق',
    one: 'عضو واحد في إجمالي الفريق',
    two: 'عضوان في إجمالي الفريق',
    few: '{p0} أعضاء في إجمالي الفريق',
    many: '{p0} عضو في إجمالي الفريق',
    other: '{p0} عضو في إجمالي الفريق',
  },
  en: {
    zero: 'No members in the team',
    one: '{p0} member in the team',
    other: '{p0} members in the team',
  },
};

export default function RankingPage() {
  useLocale();
  const { members, notes, rankedAllMembers, topThree, isLoading, isError, refetch } = useRanking();
  const tasksQuery = useTasks();
  const customFieldsQuery = useMemberCustomFields();
  const allBadgesQuery = useAllMemberBadges();
  const user = useAuthStore((state) => state.user);
  const adminAccess = useAdminAccess(user?.id ?? null);
  const canRecordRatings = adminAccess.data?.is_owner === true || adminAccess.data?.permissions?.ranking === true;

  const [search, setSearch] = useState('');
  const [onlyWithBonus, setOnlyWithBonus] = useState(false);

  const [adjustingMember, setAdjustingMember] = useState<Member | null>(null);
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [profileMember, setProfileMember] = useState<Member | null>(null);
  const [certificateTarget, setCertificateTarget] = useState<CertificateTarget | null>(null);
  const [batchCertTargets, setBatchCertTargets] = useState<CertificateTarget[] | undefined>(undefined);
  const [reportOpen, setReportOpen] = useState(false);

  const filteredMembers = useMemo(() => {
    return rankedAllMembers.filter((m) => {
      const q = search.trim().toLowerCase();
      const matchSearch = !q || m.full_name.toLowerCase().includes(q) || m.email.toLowerCase().includes(q);
      const matchBonus = !onlyWithBonus || m.bonus_infinite === true || m.totalBonus !== 0;
      return matchSearch && matchBonus;
    });
  }, [rankedAllMembers, search, onlyWithBonus]);

  const hasTableFilters = Boolean(search.trim()) || onlyWithBonus;

  const handleOpenAdjust = (member?: Member) => {
    if (member) {
      setAdjustingMember(member);
    } else if (members.length > 0) {
      setAdjustingMember(members[0]);
    }
    setIsAdjustModalOpen(true);
  };

  const openCertificateFor = (member: Member, rankIndex?: number) => {
    setBatchCertTargets(undefined);
    setCertificateTarget({
      memberId: member.id,
      memberName: member.full_name,
      phone: member.phone ?? null,
      rankIndex,
    });
  };

  const openTopThreeBatch = () => {
    if (topThree.length === 0) return;
    setCertificateTarget(null);
    setBatchCertTargets(
      topThree.map((m, idx) => ({
        memberId: m.id,
        memberName: m.full_name,
        phone: m.phone ?? null,
        rankIndex: idx + 1,
      })),
    );
  };

  if (isLoading) {
    return <div className="ranking-page grid gap-5" dir={localeDirection()}><CardSkeletons count={3} /></div>;
  }

  if (isError) {
    return <div className="ranking-page grid gap-5" dir={localeDirection()}><ErrorState message={translate("معرفناش نحمّل بيانات الترتيب والتقييم.")} onRetry={() => { void refetch(); }} /></div>;
  }

  return (
    <div className="ranking-page grid min-w-0 grid-cols-1 gap-6 text-start" dir={localeDirection()}>
      <PageHeader
        icon={<Trophy size={24} />}
        title={translate("ترتيب الفريق")}
        description={translate("البونص غير المحدود يتصدر، وبعده نقاط البونص المسجلة. دوس على أي عضو عشان تشوف ملفه أو أوسمته أو تصدر له شهادة تقدير.")}
        actions={(
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => handleOpenAdjust()} icon={<Plus size={17} />} fullOnMobile className="min-h-11 shrink-0">
              {canRecordRatings ? translate("سجّل تقييم") : translate("إدارة بونص ∞")}
            </Button>
            <OverflowMenu
              label="تصدير"
              buttonLabel="تصدير"
              trigger="button"
              variant="secondary"
              items={[
                { id: 'report-pdf', label: 'تقرير PDF', icon: FileText, onSelect: () => setReportOpen(true) },
                { id: 'top-certificates', label: 'شهادات الأوائل', icon: Award, onSelect: openTopThreeBatch, disabled: topThree.length < 1 },
                { id: 'certificate', label: 'شهادة تقدير', icon: Award, onSelect: () => topThree[0] && openCertificateFor(topThree[0], 1), disabled: !topThree[0] },
              ]}
            />
          </div>
        )}
      />

      <section aria-label={translate("منصة المتصدرين")}>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="ranking-page__section-title flex items-center gap-2 text-sm text-[var(--text)]">
            <Award size={18} className="text-[var(--primary-text)]" aria-hidden="true" />{translate("المتصدرين")}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            {topThree.map((m, idx) => (
              <button
                key={m.id}
                type="button"
                onClick={() => openCertificateFor(m, idx + 1)}
                className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] hover:border-[var(--primary)] hover:text-primary dark:hover:text-link"
              >
                <Award size={14} aria-hidden="true" />
                <span>{translate("شهادة #{p0}", { p0: idx + 1 })}: {m.full_name.split(/\s+/)[0]}</span>
              </button>
            ))}
            <span className="text-xs font-semibold text-[var(--text-2)]">
              {translatePlural(members.length, TEAM_SIZE_FORMS, { p0: formatNumber(members.length) })}
            </span>
          </div>
        </div>
        <RankingPodium
          topMembers={topThree}
          onSelectMember={(m) => setProfileMember(m)}
          onAdjustBonus={canRecordRatings ? (m) => handleOpenAdjust(m) : undefined}
        />
        {hasTableFilters && (
          <p className="mt-2 text-xs font-semibold text-[var(--text-muted)]">
            {translate("المنصة تعرض المتصدرين من كل الفريق ولا تتأثر بفلاتر الجدول.")}
          </p>
        )}
        {allBadgesQuery.data && topThree.some((m) => (allBadgesQuery.data.get(m.id)?.length ?? 0) > 0) && (
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            {topThree.map((m) => {
              const bList = allBadgesQuery.data.get(m.id) ?? [];
              if (bList.length === 0) return null;
              return (
                <div key={m.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-3">
                  <p className="mb-1.5 truncate text-xs font-extrabold text-[var(--text)]">{m.full_name}</p>
                  <EarnedBadgesInline badges={bList} maxVisible={4} />
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="ranking-page__filters grid gap-3 rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-3 shadow-[var(--shadow-sm)] sm:p-4" aria-label={translate("فلترة جدول الترتيب")}>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-[minmax(0,1fr)_auto]">
          <div className="relative">
            <Search size={17} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={translate("ابحث بالاسم أو البريد...")}
              aria-label={translate("البحث في جدول الترتيب")}
              className="ranking-page__search h-11 w-full border border-[var(--border)] bg-[var(--bg)] pe-3 ps-10 text-base placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] sm:text-sm"
            />
          </div>
          <label className="ranking-page__bonus-filter flex cursor-pointer items-center gap-2.5 border border-[var(--border)] bg-[var(--bg)] px-3 text-sm font-bold text-[var(--text)] has-[:checked]:border-[var(--primary)] has-[:checked]:bg-[var(--primary-soft)]">
            <Filter size={16} className="shrink-0 text-primary dark:text-link" aria-hidden="true" />
            <input
              type="checkbox"
              checked={onlyWithBonus}
              onChange={(e) => setOnlyWithBonus(e.target.checked)}
              className="size-[18px] shrink-0"
            />
            <span>{translate("اللي عندهم بونص")}</span>
          </label>
        </div>
      </section>

      <section aria-label={translate("جدول الترتيب الكامل")}>
        <div className="mb-2 flex items-center justify-between gap-3">
          <h2 className="ranking-page__section-title flex items-center gap-2 text-sm text-[var(--text)]">
            <Users size={17} className="text-[var(--primary-text)]" aria-hidden="true" />{translate("الترتيب الكامل ")}<span className="font-mono tabular-nums text-[var(--text-2)]">({filteredMembers.length})</span>
          </h2>
        </div>
        <RankingTable
          members={filteredMembers}
          onSelectMember={(m) => setProfileMember(m)}
          onAdjustBonus={canRecordRatings ? (m) => handleOpenAdjust(m) : undefined}
        />
      </section>

      <BonusAdjustmentModal
        isOpen={isAdjustModalOpen}
        member={adjustingMember}
        members={members}
        canRecordRatings={canRecordRatings}
        onClose={() => {
          setIsAdjustModalOpen(false);
          setAdjustingMember(null);
        }}
        onSuccess={() => void refetch()}
      />

      <MemberProfileModal
        isOpen={Boolean(profileMember)}
        member={profileMember}
        customFields={customFieldsQuery.data ?? []}
        notes={notes}
        onClose={() => setProfileMember(null)}
        onAdjustBonus={(m) => {
          setProfileMember(null);
          handleOpenAdjust(m);
        }}
      />

      <CertificateModal
        target={certificateTarget}
        batchTargets={batchCertTargets}
        onClose={() => {
          setCertificateTarget(null);
          setBatchCertTargets(undefined);
        }}
      />

      <MonthlyReportModal
        isOpen={reportOpen}
        onClose={() => setReportOpen(false)}
        members={members}
        tasks={tasksQuery.data ?? []}
        notes={notes}
      />
    </div>
  );
}
