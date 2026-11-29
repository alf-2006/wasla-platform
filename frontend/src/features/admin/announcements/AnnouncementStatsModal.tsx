import { translate, localeDirection, useLocale } from '../../../i18n';
import { useState, useEffect } from 'react';
import { BarChart3 } from 'lucide-react';
import AnnouncementsAPI from '../../../lib/api/announcements';
import type { Announcement, AnnouncementMemberDetail, AnnouncementStats } from '../../../types/db';
import { Modal } from '../../../components/ui/Modal';
import { ErrorState } from '../../../components/ui/ErrorState';
import { Skeleton } from '../../../components/ui/Skeleton';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { formatDateTime } from '../../../lib/dateUtils';

interface AnnouncementStatsModalProps {
  announcementId: number;
  onClose: () => void;
}

export default function AnnouncementStatsModal({
  announcementId,
  onClose,
}: AnnouncementStatsModalProps) {
  useLocale();
  const [stats, setStats] = useState<AnnouncementStats | null>(null);
  const [details, setDetails] = useState<AnnouncementMemberDetail[]>([]);
  const [announcement, setAnnouncement] = useState<Announcement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStats = async () => {
    try {
      setLoading(true);
      setError(null);
      const [statsData, detailsData, announcementData] = await Promise.all([
        AnnouncementsAPI.getAnnouncementStats(announcementId),
        AnnouncementsAPI.getAnnouncementDetails(announcementId),
        AnnouncementsAPI.getAnnouncementById(announcementId),
      ]);
      setStats(statsData);
      setDetails(detailsData);
      setAnnouncement(announcementData);
    } catch (err) {
      setError(err instanceof Error ? err.message : translate("حصلت مشكلة مش معروفة"));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [announcementId]);

  const getReadPercentage = () => {
    if (!stats || stats.total_recipients === 0) return 0;
    return Math.round((stats.read_count / stats.total_recipients) * 100);
  };

  const getDismissedPercentage = () => {
    if (!stats || stats.total_recipients === 0) return 0;
    return Math.round((stats.dismissed_count / stats.total_recipients) * 100);
  };

  const getViewedPercentage = () => {
    if (!stats || stats.total_recipients === 0) return 0;
    return Math.round((stats.viewed_count / stats.total_recipients) * 100);
  };

  const memberStatus = (row: AnnouncementMemberDetail): { label: string; variant: 'success' | 'info' | 'warning' | 'neutral' } => {
    if (row.dismissed_at) return { label: 'خبّاه', variant: 'neutral' };
    if (row.read_at) return { label: 'قرا الإعلان', variant: 'success' };
    if (row.viewed_at) return { label: 'فتح ومقراش', variant: 'warning' };
    return { label: 'لسه ما فتحش', variant: 'info' };
  };

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={translate("إحصائيات الإعلان")}
      icon={<BarChart3 size={19} />}
      maxWidth="3xl"
      footer={<div className="flex justify-end">
        <Button type="button" variant="secondary" onClick={onClose}>{translate("إغلاق")}</Button>
      </div>}
    >
      <div className="grid gap-6 pb-4" dir={localeDirection()}>
        {loading ? (
          <div className="grid gap-4" role="status" aria-label={translate("بنحمّل الإحصائيات")}>
            <Skeleton className="h-12 w-1/3" />
            <Skeleton className="h-24 w-full" />
            <Skeleton className="h-40 w-full" />
          </div>
        ) : error ? (
          <ErrorState message={error} onRetry={() => { void loadStats(); }} />
        ) : !stats ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] py-12 text-center text-[var(--text-muted)]">{translate("مفيش إحصائيات متاحة للإعلان ده")}</div>
        ) : (
          <div className="grid gap-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label={translate("ملخص إحصائيات الإعلان")}>
              <div className="rounded-2xl border border-[var(--primary)] bg-[var(--primary-soft)] p-4">
                <p className="text-sm font-semibold text-[var(--primary-ink)]">{translate("اللي استلموا")}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-[var(--primary-ink)]">{stats.total_recipients}</p>
                <p className="mt-1 text-xs text-[var(--primary-ink)]/80">{translate("إجمالي الجمهور")}</p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <p className="text-sm font-semibold text-[var(--text-muted)]">{translate("اتفتح")}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-[var(--text)]">{stats.viewed_count}</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">{getViewedPercentage()}{translate("% من الإجمالي")}</p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <p className="text-sm font-semibold text-[var(--text-muted)]">{translate("اتقرا")}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-[var(--text)]">{stats.read_count}</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">{getReadPercentage()}{translate("% من الإجمالي")}</p>
              </div>
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                <p className="text-sm font-semibold text-[var(--text-muted)]">{translate("اتمسح")}</p>
                <p className="mt-2 text-3xl font-bold tabular-nums text-[var(--text)]">{stats.dismissed_count}</p>
                <p className="mt-1 text-xs text-[var(--text-muted)]">{getDismissedPercentage()}{translate("% من الإجمالي")}</p>
              </div>
            </div>

            {announcement?.send_whatsapp ? (
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4 text-sm leading-7 text-[var(--text-2)]" aria-labelledby="whatsapp-stats-title">
                <h3 id="whatsapp-stats-title" className="mb-1 font-bold text-[var(--text)]">{translate("إرسال الواتساب")}</h3>
                {announcement.whatsapp_sent_at ? (
                  <>
                    <p>{translate("وصل لـ ")}<strong>{announcement.whatsapp_sent_count}</strong>{translate(" عضو")}{' — '}{formatDateTime(announcement.whatsapp_sent_at)}
                    </p>
                    {Array.isArray(announcement.whatsapp_errors) && announcement.whatsapp_errors.length > 0 ? (
                      <ul className="mt-2 grid gap-1 text-[var(--danger)]">
                        {announcement.whatsapp_errors.slice(0, 10).map((err, idx) => (
                          <li key={idx}>• {String(err)}</li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-emerald-700 dark:text-emerald-300">{translate("مفيش أخطاء متسجلة.")}</p>
                    )}
                  </>
                ) : (
                  <p>{translate("لسه مفيش إرسال واتساب متسجل للإعلان ده (ممكن الطلب يكون فشل قبل ما يوصل للجسر).")}</p>
                )}
              </section>
            ) : null}

            <section aria-labelledby="recipient-details-title">
              <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2">
                <h3 id="recipient-details-title" className="font-bold text-[var(--text)]">{translate("تفاصيل اللي استلموا ({p0})", { p0: details.length })}</h3>
                <span className="text-xs text-[var(--text-muted)]">{translate("كل الأوقات بتوقيت النظام")}</span>
              </div>
              {details.length === 0 ? (
                <p className="rounded-xl border border-dashed border-[var(--border)] p-5 text-sm text-[var(--text-muted)]">{translate("مفيش حد استلم الإعلان ده.")}</p>
              ) : (
                <>
                  <div className="grid gap-3 md:hidden">
                    {details.map((row) => {
                      const status = memberStatus(row);
                      return (
                        <article key={row.member_id} className="grid gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface-2)] p-4">
                          <div className="flex min-w-0 items-start justify-between gap-3">
                            <div className="min-w-0">
                              <p className="break-words font-bold text-[var(--text)]">{row.full_name}</p>
                              <p className="mt-1 break-all text-xs text-[var(--text-muted)]" dir="ltr">{row.email}</p>
                            </div>
                            <Badge variant={status.variant}>{translate(status.label)}</Badge>
                          </div>
                          <dl className="grid grid-cols-1 gap-2 border-t border-[var(--border)] pt-3 text-sm sm:grid-cols-2">
                            <div className="flex items-start justify-between gap-3"><dt className="text-[var(--text-muted)]">{translate("أول فتح")}</dt><dd className="text-start text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.viewed_at)}</time></dd></div>
                            <div className="flex items-start justify-between gap-3"><dt className="text-[var(--text-muted)]">{translate("آخر فتح (مرات)")}</dt><dd className="flex flex-wrap items-baseline justify-start gap-x-1.5 text-start text-[var(--text-2)]">
                              {row.view_count > 0 ? (
                                <>
                                  <time dir="ltr">{formatDateTime(row.last_viewed_at)}</time>
                                  <span className="text-xs font-semibold text-[var(--text-muted)]">{translate("· {p0} مرات", { p0: row.view_count })}</span>
                                </>
                              ) : '—'}
                            </dd></div>
                            <div className="flex items-start justify-between gap-3"><dt className="text-[var(--text-muted)]">{translate("اتقرا")}</dt><dd className="text-start text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.read_at)}</time></dd></div>
                            <div className="flex items-start justify-between gap-3"><dt className="text-[var(--text-muted)]">{translate("اتمسح")}</dt><dd className="text-start text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.dismissed_at)}</time></dd></div>
                          </dl>
                        </article>
                      );
                    })}
                  </div>

                  <div className="hidden rounded-2xl border border-[var(--border)] md:block">
                    <table className="data-table w-full text-sm text-start">
                      <thead className="bg-[var(--surface-2)]">
                        <tr className="text-xs text-[var(--text-muted)]">
                          <th className="px-3 py-3 text-start font-semibold">{translate("العضو")}</th>
                          <th className="w-[9.5rem] whitespace-nowrap px-3 py-3 text-start font-semibold">{translate("الحالة")}</th>
                          <th className="px-3 py-3 text-start font-semibold">{translate("أول فتح")}</th>
                          <th className="px-3 py-3 text-start font-semibold">{translate("آخر فتح (مرات)")}</th>
                          <th className="px-3 py-3 text-start font-semibold">{translate("اتقرا")}</th>
                          <th className="px-3 py-3 text-start font-semibold">{translate("اتمسح")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border)]">
                        {details.map((row) => {
                          const status = memberStatus(row);
                          return (
                            <tr key={row.member_id} className="transition-colors hover:bg-[var(--surface-2)]">
                              <td data-label={translate("العضو")} className="break-words px-3 py-3">
                                <p className="font-semibold text-[var(--text)]">{row.full_name}</p>
                                <p className="break-all text-start text-xs text-[var(--text-muted)]" dir="ltr">{row.email}</p>
                              </td>
                              <td data-label={translate("الحالة")} className="whitespace-nowrap px-3 py-3"><Badge variant={status.variant}>{translate(status.label)}</Badge></td>
                              <td data-label={translate("أول فتح")} className="break-words px-3 py-3 text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.viewed_at)}</time></td>
                              <td data-label={translate("آخر فتح (مرات)")} className="break-words px-3 py-3 text-[var(--text-2)]">
                                {row.view_count > 0 ? (
                                  <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
                                    <time dir="ltr">{formatDateTime(row.last_viewed_at)}</time>
                                    <span className="text-xs font-semibold text-[var(--text-muted)]">{translate("· {p0} مرات", { p0: row.view_count })}</span>
                                  </span>
                                ) : '—'}
                              </td>
                              <td data-label={translate("اتقرا")} className="break-words px-3 py-3 text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.read_at)}</time></td>
                              <td data-label={translate("اتمسح")} className="break-words px-3 py-3 text-[var(--text-2)]"><time dir="ltr">{formatDateTime(row.dismissed_at)}</time></td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </section>

            {stats.total_recipients > 0 && (
              <div className="border-t border-[var(--border)] pt-5 text-sm leading-7 text-[var(--text-2)]">
                <p>
                  <strong>{translate("ملحوظة:")}</strong>{translate(" لو نسبة القراءة قليلة، جرّب تغيّر وقت الإرسال أو تستخدم عناوين تشد أكتر. ولو نسبة المسح عالية، راجع محتوى الإعلانات وخليه أفيد.")}</p>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}
