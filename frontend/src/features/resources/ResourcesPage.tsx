import { useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import {
  BookOpen,
  Download,
  Edit2,
  ExternalLink,
  FileUp,
  Globe,
  Link2,
  Pin,
  Plus,
  Search,
  Trash2,
  UsersRound,
  X,
} from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { openExternalUrlSafe } from '../../lib/capacitor';
import { safeHref } from '../../lib/validators';
import { PageHeader } from '../../components/ui/PageHeader';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { Modal } from '../../components/ui/Modal';
import { ConfirmDialog } from '../../components/ui/ConfirmDialog';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { CardSkeletons } from '../../components/ui/Skeleton';
import { toast } from '../../store/toast';
import { handleSupabaseError } from '../../lib/errorHandler';
import { useInternalTeams } from '../teams/api';
import {
  getResourceDownloadUrl,
  RESOURCE_ALLOWED_ACCEPT,
  RESOURCE_CATEGORY_LABELS,
  uploadResourceFile,
  useAdminDeleteResource,
  useAdminResources,
  useAdminUpsertResource,
  type ResourceCategory,
  type ResourceType,
  type TeamResource,
} from './api';

const RESOURCE_CATEGORIES = Object.keys(RESOURCE_CATEGORY_LABELS) as ResourceCategory[];
const RESOURCE_TYPES: Array<ResourceType | 'all'> = ['all', 'link', 'file'];

/** نمط موحّد لحقول نافذة المورد: حلقة تركيز من التصميم بدل حلقة المتصفح الافتراضية. */
const FORM_FIELD_CLASS = 'min-h-11 min-w-0 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)] transition focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]';

type ResourceGroup = {
  key: string;
  label: string;
  isGlobal: boolean;
  items: TeamResource[];
};

export default function ResourcesPage() {
  useLocale();
  const resourcesQuery = useAdminResources();
  const teamsQuery = useInternalTeams();
  const upsertMutation = useAdminUpsertResource();
  const deleteMutation = useAdminDeleteResource();

  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [catFilter, setCatFilter] = useState<ResourceCategory | 'all'>('all');
  const [typeFilter, setTypeFilter] = useState<ResourceType | 'all'>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TeamResource | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TeamResource | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [teamId, setTeamId] = useState<string>('');
  const [category, setCategory] = useState<ResourceCategory>('guide');
  const [resourceType, setResourceType] = useState<ResourceType>('link');
  const [url, setUrl] = useState('');
  const [isPinned, setIsPinned] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const teams = teamsQuery.data?.teams ?? [];
  const items = resourcesQuery.data ?? [];

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((r) => {
      if (teamFilter === 'global' && r.team_id !== null) return false;
      if (teamFilter !== 'all' && teamFilter !== 'global' && String(r.team_id) !== teamFilter) return false;
      if (catFilter !== 'all' && r.category !== catFilter) return false;
      if (typeFilter !== 'all' && r.resource_type !== typeFilter) return false;
      if (!q) return true;
      return r.title.toLowerCase().includes(q) || r.description.toLowerCase().includes(q) || (r.team_name ?? '').toLowerCase().includes(q);
    });
  }, [items, search, teamFilter, catFilter, typeFilter]);

  const grouped = useMemo<ResourceGroup[]>(() => {
    const groups = new Map<string, ResourceGroup>();
    for (const item of filtered) {
      const key = item.team_id === null ? 'global' : `team-${item.team_id}`;
      const existing = groups.get(key) ?? {
        key,
        label: item.team_id === null ? translate('موارد عامة للمنصة') : (item.team_name || translate('فريق داخلي')),
        isGlobal: item.team_id === null,
        items: [],
      };
      existing.items.push(item);
      groups.set(key, existing);
    }
    return [...groups.values()].sort((a, b) => Number(b.isGlobal) - Number(a.isGlobal));
  }, [filtered]);

  const formDirty = useMemo(() => {
    if (!modalOpen) return false;
    if (editing) {
      return title !== editing.title
        || description !== editing.description
        || teamId !== (editing.team_id ? String(editing.team_id) : '')
        || category !== editing.category
        || resourceType !== editing.resource_type
        || url !== (editing.url ?? '')
        || isPinned !== editing.is_pinned
        || Boolean(selectedFile);
    }
    return Boolean(title.trim() || description.trim() || teamId || category !== 'guide' || resourceType !== 'link' || url.trim() || isPinned || selectedFile);
  }, [modalOpen, editing, title, description, teamId, category, resourceType, url, isPinned, selectedFile]);

  const clearFilters = () => {
    setSearch('');
    setTeamFilter('all');
    setCatFilter('all');
    setTypeFilter('all');
  };

  const openCreate = () => {
    setEditing(null);
    setTitle('');
    setDescription('');
    setTeamId('');
    setCategory('guide');
    setResourceType('link');
    setUrl('');
    setIsPinned(false);
    setSelectedFile(null);
    setModalOpen(true);
  };

  const openEdit = (item: TeamResource) => {
    setEditing(item);
    // القيم القادمة من قاعدة البيانات قد تكون null — نحوّلها لنص فارغ لتفادي تحذير controlled/uncontrolled
    setTitle(item.title ?? '');
    setDescription(item.description ?? '');
    setTeamId(item.team_id != null ? String(item.team_id) : '');
    setCategory(item.category ?? 'guide');
    setResourceType(item.resource_type ?? 'link');
    setUrl(item.url ?? '');
    setIsPinned(item.is_pinned);
    setSelectedFile(null);
    setModalOpen(true);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 2) {
      toast.error(translate('اكتب عنوان المورد (حرفين على الأقل).'));
      return;
    }

    const parsedTeamId = teamId ? Number(teamId) : null;
    let fileMeta: { storagePath?: string | null; fileName?: string | null; mimeType?: string | null; fileSizeBytes?: number | null } = {
      storagePath: editing?.storage_path ?? null,
      fileName: editing?.file_name ?? null,
      mimeType: editing?.mime_type ?? null,
      fileSizeBytes: editing?.file_size_bytes ?? null,
    };

    try {
      if (resourceType === 'file') {
        if (selectedFile) {
          setUploading(true);
          fileMeta = await uploadResourceFile(selectedFile, { teamId: parsedTeamId });
        } else if (!fileMeta.storagePath) {
          toast.error(translate('اختر ملفاً للرفع أولاً.'));
          return;
        }
      } else if (!/^https?:\/\//i.test(url.trim())) {
        toast.error(translate('أدخل رابطاً صالحاً يبدأ بـ https:// أو http://.'));
        return;
      }

      await upsertMutation.mutateAsync({
        id: editing?.id ?? null,
        teamId: parsedTeamId,
        title: title.trim(),
        description: description.trim(),
        category,
        resourceType,
        url: resourceType === 'link' ? url.trim() : null,
        ...fileMeta,
        isPinned,
      });
      toast.success(editing ? translate('تم تحديث المورد بنجاح.') : translate('تمت إضافة المورد للمكتبة.'));
      setModalOpen(false);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || (err instanceof Error ? err.message : translate('تعذر حفظ المورد.')));
    } finally {
      setUploading(false);
    }
  };

  const handleDownload = async (item: TeamResource) => {
    try {
      const { signedUrl } = await getResourceDownloadUrl(item.id);
      openExternalUrlSafe(signedUrl);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate('تعذر فتح الملف.'));
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    try {
      await deleteMutation.mutateAsync(deleteTarget.id);
      toast.success(translate('تم حذف المورد بنجاح.'));
      setDeleteTarget(null);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate('تعذر حذف المورد.'));
    }
  };

  if (resourcesQuery.isLoading) {
    return <div className="grid gap-5" dir={localeDirection()}><CardSkeletons count={4} /></div>;
  }
  if (resourcesQuery.isError) {
    return (
      <ErrorState
        message={translate('تعذر تحميل مكتبة الموارد — تأكد من تطبيق هجرة 0035.')}
        onRetry={() => { void resourcesQuery.refetch(); }}
      />
    );
  }

  return (
    <div className="grid min-w-0 gap-6 text-start" dir={localeDirection()}>
      <PageHeader
        icon={<BookOpen size={24} />}
        title={translate('مكتبة الموارد والملفات')}
        description={translate('جمّع دليل العضو الجديد، القوالب، وروابط الأدوات مقسّمة حسب كل فريق داخلي أو عامة للمنصة كلها.')}
        actions={
          <Button onClick={openCreate} icon={<Plus size={17} />} fullOnMobile className="min-h-11 scroll-mt-[calc(var(--header-h)+env(safe-area-inset-top)+1rem)]">
            {translate('إضافة مورد جديد')}
          </Button>
        }
      />

      <Card className="grid gap-3">
        <div className="grid gap-3 sm:grid-cols-[minmax(0,28rem)_auto] lg:grid-cols-[minmax(0,28rem)_auto_1fr]">
          <label className="relative">
            <span className="sr-only">{translate('ابحث في الموارد والملفات...')}</span>
            <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]" aria-hidden="true" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={translate('ابحث بالعنوان أو الوصف أو اسم الفريق...')}
              className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface-2)] pe-10 ps-9 text-sm text-[var(--text)] focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] [&::-webkit-search-cancel-button]:appearance-none"
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label={translate('امسح البحث')}
                className="absolute end-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-lg text-[var(--text-muted)] transition hover:bg-[var(--surface)] hover:text-[var(--text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
              >
                <X size={16} aria-hidden="true" />
              </button>
            )}
          </label>
          <label className="grid gap-1">
            <span className="sr-only">{translate('تصفية حسب الفريق')}</span>
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              aria-label={translate('تصفية حسب الفريق')}
              className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm font-bold text-[var(--text)]"
            >
              <option value="all">{translate('كل الفرق والموارد')}</option>
              <option value="global">{translate('موارد عامة للمنصة')}</option>
              {teams.map((t) => (
                <option key={t.id} value={String(t.id)}>{t.name}</option>
              ))}
            </select>
          </label>
        </div>

        <div className="grid gap-2 border-t border-[var(--border)] pt-3 sm:grid-cols-[auto_1fr] sm:items-center">
          <span className="text-xs font-extrabold text-[var(--text-muted)]">{translate('التصنيف')}</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={translate('تصفية حسب التصنيف')}>
            <button
              type="button"
              aria-pressed={catFilter === 'all'}
              onClick={() => setCatFilter('all')}
              className={`min-h-11 rounded-xl border px-3 text-xs font-bold transition-colors ${catFilter === 'all' ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'}`}
            >{translate('كل التصنيفات')}</button>
            {RESOURCE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={catFilter === cat}
                onClick={() => setCatFilter(cat)}
                className={`min-h-11 rounded-xl border px-3 text-xs font-bold transition-colors ${catFilter === cat ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'}`}
              >{translate(RESOURCE_CATEGORY_LABELS[cat])}</button>
            ))}
          </div>
        </div>

        <div className="grid gap-2 border-t border-[var(--border)] pt-3 sm:grid-cols-[auto_1fr] sm:items-center">
          <span className="text-xs font-extrabold text-[var(--text-muted)]">{translate('المصدر')}</span>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label={translate('المصدر')}>
            {RESOURCE_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                aria-pressed={typeFilter === type}
                onClick={() => setTypeFilter(type)}
                className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-xs font-bold transition-colors ${typeFilter === type ? 'border-[var(--primary)] bg-[var(--primary)] text-white' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'}`}
              >
                {type === 'link' && <Link2 size={14} aria-hidden="true" />}
                {type === 'file' && <FileUp size={14} aria-hidden="true" />}
                {type === 'all' ? translate('الجميع') : type === 'link' ? translate('رابط') : translate('ملف')}
              </button>
            ))}
          </div>
        </div>
      </Card>

      {filtered.length === 0 ? (
        <EmptyState
          level={2}
          title={translate('مفيش موارد مطابقة للبحث')}
          description={translate('ابدأ بإضافة أول دليل أو قالب أو رابط لفريقك.')}
          action={
            <div className="flex flex-col justify-center gap-2 sm:flex-row">
              {(search || teamFilter !== 'all' || catFilter !== 'all' || typeFilter !== 'all') && (
                <Button variant="secondary" onClick={clearFilters}>{translate('امسح الكل')}</Button>
              )}
              <Button onClick={openCreate} icon={<Plus size={16} />} className="scroll-mt-[calc(var(--header-h)+env(safe-area-inset-top)+1rem)]">{translate('إضافة مورد')}</Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-6">
          {grouped.map((group) => (
            <section key={group.key} className="grid gap-3" aria-labelledby={`resource-group-${group.key}`}>
              <div className="flex items-center gap-2 text-xs font-extrabold text-[var(--text-muted)]">
                {group.isGlobal ? <Globe size={15} aria-hidden="true" /> : <UsersRound size={15} aria-hidden="true" />}
                <h2 id={`resource-group-${group.key}`} className="text-sm">{group.label}</h2>
                <span className="rounded-full bg-[var(--surface-2)] px-2 py-0.5 tabular-nums">{group.items.length}</span>
              </div>
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
                {group.items.map((item) => (
                  <Card key={item.id} className="flex flex-col justify-between gap-3">
                    <div className="grid gap-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-[var(--primary-soft)] px-2.5 py-0.5 text-[11px] font-bold text-[var(--primary-text)] dark:text-[var(--link)]">
                            {item.team_id === null ? <Globe size={11} aria-hidden="true" /> : <UsersRound size={11} aria-hidden="true" />}
                            {item.team_id === null ? translate('عام للمنصة') : (item.team_name || translate('فريق'))}
                          </span>
                          <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-bold text-[var(--text-2)]">
                            {translate(RESOURCE_CATEGORY_LABELS[item.category])}
                          </span>
                        </div>
                        {item.is_pinned && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:bg-amber-950/50 dark:text-amber-200">
                            <Pin size={12} aria-hidden="true" />
                            {translate('مثبّت')}
                          </span>
                        )}
                      </div>
                      <h3 className="text-sm font-extrabold text-[var(--text)]">{item.title}</h3>
                      {item.description && <p className="text-xs leading-relaxed text-[var(--text-2)]">{item.description}</p>}
                      {item.resource_type === 'file' && item.file_name && (
                        <p className="truncate font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">{item.file_name}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-3">
                      {item.resource_type === 'link' && item.url && safeHref(item.url) ? (
                        <a
                          href={safeHref(item.url) ?? undefined}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(e) => {
                            e.preventDefault();
                            openExternalUrlSafe(item.url!);
                          }}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--primary-text)] hover:border-[var(--primary)] dark:text-[var(--link)]"
                        >
                          <ExternalLink size={14} aria-hidden="true" />
                          {translate('فتح الرابط')}
                        </a>
                      ) : (
                        <button
                          type="button"
                          onClick={() => { void handleDownload(item); }}
                          className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-xs font-bold text-[var(--primary-text)] hover:border-[var(--primary)] dark:text-[var(--link)]"
                        >
                          <Download size={14} aria-hidden="true" />
                          {translate('تحميل الملف')}
                        </button>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(item)}
                          aria-label={translate('تعديل المورد')}
                          className="grid size-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)] hover:text-[var(--primary-text)]"
                        >
                          <Edit2 size={15} aria-hidden="true" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          aria-label={translate('حذف المورد')}
                          className="grid size-11 place-items-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--danger)] hover:border-[var(--danger)]"
                        >
                          <Trash2 size={15} aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? translate('تعديل مورد') : translate('إضافة مورد جديد لمكتبة الفريق')}
        icon={<BookOpen size={18} />}
        maxWidth="xl"
        dirty={formDirty}
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)} className="min-h-11">
              {translate('إلغاء')}
            </Button>
            <Button type="submit" form="resource-form" isLoading={uploading || upsertMutation.isPending} className="min-h-11">
              {editing ? translate('حفظ التعديلات') : translate('إضافة المورد')}
            </Button>
          </div>
        }
      >
        <form id="resource-form" onSubmit={(e) => { void handleSubmit(e); }} className="grid gap-4" dir={localeDirection()}>
          <div className="grid gap-1.5">
            <label htmlFor="resource-title" className="text-xs font-bold text-[var(--text-2)]">{translate('عنوان المورد *')}</label>
            <input
              id="resource-title"
              type="text"
              required
              maxLength={160}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={translate('مثال: دليل العضو الجديد أو قالب التقرير الأسبوعي')}
              className={FORM_FIELD_CLASS}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <label htmlFor="resource-team" className="text-xs font-bold text-[var(--text-2)]">{translate('الفريق المستهدف')}</label>
              <select id="resource-team" value={teamId} onChange={(e) => setTeamId(e.target.value)} className={FORM_FIELD_CLASS}>
                <option value="">{translate('عام لكل أعضاء المنصة')}</option>
                {teams.map((t) => <option key={t.id} value={String(t.id)}>{t.name}</option>)}
              </select>
            </div>
            <div className="grid gap-1.5">
              <label htmlFor="resource-category" className="text-xs font-bold text-[var(--text-2)]">{translate('التصنيف')}</label>
              <select id="resource-category" value={category} onChange={(e) => setCategory(e.target.value as ResourceCategory)} className={FORM_FIELD_CLASS}>
                {RESOURCE_CATEGORIES.map((cat) => <option key={cat} value={cat}>{translate(RESOURCE_CATEGORY_LABELS[cat])}</option>)}
              </select>
            </div>
          </div>

          <fieldset className="grid gap-2">
            <legend className="text-xs font-bold text-[var(--text-2)]">{translate('نوع المورد')}</legend>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-pressed={resourceType === 'link'}
                onClick={() => setResourceType('link')}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold ${resourceType === 'link' ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}
              >
                <Link2 size={15} aria-hidden="true" />
                {translate('رابط خارجي')}
              </button>
              <button
                type="button"
                aria-pressed={resourceType === 'file'}
                onClick={() => setResourceType('file')}
                className={`flex min-h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold ${resourceType === 'file' ? 'border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary-text)] dark:text-[var(--link)]' : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)]'}`}
              >
                <FileUp size={15} aria-hidden="true" />
                {translate('رفع ملف خاص (حتى 15MB)')}
              </button>
            </div>
          </fieldset>

          {resourceType === 'link' ? (
            <div className="grid gap-1.5">
              <label htmlFor="resource-url" className="text-xs font-bold text-[var(--text-2)]">{translate('الرابط *')}</label>
              <input id="resource-url" type="url" required dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://..." className={FORM_FIELD_CLASS} />
            </div>
          ) : (
            <div className="grid gap-1.5">
              <span className="text-xs font-bold text-[var(--text-2)]">{translate('الملف (PDF, Office, صور, ZIP)')}</span>
              {/* زر مخصص بدل واجهة الملف الأصلية بنصوص المتصفح الإنجليزية */}
              <label
                htmlFor="resource-file"
                className="inline-flex min-h-11 w-fit max-w-full cursor-pointer items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3.5 text-sm font-bold text-[var(--primary-text)] transition hover:border-[var(--primary)] hover:bg-[var(--surface)] focus-within:ring-2 focus-within:ring-[var(--ring)] dark:text-[var(--link)]"
              >
                <FileUp size={16} aria-hidden="true" />
                <span className="truncate">{selectedFile ? selectedFile.name : translate('اختار ملف من جهازك')}</span>
                <input
                  id="resource-file"
                  type="file"
                  accept={RESOURCE_ALLOWED_ACCEPT}
                  onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </label>
              {editing?.file_name && !selectedFile && <p className="text-xs text-[var(--text-muted)]">{translate('الملف الحالي: {p0}', { p0: editing.file_name })}</p>}
            </div>
          )}

          <div className="grid gap-1.5">
            <label htmlFor="resource-description" className="text-xs font-bold text-[var(--text-2)]">{translate('وصف مختصر')}</label>
            <textarea id="resource-description" rows={3} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} placeholder={translate('اشرح متى وكيف يستفيد العضو من هذا المورد...')} className={`${FORM_FIELD_CLASS} py-2.5`} />
          </div>

          <label htmlFor="resource-pinned" className="flex min-h-11 cursor-pointer items-center gap-2.5 text-sm font-bold text-[var(--text)]">
            <input id="resource-pinned" type="checkbox" checked={isPinned} onChange={(e) => setIsPinned(e.target.checked)} className="size-4 accent-[var(--primary)]" />
            {translate('تثبيت المورد في أعلى القائمة')}
          </label>
        </form>
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => { void handleDelete(); }}
        title={translate('حذف المورد')}
        itemName={deleteTarget?.title}
        description={translate('هل أنت متأكد من حذف هذا المورد من مكتبة الموارد؟')}
        confirmLabel={translate('حذف')}
        isPending={deleteMutation.isPending}
      />
    </div>
  );
}
