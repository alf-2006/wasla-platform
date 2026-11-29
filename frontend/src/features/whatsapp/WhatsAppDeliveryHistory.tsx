import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ChevronDown, ChevronUp, Clock, History, Paperclip, RefreshCw, RotateCcw, Users } from 'lucide-react';
import { translate, localeDirection, useLocale } from '../../i18n';
import { Card } from '../../components/ui/Card';
import { Button } from '../../components/ui/Button';
import { toast } from '../../store/toast';
import { formatDateTime } from '../../lib/dateUtils';
import {
  fetchWhatsAppCampaignItems,
  fetchWhatsAppCampaigns,
  retryWhatsAppCampaign,
  type WhatsAppCampaign,
} from './api';

const STATUS_BADGE: Record<WhatsAppCampaign['status'], { label: string; cls: string }> = {
  queued: { label: 'في الطابور', cls: 'border-[var(--border)] bg-[var(--surface-2)] text-[var(--text-muted)]' },
  running: { label: 'جاري الإرسال', cls: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200' },
  completed: { label: 'مكتمل', cls: 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200' },
  partial: { label: 'مكتمل جزئياً', cls: 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200' },
  failed: { label: 'فشل', cls: 'border-red-300 bg-red-50 text-red-900 dark:border-red-800 dark:bg-red-950/40 dark:text-red-200' },
};

const KIND_LABELS: Record<WhatsAppCampaign['kind'], string> = {
  task: 'مهمة',
  announcement: 'إعلان',
  reminder: 'تذكير تلقائي',
  group: 'مجموعة',
  certificate: 'شهادة',
};
const STATUS_OPTIONS = Object.keys(STATUS_BADGE) as Array<WhatsAppCampaign['status']>;
const KIND_OPTIONS = Object.keys(KIND_LABELS) as Array<WhatsAppCampaign['kind']>;

function CampaignItemsPanel({ campaignId }: { campaignId: number }) {
  useLocale();
  const itemsQuery = useQuery({
    queryKey: ['whatsapp-campaign-items', campaignId],
    queryFn: () => fetchWhatsAppCampaignItems(campaignId),
    staleTime: 10_000,
  });

  if (itemsQuery.isLoading) {
    return <p className="py-2 text-xs text-[var(--text-muted)]">{translate("بنحمّل تفاصيل المستلمين...")}</p>;
  }
  if (itemsQuery.isError) {
    return <p className="py-2 text-xs text-[var(--danger)]">{translate("تعذر تحميل تفاصيل الحملة.")}</p>;
  }
  const items = itemsQuery.data ?? [];
  if (items.length === 0) {
    return <p className="py-2 text-xs text-[var(--text-muted)]">{translate("لا توجد تفاصيل مسجّلة لهذه الحملة.")}</p>;
  }

  return (
    <div className="mt-3 grid gap-1.5 border-t border-[var(--border)] pt-3">
      {items.map((item) => (
        <div
          key={item.id}
          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs"
        >
          <div className="min-w-0 flex-1">
            <span className="font-bold text-[var(--text)]">{item.recipient_name}</span>
            {item.recipient_phone_masked && (
              <span className="ms-2 font-mono text-[11px] text-[var(--text-muted)]" dir="ltr">
                {item.recipient_phone_masked}
              </span>
            )}
            {item.error_message && (
              <p className="mt-0.5 break-words text-[11px] text-[var(--danger)]">{item.error_message}</p>
            )}
          </div>
          <span className="inline-flex items-center gap-1 font-bold">
            {item.status === 'sent' ? (
              <><CheckCircle2 size={14} className="text-emerald-600" aria-hidden="true" />{translate("تم")}</>
            ) : item.status === 'failed' ? (
              <><AlertCircle size={14} className="text-[var(--danger)]" aria-hidden="true" />{translate("فشل")}</>
            ) : (
              <><Clock size={14} className="text-amber-600" aria-hidden="true" />{translate("في الطابور")}</>
            )}
          </span>
        </div>
      ))}
    </div>
  );
}

export function WhatsAppDeliveryHistory({ isConnected }: { isConnected: boolean }) {
  useLocale();
  const queryClient = useQueryClient();
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [statusFilter, setStatusFilter] = useState<'all' | WhatsAppCampaign['status']>('all');
  const [kindFilter, setKindFilter] = useState<'all' | WhatsAppCampaign['kind']>('all');

  const campaignsQuery = useQuery({
    queryKey: ['whatsapp-campaigns'],
    queryFn: () => fetchWhatsAppCampaigns(30, 0),
    refetchInterval: (q) =>
      (q.state.data ?? []).some((c) => c.status === 'running' || c.status === 'queued') ? 3000 : false,
    retry: false,
  });

  const retryMutation = useMutation({
    mutationFn: (campaignId: number) => retryWhatsAppCampaign(campaignId, true),
    onSuccess: (res, campaignId) => {
      toast.success(
        res.queued
          ? translate("تم وضع الرسائل الفاشلة في الطابور لإعادة الإرسال.")
          : translate("تمت إعادة الإرسال: نجح {p0}، فشل {p1}.", { p0: res.sent, p1: res.failed }),
      );
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-campaigns'] });
      void queryClient.invalidateQueries({ queryKey: ['whatsapp-campaign-items', campaignId] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : translate("تعذر إعادة إرسال الرسائل الفاشلة."));
    },
  });

  const campaigns = campaignsQuery.data ?? [];
  const filteredCampaigns = campaigns.filter((campaign) => (
    (statusFilter === 'all' || campaign.status === statusFilter) &&
    (kindFilter === 'all' || campaign.kind === kindFilter)
  ));

  return (
    <Card className="grid min-w-0 gap-4" dir={localeDirection()}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <History size={18} className="text-primary dark:text-link" aria-hidden="true" />
          <h3 className="text-base font-bold text-[var(--text)]">{translate("سجل حملات الإرسال")}</h3>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          icon={<RefreshCw size={14} className={campaignsQuery.isFetching ? 'animate-spin' : ''} aria-hidden="true" />}
          onClick={() => void campaignsQuery.refetch()}
          disabled={campaignsQuery.isFetching}
        >
          {translate("تحديث السجل")}
        </Button>
      </div>

      <div className="grid min-w-0 gap-2 sm:grid-cols-2">
        <label className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-muted)]">
          <span>{translate("فلترة حسب الحالة")}</span>
          <select
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)}
            className="min-h-11 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
          >
            <option value="all">{translate("كل الحالات")}</option>
            {STATUS_OPTIONS.map((status) => <option key={status} value={status}>{translate(STATUS_BADGE[status].label)}</option>)}
          </select>
        </label>
        <label className="grid min-w-0 gap-1 text-xs font-bold text-[var(--text-muted)]">
          <span>{translate("فلترة حسب نوع الرسالة")}</span>
          <select
            value={kindFilter}
            onChange={(event) => setKindFilter(event.target.value as typeof kindFilter)}
            className="min-h-11 min-w-0 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-sm text-[var(--text)]"
          >
            <option value="all">{translate("كل الأنواع")}</option>
            {KIND_OPTIONS.map((kind) => <option key={kind} value={kind}>{translate(KIND_LABELS[kind])}</option>)}
          </select>
        </label>
      </div>

      {campaignsQuery.isLoading && (
        <p className="text-sm text-[var(--text-muted)]">{translate("بنحمّل سجل الإرسال...")}</p>
      )}

      {campaignsQuery.isError && (
        <p role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs leading-6 text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
          {(() => {
            const err = campaignsQuery.error as { code?: string; message?: string } | null;
            const msg = String(err?.message ?? '');
            const missingRpc = err?.code === 'PGRST202' || err?.code === '42883' || msg.includes('get_whatsapp_campaigns');
            return missingRpc
              ? translate("سجل الإرسال يحتاج تطبيق هجرة قاعدة البيانات 0029 على Supabase أولاً.")
              : (msg || translate("تعذر تحميل سجل الإرسال."));
          })()}
        </p>
      )}

      {!campaignsQuery.isLoading && !campaignsQuery.isError && campaigns.length === 0 && (
        <p className="text-sm text-[var(--text-muted)]">{translate("مفيش حملات إرسال مسجّلة لسه.")}</p>
      )}
      {!campaignsQuery.isLoading && !campaignsQuery.isError && campaigns.length > 0 && filteredCampaigns.length === 0 && (
        <p className="rounded-xl border border-dashed border-[var(--border)] p-4 text-sm leading-6 text-[var(--text-muted)]">{translate("مفيش حملات مطابقة للفلاتر الحالية.")}</p>
      )}

      <div className="grid gap-3">
        {filteredCampaigns.map((c) => {
          const badge = STATUS_BADGE[c.status] ?? STATUS_BADGE.completed;
          const pct = c.total_count > 0 ? Math.min(100, Math.round(((c.sent_count + c.failed_count) / c.total_count) * 100)) : 100;
          const isOpen = expandedId === c.id;
          return (
            <div key={c.id} className="rounded-xl border border-[var(--border)] bg-[var(--surface-2)] p-3.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-[var(--primary-soft)] px-2 py-0.5 text-[11px] font-bold text-primary dark:text-link">
                      {translate(KIND_LABELS[c.kind] ?? c.kind)}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${badge.cls}`}>
                      {translate(badge.label)}
                    </span>
                    {c.target_type !== 'members' && (
                      <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[var(--text-muted)]">
                        <Users size={12} aria-hidden="true" />{translate("مجموعات")}
                      </span>
                    )}
                    {c.media_filename && (
                      <span className="inline-flex items-center gap-1 text-[11px] text-[var(--text-muted)]">
                        <Paperclip size={12} aria-hidden="true" />{c.media_filename}
                      </span>
                    )}
                  </div>
                  <p className="mt-1.5 break-words text-sm font-bold text-[var(--text)]">{c.title || `#${c.id}`}</p>
                  <p className="mt-0.5 text-xs text-[var(--text-muted)]">
                    {formatDateTime(c.created_at)}
                    {c.created_by_email ? ` · ${c.created_by_email}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {c.failed_count > 0 && c.status !== 'running' && (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={!isConnected || retryMutation.isPending}
                      isLoading={retryMutation.isPending && retryMutation.variables === c.id}
                      loadingText={translate("بنعيد الإرسال...")}
                      icon={<RotateCcw size={14} aria-hidden="true" />}
                      onClick={() => retryMutation.mutate(c.id)}
                    >
                      {translate("إعادة إرسال للفاشلين")} ({c.failed_count})
                    </Button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExpandedId(isOpen ? null : c.id)}
                    className="inline-flex min-h-11 items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-xs font-bold text-[var(--text-2)] hover:text-[var(--text)]"
                  >
                    {translate("التفاصيل")}
                    {isOpen ? <ChevronUp size={15} aria-hidden="true" /> : <ChevronDown size={15} aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs font-bold">
                <span className="text-emerald-700 dark:text-emerald-300">{translate("نجح:")} {c.sent_count}</span>
                <span className="text-[var(--danger)]">{translate("فشل:")} {c.failed_count}</span>
                <span className="text-[var(--text-muted)]">{translate("الإجمالي:")} {c.total_count}</span>
              </div>

              {(c.status === 'running' || c.status === 'queued') && (
                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[var(--border)]">
                  <div className="h-full bg-[var(--primary)] transition-all" style={{ width: `${pct}%` }} />
                </div>
              )}

              {isOpen && <CampaignItemsPanel campaignId={c.id} />}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
