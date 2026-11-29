import { translate, localeDirection, useLocale } from '../../../i18n';
import { useState, useEffect, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Plus, Eye, MessageSquare, Users, Clock, AlertTriangle, Trash2, Pencil, Search, X } from 'lucide-react';
import AnnouncementsAPI from '../../../lib/api/announcements';
import type { Announcement } from '../../../types/db';
import CreateAnnouncementModal from './CreateAnnouncementModal';
import AnnouncementStatsModal from './AnnouncementStatsModal';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Card } from '../../../components/ui/Card';
import { PageHeader } from '../../../components/ui/PageHeader';
import { ErrorState } from '../../../components/ui/ErrorState';
import { EmptyState } from '../../../components/ui/EmptyState';
import { CardSkeletons } from '../../../components/ui/Skeleton';
import { Modal } from '../../../components/ui/Modal';
import { ConfirmDialog } from '../../../components/ui/ConfirmDialog';
import { StatusChip } from '../../../components/ui/StatusChip';
import { toast } from '../../../store/toast';
import { useInternalTeams } from '../../teams/api';
import { formatDateTime } from '../../../lib/dateUtils';
import { normalizeArabic } from '../../../lib/arabic';

type AnnouncementFilter = 'all' | 'published' | 'stopped' | 'expired';
type StatusTone = 'success' | 'info' | 'warning' | 'danger' | 'muted';
type StatusKey = Exclude<AnnouncementFilter, 'all'>;

/** حالة الإعلان المعروضة — تُستخدم في الشارات والفلترة والإحصائيات بنفس المنطق. */
function getStatus(announcement: Announcement): { key: StatusKey; label: string; tone: StatusTone } {
  if (announcement.expires_at && new Date(announcement.expires_at).getTime() <= Date.now()) {
    return { key: 'expired', label: 'منتهي', tone: 'danger' };
  }
  if (announcement.is_active) return { key: 'published', label: 'منشور', tone: 'success' };
  return { key: 'stopped', label: 'متوقف', tone: 'muted' };
}

