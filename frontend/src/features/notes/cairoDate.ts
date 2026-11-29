/**
 * تاريخ اليوم في توقيت القاهرة بصيغة ISO date فقط.
 * يحافظ على قيمة date في الملاحظات الجديدة من غير نص تاريخ محلي قابل للالتباس.
 */
export function getCairoDateISO(date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return `${values.year}-${values.month}-${values.day}`;
}
