import { translate } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { toAppError } from '../../lib/supabase/errors';
import { useAuthStore } from '../../store/auth';
import { useAdminAccess } from '../admin/access/api';
import { hasAdminPermission } from '../admin/access/permissions';
import { cleanMessageText, DEFAULT_TEMPLATES, TEMPLATE_MAX_LENGTH, type MessageKind } from './messageTemplate';

export const messageTemplatesKey = ['message-templates'] as const;

/** مفتاح كل نوع في جدول message_templates (هجرة 0027) */
export const TEMPLATE_DB_KEYS: Readonly<Record<MessageKind, 'whatsapp_task' | 'whatsapp_announcement'>> = {
  task: 'whatsapp_task',
  announcement: 'whatsapp_announcement',
};

export interface MessageTemplates {
  /** القالب المحفوظ ('' = القالب الأساسي المدمج) */
  task: string;
  announcement: string;
  updatedAt: string | null;
  /** false = الهجرة 0027 لسه متطبقتش، فبنشتغل بالقوالب المدمجة ومينفعش نحفظ */
  available: boolean;
}

const UNAVAILABLE: MessageTemplates = Object.freeze({ task: '', announcement: '', updatedAt: null, available: false });

/** هل الخطأ معناه إن هجرة 0027 لسه متطبقتش؟ */
export function isMissingTemplatesMigration(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01'
    || (/message_templates/.test(e.message ?? '') && /not find|does not exist|schema cache/i.test(e.message ?? ''));
}

function sanitize(raw: unknown): MessageTemplates {
  const data = (Array.isArray(raw) ? raw[0] : raw) as Record<string, unknown> | null;
  const text = (value: unknown) => cleanMessageText(value).trim().slice(0, TEMPLATE_MAX_LENGTH);
  return {
    task: text(data?.whatsapp_task),
    announcement: text(data?.whatsapp_announcement),
    updatedAt: typeof data?.updated_at === 'string' ? data.updated_at : null,
    available: true,
  };
}

export async function fetchMessageTemplates(): Promise<MessageTemplates> {
  const { data, error } = await supabase.rpc('get_message_templates');
  if (error) {
    if (isMissingTemplatesMigration(error)) return UNAVAILABLE;
    throw toAppError(error, translate("معرفناش نحمّل قوالب الرسائل."));
  }
  return sanitize(data);
}

/** القوالب المحفوظة. أي فشل = القوالب المدمجة، عشان الإرسال ميقفش أبدًا بسبب القوالب. */
export function useMessageTemplates(enabled = true) {
  return useQuery({
    queryKey: messageTemplatesKey,
    queryFn: fetchMessageTemplates,
    enabled,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    retry: (count, error) => !isMissingTemplatesMigration(error) && count < 1,
  });
}

/** القالب الأساسي الفعلي لنوع معيّن: المحفوظ لو موجود، وإلا المدمج */
export function baseTemplateOf(templates: MessageTemplates | undefined, kind: MessageKind): string {
  return templates?.[kind]?.trim() ? templates[kind] : DEFAULT_TEMPLATES[kind];
}

/** حفظ القالب الأساسي. لو النص هو نفس القالب المدمج بنحفظ '' عشان أي تحسين مستقبلي في المدمج يوصل تلقائيًا. */
export function useUpdateMessageTemplates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: Partial<Record<MessageKind, string>>): Promise<MessageTemplates> => {
      const body: Record<string, string> = {};
      for (const kind of Object.keys(patch) as MessageKind[]) {
        const value = cleanMessageText(patch[kind] ?? '').trim();
        if (Array.from(value).length > TEMPLATE_MAX_LENGTH) throw new Error(translate("القالب لازم ميزيدش عن {p0} حرف.", {p0: (TEMPLATE_MAX_LENGTH)}));
        body[TEMPLATE_DB_KEYS[kind]] = value === DEFAULT_TEMPLATES[kind] ? '' : value;
      }
      const { data, error } = await supabase.rpc('update_message_templates', { p_patch: body });
      if (error) {
        if (isMissingTemplatesMigration(error)) {
          throw new Error(translate("جدول قوالب الرسائل مش موجود لسه. طبّق الهجرة 0027_message_templates.sql على قاعدة البيانات وجرّب تاني."));
        }
        if (/WHATSAPP_PERMISSION_REQUIRED/.test(error.message ?? '')) {
          throw new Error(translate("تعديل قوالب الرسائل محتاج صلاحية واتساب."));
        }
        if (/TEMPLATE_TOO_LONG/.test(error.message ?? '')) {
          throw new Error(translate("القالب لازم ميزيدش عن {p0} حرف.", {p0: (TEMPLATE_MAX_LENGTH)}));
        }
        throw toAppError(error, translate("معرفناش نحفظ قوالب الرسائل."));
      }
      return sanitize(data);
    },
    onSuccess: (templates) => {
      queryClient.setQueryData(messageTemplatesKey, templates);
    },
  });
}

/** تعديل القوالب الأساسية محتاج صلاحية واتساب (المالك دايمًا عنده) — نفس شرط الخادم */
export function useCanEditTemplates(): boolean {
  const user = useAuthStore((state) => state.user);
  const access = useAdminAccess(user?.id ?? null);
  return hasAdminPermission(access.data?.permissions ?? {}, 'whatsapp', access.data?.is_owner === true);
}
