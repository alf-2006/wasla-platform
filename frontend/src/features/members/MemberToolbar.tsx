import { useLocale } from '../../i18n';
import { RotateCcw, Search, SlidersHorizontal } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { FilterChip, ChipGroup } from '../../components/ui/FilterChip';

export interface MemberFiltersValue {
  search: string;
  /** ظروف العمل / الدراسة (عمود work_conditions) */
  work_conditions: string;
  /** حالة الحساب (عمود work_status): ALL | ACTIVE | INACTIVE */
  account_status: string;
  device: string;
  alexandria: string;
  /** ALL | NONE (بدون فريق) | رقم الفريق */
  team: string;
  followUp: boolean;
}

export const EMPTY_MEMBER_FILTERS: MemberFiltersValue = {
  search: '',
  work_conditions: 'ALL',
  account_status: 'ALL',
  device: 'ALL',
  alexandria: 'ALL',
  team: 'ALL',
  followUp: false,
};

export function countMemberFilters(value: MemberFiltersValue): number {
  return [value.work_conditions !== 'ALL', value.account_status !== 'ALL', value.device !== 'ALL', value.alexandria !== 'ALL', value.team !== 'ALL', value.followUp].filter(Boolean).length;
}

function filterLabels(value: MemberFiltersValue, teams: { id: number; name: string }[], t: (source: string, params?: Record<string, string | number | boolean | null | undefined>) => string) {
  const labels: Array<{ key: keyof MemberFiltersValue; label: string }> = [];
  if (value.search.trim()) labels.push({ key: 'search', label: `${t('البحث')}: ${value.search.trim()}` });
  if (value.work_conditions !== 'ALL') labels.push({ key: 'work_conditions', label: `${t('ظروف العمل / الدراسة')}: ${value.work_conditions}` });
  if (value.account_status !== 'ALL') labels.push({ key: 'account_status', label: `${t('حالة الحساب')}: ${value.account_status === 'ACTIVE' ? t('نشط') : t('غير نشط')}` });
  if (value.device !== 'ALL') labels.push({ key: 'device', label: `${t('الجهاز')}: ${value.device}` });
  if (value.alexandria !== 'ALL') labels.push({ key: 'alexandria', label: value.alexandria === 'YES' ? t('جاهز للنزول') : t('مش متاح للنزول') });
  if (value.team !== 'ALL') {
    const team = teams.find((item) => String(item.id) === value.team);
    labels.push({ key: 'team', label: team ? `${t('الفريق')}: ${team.name}` : t('من غير فريق') });
  }
  if (value.followUp) labels.push({ key: 'followUp', label: t('محتاج متابعة') });
  return labels;
}

