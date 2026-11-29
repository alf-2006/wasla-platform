import { useMemo, useState } from 'react';
import {
  BookOpen,
  Download,
  ExternalLink,
  FileText,
  FolderOpen,
  Globe,
  Pin,
  Search,
  UsersRound,
  Video,
  Wrench,
} from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { toast } from '../../store/toast';
import { openExternalUrlSafe } from '../../lib/capacitor';
import { safeHref } from '../../lib/validators';
import {
  getResourceDownloadUrl,
  RESOURCE_CATEGORY_LABELS,
  useMemberResources,
  type ResourceCategory,
  type TeamResource,
} from './api';

const CATEGORY_ICON: Record<ResourceCategory, typeof BookOpen> = {
  guide: BookOpen,
  template: FileText,
  tool: Wrench,
  recording: Video,
  file: FolderOpen,
  link: ExternalLink,
};

function formatFileSize(bytes: number | null): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function MemberResourcesSection({ memberId }: { memberId: number }) {
  useLocale();
  const query = useMemberResources(memberId);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState<ResourceCategory | 'all'>('all');
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const items = query.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (category !== 'all' && r.category !== category) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q) ||
        (r.team_name ?? '').toLowerCase().includes(q) ||
        (r.file_name ?? '').toLowerCase().includes(q)
      );
    });
  }, [items, search, category]);

  const grouped = useMemo(() => {
    const groups = new Map<string, { label: string; isGlobal: boolean; items: TeamResource[] }>();
    for (const item of filtered) {
      const key = item.team_id === null ? 'global' : `team-${item.team_id}`;
      const existing = groups.get(key) ?? {
        label: item.team_id === null ? translate("موارد عامة للمنصة") : (item.team_name || translate("فريق داخلي")),
        isGlobal: item.team_id === null,
        items: [],
      };
      existing.items.push(item);
      groups.set(key, existing);
    }
    return [...groups.values()].sort((a, b) => Number(b.isGlobal) - Number(a.isGlobal));
  }, [filtered]);

  const handleDownload = async (res: TeamResource) => {
    setDownloadingId(res.id);
    try {
      const { signedUrl } = await getResourceDownloadUrl(res.id, { memberId });
      openExternalUrlSafe(signedUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("تعذر تحميل الملف."));
    } finally {
      setDownloadingId(null);
    }
  };

  if (query.isLoading) return <CardSkeletons count={3} />;
  if (query.isError) {
    return (
      <ErrorState
        message={translate("تعذر تحميل مكتبة الموارد حالياً.")}
        onRetry={() => { void query.refetch(); }}
      />
    );
  }

  return (
    <section className="grid gap-4" dir={localeDirection()}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="grid size-10 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]">
            <BookOpen size={20} aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-base font-extrabold text-[var(--text)]">{translate("مكتبة الموارد والملفات")}</h2>
            <p className="text-xs text-[var(--text-muted)]">{translate("دليل العمل، القوالب، وروابط الأدوات الخاصة بفرقك")}</p>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <label className="relative flex-1">
          <span className="sr-only">{translate("ابحث في الموارد والملفات...")}</span>
          <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={translate("ابحث في الموارد والملفات...")}
            className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pe-3 ps-9 text-sm text-[var(--text)] focus:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
          />
        </label>
        <div className="flex flex-wrap gap-1.5">
          {(['all', 'guide', 'template', 'tool', 'recording', 'file', 'link'] as const).map((cat) => (
            <button
              key={cat}
              type="button"
              aria-pressed={category === cat}
              onClick={() => setCategory(cat)}
              className={`min-h-11 rounded-xl border px-3 text-xs font-bold transition-colors ${
                category === cat
                  ? 'border-[var(--primary)] bg-[var(--primary)] text-white'
                  : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'
              }`}
            >
              {cat === 'all' ? translate("الكل") : translate(RESOURCE_CATEGORY_LABELS[cat])}
            </button>
          ))}
        </div>
      </div>

      {grouped.length === 0 ? (
        <EmptyState
          title={translate("لا توجد موارد متاحة حالياً")}
          description={translate("ستظهر هنا الأدلة والقوالب والروابط بمجرد إضافتها من الإدارة أو مسؤول فريقك.")}
        />
      ) : (
        <div className="grid gap-5">
          {grouped.map((group) => (
            <div key={group.label} className="grid gap-3">
              <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--text-muted)]">
                {group.isGlobal ? <Globe size={14} aria-hidden="true" /> : <UsersRound size={14} aria-hidden="true" />}
                <span>{group.label}</span>
                <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 tabular-nums">{group.items.length}</span>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                {group.items.map((res) => {
                  const CatIcon = CATEGORY_ICON[res.category] ?? BookOpen;
                  return (
                    <Card key={res.id} className="flex min-w-0 flex-col justify-between gap-3">
                      <div className="grid gap-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]">
                              <CatIcon size={17} aria-hidden="true" />
                            </span>
                            <div className="min-w-0">
                              <h3 className="break-words text-sm font-extrabold text-[var(--text)]" title={res.title}>{res.title}</h3>
                              <span className="text-[11px] font-bold text-[var(--text-muted)]">
                                {translate(RESOURCE_CATEGORY_LABELS[res.category])}
                                {res.file_size_bytes ? ` · ${formatFileSize(res.file_size_bytes)}` : ''}
                              </span>
                            </div>
                          </div>
                          {res.is_pinned && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                              <Pin size={11} aria-hidden="true" />
                              {translate("مثبّت")}
                            </span>
                          )}
                        </div>
                        {res.description && (
                          <p className="text-xs leading-relaxed text-[var(--text-2)]">{res.description}</p>
                        )}
                      </div>

                      <div className="flex flex-col items-stretch gap-2 border-t border-[var(--border)] pt-2.5 sm:flex-row sm:items-center sm:justify-between">
                        <span className="truncate text-[11px] text-[var(--text-muted)]">
                          {res.created_by_name ? translate("أضافه: {p0}", { p0: res.created_by_name }) : ''}
                        </span>
                        <div className="flex w-full gap-2 sm:w-auto">
                          {res.resource_type === 'link' && res.url && safeHref(res.url) ? (
                            <a
                              href={safeHref(res.url) ?? undefined}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={(e) => {
                                e.preventDefault();
                                openExternalUrlSafe(res.url!);
                              }}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 text-xs font-bold text-white transition-opacity hover:opacity-90 sm:flex-none"
                            >
                              <ExternalLink size={14} aria-hidden="true" />
                              {translate("فتح الرابط")}
                            </a>
                          ) : (
                            <button
                              type="button"
                              disabled={downloadingId === res.id}
                              onClick={() => { void handleDownload(res); }}
                              className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-[var(--primary)] px-3.5 text-xs font-bold text-white transition-opacity hover:opacity-90 disabled:opacity-60 sm:flex-none"
                            >
                              <Download size={14} aria-hidden="true" />
                              {downloadingId === res.id ? translate("جاري التجهيز...") : translate("تحميل الملف")}
                            </button>
                          )}
                        </div>
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
