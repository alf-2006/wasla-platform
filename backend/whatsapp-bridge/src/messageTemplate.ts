/**
 * محرك قوالب رسائل واتساب — مصدر واحد للحقيقة.
 *
 * الملف ده متكرر حرفيًا في مكانين، ولازم يفضلوا متطابقين (اختبار tests/unit/messageTemplates.test.mjs بيتأكد):
 *   • frontend/src/features/messages/messageTemplate.ts  ← المعاينة والتحرير في لوحة الإدارة
 *   • backend/whatsapp-bridge/src/messageTemplate.ts      ← النص اللي بيتبعت فعلًا من خدمة واتساب
 * عشان كده اللي المسؤول بيشوفه في المعاينة هو بالظبط اللي بيوصل للعضو.
 *
 * وحدة نقية بلا اعتماديات ولا import.
 *
 * طريقة الكتابة:
 *   • المتغيرات بين أقواس معقوفة: {الاسم}، {عنوان_المهمة}… (المسافة جوه القوس زي الشرطة: {اسم المنصة} = {اسم_المنصة}).
 *   • أي سطر فيه متغير قيمته فاضية بيتشال كله (مثلاً سطر الموعد لو المهمة من غير موعد، أو سطر البونص لو صفر).
 *   • المتغير اللي مش معروف بيتبعت زي ما هو (والمحرر بيحذّر منه).
 *   • تنسيق واتساب شغال عادي: *عريض* و _مائل_ و ~مشطوب~.
 */

export type MessageKind = 'task' | 'announcement';

export interface TemplateVariable {
  /** الاسم اللي بيتكتب بين القوسين */
  key: string;
  /** وصف قصير بيظهر على زرار الإضافة */
  label: string;
  /** إمتى ممكن يبقى فاضي (والسطر بتاعه يختفي) — للتلميح في المحرر */
  optional?: string;
}

export const TEMPLATE_MAX_LENGTH = 2000;
export const MESSAGE_MAX_LENGTH = 4000;
const DETAILS_MAX_LENGTH = 1500;

const COMMON_HEAD: readonly TemplateVariable[] = [
  { key: 'الاسم', label: 'اسم العضو' },
  { key: 'الاسم_الأول', label: 'الاسم الأول' },
];

const COMMON_TAIL: readonly TemplateVariable[] = [
  { key: 'الرابط', label: 'رابط البوابة' },
  { key: 'اسم_المنصة', label: 'اسم المنصة' },
  { key: 'التوقيع', label: 'توقيع الإدارة' },
];

export const TEMPLATE_VARIABLES: Readonly<Record<MessageKind, readonly TemplateVariable[]>> = {
  task: [
    ...COMMON_HEAD,
    { key: 'عنوان_المهمة', label: 'عنوان المهمة' },
    { key: 'تفاصيل_المهمة', label: 'تفاصيل المهمة', optional: 'لو المهمة من غير وصف' },
    { key: 'الموعد', label: 'الموعد النهائي', optional: 'لو المهمة من غير موعد' },
    { key: 'البونص', label: 'البونص', optional: 'لو البونص صفر' },
    { key: 'الفريق', label: 'الفرق الداخلية', optional: 'لو المهمة مش لفريق' },
    ...COMMON_TAIL,
  ],
  announcement: [
    ...COMMON_HEAD,
    { key: 'عنوان_الإعلان', label: 'عنوان الإعلان' },
    { key: 'نص_الإعلان', label: 'نص الإعلان' },
    { key: 'الأولوية', label: 'الأولوية (عاجل/مهم)', optional: 'لو الأولوية عادية أو منخفضة' },
    { key: 'رمز_الأولوية', label: 'رمز الأولوية 📢' },
    ...COMMON_TAIL,
  ],
};

/** القوالب الأساسية — نفس صياغة الرسائل القديمة بالظبط، ومعاها تفاصيل المهمة والفريق */
export const DEFAULT_TEMPLATES: Readonly<Record<MessageKind, string>> = {
  task: [
    'أهلًا {الاسم} 👋،',
    '',
    'حابين نبلغك إن اتسندت لك مهمة جديدة على منصة {اسم_المنصة} بعنوان:',
    '📌 *«{عنوان_المهمة}»*',
    '',
    '📝 *تفاصيل المهمة:* {تفاصيل_المهمة}',
    '',
    '👥 *الفريق:* {الفريق}',
    '📅 *الموعد النهائي لإنجاز المهمة:* {الموعد}',
    '🎁 *بونص المهمة بعد الاعتماد:* {البونص} نقطة',
    '',
    'من فضلك ادخل على بوابة {اسم_المنصة} عشان تراجع تفاصيل المهمة وتبدأ التنفيذ:',
    '🔗 {الرابط}',
    '',
    'نتمنالك التوفيق،',
    'فريق {التوقيع}.',
  ].join('\n'),
  announcement: [
    'أهلًا {الاسم} 👋،',
    '',
    '{رمز_الأولوية} *إعلان إداري مهم!*',
    '📌 *«{عنوان_الإعلان}»*',
    '',
    '{نص_الإعلان}',
    '',
    'ادخل على بوابة {اسم_المنصة} عشان تعرف تفاصيل أكتر:',
    '🔗 {الرابط}',
    '',
    '{التوقيع}.',
  ].join('\n'),
};