export function MemberToolbar({
  workConditions,
  value,
  onChange,
  resultCount,
  totalCount,
  teams = [],
  mode = 'desktop',
  onOpenFilters,
}: {
  teams?: { id: number; name: string }[];
  workConditions: string[];
  value: MemberFiltersValue;
  onChange: (value: MemberFiltersValue) => void;
  resultCount: number;
  totalCount: number;
  mode?: 'desktop' | 'mobile' | 'sheet';
  onOpenFilters?: () => void;
}) {
  const { t } = useLocale();
  const set = (key: keyof MemberFiltersValue, next: string | boolean) => onChange({ ...value, [key]: next });
  const activeCount = countMemberFilters(value);
  const isActive = Boolean(value.search.trim()) || activeCount > 0;
  const clear = () => onChange(EMPTY_MEMBER_FILTERS);
  const labels = filterLabels(value, teams, t);
  const selectClass = 'min-h-[var(--touch)] w-full min-w-0 rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)] transition-colors hover:border-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30';
  const fieldLabelClass = 'grid min-w-0 gap-1.5 text-xs font-bold text-[var(--text-muted)]';
  const followUpChip = (
    <button
      type="button"
      onClick={() => set('followUp', !value.followUp)}
      aria-pressed={value.followUp}
      className={`inline-flex min-h-[var(--touch)] items-center justify-center gap-2 self-end rounded-[var(--radius-sm)] border px-3 text-sm font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] ${value.followUp ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-primary dark:text-link' : 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-2)] hover:border-[var(--primary)]'}`}
    >
      <span aria-hidden="true" className={`size-2.5 rounded-full ${value.followUp ? 'bg-[var(--primary)]' : 'bg-[var(--border)]'}`} />
      {t('محتاج متابعة')}
    </button>
  );

  if (mode === 'mobile') {
    return (
      <div className="member-mobile-toolbar">
        <label className="member-mobile-search">
          <span className="sr-only">{t('البحث في دليل الأعضاء')}</span>
          <Search size={18} aria-hidden="true" />
          <input
            type="search"
            value={value.search}
            onChange={(event) => set('search', event.target.value)}
            placeholder={t('ابحث بالاسم أو الهاتف أو البريد')}
            aria-label={t('البحث عن الأعضاء')}
          />
        </label>
        <Button variant="secondary" onClick={onOpenFilters} icon={<SlidersHorizontal size={17} aria-hidden="true" />}>
          {t('فلترة')}{activeCount ? ` (${activeCount})` : ''}
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-4">
      <div className={`grid gap-3 sm:grid-cols-2 ${mode === 'desktop' ? 'lg:grid-cols-3' : ''}`}>
        {mode === 'desktop' && (
          <label className={fieldLabelClass}>
            {t('البحث في دليل الأعضاء')}
            <span className="relative min-w-0">
              <Search size={18} aria-hidden="true" className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" />
              <input
                type="search"
                value={value.search}
                onChange={(event) => set('search', event.target.value)}
                placeholder={t('الاسم، الهاتف، الإيميل أو الحقول...')}
                className="min-h-[var(--touch)] w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--surface-2)] pe-3 ps-10 text-base font-semibold text-[var(--text)] outline-none transition-colors placeholder:font-normal placeholder:text-[var(--text-muted)] hover:border-[var(--primary)] focus-visible:border-[var(--primary)] focus-visible:bg-[var(--surface)] focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30 sm:text-sm"
                aria-label={t('البحث عن الأعضاء')}
              />
            </span>
          </label>
        )}
        {teams.length > 0 && (
          <label className={fieldLabelClass}>
            {t('الفريق الداخلي')}
            <select value={value.team} onChange={(event) => set('team', event.target.value)} className={selectClass} aria-label={t('الفريق الداخلي')}>
              <option value="ALL">{t('كل الفرق')}</option>
              {teams.map((team) => <option key={team.id} value={String(team.id)}>{team.name}</option>)}
              <option value="NONE">{t('من غير فريق')}</option>
            </select>
          </label>
        )}
        <label className={fieldLabelClass}>
          {t('ظروف العمل / الدراسة')}
          <select value={value.work_conditions} onChange={(event) => set('work_conditions', event.target.value)} className={selectClass} aria-label={t('ظروف العمل / الدراسة')}>
            <option value="ALL">{t('كل ظروف العمل')}</option>
            {workConditions.map((condition) => <option key={condition} value={condition}>{condition}</option>)}
          </select>
        </label>
        <label className={fieldLabelClass}>
          {t('حالة الحساب')}
          <select value={value.account_status} onChange={(event) => set('account_status', event.target.value)} className={selectClass} aria-label={t('حالة الحساب')}>
            <option value="ALL">{t('كل الحالات')}</option>
            <option value="ACTIVE">{t('نشط')}</option>
            <option value="INACTIVE">{t('غير نشط')}</option>
          </select>
        </label>
        <label className={fieldLabelClass}>
          {t('الجهاز')}
          <select value={value.device} onChange={(event) => set('device', event.target.value)} className={selectClass} aria-label={t('الجهاز')}>
            <option value="ALL">{t('كل الأجهزة')}</option>
            <option value="لابتوب">{t('لابتوب')}</option>
            <option value="كمبيوتر">{t('كمبيوتر مكتبي (PC)')}</option>
            <option value="هاتف">{t('هاتف محمول')}</option>
            <option value="بدون">{t('بدون جهاز')}</option>
          </select>
        </label>
        <label className={fieldLabelClass}>
          {t('الجاهزية الميدانية')}
          <select value={value.alexandria} onChange={(event) => set('alexandria', event.target.value)} className={selectClass} aria-label={t('النزول الميداني')}>
            <option value="ALL">{t('الميدان: الكل')}</option>
            <option value="YES">{t('جاهز للنزول')}</option>
            <option value="NO">{t('مش متاح للنزول')}</option>
          </select>
        </label>
        {followUpChip}
      </div>
      {labels.length > 0 && (
        <ChipGroup onClearAll={clear} ariaLabel={t('الفلاتر المطبقة')}>
          {labels.map(({ key, label }) => <li key={key}><FilterChip label={label} onRemove={() => set(key, key === 'followUp' ? false : key === 'search' ? '' : 'ALL')} /></li>)}
        </ChipGroup>
      )}
      {/* العدد الإجمالي معروض فوق الصفحة بجانب النتائج؛ هنا نعرض سطر النتائج فقط عند وجود فلاتر نشطة أو داخل درج الفلاتر */}
      {(isActive || mode === 'sheet') && (
        <div className="flex flex-col gap-3 border-t border-[var(--border)] pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm font-bold text-[var(--text-muted)]" role="status" aria-live="polite">
            {isActive ? <>{t('النتائج: ')}<span className="font-mono font-bold tabular-nums text-primary dark:text-link">{resultCount}</span>{t(' من ')}<span className="font-mono">{totalCount}</span></> : <>{t('الإجمالي: ')}<span className="font-mono font-bold tabular-nums text-primary dark:text-link">{totalCount}</span></>}
          </p>
          {isActive && <button type="button" onClick={clear} className="inline-flex min-h-[var(--touch)] items-center justify-center gap-1.5 self-start rounded-[var(--radius-sm)] px-3 text-sm font-bold text-[var(--primary-text)] transition-colors hover:bg-[var(--primary-soft)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)] sm:self-auto"><RotateCcw size={16} aria-hidden="true" />{t('امسح الفلاتر')}</button>}
        </div>
      )}
    </div>
  );
}
