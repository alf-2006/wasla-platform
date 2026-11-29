import { translate } from '../../i18n';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from '../../lib/supabase/client';
import { toAppError } from '../../lib/supabase/errors';
import { sanitizePlatformSettings, type PlatformSettings, type PlatformSettingsPatch } from './settings';
import { usePlatformStore } from './store';

export const platformSettingsKey = ['platform-settings'] as const;

export const LOGO_BUCKET = 'platform-assets';
export const LOGO_MAX_BYTES = 1024 * 1024;
export const LOGO_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

/** هل الخطأ معناه إن هجرة 0024 لسه متطبقتش؟ وقتها نشتغل بالقيم الافتراضية بهدوء */
export function isMissingPlatformMigration(error: unknown): boolean {
  const e = error as { code?: string; message?: string } | null;
  if (!e) return false;
  return e.code === 'PGRST202' || e.code === '42883' || e.code === '42P01'
    || /get_platform_settings|update_platform_settings|platform_settings/.test(e.message ?? '') && /not find|does not exist|schema cache/i.test(e.message ?? '');
}

export async function fetchPlatformSettings(): Promise<PlatformSettings> {
  const { data, error } = await supabase.rpc('get_platform_settings');
  if (error) throw error;
  return sanitizePlatformSettings(Array.isArray(data) ? data[0] : data);
}

/** يحمّل الإعدادات من الخادم ويحدّث المخزن — يستخدمه PlatformProvider */
export function usePlatformSettingsQuery() {
  return useQuery({
    queryKey: platformSettingsKey,
    queryFn: fetchPlatformSettings,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
    retry: (count, error) => !isMissingPlatformMigration(error) && count < 2,
  });
}

export function useUpdatePlatformSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (patch: PlatformSettingsPatch): Promise<PlatformSettings> => {
      const { data, error } = await supabase.rpc('update_platform_settings', { p_patch: patch as Record<string, unknown> });
      if (error) {
        if (isMissingPlatformMigration(error)) {
          throw new Error(translate("جدول إعدادات المنصة مش موجود لسه. طبّق الهجرة 0024_platform_customization.sql على قاعدة البيانات وجرّب تاني."));
        }
        if (/OWNER_ONLY/.test(error.message ?? '')) {
          throw new Error(translate("تعديل إعدادات المنصة متاح لمالك النظام فقط."));
        }
        throw toAppError(error, translate("معرفناش نحفظ إعدادات المنصة."));
      }
      return sanitizePlatformSettings(data);
    },
    onSuccess: (settings) => {
      queryClient.setQueryData(platformSettingsKey, settings);
      usePlatformStore.getState().setSettings(settings);
    },
  });
}

export function validateLogoFile(file: File): string | null {
  if (!(LOGO_MIME_TYPES as readonly string[]).includes(file.type)) return 'الشعار لازم يكون صورة PNG أو JPG أو WEBP.';
  if (file.size > LOGO_MAX_BYTES) return 'حجم الشعار لازم يكون 1 ميجا أو أقل.';
  return null;
}

/** يرفع الشعار لـ Supabase Storage ويرجع الرابط العام (https) */
export function useUploadPlatformLogo() {
  return useMutation({
    mutationFn: async ({ file, variant }: { file: File; variant: 'light' | 'dark' }): Promise<string> => {
      const invalid = validateLogoFile(file);
      if (invalid) throw new Error(invalid);
      const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
      const path = `logos/${variant}-${Date.now()}.${ext}`;
      const { error } = await supabase.storage.from(LOGO_BUCKET).upload(path, file, {
        cacheControl: '31536000',
        contentType: file.type,
        upsert: false,
      });
      if (error) {
        const msg = error.message ?? '';
        if (/bucket not found/i.test(msg)) throw new Error(translate("مساحة تخزين الشعارات مش موجودة. طبّق الهجرة 0024 أو الصق رابط الشعار بدل الرفع."));
        if (/row-level security|unauthorized|not allowed|403/i.test(msg)) throw new Error(translate("رفع الشعار متاح لمالك النظام فقط."));
        throw toAppError(error, translate("معرفناش نرفع الشعار. جرّب تاني أو الصق رابط مباشر."));
      }
      const { data } = supabase.storage.from(LOGO_BUCKET).getPublicUrl(path);
      return data.publicUrl;
    },
  });
}
