import type { SupabaseClient } from '@supabase/supabase-js';
import type { LoadedMedia } from './mediaLoader.js';
import type { OutboundPayload } from './connection.js';

export type QueueRecipient = {
  dbItemId?: number | null;
  memberId?: number | null;
  recipientType: 'member' | 'group';
  recipientName: string;
  jid: string;
  phoneMasked?: string | null;
  text: string;
  preError?: string | null;
};

export type CampaignProgress = {
  campaignId: number | null;
  title: string;
  status: 'queued' | 'running' | 'completed' | 'partial' | 'failed';
  total: number;
  sent: number;
  failed: number;
  errors: string[];
  simulated: boolean;
  templateSource: 'custom' | 'saved' | 'default';
  startedAt: string;
  completedAt: string | null;
};

export type PacingConfig = {
  minDelayMs: number;
  maxDelayMs: number;
  cooldownEvery: number;
  cooldownMs: number;
  dryRun: boolean;
  sleep?: (ms: number) => Promise<void>;
  random?: () => number;
};

export type CampaignRecordMeta = {
  kind: 'task' | 'announcement' | 'reminder' | 'group' | 'certificate';
  sourceTaskId?: number | null;
  sourceAnnouncementId?: number | null;
  title: string;
  templateSource: 'custom' | 'saved' | 'default';
  templateBody?: string;
  targetType: 'members' | 'group' | 'mixed';
  createdByEmail?: string | null;
  media?: LoadedMedia | null;
  existingCampaignId?: number | null;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export function computeAntiBanDelayMs(sentIndex: number, pacing: PacingConfig): number {
  if (pacing.dryRun || sentIndex <= 0) return 0;
  const min = Math.max(0, Math.min(pacing.minDelayMs, pacing.maxDelayMs));
  const max = Math.max(min, pacing.maxDelayMs);
  const rand = (pacing.random ?? Math.random)();
  const jitter = min + Math.floor(rand * (max - min + 1));
  const cooldown = pacing.cooldownEvery > 0 && sentIndex % pacing.cooldownEvery === 0 ? Math.max(0, pacing.cooldownMs) : 0;
  return jitter + cooldown;
}

export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.length < 4) return '••••';
  return `••••${digits.slice(-4)}`;
}

/**
 * Singleton FIFO queue that serializes all outbound WhatsApp sends across campaigns
 * with anti-ban pacing and Postgres delivery-item persistence.
 */
export class WhatsAppSendQueue {
  private chain: Promise<void> = Promise.resolve();
  private readonly campaigns = new Map<string, CampaignProgress>();
  private ephemeralSeq = 0;

  getCampaign(id: string | number): CampaignProgress | null {
    return this.campaigns.get(String(id)) ?? null;
  }

  private remember(key: string, progress: CampaignProgress) {
    this.campaigns.set(key, progress);
    if (this.campaigns.size > 100) {
      const oldest = this.campaigns.keys().next().value;
      if (oldest) this.campaigns.delete(oldest);
    }
  }

