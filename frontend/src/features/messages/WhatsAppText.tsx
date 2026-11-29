import type { ReactNode } from 'react';

/**
 * عرض نص بتنسيق واتساب: *عريض* و _مائل_ و ~مشطوب~ و ```أحادي```.
 * نفس قواعد واتساب تقريبًا: العلامة لازم تلزق في حرف مش مسافة، ومتعديش السطر.
 */
const FORMAT_RE = /(```[^`\n]+```|\*(?!\s)[^*\n]+?(?<!\s)\*|_(?!\s)[^_\n]+?(?<!\s)_|~(?!\s)[^~\n]+?(?<!\s)~)/g;

function formatSegment(segment: string, key: number): ReactNode {
  if (segment.startsWith('```')) return <code key={key} className="rounded bg-[var(--surface-2)] px-1 font-mono text-[0.92em]">{segment.slice(3, -3)}</code>;
  const inner = segment.slice(1, -1);
  if (segment.startsWith('*')) return <strong key={key} className="font-bold">{inner}</strong>;
  if (segment.startsWith('_')) return <em key={key}>{inner}</em>;
  return <s key={key}>{inner}</s>;
}

export function WhatsAppText({ text }: { text: string }) {
  const parts: ReactNode[] = [];
  let last = 0;
  let index = 0;
  for (const match of text.matchAll(FORMAT_RE)) {
    const start = match.index ?? 0;
    if (start > last) parts.push(text.slice(last, start));
    parts.push(formatSegment(match[0], index++));
    last = start + match[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
