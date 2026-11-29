import { Capacitor } from '@capacitor/core';
import { App as CapacitorApp } from '@capacitor/app';

const ROOT_EXIT_PATHS = new Set([
  '/',
  '/login',
  '/admin',
  '/admin/login',
  '/portal',
]);

interface WaslaNativeFilesBridge {
  saveAndShareBase64(fileName: string, mimeType: string, base64Data: string, alsoShare: boolean): string;
  openExternalUrl(url: string): boolean;
}

declare global {
  interface Window {
    WaslaNativeFiles?: WaslaNativeFilesBridge;
  }
}

let initialized = false;

/**
 * تهيئة بيئة الأندرويد (Capacitor APK):
 * ربط زر الرجوع الفعلي في الهاتف مع سجل التصفح الداخلي للتطبيق
 */
export function initCapacitorNativeBridge(): void {
  if (initialized || !Capacitor.isNativePlatform()) {
    return;
  }
  initialized = true;

  void CapacitorApp.addListener('backButton', ({ canGoBack }) => {
    const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
    if (canGoBack && !ROOT_EXIT_PATHS.has(currentPath)) {
      window.history.back();
    } else {
      void CapacitorApp.exitApp();
    }
  });
}

export function isRunningInNativeApk(): boolean {
  return Capacitor.isNativePlatform();
}

/**
 * إرجاع رابط الويب العام للمنصة — يمنع توليد روابط https://localhost داخل APK
 * عند نسخ رابط شهادة أو دعوة عضو أو إرسال رابط البوابة عبر واتساب.
 */
export const WASLA_APK_DOWNLOAD_URL =
  'https://github.com/alf-2006/wasla-platform/releases/download/latest-apk/wasla-app.apk';

export function resolvePublicWebOrigin(): string {
  const configuredWebUrl = ((import.meta.env.VITE_PUBLIC_WEB_URL as string | undefined) ?? '')
    .trim()
    .replace(/\/+$/, '');
  const rawOrigin = typeof window !== 'undefined' ? window.location.origin : '';
  const isNativeContainerOrigin =
    !rawOrigin ||
    rawOrigin === 'https://localhost' ||
    rawOrigin === 'http://localhost' ||
    rawOrigin.startsWith('capacitor://');

  return isNativeContainerOrigin ? configuredWebUrl : rawOrigin || configuredWebUrl;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read export blob.'));
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIdx = result.indexOf(',');
      if (commaIdx < 0) {
        reject(new Error('Invalid data URL payload.'));
        return;
      }
      resolve(result.slice(commaIdx + 1));
    };
    reader.readAsDataURL(blob);
  });
}

/**
 * حفظ ومشاركة الملفات (PDF / PNG / XLSX) عبر جسر الأندرويد الأصلي في MainActivity.java
 * باستخدام MediaStore Downloads + FileProvider Share Sheet.
 * يُرجع null إذا لم يكن التطبيق يعمل داخل APK أو لم يكن الجسر متاحاً.
 */
export async function saveOrShareNativeFile(
  blob: Blob,
  fileName: string,
  options: { share?: boolean } = {},
): Promise<'shared' | 'downloaded' | null> {
  if (typeof window === 'undefined' || !Capacitor.isNativePlatform()) {
    return null;
  }
  const bridge = window.WaslaNativeFiles;
  if (!bridge || typeof bridge.saveAndShareBase64 !== 'function') {
    return null;
  }
  const base64 = await blobToBase64(blob);
  const mimeType = blob.type || 'application/octet-stream';
  const status = bridge.saveAndShareBase64(fileName, mimeType, base64, options.share !== false);
  if (status === 'shared') return 'shared';
  if (status === 'saved') return 'downloaded';
  throw new Error(`Native file export failed (${status || 'unknown'}).`);
}

/**
 * فتح رابط خارجي أو رابط تحميل موقّع بأمان في المتصفح/مدير التحميلات الأصلي على أندرويد،
 * أو في تبويب جديد على الويب.
 */
export function openExternalUrlSafe(url: string): void {
  const trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) return;
  if (typeof window !== 'undefined' && Capacitor.isNativePlatform()) {
    const bridge = window.WaslaNativeFiles;
    if (bridge && typeof bridge.openExternalUrl === 'function' && bridge.openExternalUrl(trimmed)) {
      return;
    }
  }
  if (typeof window !== 'undefined') {
    window.open(trimmed, '_blank', 'noopener,noreferrer');
  }
}
