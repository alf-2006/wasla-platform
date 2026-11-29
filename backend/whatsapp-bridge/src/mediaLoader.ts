import type { SupabaseClient } from '@supabase/supabase-js';

export const WHATSAPP_MEDIA_BUCKET = 'whatsapp-media';
export const MAX_MEDIA_BYTES = 10 * 1024 * 1024; // 10 MB

export const ALLOWED_MEDIA_MIMES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

export type MediaDescriptor = {
  bucket?: string;
  path: string;
  mimeType: string;
  fileName?: string;
};

export type LoadedMedia = {
  kind: 'image' | 'document';
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  path: string;
};

export function parseMediaDescriptor(raw: unknown): { ok: true; media: MediaDescriptor | null } | { ok: false; error: string } {
  if (raw === undefined || raw === null) return { ok: true, media: null };
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'بيانات المرفق غير صالحة.' };
  }
  const obj = raw as Record<string, unknown>;
  const bucket = typeof obj.bucket === 'string' && obj.bucket.trim() ? obj.bucket.trim() : WHATSAPP_MEDIA_BUCKET;
  if (bucket !== WHATSAPP_MEDIA_BUCKET) {
    return { ok: false, error: 'مخزن المرفقات غير مسموح.' };
  }
  const path = typeof obj.path === 'string' ? obj.path.trim() : '';
  if (!path || path.length > 500 || path.startsWith('/') || path.includes('..') || /[\u0000-\u001f\u007f\\]/.test(path)) {
    return { ok: false, error: 'مسار المرفق غير صالح.' };
  }
  const mimeType = typeof obj.mimeType === 'string' ? obj.mimeType.trim().toLowerCase() : '';
  if (!ALLOWED_MEDIA_MIMES.has(mimeType)) {
    return { ok: false, error: 'نوع الملف غير مدعوم (صور PNG/JPG/WEBP أو PDF/Word/Excel فقط).' };
  }
  const rawName = typeof obj.fileName === 'string' ? obj.fileName.replace(/[\u0000-\u001f\u007f/\\]/g, '').trim() : '';
  const fallbackName = path.split('/').pop() || 'attachment';
  const fileName = (rawName || fallbackName).slice(0, 180);
  return { ok: true, media: { bucket, path, mimeType, fileName } };
}

export async function downloadMediaFromStorage(
  client: SupabaseClient,
  descriptor: MediaDescriptor,
): Promise<LoadedMedia> {
  const { data, error } = await client.storage.from(WHATSAPP_MEDIA_BUCKET).download(descriptor.path);
  if (error || !data) {
    throw new Error('تعذر تحميل المرفق من التخزين. تأكد من رفع الملف بشكل صحيح.');
  }
  const arrayBuf = await data.arrayBuffer();
  if (arrayBuf.byteLength === 0) {
    throw new Error('الملف المرفق فارغ.');
  }
  if (arrayBuf.byteLength > MAX_MEDIA_BYTES) {
    throw new Error('حجم المرفق يتجاوز الحد الأقصى المسموح (10 ميجابايت).');
  }
  const buffer = Buffer.from(arrayBuf);
  const kind: 'image' | 'document' = descriptor.mimeType.startsWith('image/') ? 'image' : 'document';
  return {
    kind,
    buffer,
    mimeType: descriptor.mimeType,
    fileName: descriptor.fileName || 'attachment',
    path: descriptor.path,
  };
}
