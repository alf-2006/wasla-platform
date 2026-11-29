import { translate } from '../../i18n';
import { supabase } from '../supabase/client';
import { AR, arCount } from '../arabic';
import { toAppError } from '../supabase/errors';
import { getDeviceToken, isMemberDeviceSessionError } from '../../store/auth';
import { isPositiveId } from '../validators';
import { TABLES } from '../../types/db';
import { broadcastRealtimeAlert } from './push';
import type {
  Announcement,
  AnnouncementInsert,
  MemberAnnouncement,
  AnnouncementMemberDetail,
  AnnouncementStats,
  AnnouncementTargetAudience,
  Task,
} from '../../types/db';

export const ANN_CARRIER_PREFIX = '[[WASLA_ANN]]';

interface CarrierAnnouncementPayload {
  __wasla_ann: true;
  ann_id: number;
  title: string;
  content: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  expires_at: string | null;
  created_at: string;
}

interface LocalReceiptEntry {
  read_at?: string;
  dismissed_at?: string;
}

function getLocalReceipts(memberId: number): Record<string, LocalReceiptEntry> {
  try {
    const raw = localStorage.getItem(`wasla_ann_receipts_${memberId}`);
    return raw ? (JSON.parse(raw) as Record<string, LocalReceiptEntry>) : {};
  } catch {
    return {};
  }
}

function setLocalReceipt(memberId: number, annId: number, patch: Partial<LocalReceiptEntry>): void {
  try {
    const current = getLocalReceipts(memberId);
    const key = String(annId);
    current[key] = { ...current[key], ...patch };
    localStorage.setItem(`wasla_ann_receipts_${memberId}`, JSON.stringify(current));
  } catch {
    // ignore
  }
}

