import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { RefreshCw, Search, Users } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Button } from '../../components/ui/Button';
import { getWhatsAppGroups, type WhatsAppGroup } from './api';

interface Props {
  enabled: boolean;
  selectedJids: string[];
  onChange: (groups: Array<{ jid: string; name: string }>) => void;
}

export function WhatsAppGroupPicker({ enabled, selectedJids, onChange }: Props) {
  useLocale();
  const [search, setSearch] = useState('');
  const [forceRefreshCount, setForceRefreshCount] = useState(0);

  const groupsQuery = useQuery({
    queryKey: ['whatsapp-groups', forceRefreshCount],
    queryFn: () => getWhatsAppGroups(forceRefreshCount > 0),
    enabled,
    staleTime: 60_000,
    retry: false,
  });

  const groups: WhatsAppGroup[] = groupsQuery.data ?? [];
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return groups;
    return groups.filter((g) => g.subject.toLowerCase().includes(q));
  }, [groups, search]);

  const toggle = (group: WhatsAppGroup) => {
    const exists = selectedJids.includes(group.jid);
    const nextJids = exists
      ? selectedJids.filter((j) => j !== group.jid)
      : [...selectedJids, group.jid].slice(0, 20);
    const byJid = new Map(groups.map((g) => [g.jid, g.subject]));
    onChange(nextJids.map((jid) => ({ jid, name: byJid.get(jid) ?? 'مجموعة واتساب' })));
  };

  if (!enabled) return null;

  return (
    <div className="grid min-w-0 gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3" dir={localeDirection()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-sm font-bold text-[var(--text)]">
          <Users size={16} className="text-primary dark:text-link" aria-hidden="true" />
          {translate("مجموعات واتساب (اختياري)")}
          {selectedJids.length > 0 && (
            <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-xs font-bold text-primary dark:text-link">
              {selectedJids.length}
            </span>
          )}
        </span>
        <div className="flex items-center gap-2">
          {selectedJids.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="min-h-11 px-2 text-xs font-bold text-[var(--text-muted)] underline hover:text-[var(--text)]"
            >
              {translate("إلغاء الكل")}
            </button>
          )}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            icon={<RefreshCw size={14} className={groupsQuery.isFetching ? 'animate-spin' : ''} aria-hidden="true" />}
            onClick={() => setForceRefreshCount((c) => c + 1)}
            disabled={groupsQuery.isFetching}
          >
            {translate("تحديث المجموعات")}
          </Button>
        </div>
      </div>

      {groupsQuery.isError && (
        <p role="alert" className="text-xs text-[var(--danger)]">
          {groupsQuery.error instanceof Error ? groupsQuery.error.message : translate("تعذر جلب مجموعات واتساب.")}
        </p>
      )}

      {groups.length > 5 && (
        <label className="relative block">
          <Search size={15} className="pointer-events-none absolute top-1/2 start-3 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={translate("ابحث باسم المجموعة...")}
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] ps-9 pe-3 text-sm text-[var(--text)]"
          />
        </label>
      )}

      {groupsQuery.isLoading ? (
        <p className="text-xs text-[var(--text-muted)]">{translate("بنحمّل مجموعات واتساب...")}</p>
      ) : filtered.length === 0 ? (
        <p className="text-xs text-[var(--text-muted)]">{translate("مفيش مجموعات واتساب متاحة حالياً.")}</p>
      ) : (
        <div className="grid max-h-48 gap-1.5 overflow-y-auto pe-1 sm:grid-cols-2">
          {filtered.map((group) => {
            const checked = selectedJids.includes(group.jid);
            return (
              <label
                key={group.jid}
                className={`flex min-h-11 cursor-pointer items-center gap-2.5 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                  checked
                    ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'
                }`}
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(group)}
                  className="size-5 shrink-0 accent-[var(--primary)]"
                />
                <span className="min-w-0 flex-1 truncate">{group.subject}</span>
                <span className="shrink-0 text-[11px] font-normal text-[var(--text-muted)]">
                  {group.participantsCount}
                </span>
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}
