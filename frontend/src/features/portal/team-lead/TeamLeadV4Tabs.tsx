import { useState } from 'react';
import type { FormEvent } from 'react';
import {
  BookOpen,
  CalendarOff,
  CheckCircle2,
  Download,
  ExternalLink,
  FileUp,
  Link2,
  Lock,
  Plus,
  Trash2,
  Vote,
  X,
  XCircle,
} from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../../i18n';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { EmptyState } from '../../../components/ui/EmptyState';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { toast } from '../../../store/toast';
import { openExternalUrlSafe } from '../../../lib/capacitor';
import { handleSupabaseError } from '../../../lib/errorHandler';
import {
  LEAVE_STATUS_LABELS,
  LEAVE_TYPE_LABELS,
  useTeamLeadLeaves,
  useTeamLeadReviewLeave,
} from '../../leaves/api';
import {
  useTeamLeadClosePoll,
  useTeamLeadCreatePoll,
  useTeamLeadPolls,
} from '../../polls/api';
import {
  getResourceDownloadUrl,
  RESOURCE_ALLOWED_ACCEPT,
  RESOURCE_CATEGORY_LABELS,
  uploadResourceFile,
  useMemberResources,
  useTeamLeadDeleteResource,
  useTeamLeadUpsertResource,
  type ResourceCategory,
  type ResourceType,
} from '../../resources/api';

/** Team Lead Sub-Tab: Team Leaves Review */
export function TeamLeadLeavesTab({ leadMemberId, teamId }: { leadMemberId: number; teamId: number }) {
  useLocale();
  const query = useTeamLeadLeaves(leadMemberId, teamId);
  const reviewMutation = useTeamLeadReviewLeave(leadMemberId);
  const items = query.data ?? [];

  const handleReview = async (requestId: number, decision: 'approved' | 'rejected') => {
    try {
      await reviewMutation.mutateAsync({ teamId, requestId, decision });
      toast.success(
        decision === 'approved'
          ? translate("تم اعتماد إجازة العضو وإيقاف تذكيرات واتساب خلالها.")
          : translate("تم رفض طلب الإجازة."),
      );
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر مراجعة طلب الإجازة."));
    }
  };

  if (query.isLoading) return <Card><p className="text-sm text-[var(--text-muted)]">{translate("جاري تحميل طلبات إجازات الفريق...")}</p></Card>;
  if (items.length === 0) {
    return (
      <EmptyState
        title={translate("لا توجد طلبات إجازة لأعضاء فريقك")}
        description={translate("عندما يقدّم أي عضو بفريقك عذراً أو إجازة سيظهر هنا لاعتماده مباشرة.")}
      />
    );
  }

  return (
    <div className="grid gap-3" dir={localeDirection()}>
      {items.map((req) => (
        <Card key={req.id} className="grid gap-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <strong className="text-sm font-extrabold text-[var(--text)]">{req.member_name}</strong>
              <p className="text-xs text-[var(--text-muted)]">
                {translate(LEAVE_TYPE_LABELS[req.leave_type])} · <span className="font-mono" dir="ltr">{req.start_date} → {req.end_date}</span>
              </p>
            </div>
            <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-0.5 text-xs font-bold text-[var(--text)]">
              {translate(LEAVE_STATUS_LABELS[req.status])}
            </span>
          </div>
          <p className="rounded-lg bg-[var(--surface-2)] p-2.5 text-xs text-[var(--text-2)]">{req.reason}</p>
          {req.can_review ? (
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                variant="secondary"
                disabled={reviewMutation.isPending}
                onClick={() => { void handleReview(req.id, 'rejected'); }}
                icon={<XCircle size={14} />}
                className="min-h-11 text-[var(--danger)]"
              >
                {translate("رفض")}
              </Button>
              <Button
                disabled={reviewMutation.isPending}
                onClick={() => { void handleReview(req.id, 'approved'); }}
                icon={<CheckCircle2 size={14} />}
                className="min-h-11"
              >
                {translate("اعتماد الإجازة")}
              </Button>
            </div>
          ) : req.status === 'pending' && req.member_id === leadMemberId ? (
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              <CalendarOff size={13} aria-hidden="true" />
              {translate("طلبك الشخصي يتم اعتماده من الإدارة المركزية فقط.")}
            </p>
          ) : null}
        </Card>
      ))}
    </div>
  );
}