export default function AnnouncementsPage() {
  useLocale();
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editTarget, setEditTarget] = useState<Announcement | null>(null);
  const [showStatsModal, setShowStatsModal] = useState(false);
  const [selectedAnnouncementId, setSelectedAnnouncementId] = useState<number | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Announcement | null>(null);
  const [pendingDeactivate, setPendingDeactivate] = useState<Announcement | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [expandedContent, setExpandedContent] = useState<Set<number>>(() => new Set());
  const [statusFilter, setStatusFilter] = useState<AnnouncementFilter>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [searchParams, setSearchParams] = useSearchParams();
  const teamsQuery = useInternalTeams();
  const teamNameById = useMemo(() => new Map((teamsQuery.data?.teams ?? []).map((team) => [team.id, team.name])), [teamsQuery.data]);

  const loadAnnouncements = async () => {
    try {
      setLoading(true);
      setError(null);
      const data = await AnnouncementsAPI.getAnnouncements();
      setAnnouncements(data);
    } catch (err) {
      console.error('announcements load failed', err);
      setError(err instanceof Error ? err.message : translate("حصلت مشكلة مش معروفة"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAnnouncements();
  }, []);

  useEffect(() => {
    if (searchParams.get('new') !== '1') return;
    setShowCreateModal(true);
    const next = new URLSearchParams(searchParams);
    next.delete('new');
    setSearchParams(next, { replace: true });
  }, [searchParams, setSearchParams]);

  const handleCreateSuccess = () => {
    setShowCreateModal(false);
    setEditTarget(null);
    loadAnnouncements();
  };

  const handleViewStats = (announcementId: number) => {
    setSelectedAnnouncementId(announcementId);
    setShowStatsModal(true);
  };

  const handleToggleActive = async (announcement: Announcement) => {
    setTogglingId(announcement.id);
    try {
      await AnnouncementsAPI.updateAnnouncement(announcement.id, {
        is_active: !announcement.is_active
      });
      toast.success(announcement.is_active ? translate("الإعلان اتوقف.") : translate("الإعلان اتفعّل."));
      await loadAnnouncements();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("معرفناش نغيّر حالة الإعلان."));
    } finally {
      setTogglingId(null);
      setPendingDeactivate(null);
    }
  };

  const confirmDelete = async () => {
    if (!pendingDelete) return;
    setIsDeleting(true);
    try {
      await AnnouncementsAPI.deleteAnnouncement(pendingDelete.id);
      toast.success(translate("الإعلان اتمسح نهائيًا."));
      setPendingDelete(null);
      loadAnnouncements();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : translate("معرفناش نمسح الإعلان."));
    } finally {
      setIsDeleting(false);
    }
  };

  const getPriorityVariant = (priority: string): 'neutral' | 'info' | 'warning' | 'danger' => {
    if (priority === 'urgent') return 'danger';
    if (priority === 'high') return 'warning';
    if (priority === 'normal') return 'info';
    return 'neutral';
  };

  const formatDate = (dateString: string) => {
    return formatDateTime(dateString);
  };

  const counts = useMemo(() => {
    const result = { all: announcements.length, published: 0, stopped: 0, expired: 0 };
    for (const announcement of announcements) result[getStatus(announcement).key] += 1;
    return result;
  }, [announcements]);

  const needle = normalizeArabic(searchTerm.trim());
  const visibleAnnouncements = useMemo(() => announcements.filter((announcement) => {
    if (statusFilter !== 'all' && getStatus(announcement).key !== statusFilter) return false;
    if (!needle) return true;
    return normalizeArabic(`${announcement.title} ${announcement.content}`).includes(needle);
  }), [announcements, needle, statusFilter]);

  if (loading) {
    return (
      <div className="grid gap-5" dir={localeDirection()} aria-label={translate("بنحمّل الإعلانات...")}>
        <CardSkeletons count={3} />
      </div>
    );
  }

  if (error) {
    return (
      <div className="grid gap-5" dir={localeDirection()}>
        <ErrorState message={translate("معرفناش نحمّل الإعلانات. جرّب تاني بعد شوية.")} onRetry={() => { void loadAnnouncements(); }} />
      </div>
    );
  }

  const todayKey = new Date().toDateString();
  const stats = [
    { label: 'كل الإعلانات', value: announcements.length, icon: MessageSquare, tone: 'bg-[var(--primary-soft)] text-[var(--primary-ink)]' },
    { label: 'نشطة دلوقتي', value: announcements.filter((a) => getStatus(a).key === 'published').length, icon: Users, tone: 'bg-[var(--surface-2)] text-[var(--text-2)]' },
    { label: 'أولوية عالية', value: announcements.filter((a) => a.priority === 'high' || a.priority === 'urgent').length, icon: AlertTriangle, tone: 'bg-[var(--surface-2)] text-[var(--text-2)]' },
    { label: 'اتنشرت النهارده', value: announcements.filter((a) => new Date(a.created_at).toDateString() === todayKey).length, icon: Clock, tone: 'bg-[var(--surface-2)] text-[var(--text-2)]' },
  ];

  return (
    <div className="grid grid-cols-1 gap-5" dir={localeDirection()}>
      <PageHeader
        icon={<MessageSquare size={23} />}
        title={translate("إدارة الإعلانات")}
        description={<span className="text-[var(--text-2)]">{translate("ابعت التنبيهات للأعضاء وتابع مين قراها.")}</span>}
        actions={<Button onClick={() => setShowCreateModal(true)} icon={<Plus size={19} aria-hidden="true" />} fullOnMobile>{translate("إعلان جديد")}</Button>}
      />

      <section className="grid grid-cols-2 gap-3 lg:grid-cols-4" aria-label={translate("إحصائيات الإعلانات")}>
        {stats.map(({ label, value, icon: Icon, tone }) => (
          <Card key={label} className="flex min-h-[88px] items-center gap-3 rounded-2xl p-4 sm:min-h-[104px] sm:p-5">
            <span className={`grid size-11 shrink-0 place-items-center rounded-xl ${tone}`} aria-hidden="true"><Icon size={19} /></span>
            <div className="min-w-0">
              <p className="break-words text-xs font-semibold text-[var(--text-muted)] sm:text-sm">{translate(label)}</p>
              <p className="mt-1 font-mono text-3xl font-bold leading-none tabular-nums text-[var(--text)]">{value}</p>
            </div>
          </Card>
        ))}
      </section>

      <section className="grid gap-4" aria-labelledby="announcements-list-title">
        <div className="flex flex-wrap items-end justify-between gap-2 px-1">
          <div>
            <h2 id="announcements-list-title" className="text-lg font-bold text-[var(--text)]">{translate("كل الإعلانات")}</h2>
            <p className="mt-1 text-sm text-[var(--text-2)]">{translate("تابع حالة الإعلانات وتفاعل الأعضاء معها.")}</p>
          </div>
          {announcements.length > 0 && (
            <span className="rounded-full bg-[var(--primary-soft)] px-3 py-1 font-mono text-sm font-bold tabular-nums text-[var(--primary-ink)]">{announcements.length}</span>
          )}
        </div>

        {announcements.length > 0 && (
          <div className="grid gap-3">
            <div className="flex flex-wrap gap-2" role="group" aria-label={translate("فلترة الإعلانات حسب الحالة")}>
              {(['all', 'published', 'stopped', 'expired'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  aria-pressed={statusFilter === value}
                  onClick={() => setStatusFilter(value)}
                  className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3.5 text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] ${
                    statusFilter === value
                      ? 'border-[var(--primary)] bg-[var(--primary)] text-primary-foreground'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text-2)] hover:border-[var(--primary)]'
                  }`}
                >
                  {value === 'all' ? translate("الكل") : translate(value === 'published' ? 'منشور' : value === 'stopped' ? 'متوقف' : 'منتهي')}
                  <span className="rounded-full bg-[var(--surface)] px-1.5 font-mono tabular-nums text-[var(--text-2)]">{counts[value]}</span>
                </button>
              ))}
            </div>
            <div className="relative min-w-0">
              <Search size={18} className="pointer-events-none absolute inset-y-0 start-3 my-auto text-[var(--text-muted)]" aria-hidden="true" />
              <input
                type="search"
                value={searchTerm}
                onChange={(event) => setSearchTerm(event.target.value)}
                placeholder={translate("دوّر في عنوان أو نص الإعلان...")}
                aria-label={translate("البحث في الإعلانات")}
                className="min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] pe-12 ps-10 text-base placeholder:text-[var(--text-muted)] focus:border-[var(--primary)] focus:outline-none focus:ring-4 focus:ring-[var(--primary-soft)] [&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none sm:text-sm"
              />
              {searchTerm && (
                <button type="button" onClick={() => setSearchTerm('')} className="absolute inset-y-0 end-1.5 my-auto grid size-11 place-items-center rounded-lg text-[var(--text-muted)] hover:bg-[var(--surface-2)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]" aria-label={translate("مسح البحث")}><X size={16} aria-hidden="true" /></button>
              )}
            </div>
          </div>
        )}

        {announcements.length === 0 ? (
          <EmptyState title={translate("مفيش إعلانات لسه")} description={translate("ابدأ واعمل أول إعلان للأعضاء.")} action={<Button onClick={() => setShowCreateModal(true)} icon={<Plus size={17} />}>{translate("اعمل أول إعلان")}</Button>} />
        ) : visibleAnnouncements.length === 0 ? (
          <EmptyState
            title={translate("مفيش إعلانات مطابقة")}
            description={translate("جرّب كلمة بحث تانية أو غيّر الفلتر.")}
            action={<Button variant="secondary" onClick={() => { setSearchTerm(''); setStatusFilter('all'); }}>{translate("اعرض الكل")}</Button>}
          />
        ) : (
          <ul className="grid grid-cols-1 gap-4">
            {visibleAnnouncements.map((announcement) => {
              const status = getStatus(announcement);
              const toggling = togglingId === announcement.id;
              return (
                <li
                  key={announcement.id}
                  className={`card-glow lift grid grid-cols-1 gap-4 rounded-2xl border bg-[var(--surface)] p-4 shadow-[var(--shadow-sm)] sm:p-5 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-start lg:gap-6 ${announcement.is_active ? 'border-[var(--border)]' : 'border-dashed border-[var(--border)] opacity-80'}`}
                >
                  <div className="grid min-w-0 gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h3 className="min-w-0 break-words text-base font-bold text-[var(--text)] [overflow-wrap:anywhere]">{announcement.title}</h3>
                      <Badge variant={getPriorityVariant(announcement.priority)}>{AnnouncementsAPI.getPriorityLabel(announcement.priority)}</Badge>
                      <StatusChip tone={status.tone}>{translate(status.label)}</StatusChip>
                    </div>
                    <p id={`announcement-content-${announcement.id}`} className={`whitespace-pre-wrap break-words text-sm leading-7 text-[var(--text-2)] [overflow-wrap:anywhere] ${expandedContent.has(announcement.id) ? '' : 'line-clamp-2'}`}>{announcement.content}</p>
                    <button
                      type="button"
                      className="min-h-11 w-fit rounded-lg px-2 text-start text-sm font-semibold text-primary dark:text-link hover:bg-[var(--primary-soft)]"
                      aria-expanded={expandedContent.has(announcement.id)}
                      aria-controls={`announcement-content-${announcement.id}`}
                      aria-label={expandedContent.has(announcement.id) ? translate("اختصر النص") : translate("اقرأ النص كاملًا")}
                      onClick={() => setExpandedContent((current) => {
                        const next = new Set(current);
                        if (next.has(announcement.id)) next.delete(announcement.id);
                        else next.add(announcement.id);
                        return next;
                      })}
                    >
                      {expandedContent.has(announcement.id) ? translate("اختصر النص") : translate("اقرأ النص كاملًا")}
                    </button>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-xs font-semibold text-[var(--text-2)]">
                      <span className="inline-flex items-center gap-1 font-mono"><Clock size={13} aria-hidden="true" />{formatDate(announcement.created_at)}</span>
                      <span className="inline-flex min-w-0 items-center gap-1" title={translate("الجمهور المستهدف")}><Users size={13} aria-hidden="true" /><span className="truncate">{AnnouncementsAPI.getAudienceLabel(announcement.target_audience, teamNameById)}</span></span>
                      {announcement.send_whatsapp && <span className="rounded-full border border-[var(--border)] bg-[var(--surface-2)] px-2.5 py-1 text-[var(--text-2)]">{translate("واتساب")}</span>}
                      {announcement.send_push && <span className="rounded-full bg-[var(--primary-soft)] px-2.5 py-1 text-[var(--primary-ink)]">{translate("إشعار فوري")}</span>}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 border-t border-[var(--border)] pt-3 sm:flex sm:flex-row sm:flex-wrap lg:shrink-0 lg:border-t-0 lg:pt-0">
                    <Button
                      variant="secondary"
                      onClick={() => handleViewStats(announcement.id)}
                      icon={<Eye size={16} aria-hidden="true" />}
                      className="flex-1 sm:flex-none"
                      aria-label={`${translate("مين قراه؟")}: ${announcement.title}`}
                    >{translate("مين قراه؟")}</Button>
                    <Button
                      variant="secondary"
                      onClick={() => { if (announcement.is_active) setPendingDeactivate(announcement); else void handleToggleActive(announcement); }}
                      className="flex-1 sm:flex-none"
                      isLoading={toggling}
                      loadingText={translate("بنحدّث...")}
                      aria-label={`${announcement.is_active ? translate("وقّف") : translate("فعّل تاني")}: ${announcement.title}`}
                    >
                      {announcement.is_active ? translate("وقّف") : translate("فعّل تاني")}
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => setEditTarget(announcement)}
                      icon={<Pencil size={15} aria-hidden="true" />}
                      className="flex-1 sm:flex-none"
                      aria-label={translate("تعديل الإعلان: {p0}", { p0: announcement.title })}
                    >{translate("تعديل")}</Button>
                    <button
                      type="button"
                      onClick={() => setPendingDelete(announcement)}
                      className="grid size-11 min-h-[44px] min-w-[44px] shrink-0 place-items-center justify-self-end rounded-xl border border-transparent text-[var(--text-muted)] transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-700 sm:self-auto dark:hover:border-red-900 dark:hover:bg-red-950/30"
                      aria-label={translate("امسح إعلان {p0}", {p0: (announcement.title)})}
                      title={translate("حذف الإعلان")}
                    >
                      <Trash2 size={17} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {showCreateModal && (
        <CreateAnnouncementModal
          onClose={() => setShowCreateModal(false)}
          onSuccess={handleCreateSuccess}
        />
      )}

      {editTarget && (
        <CreateAnnouncementModal
          announcement={editTarget}
          onClose={() => setEditTarget(null)}
          onSuccess={handleCreateSuccess}
        />
      )}

      {showStatsModal && selectedAnnouncementId && (
        <AnnouncementStatsModal
          announcementId={selectedAnnouncementId}
          onClose={() => {
            setShowStatsModal(false);
            setSelectedAnnouncementId(null);
          }}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(pendingDeactivate)}
        onClose={() => setPendingDeactivate(null)}
        onConfirm={() => { if (pendingDeactivate) void handleToggleActive(pendingDeactivate); }}
        title={translate("إيقاف الإعلان")}
        itemName={pendingDeactivate?.title}
        description={translate("الإعلان هيختفي فوراً من بوابة الأعضاء، وتقدر تفعّله تاني في أي وقت.")}
        confirmLabel={translate("وقّف الإعلان")}
        isPending={togglingId !== null}
        pendingLabel={translate("بنحدّث...")}
      />

      <Modal
        isOpen={pendingDelete != null}
        onClose={() => setPendingDelete(null)}
        title={translate("حذف الإعلان")}
        subtitle={pendingDelete ? translate("الإعلان هيتحذف نهائيًا من عند كل الأعضاء: \"{p0}\".", { p0: pendingDelete.title }) : undefined}
        maxWidth="sm"
        footer={<div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button variant="secondary" onClick={() => setPendingDelete(null)} fullOnMobile>{translate("إلغاء")}</Button>
          <Button variant="danger" onClick={() => void confirmDelete()} isLoading={isDeleting} loadingText={translate("بنمسح...")} fullOnMobile>{translate("امسح نهائي")}</Button>
        </div>}
      >
        <p className="text-sm leading-7 text-muted-foreground">{translate("راجع الإعلان قبل الحذف؛ الإجراء نهائي.")}</p>
      </Modal>
    </div>
  );
}