const PLACEHOLDER_RE = /\{([^{}\n]{1,40})\}/g;

function placeholderKey(raw: string): string {
  return raw.trim().replace(/\s+/g, '_');
}

/** يشيل رموز التحكم (ما عدا السطر الجديد والـ Tab) ويوحّد نهايات السطور */
export function cleanMessageText(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '');
}

function oneLine(value: unknown): string {
  return cleanMessageText(value).replace(/\s*\n\s*/g, ' ').trim();
}

function clip(value: string, max: number): string {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join('').trimEnd()}…` : value;
}

/** القالب الفعلي: النص المكتوب بعد التنظيف، أو القالب الأساسي لو فاضي */
export function resolveTemplate(kind: MessageKind, ...candidates: unknown[]): string {
  for (const candidate of candidates) {
    const text = cleanMessageText(candidate).trim();
    if (text) return clip(text, TEMPLATE_MAX_LENGTH);
  }
  return DEFAULT_TEMPLATES[kind];
}

/** المتغيرات المكتوبة في القالب ومش معروفة للنوع ده */
export function findUnknownVariables(kind: MessageKind, template: string): string[] {
  const known = new Set(TEMPLATE_VARIABLES[kind].map((v) => v.key));
  const unknown: string[] = [];
  for (const match of template.matchAll(PLACEHOLDER_RE)) {
    const key = placeholderKey(match[1]);
    if (!known.has(key) && !unknown.includes(key)) unknown.push(key);
  }
  return unknown;
}

/**
 * يملأ القالب بالقيم. أي سطر فيه متغير معروف قيمته فاضية بيتشال،
 * والسطور الفاضية المتكررة بتتجمع في سطر فاضي واحد.
 */
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string {
  const has = (key: string) => Object.prototype.hasOwnProperty.call(values, key);
  const lines: string[] = [];
  for (const line of cleanMessageText(template).split('\n')) {
    let drop = false;
    const filled = line.replace(PLACEHOLDER_RE, (whole, raw: string) => {
      const key = placeholderKey(raw);
      if (!has(key)) return whole;
      const value = values[key] ?? '';
      if (!value.trim()) drop = true;
      return value;
    });
    if (!drop) lines.push(filled.replace(/[ \t]+$/, ''));
  }
  const text = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return clip(text, MESSAGE_MAX_LENGTH);
}

export interface MessageBrandValues {
  short_name: string;
  admin_signature: string;
}

export interface TaskMessageSource {
  title: string;
  description?: string | null;
  has_deadline?: boolean | null;
  deadline_date?: string | null;
  bonus_points?: number | null;
}

export interface AnnouncementMessageSource {
  title: string;
  content: string;
  priority?: string | null;
}

export function firstName(fullName: string): string {
  const name = oneLine(fullName);
  return name.split(' ')[0] ?? name;
}

/** YYYY-MM-DD = نهاية اليوم (بدون ساعة). التوقيت دايمًا بتوقيت القاهرة، مش توقيت الجهاز أو الخادم. */
export function formatMessageDeadline(value: string): string {
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
  try {
    const date = dateOnly ? new Date(`${value}T12:00:00Z`) : new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
      timeZone: 'Africa/Cairo',
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      ...(dateOnly ? {} : { hour: 'numeric', minute: '2-digit', hour12: true }),
    }).format(date);
  } catch {
    return value;
  }
}

function commonValues(memberName: string, brand: MessageBrandValues, baseUrl: string): Record<string, string> {
  const name = oneLine(memberName);
  return {
    'الاسم': name,
    'الاسم_الأول': firstName(name),
    'الرابط': `${baseUrl.replace(/\/+$/, '')}/login`,
    'اسم_المنصة': oneLine(brand.short_name),
    'التوقيع': oneLine(brand.admin_signature),
  };
}

export function taskMessageValues(
  memberName: string,
  task: TaskMessageSource,
  brand: MessageBrandValues,
  baseUrl: string,
  teamNames: readonly string[] = [],
): Record<string, string> {
  const bonus = Math.max(0, Math.trunc(Number(task.bonus_points ?? 0)) || 0);
  const details = cleanMessageText(task.description ?? '').trim();
  return {
    ...commonValues(memberName, brand, baseUrl),
    'عنوان_المهمة': oneLine(task.title),
    'تفاصيل_المهمة': details ? clip(details, DETAILS_MAX_LENGTH) : '',
    'الموعد': task.has_deadline && task.deadline_date ? formatMessageDeadline(task.deadline_date) : '',
    'البونص': bonus > 0 ? String(bonus) : '',
    'الفريق': teamNames.map(oneLine).filter(Boolean).join('، '),
  };
}

export function announcementMessageValues(
  memberName: string,
  announcement: AnnouncementMessageSource,
  brand: MessageBrandValues,
  baseUrl: string,
): Record<string, string> {
  const priority = announcement.priority ?? 'normal';
  return {
    ...commonValues(memberName, brand, baseUrl),
    'عنوان_الإعلان': oneLine(announcement.title),
    'نص_الإعلان': cleanMessageText(announcement.content).trim(),
    'الأولوية': priority === 'urgent' ? 'عاجل' : priority === 'high' ? 'مهم' : '',
    'رمز_الأولوية': priority === 'urgent' ? '🚨' : priority === 'high' ? '⚠️' : '📢',
  };
}
