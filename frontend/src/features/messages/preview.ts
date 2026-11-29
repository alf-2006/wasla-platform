import { resolvePublicWebOrigin } from '../../lib/capacitor';
import { addDaysISO } from '../../lib/dateUtils';
import type { PlatformSettings } from '../platform/settings';
import { announcementMessageValues, taskMessageValues, type MessageBrandValues } from './messageTemplate';

/** نفس الهوية اللي خدمة واتساب بتستخدمها (fallback: الفريق / الإدارة) */
export function messageBrandOf(settings: Pick<PlatformSettings, 'short_name' | 'admin_signature'>): MessageBrandValues {
  return {
    short_name: settings.short_name?.trim() || 'الفريق',
    admin_signature: settings.admin_signature?.trim() || 'الإدارة',
  };
}

/** الخدمة بتبني الرابط من عنوان لوحة الإدارة — وفي تطبيق الأندرويد تستخدم رابط المنصة العام */
export function portalBaseUrl(): string {
  return resolvePublicWebOrigin();
}

export const SAMPLE_MEMBER_NAME = 'أحمد محمد';

/** بيانات تجريبية لمعاينة القالب في الإعدادات (كل المتغيرات ليها قيمة) */
export function sampleTaskValues(brand: MessageBrandValues): Record<string, string> {
  return taskMessageValues(
    SAMPLE_MEMBER_NAME,
    {
      title: 'تجهيز تصاميم حملة نوفمبر',
      description: 'ثلاث بوستات للسوشيال ميديا بمقاس 1080×1080.\nالملفات المرجعية موجودة في درايف الفريق.',
      has_deadline: true,
      deadline_date: addDaysISO(3),
      bonus_points: 10,
    },
    brand,
    portalBaseUrl(),
    ['تيم الديزاين'],
  );
}

export function sampleAnnouncementValues(brand: MessageBrandValues): Record<string, string> {
  return announcementMessageValues(
    SAMPLE_MEMBER_NAME,
    { title: 'اجتماع الفريق الشهري', content: 'الاجتماع يوم الخميس الساعة 7 مساءً أونلاين.\nالحضور مهم للكل.', priority: 'high' },
    brand,
    portalBaseUrl(),
  );
}
