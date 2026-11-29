/**
 * تحليل النص المدمج "التخصص: ... | ملاحظات: ..." للعرض فقط.
 * لا يغير أي بيانات — يفصل أجزاء السيرة لعرضها في أماكنها.
 */
export interface ParsedBio {
  specialization: string;
  notes: string;
}

/**
 * هل العضو «نشط»؟ التعريف مطابق للباك-إند: `COALESCE(work_status, 'active') <> 'inactive'`
 * أي أن القيم الفارغة أو غير المعروفة تُعتبر نشطة، والقيمة الصريحة `inactive` وحدها غير نشطة.
 */
export function isMemberActive(status: string | null | undefined): boolean {
  return (status ?? 'active').trim().toLowerCase() !== 'inactive';
}

/** نمط موحّد لحقول النماذج داخل صفحة الأعضاء (حدود + حلقة تركيز + حالة خطأ). */
export const MEMBER_FIELD_CLASS =
  'min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-base font-normal text-[var(--text)] transition-colors focus-visible:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]/30 aria-[invalid=true]:border-[var(--danger)] aria-[invalid=true]:ring-1 aria-[invalid=true]:ring-[var(--danger)]/30';

export function parseBio(raw: string | null | undefined): ParsedBio {
  const text = (raw ?? '').trim();
  if (!text) return { specialization: '', notes: '' };
  const notesMarker = 'ملاحظات:';
  const specMarker = 'التخصص:';
  let specialization = text;
  let notes = '';
  const notesIndex = text.indexOf(notesMarker);
  if (notesIndex >= 0) {
    notes = text.slice(notesIndex + notesMarker.length).replace(/^[|\s:ـ-]+/, '').trim();
    specialization = text.slice(0, notesIndex);
  }
  if (specialization.includes(specMarker)) {
    specialization = specialization.split(specMarker).slice(1).join(specMarker);
  }
  specialization = specialization.replace(/^[|\s:ـ-]+/, '').replace(/[|\s:ـ-]+$/, '').trim();
  return { specialization, notes };
}

export type DeviceKind = 'laptop' | 'desktop' | 'phone' | 'tablet' | 'none';

const DEVICE_PATTERNS: { kind: Exclude<DeviceKind, 'none'>; test: RegExp }[] = [
  { kind: 'laptop', test: /لاب|لابتوب|laptop/i },
  { kind: 'desktop', test: /مكتبي|كمبيوتر|ديسكتوب|pc|desktop/i },
  { kind: 'phone', test: /هاتف|موبايل|جوال|فون|phone|mobile/i },
  { kind: 'tablet', test: /تابلت|تاب|tablet|ipad/i },
];

/** يستخرج أنواع الأجهزة من نص الحقل — للعرض فقط. */
export function detectDevices(raw: string | null | undefined): DeviceKind[] {
  const text = (raw ?? '').trim();
  if (!text || /بدون|لا يوجد|لا يمتلك|none/i.test(text)) return ['none'];
  const found = DEVICE_PATTERNS.filter(({ test }) => test.test(text)).map(({ kind }) => kind);
  return found.length ? [...new Set(found)] : ['none'];
}
