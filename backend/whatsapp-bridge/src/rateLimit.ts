/**
 * حد بسيط لمعدل الطلبات على خدمة الجسر (in-memory sliding window).
 * مناسب لخدمة واحدة على Railway؛ لو اتوسعت لعدة نسخ، استبدله بـ Redis.
 */
type Bucket = { hits: number[] };

const buckets = new Map<string, Bucket>();
let lastSweep = 0;

function sweep(now: number, windowMs: number) {
  // تنظيف دوري لتفادي تسرب الذاكرة
  if (now - lastSweep < 60_000) return;
  lastSweep = now;
  for (const [key, bucket] of buckets) {
    bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
    if (bucket.hits.length === 0) buckets.delete(key);
  }
}

/** يرجع true لو الطلب مسموح، وfalse لو تعدّى الحد. */
export function allowRequest(key: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  sweep(now, windowMs);
  const bucket = buckets.get(key) ?? { hits: [] };
  bucket.hits = bucket.hits.filter((t) => now - t < windowMs);
  if (bucket.hits.length >= max) {
    buckets.set(key, bucket);
    return false;
  }
  bucket.hits.push(now);
  buckets.set(key, bucket);
  return true;
}

/** يُستخدم في الاختبارات فقط. */
export function resetRateLimits() {
  buckets.clear();
  lastSweep = 0;
}