/** Team Lead Sub-Tab: Team Polls */
export function TeamLeadPollsTab({ leadMemberId, teamId }: { leadMemberId: number; teamId: number }) {
  useLocale();
  const query = useTeamLeadPolls(leadMemberId, teamId);
  const createMutation = useTeamLeadCreatePoll(leadMemberId);
  const closeMutation = useTeamLeadClosePoll(leadMemberId);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);

  const items = query.data ?? [];

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    const clean = options.map((o) => o.trim()).filter(Boolean);
    if (clean.length < 2) {
      toast.error(translate("أضف خيارَين على الأقل."));
      return;
    }
    try {
      await createMutation.mutateAsync({
        teamId,
        title: title.trim(),
        description: '',
        options: clean,
        allowMultiple,
        isAnonymous: false,
      });
      toast.success(translate("تم إنشاء التصويت لفريقك بنجاح."));
      setTitle('');
      setOptions(['', '']);
      setShowForm(false);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || translate("تعذر إنشاء التصويت."));
    }
  };

  return (
    <div className="grid gap-3" dir={localeDirection()}>
      <div className="flex justify-end">
        <Button onClick={() => setShowForm((v) => !v)} icon={<Plus size={15} />} className="min-h-11">
          {showForm ? translate("إغلاق") : translate("تصويت جديد للفريق")}
        </Button>
      </div>

      {showForm && (
        <Card>
          <form onSubmit={(e) => { void handleCreate(e); }} className="grid gap-3">
            <label className="grid gap-1.5 text-sm font-bold">
              <span>{translate("عنوان التصويت")}</span>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={translate("عنوان التصويت لفريقك...")}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
              />
            </label>
            {options.map((opt, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <input
                  type="text"
                  required
                  value={opt}
                  onChange={(e) => setOptions((prev) => prev.map((v, i) => (i === idx ? e.target.value : v)))}
                  placeholder={translate("الخيار #{p0}", { p0: idx + 1 })}
                  aria-label={translate("الخيار #{p0}", { p0: idx + 1 })}
                  className="min-h-11 flex-1 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
                />
                {options.length > 2 && (
                  <button
                    type="button"
                    onClick={() => setOptions((prev) => prev.filter((_, i) => i !== idx))}
                    className="grid size-11 place-items-center rounded-xl border border-[var(--border)] text-[var(--danger)]"
                    aria-label={translate("حذف الخيار #{p0}", { p0: idx + 1 })}
                  >
                    <X size={15} aria-hidden="true" />
                  </button>
                )}
              </div>
            ))}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <button type="button" onClick={() => setOptions((p) => [...p, ''])} className="min-h-11 text-xs font-bold text-[var(--primary-text)]">
                + {translate("خيار إضافي")}
              </button>
              <label className="flex items-center gap-2 text-xs font-bold text-[var(--text)]">
                <input type="checkbox" checked={allowMultiple} onChange={(e) => setAllowMultiple(e.target.checked)} className="size-4 accent-[var(--primary)]" />
                {translate("اختيار متعدد")}
              </label>
            </div>
            <div className="flex justify-end">
              <Button type="submit" isLoading={createMutation.isPending} icon={<Vote size={15} />} className="min-h-11">
                {translate("نشر التصويت")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {items.length === 0 ? (
        <EmptyState title={translate("لا توجد تصويتات لفريقك بعد")} description={translate("أنشئ تصويتاً سريعاً لأعضاء فريقك لمعرفة آرائهم فوراً.")} />
      ) : (
        items.map((poll) => (
          <Card key={poll.id} className="grid gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <strong className="text-sm font-extrabold text-[var(--text)]">{poll.title}</strong>
                <p className="text-xs text-[var(--text-muted)]">
                  {translate("صوّت {p0} من {p1}", { p0: poll.total_voted, p1: poll.total_targeted })}
                </p>
              </div>
              {poll.can_manage && poll.status === 'open' && (
                <Button
                  variant="secondary"
                  onClick={() => {
                    void closeMutation.mutateAsync({ teamId, pollId: poll.id }).then(() => toast.success(translate("تم إغلاق التصويت.")));
                  }}
                  icon={<Lock size={14} />}
                  className="min-h-11"
                >
                  {translate("إغلاق")}
                </Button>
              )}
            </div>
            <div className="grid gap-1.5">
              {poll.options.map((opt) => (
                <div key={opt.id} className="flex items-center justify-between rounded-lg bg-[var(--surface-2)] px-3 py-2 text-xs font-bold">
                  <span>{opt.label}</span>
                  <span className="font-mono tabular-nums">{opt.vote_count}</span>
                </div>
              ))}
            </div>
            {poll.non_voters.length > 0 && (
              <p className="text-[11px] text-[var(--text-muted)]">
                <strong>{translate("لم يصوّتوا:")}</strong> {poll.non_voters.map((n) => n.full_name).join('، ')}
              </p>
            )}
          </Card>
        ))
      )}
    </div>
  );
}

/** Team Lead Sub-Tab: Team Resources */
export function TeamLeadResourcesTab({ leadMemberId, teamId }: { leadMemberId: number; teamId: number }) {
  useLocale();
  const query = useMemberResources(leadMemberId);
  const upsertMutation = useTeamLeadUpsertResource(leadMemberId);
  const deleteMutation = useTeamLeadDeleteResource(leadMemberId);

  const [showForm, setShowForm] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<ResourceCategory>('guide');
  const [resourceType, setResourceType] = useState<ResourceType>('link');
  const [url, setUrl] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  const teamItems = (query.data ?? []).filter((r) => r.team_id === teamId);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      let fileMeta: { storagePath?: string; fileName?: string; mimeType?: string; fileSizeBytes?: number } = {};
      if (resourceType === 'file') {
        if (!file) {
          toast.error(translate("اختر ملفاً أولاً."));
          return;
        }
        setUploading(true);
        fileMeta = await uploadResourceFile(file, { teamId, leadMemberId });
      }
      await upsertMutation.mutateAsync({
        teamId,
        title: title.trim(),
        description: description.trim(),
        category,
        resourceType,
        url: resourceType === 'link' ? url.trim() : null,
        ...fileMeta,
      });
      toast.success(translate("تمت إضافة المورد لفريقك بنجاح."));
      setTitle('');
      setDescription('');
      setUrl('');
      setFile(null);
      setShowForm(false);
    } catch (err) {
      toast.error(handleSupabaseError(err).message || (err instanceof Error ? err.message : translate("تعذر حفظ المورد.")));
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="grid gap-3" dir={localeDirection()}>
      <div className="flex justify-end">
        <Button onClick={() => setShowForm((v) => !v)} icon={<Plus size={15} />} className="min-h-11">
          {showForm ? translate("إغلاق") : translate("إضافة مورد للفريق")}
        </Button>
      </div>

      {showForm && (
        <Card>
          <form onSubmit={(e) => { void handleSave(e); }} className="grid gap-3">
            <div className="grid gap-2 sm:grid-cols-2">
              <label className="grid gap-1.5 text-sm font-bold">
                <span>{translate("عنوان المورد...")}</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={translate("عنوان المورد...")}
                  className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
                />
              </label>
              <label className="grid gap-1.5 text-sm font-bold">
                <span>{translate("تصنيف المورد")}</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ResourceCategory)}
                  aria-label={translate("تصنيف المورد")}
                  className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
                >
                  {(Object.keys(RESOURCE_CATEGORY_LABELS) as ResourceCategory[]).map((c) => (
                    <option key={c} value={c}>{translate(RESOURCE_CATEGORY_LABELS[c])}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <SegmentedControl
                options={[
                  { value: 'link', label: "رابط", icon: Link2 },
                  { value: 'file', label: "ملف", icon: FileUp },
                ]}
                value={resourceType}
                onChange={(value) => setResourceType(value as ResourceType)}
                ariaLabel="نوع المورد"
                size="sm"
              />
            </div>

            {resourceType === 'link' ? (
              <input
                type="url"
                required
                dir="ltr"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://..."
                aria-label={translate("رابط")}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] px-3 text-sm text-[var(--text)]"
              />
            ) : (
              <input
                type="file"
                required
                accept={RESOURCE_ALLOWED_ACCEPT}
                onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                aria-label={translate("ملف")}
                className="min-h-11 rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-2 text-xs"
              />
            )}

            <label className="grid gap-1.5 text-sm font-bold">
              <span>{translate("وصف مختصر...")}</span>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder={translate("وصف مختصر...")}
                className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3 text-sm text-[var(--text)]"
              />
            </label>
            <div className="flex justify-end">
              <Button type="submit" isLoading={uploading || upsertMutation.isPending} icon={<BookOpen size={15} />} className="min-h-11">
                {translate("حفظ المورد")}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {teamItems.length === 0 ? (
        <EmptyState title={translate("لا توجد موارد خاصة بهذا الفريق بعد")} description={translate("أضف أدلة أو روابط أدوات تساعد أعضاء فريقك.")} />
      ) : (
        teamItems.map((res) => (
          <Card key={res.id} className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <strong className="block truncate text-sm font-extrabold text-[var(--text)]">{res.title}</strong>
              <span className="text-xs text-[var(--text-muted)]">{translate(RESOURCE_CATEGORY_LABELS[res.category])}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {res.resource_type === 'link' && res.url && (
                <a
                  href={res.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => {
                    e.preventDefault();
                    openExternalUrlSafe(res.url!);
                  }}
                  aria-label={translate("فتح الرابط")}
                  className="grid size-11 place-items-center rounded-xl border border-[var(--border)] text-[var(--primary-text)]"
                >
                  <ExternalLink size={15} />
                </a>
              )}
              {res.resource_type === 'file' && (
                <button
                  type="button"
                  onClick={() => {
                    void getResourceDownloadUrl(res.id, { memberId: leadMemberId })
                      .then(({ signedUrl }) => openExternalUrlSafe(signedUrl))
                      .catch((err) => toast.error(err instanceof Error ? err.message : translate("تعذر تحميل الملف.")));
                  }}
                  aria-label={translate("تحميل الملف")}
                  className="grid size-11 place-items-center rounded-xl border border-[var(--border)] text-[var(--primary-text)]"
                >
                  <Download size={15} />
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  void deleteMutation.mutateAsync({ teamId, id: res.id }).then(() => toast.success(translate("تم حذف المورد.")));
                }}
                aria-label={translate("حذف المورد")}
                className="grid size-11 place-items-center rounded-xl border border-[var(--border)] text-[var(--danger)]"
              >
                <Trash2 size={15} />
              </button>
            </div>
          </Card>
        ))
      )}
    </div>
  );
}