  /**
   * Creates a campaign record in Postgres (best-effort if migration 0029 not applied yet)
   * and enqueues all recipients onto the serialized FIFO queue.
   */
  async enqueueCampaign(
    client: SupabaseClient | null,
    meta: CampaignRecordMeta,
    recipients: QueueRecipient[],
    sender: (jid: string, payload: OutboundPayload) => Promise<{ accepted: boolean; simulated: boolean }>,
    pacing: PacingConfig,
  ): Promise<{ key: string; progress: CampaignProgress; done: Promise<CampaignProgress> }> {
    let dbCampaignId: number | null = meta.existingCampaignId ?? null;
    const itemIdByIndex = new Map<number, number>();

    if (client && !dbCampaignId) {
      try {
        const { data, error } = await client.rpc('create_whatsapp_campaign', {
          p_payload: {
            kind: meta.kind,
            source_task_id: meta.sourceTaskId ?? null,
            source_announcement_id: meta.sourceAnnouncementId ?? null,
            title: meta.title,
            template_source: meta.templateSource,
            template_body: meta.templateBody ?? '',
            media_path: meta.media?.path ?? null,
            media_mime: meta.media?.mimeType ?? null,
            media_filename: meta.media?.fileName ?? null,
            target_type: meta.targetType,
            simulated: pacing.dryRun,
            created_by_email: meta.createdByEmail ?? null,
            items: recipients.map((r) => ({
              member_id: r.memberId ?? null,
              recipient_type: r.recipientType,
              recipient_name: r.recipientName,
              recipient_jid: r.jid,
              recipient_phone_masked: r.phoneMasked ?? null,
              rendered_message: r.text,
              status: r.preError ? 'failed' : 'queued',
              error_message: r.preError ?? null,
            })),
          },
        });
        if (!error && data && typeof data === 'object') {
          const payload = data as { campaign_id?: number; items?: Array<{ id?: number }> };
          if (typeof payload.campaign_id === 'number') {
            dbCampaignId = payload.campaign_id;
            (payload.items ?? []).forEach((item, idx) => {
              if (typeof item.id === 'number') itemIdByIndex.set(idx, item.id);
            });
          }
        }
      } catch (err) {
        console.warn('WhatsApp campaign logging skipped (migration 0029 may not be applied yet):', err instanceof Error ? err.message : err);
      }
    } else if (dbCampaignId) {
      recipients.forEach((r, idx) => {
        if (typeof r.dbItemId === 'number') itemIdByIndex.set(idx, r.dbItemId);
      });
    }

    const key = dbCampaignId ? String(dbCampaignId) : `mem-${++this.ephemeralSeq}`;
    const preFailedErrors: string[] = [];
    let preFailed = 0;
    for (const r of recipients) {
      if (r.preError) {
        preFailed++;
        preFailedErrors.push(r.memberId ? `عضو #${r.memberId}: ${r.preError}` : `${r.recipientName}: ${r.preError}`);
      }
    }

    const progress: CampaignProgress = {
      campaignId: dbCampaignId,
      title: meta.title,
      status: recipients.length === preFailed ? (preFailed > 0 ? 'failed' : 'completed') : 'queued',
      total: recipients.length,
      sent: 0,
      failed: preFailed,
      errors: [...preFailedErrors],
      simulated: pacing.dryRun,
      templateSource: meta.templateSource,
      startedAt: new Date().toISOString(),
      completedAt: null,
    };
    this.remember(key, progress);

    const sleep = pacing.sleep ?? defaultSleep;

    const run = async (): Promise<CampaignProgress> => {
      if (progress.status !== 'completed' && progress.status !== 'failed') {
        progress.status = 'running';
      }
      let sendCounter = 0;

      for (let i = 0; i < recipients.length; i++) {
        const item = recipients[i];
        if (item.preError) continue;

        const delayMs = computeAntiBanDelayMs(sendCounter, pacing);
        if (delayMs > 0) await sleep(delayMs);
        sendCounter++;

        const dbItemId = itemIdByIndex.get(i) ?? item.dbItemId ?? null;
        try {
          const result = await sender(item.jid, { text: item.text, media: meta.media ?? null });
          progress.sent++;
          if (result.simulated) progress.simulated = true;
          if (client && dbItemId) {
            await client.rpc('update_whatsapp_delivery_item', {
              p_item_id: dbItemId,
              p_status: 'sent',
              p_error: null,
            });
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'تعذر إرسال الرسالة.';
          progress.failed++;
          progress.errors.push(`${item.recipientName}: ${msg}`);
          if (client && dbItemId) {
            await client.rpc('update_whatsapp_delivery_item', {
              p_item_id: dbItemId,
              p_status: 'failed',
              p_error: msg,
            });
          }
        }
      }

      progress.completedAt = new Date().toISOString();
      if (progress.total === 0) progress.status = 'completed';
      else if (progress.failed === 0) progress.status = 'completed';
      else if (progress.sent === 0) progress.status = 'failed';
      else progress.status = 'partial';

      if (client && dbCampaignId) {
        try {
          await client.rpc('complete_whatsapp_campaign', { p_campaign_id: dbCampaignId });
        } catch {
          // Best effort
        }
      }

      return progress;
    };

    const done = this.chain.then(run, run);
    this.chain = done.then(() => undefined, () => undefined);
    return { key, progress, done };
  }
}

export const sendQueue = new WhatsAppSendQueue();