function parseCarrierTaskToMemberAnnouncement(
  task: Task,
  memberId: number,
  localReceipts: Record<string, LocalReceiptEntry>,
): { announcement: MemberAnnouncement; taskId: number } | null {
  if (!task.title.startsWith(ANN_CARRIER_PREFIX)) return null;

  let parsed: Partial<CarrierAnnouncementPayload> = {};
  try {
    parsed = JSON.parse(task.description ?? '{}') as Partial<CarrierAnnouncementPayload>;
  } catch {
    return null;
  }

  const annId = Number(parsed.ann_id ?? task.id);
  const expiresAt = parsed.expires_at ?? null;
  if (expiresAt && new Date(expiresAt).getTime() <= Date.now()) {
    return null;
  }

  const entry = (task.tracking ?? {})[String(memberId)];
  const local = localReceipts[String(annId)] ?? localReceipts[String(task.id)];

  const isDismissed =
    entry?.status === 'revision_requested' || Boolean(local?.dismissed_at);
  if (isDismissed) return null;

  const isRead =
    entry?.status === 'under_review' ||
    entry?.status === 'approved' ||
    Boolean(local?.read_at);

  const priority =
    parsed.priority === 'urgent' ||
    parsed.priority === 'high' ||
    parsed.priority === 'normal' ||
    parsed.priority === 'low'
      ? parsed.priority
      : 'normal';

  const cleanTitle =
    typeof parsed.title === 'string' && parsed.title.trim()
      ? parsed.title.trim()
      : task.title.replace(/^(\[\[WASLA_ANN\]\](#\d+)?\s*)/, '').trim();

  return {
    taskId: task.id,
    announcement: {
      id: annId,
      created_at: parsed.created_at || task.created_at,
      title: cleanTitle,
      content: typeof parsed.content === 'string' ? parsed.content : '',
      priority,
      is_read: isRead,
      is_dismissed: false,
    },
  };
}

export class AnnouncementsAPI {
  // ===== Admin APIs =====

  private static async upsertCarrierForAnnouncement(ann: Announcement): Promise<void> {
    try {
      const markerPrefix = `${ANN_CARRIER_PREFIX}#${ann.id} `;
      const existing = await supabase
        .from(TABLES.tasks)
        .select('id')
        .like('title', `${markerPrefix}%`)
        .maybeSingle();

      const payload: CarrierAnnouncementPayload = {
        __wasla_ann: true,
        ann_id: ann.id,
        title: ann.title,
        content: ann.content,
        priority: ann.priority,
        expires_at: ann.expires_at,
        created_at: ann.created_at,
      };

      const assignedTo: string | string[] =
        ann.target_audience?.type === 'specific' &&
        Array.isArray(ann.target_audience.member_ids)
          ? ann.target_audience.member_ids.map(String)
          : 'ALL';

      if (existing.data?.id) {
        await supabase
          .from(TABLES.tasks)
          .update({
            title: `${markerPrefix}${ann.title}`,
            description: JSON.stringify(payload),
            assigned_to: assignedTo,
          })
          .eq('id', existing.data.id);
      } else {
        await supabase.from(TABLES.tasks).insert({
          title: `${markerPrefix}${ann.title}`,
          description: JSON.stringify(payload),
          assigned_to: assignedTo,
          tracking: {},
          has_deadline: false,
          deadline_date: null,
        });
      }
    } catch {
      // carrier sync is best-effort
    }
  }

  static async syncAnnouncementCarriers(announcements: Announcement[]): Promise<void> {
    try {
      const active = announcements.filter(
        (a) =>
          a.is_active &&
          !a.title.startsWith('[[WASLA_EVAL]]') &&
          !a.title.startsWith(ANN_CARRIER_PREFIX) &&
          (!a.expires_at || new Date(a.expires_at).getTime() > Date.now()),
      );
      const activeIds = new Set<number>(active.map((a) => a.id));

      const carriersRes = await supabase
        .from(TABLES.tasks)
        .select('id, title')
        .like('title', `${ANN_CARRIER_PREFIX}#%`);

      const existingIds = new Set<number>();
      const staleTaskIds: number[] = [];

      for (const row of carriersRes.data ?? []) {
        const m = String(row.title).match(/^\[\[WASLA_ANN\]\]#(\d+)\s/);
        if (m) {
          const annId = Number(m[1]);
          if (activeIds.has(annId)) {
            existingIds.add(annId);
          } else {
            staleTaskIds.push(row.id);
          }
        }
      }

      if (staleTaskIds.length > 0) {
        await supabase.from(TABLES.tasks).delete().in('id', staleTaskIds);
      }

      for (const ann of active) {
        if (!existingIds.has(ann.id)) {
          await this.upsertCarrierForAnnouncement(ann);
          const ageMs = Date.now() - new Date(ann.created_at).getTime();
          if (ageMs < 600_000) {
            const targetIds =
              ann.target_audience?.type === 'specific' &&
              Array.isArray(ann.target_audience.member_ids)
                ? ann.target_audience.member_ids
                : [];
            void broadcastRealtimeAlert({
              id: `ann_${ann.id}`,
              title: `إعلان جديد: ${ann.title}`,
              body: ann.content,
              memberIds: targetIds,
              url: '/portal',
              category: 'announcement',
              targetTab: 'ANNOUNCEMENTS',
              createdAt: ann.created_at,
            });
          }
        }
      }
    } catch {
      // ignore
    }
  }

  /**
   * إنشاء إعلان جديد (للإدارة فقط)
   */
  static async createAnnouncement(data: AnnouncementInsert): Promise<Announcement> {
    const { data: announcement, error } = await supabase
      .from('announcements')
      .insert(data)
      .select()
      .single();

    if (error) {
      throw toAppError(error, translate("معرفناش نعمل الإعلان."));
    }

    await this.upsertCarrierForAnnouncement(announcement);

    const targetIds =
      announcement.target_audience?.type === 'specific' &&
      Array.isArray(announcement.target_audience.member_ids)
        ? announcement.target_audience.member_ids
        : [];

    await broadcastRealtimeAlert({
      id: `ann_${announcement.id}`,
      title: `إعلان جديد: ${announcement.title}`,
      body: announcement.content,
      memberIds: targetIds,
      url: '/portal',
      category: 'announcement',
      targetTab: 'ANNOUNCEMENTS',
      createdAt: announcement.created_at,
    });

    return announcement;
  }

  /**
   * جلب جميع الإعلامات (للإدارة فقط)
   */
  static async getAnnouncements(): Promise<Announcement[]> {
    const { data: announcements, error } = await supabase
      .from('announcements')
      .select('*')
      .order('created_at', { ascending: false });

    if (error) {
      throw toAppError(error, translate("معرفناش نحمّل الإعلانات."));
    }

    const filtered = (announcements || []).filter((ann) => !ann.title.startsWith('[[WASLA_EVAL]]'));
    void this.syncAnnouncementCarriers(filtered);
    return filtered;
  }

  /**
   * تحديث إعلان موجود (للإدارة فقط)
   */
  static async updateAnnouncement(
    id: number,
    data: Partial<AnnouncementInsert>,
  ): Promise<Announcement> {
    const { data: announcement, error } = await supabase
      .from('announcements')
      .update(data)
      .eq('id', id)
      .select()
      .single();

    if (error) {
      throw toAppError(error, translate("معرفناش نحدّث الإعلان."));
    }

    if (announcement.is_active) {
      await this.upsertCarrierForAnnouncement(announcement);
    } else {
      await supabase
        .from(TABLES.tasks)
        .delete()
        .like('title', `${ANN_CARRIER_PREFIX}#${id} %`);
    }
    return announcement;
  }

  /**
   * حذف إعلان (للإدارة فقط)
   */
  static async deleteAnnouncement(id: number): Promise<void> {
    const { error } = await supabase
      .from('announcements')
      .delete()
      .eq('id', id);

    if (error) {
      throw toAppError(error, translate("معرفناش نمسح الإعلان."));
    }

    await supabase
      .from(TABLES.tasks)
      .delete()
      .like('title', `${ANN_CARRIER_PREFIX}#${id} %`);
  }

  /**
   * جلب إعلان واحد بالمعرف (للإدارة فقط) — يُستخدم لعرض حالة إرسال الواتساب.
   */
  static async getAnnouncementById(id: number): Promise<Announcement | null> {
    if (!isPositiveId(id)) {
      throw toAppError(new Error('INVALID_ID'), translate("رقم الإعلان مش صالح."));
    }
    const { data: announcement, error } = await supabase
      .from('announcements')
      .select('*')
      .eq('id', id)
      .maybeSingle();

    if (error) {
      throw toAppError(error, translate("معرفناش نحمّل الإعلان."));
    }

    return announcement ?? null;
  }

  /**
   * جلب إحصائيات الإعلان (للإدارة فقط)
   */
  static async getAnnouncementStats(announcementId: number): Promise<AnnouncementStats | null> {
    const { data: stats, error } = await supabase
      .rpc('get_announcement_stats', { p_announcement_id: announcementId });

    if (error) {
      throw toAppError(error, translate("معرفناش نحمّل إحصائيات الإعلان."));
    }

    return stats && stats.length > 0 ? stats[0] : null;
  }

  /**
   * جلب تفاصيل كل مستلم (للإدارة فقط): المشاهدة والقراءة والمسح لكل عضو.
   */
  static async getAnnouncementDetails(announcementId: number): Promise<AnnouncementMemberDetail[]> {
    if (!isPositiveId(announcementId)) {
      throw toAppError(new Error('INVALID_ID'), translate("رقم الإعلان مش صالح."));
    }
    const { data: details, error } = await supabase
      .rpc('get_announcement_details', { p_announcement_id: announcementId });

    if (error) {
      throw toAppError(error, translate("معرفناش نحمّل تفاصيل الإعلان."));
    }

    return details || [];
  }

  // ===== Member APIs =====

  /**
   * جلب إعلانات العضو المخصصة له فقط — برمز جهازه (منع BOLA).
   * يدعم القراءة المباشرة عبر get_member_announcements أو عبر قناة التوافق الفورية get_member_tasks.
   */
  static async getMemberAnnouncements(memberId: number): Promise<MemberAnnouncement[]> {
    if (!isPositiveId(memberId)) throw toAppError(new Error('INVALID_ID'), translate("رقم العضو مش صالح."));
    const deviceToken = getDeviceToken();
    if (!deviceToken) {
      throw new Error(translate("DEVICE_REQUIRED: سجّل دخولك من جديد للتحقق من جلسة الجهاز."));
    }
    const localReceipts = getLocalReceipts(memberId);
    const mergedMap = new Map<number, MemberAnnouncement>();

    const { data: announcements, error } = await supabase
      .rpc('get_member_announcements', { p_member_id: memberId, p_device_token: deviceToken });

    if (error && isMemberDeviceSessionError(error)) {
      throw toAppError(error, translate("انتهت صلاحية جلسة هذا الجهاز."));
    }

    if (!error && Array.isArray(announcements)) {
      for (const ann of announcements) {
        if (ann.title.startsWith('[[WASLA_EVAL]]') || ann.title.startsWith(ANN_CARRIER_PREFIX)) continue;
        const local = localReceipts[String(ann.id)];
        if (ann.is_dismissed || local?.dismissed_at) continue;
        mergedMap.set(ann.id, {
          ...ann,
          is_read: ann.is_read || Boolean(local?.read_at),
        });
      }
    }

    // قراءة الإعلانات من قناة المهام الفورية (تعمل حتى لو كانت get_member_announcements STABLE في القاعدة)
    if (deviceToken) {
      const tasksRes = await supabase.rpc('get_member_tasks', {
        p_member_id: memberId,
        p_device_token: deviceToken,
      });

      if (tasksRes.error && isMemberDeviceSessionError(tasksRes.error)) {
        throw toAppError(tasksRes.error, translate("انتهت صلاحية جلسة هذا الجهاز."));
      }

      if (!tasksRes.error && Array.isArray(tasksRes.data)) {
        for (const task of tasksRes.data as Task[]) {
          const parsed = parseCarrierTaskToMemberAnnouncement(task, memberId, localReceipts);
          if (parsed && !mergedMap.has(parsed.announcement.id)) {
            mergedMap.set(parsed.announcement.id, parsed.announcement);
          }
        }
      }
    }

    // في حال كان الأدمن يتصفح بوابة العضو في نفس المتصفح
    if (mergedMap.size === 0 && error) {
      const { data: sessionData } = await supabase.auth.getSession();
      if (sessionData.session) {
        const directRes = await supabase
          .from('announcements')
          .select('*')
          .eq('is_active', true)
          .order('created_at', { ascending: false });

        if (!directRes.error && Array.isArray(directRes.data)) {
          void this.syncAnnouncementCarriers(directRes.data as Announcement[]);
          const nowMs = Date.now();
          for (const a of directRes.data as Announcement[]) {
            if (a.title.startsWith('[[WASLA_EVAL]]')) continue;
            if (a.expires_at && new Date(a.expires_at).getTime() <= nowMs) continue;
            const receipt = (a.read_receipts ?? {})[String(memberId)];
            const local = localReceipts[String(a.id)];
            if (receipt?.dismissed_at || local?.dismissed_at) continue;
            const isTargeted =
              a.target_audience?.type === 'all' ||
              (a.target_audience?.type === 'specific' &&
                (a.target_audience.member_ids ?? []).map(Number).includes(memberId));
            if (!isTargeted) continue;

            mergedMap.set(a.id, {
              id: a.id,
              created_at: a.created_at,
              title: a.title,
              content: a.content,
              priority: a.priority,
              is_read: Boolean(receipt?.read_at) || Boolean(local?.read_at),
              is_dismissed: false,
            });
          }
        }
      }
    }

    const priorityRank: Record<string, number> = {
      urgent: 4,
      high: 3,
      normal: 2,
      low: 1,
    };

    return Array.from(mergedMap.values()).sort((a, b) => {
      const pDiff = (priorityRank[b.priority] ?? 1) - (priorityRank[a.priority] ?? 1);
      if (pDiff !== 0) return pDiff;
      return new Date(b.created_at).getTime() - new Date(a.created_at).getTime();
    });
  }

  private static async findCarrierTaskId(announcementId: number, memberId: number): Promise<number | null> {
    const deviceToken = getDeviceToken();
    if (!deviceToken) return null;
    const tasksRes = await supabase.rpc('get_member_tasks', {
      p_member_id: memberId,
      p_device_token: deviceToken,
    });
    if (tasksRes.error || !Array.isArray(tasksRes.data)) return null;
    for (const task of tasksRes.data as Task[]) {
      if (task.title.startsWith(`${ANN_CARRIER_PREFIX}#${announcementId} `)) {
        return task.id;
      }
    }
    return null;
  }

  /**
   * تسجيل مشاهدة العضو للإعلان
   */
  static async markAnnouncementViewed(
    announcementId: number,
    memberId: number,
  ): Promise<boolean> {
    if (!isPositiveId(announcementId) || !isPositiveId(memberId)) {
      throw toAppError(new Error('INVALID_ID'), translate("أرقام الإعلان والعضو مش صالحة."));
    }
    const { data: result, error } = await supabase
      .rpc('mark_announcement_viewed', {
        p_announcement_id: announcementId,
        p_member_id: memberId,
        p_device_token: getDeviceToken(),
      });

    if (error && isMemberDeviceSessionError(error)) {
      throw toAppError(error, translate("انتهت صلاحية جلسة هذا الجهاز."));
    }

    if (!error) return result === true;
    return true;
  }

  /**
   * تعليم الإعلان كمقروء (يبقى ظاهراً) — برمز الجهاز.
   */
  static async markAnnouncementRead(
    announcementId: number,
    memberId: number,
  ): Promise<boolean> {
    if (!isPositiveId(announcementId) || !isPositiveId(memberId)) {
      throw toAppError(new Error('INVALID_ID'), translate("أرقام الإعلان والعضو مش صالحة."));
    }
    setLocalReceipt(memberId, announcementId, { read_at: new Date().toISOString() });

    const { data: result, error } = await supabase
      .rpc('mark_announcement_read', {
        p_announcement_id: announcementId,
        p_member_id: memberId,
        p_device_token: getDeviceToken(),
      });

    if (error && isMemberDeviceSessionError(error)) {
      throw toAppError(error, translate("انتهت صلاحية جلسة هذا الجهاز."));
    }

    if (!error) return result === true;

    const carrierTaskId = await this.findCarrierTaskId(announcementId, memberId);
    if (carrierTaskId) {
      await supabase.rpc('submit_task_status', {
        p_task_id: carrierTaskId,
        p_member_id: memberId,
        p_device_token: getDeviceToken(),
        p_status: 'under_review',
        p_note: 'READ_ANNOUNCEMENT',
        p_submission_url: '',
      });
    }
    return true;
  }

  /**
   * مسح الإعلان (إخفاؤه نهائياً من بوابة العضو) — برمز الجهاز.
   */
  static async dismissAnnouncement(
    announcementId: number,
    memberId: number,
  ): Promise<boolean> {
    if (!isPositiveId(announcementId) || !isPositiveId(memberId)) {
      throw toAppError(new Error('INVALID_ID'), translate("أرقام الإعلان والعضو مش صالحة."));
    }
    setLocalReceipt(memberId, announcementId, {
      read_at: new Date().toISOString(),
      dismissed_at: new Date().toISOString(),
    });

    const { data: result, error } = await supabase
      .rpc('dismiss_announcement', {
        p_announcement_id: announcementId,
        p_member_id: memberId,
        p_device_token: getDeviceToken(),
      });

    if (error && isMemberDeviceSessionError(error)) {
      throw toAppError(error, translate("انتهت صلاحية جلسة هذا الجهاز."));
    }

    if (!error) return result === true;

    const carrierTaskId = await this.findCarrierTaskId(announcementId, memberId);
    if (carrierTaskId) {
      await supabase.rpc('submit_task_status', {
        p_task_id: carrierTaskId,
        p_member_id: memberId,
        p_device_token: getDeviceToken(),
        p_status: 'revision_requested',
        p_note: 'DISMISSED_ANNOUNCEMENT',
        p_submission_url: '',
      });
    }
    return true;
  }

  // ===== Utility Methods =====

  static async getUnreadCount(memberId: number): Promise<number> {
    const announcements = await this.getMemberAnnouncements(memberId);
    return announcements.filter((ann) => !ann.is_read).length;
  }

  static getPriorityLabel(priority: string): string {
    const labels: Record<string, string> = {
      low: 'منخفضة',
      normal: 'عادية',
      high: 'عالية',
      urgent: 'عاجلة',
    };
    return labels[priority] ? translate(labels[priority]) : priority;
  }

  static getAudienceLabel(
    targetAudience: AnnouncementTargetAudience | null | undefined,
    teamNameById?: ReadonlyMap<number, string>,
  ): string {
    if (targetAudience?.type === 'all') {
      return translate('كل الأعضاء');
    } else if (targetAudience?.type === 'specific') {
      const count = targetAudience.member_ids?.length || 0;
      const teamNames = (targetAudience.team_ids ?? [])
        .map((id) => teamNameById?.get(Number(id)))
        .filter((name): name is string => Boolean(name));
      if (teamNames.length) {
        const teamsText = teamNames.length <= 2
          ? teamNames.join(` ${translate('و')} `)
          : translate('{p0} و{p1} كمان', { p0: teamNames.slice(0, 2).join('، '), p1: teamNames.length - 2 });
        return `${teamsText} (${arCount(count, AR.member)})`;
      }
      if (targetAudience.team_ids?.length) return translate('فرق داخلية ({p0})', { p0: arCount(count, AR.member) });
      return count === 1
        ? translate('عضو واحد معين')
        : count === 2
        ? translate('عضوين معينين')
        : translate('{p0} عضو معين', { p0: count });
    }
    return translate('مش متحدد');
  }
}

export default AnnouncementsAPI;
