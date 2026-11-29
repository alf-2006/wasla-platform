/**
 * محتوى «الدليل» داخل لوحة الإدارة — بيانات صافية (من غير React) عشان تتختبر وتتطور بسهولة.
 *
 * - الأسماء (اسم المنصة، اسم المساعد، اسم البوابة) بتتاخد من «إعدادات المنصة»،
 *   فالدليل بيتكلم دايمًا باسم الفريق اللي مركّب النظام.
 * - الشكر لفريق وصلة تك ثابت هنا عن قصد ومش جزء من الإعدادات القابلة للتعديل:
 *   ده نَسب الفضل لأصحاب المشروع المفتوح المصدر، مش جزء من هوية الفريق المستخدم.
 */
import type { AdminPermission, AdminPermissions } from '../../types/db';
import type { PlatformSettings } from '../platform/settings';
import { EVALUATION_PERMISSIONS, hasAdminPermission } from '../admin/access/permissions.ts';
import { translate } from '../../i18n';

export { setLocale, whenLocaleReady } from '../../i18n';

/** نَسب الفضل لفريق وصلة تك — رابط موقعهم الرسمي والكود المصدري */
export const WASLA_CREDIT = Object.freeze({
  teamName: 'فريق وصلة تك',
  latinName: 'Wasla Tech',
  websiteUrl: 'https://waslatech.tech',
  websiteLabel: 'waslatech.tech',
  repositoryUrl: 'https://github.com/alf-2006/wasla-platform',
  license: 'MIT',
});

export type GuideIconId =
  | 'start'
  | 'dashboard'
  | 'members'
  | 'tasks'
  | 'evaluations'
  | 'ranking'
  | 'notes'
  | 'announcements'
  | 'whatsapp'
  | 'assistant'
  | 'admins'
  | 'settings'
  | 'portal'
  | 'apps'
  | 'security';

/** مين يقدر يفتح القسم اللي الفقرة بتشرحه */
export type GuideAudience =
  | { kind: 'everyone' }
  | { kind: 'members' }
  | { kind: 'owner' }
  | { kind: 'permission'; permission: AdminPermission | readonly AdminPermission[] };

export interface GuidePoint {
  term: string;
  detail: string;
}

export interface GuideSection {
  id: string;
  icon: GuideIconId;
  title: string;
  summary: string;
  audience: GuideAudience;
  /** مسار القسم داخل النظام (لو موجود) */
  route?: string;
  routeLabel?: string;
  points?: GuidePoint[];
  pointsTitle?: string;
  steps?: string[];
  stepsTitle?: string;
  tips?: string[];
}

export interface GuideFaq {
  id: string;
  question: string;
  answer: string;
}

export type GuideNames = Pick<PlatformSettings, 'platform_name' | 'assistant_name' | 'member_portal_label'>;

function names(settings: GuideNames) {
  const platform = settings.platform_name.trim();
  const assistant = settings.assistant_name.trim();
  const portal = settings.member_portal_label.trim();
  return {
    platform: platform || translate('المنصة'),
    assistant: assistant || translate('المساعد الذكي'),
    portal: portal || translate('بوابة الأعضاء'),
    configured: new Set([platform, assistant, portal].filter(Boolean)),
  };
}

function localizeGuideSection(section: GuideSection, configuredNames: ReadonlySet<string>): GuideSection {
  const localize = (value: string | undefined) => {
    if (value == null || configuredNames.has(value)) return value;
    return translate(value);
  };
  return {
    ...section,
    title: localize(section.title) ?? section.title,
    summary: localize(section.summary) ?? section.summary,
    routeLabel: localize(section.routeLabel),
    pointsTitle: localize(section.pointsTitle),
    stepsTitle: localize(section.stepsTitle),
    points: section.points?.map((point) => ({
      term: localize(point.term) ?? point.term,
      detail: localize(point.detail) ?? point.detail,
    })),
    steps: section.steps?.map((step) => localize(step) ?? step),
    tips: section.tips?.map((tip) => localize(tip) ?? tip),
  };
}

function localizeGuideFaq(item: GuideFaq): GuideFaq {
  return {
    ...item,
    question: translate(item.question),
    answer: translate(item.answer),
  };
}

export function buildGuideSections(settings: GuideNames): GuideSection[] {
  const n = names(settings);
  const sections: GuideSection[] = [
    {
      id: 'start',
      icon: 'start',
      title: 'ابدأ من هنا',
      summary: translate('{p0} فيها واجهتين: لوحة الإدارة اللي إنت فيها دلوقتي لإدارة الفريق والمهام، و«{p1}» اللي كل عضو بيدخلها ببريده عشان يشوف مهامه ويسلّمها ويتابع تقييماته وإعلاناته.', { p0: n.platform, p1: n.portal }),
      audience: { kind: 'everyone' },
      stepsTitle: 'أول خطوات لتشغيل المنصة',
      steps: [
        'خصّص هوية المنصة (الاسم والشعار والألوان) من «إعدادات المنصة» — دي للمالك بس.',
        'ضيف المشرفين اللي هيساعدوك، وحدد لكل واحد الأقسام اللي يقدر يوصلها من «إدارة المشرفين».',
        'ضيف الأعضاء يدويًا، أو استوردهم من ملف Excel، أو ابعت لكل عضو رابط تسجيل محمي.',
        'اعمل أول مهمة، وحدد المسؤولين عنها والموعد النهائي والبونص.',
        'تابع التسليمات من «المهام»: اعتمدها أو اطلب تعديل، والنقاط بتتحسب في «ترتيب الفريق» تلقائيًا.',
      ],
      tips: [
        'كل مشرف بيشوف في القائمة الجانبية الأقسام المفتوحة له بس، والصلاحيات متطبقة على الخادم نفسه مش مجرد إخفاء زراير.',
      ],
    },
    {
      id: 'dashboard',
      icon: 'dashboard',
      title: 'الرئيسية (لوحة التحكم)',
      summary: 'نظرة واحدة على حال الفريق: الأعضاء والتكليفات ونشاط الفريق وجاهزية الأجهزة.',
      audience: { kind: 'permission', permission: 'dashboard' },
      route: '/admin/dashboard',
      routeLabel: 'الرئيسية',
      pointsTitle: 'هتلاقي فيها',
      points: [
        { term: 'مؤشرات سريعة', detail: 'إجمالي الأعضاء المسجلين، والتسليمات اللي مستنية مراجعتك.' },
        { term: 'حالة التكليفات', detail: 'توزيع المهام بين لسه مبدأتش وتحت التنفيذ وتحت المراجعة واتعتمدت، والمتأخر عن موعده.' },
        { term: 'جاهزية الأجهزة والميدان', detail: 'مين معاه لابتوب أو تابلت/موبايل، ومين متاح للنزول الميداني — مفيدة قبل الاجتماعات والفعاليات.' },
        { term: 'البونص والنشاط', detail: 'الأعلى نقاطًا، ومنحنى صافي تغيّر البونص، وأحدث النشاطات في الفريق.' },
      ],
    },
    {
      id: 'members',
      icon: 'members',
      title: 'الأعضاء',
      summary: 'دليل كامل لأعضاء الفريق وبياناتهم وجاهزيتهم، مع بحث وفلاتر سريعة.',
      audience: { kind: 'permission', permission: 'members' },
      route: '/admin/members',
      routeLabel: 'الأعضاء',
      steps: [
        'دوس «إضافة عضو» واكتب الاسم والبريد الإلكتروني (اللي العضو هيدخل بيه البوابة) والهاتف والتخصص والجهاز المتاح.',
        'أو ولّد «رابط تسجيل» محمي وابعته للعضو يسجّل بياناته بنفسه — الرابط صالح لمرة واحدة بس ولمدة إنت بتحددها (3 أيام أو 7 أيام أو 30 يوم)، وتقدر تلغيه في أي وقت.',
        'محتاج معلومة مش موجودة؟ ضيف «حقل مخصص» (نص أو قائمة اختيارات)، وهيظهر في بيانات كل الأعضاء وفي فورم التسجيل.',
        'استورد الأعضاء من ملف Excel أو CSV، أو صدّر الدليل كله لملف Excel.',
        'دوس على أي عضو عشان تفتح ملفه الكامل، ومنه تعدّل بياناته أو تمسحه.',
      ],
      tips: [
        'استخدم البحث بالاسم أو الهاتف أو الإيميل، وفلتر حسب الميدان أو الجهاز عشان توصل للعضو بسرعة.',
      ],
    },
    {
      id: 'teams',
      icon: 'members',
      title: 'الفرق الداخلية',
      summary: 'قسّم الأعضاء لفرق داخلية زي تيم الهارد وتيم السوفت — بالأسماء اللي تختارها، ومع مسؤول أو من غيره.',
      audience: { kind: 'permission', permission: 'members' },
      route: '/admin/teams',
      routeLabel: 'الفرق الداخلية',
      steps: [
        'دوس «فريق جديد» واكتب اسم الفريق (أو اختار اقتراح جاهز) ووصف قصير لو حابب.',
        'علّم على الأعضاء اللي في الفريق — العضو الواحد ممكن يبقى في أكتر من فريق.',
        'اختار «مسؤول الفريق» لو عايز، أو سيبها «بدون مسؤول»؛ المسؤول بيتضاف للفريق تلقائيًا.',
        'من صفحة الأعضاء تقدر تفلتر حسب الفريق، وتعدّل فرق أي عضو من فورم تعديل بياناته.',
      ],
      tips: [
        'العضو بيشوف فرقه في البوابة بتاعته، وعلامة التاج بتوضح لو هو مسؤول الفريق.',
        'تقدر تسند مهمة أو تبعت إعلان لفريق كامل: أي حد ينضم للفريق بعدين بيوصله الشغل المفتوح تلقائيًا، واللي يخرج بتتشال منه المهام اللي لسه ما بدأش فيها بس.',
        'مسح الفريق مش بيمسح الأعضاء ولا بيشيل منهم مهام اتسندت لهم — بيشيل الفريق بس.',
      ],
    },
    {
      id: 'tasks',
      icon: 'tasks',
      title: 'المهام',
      summary: 'إنشاء التكليفات وإسنادها للأعضاء ومتابعة التسليمات لحد الاعتماد.',
      audience: { kind: 'permission', permission: 'tasks' },
      route: '/admin/tasks',
      routeLabel: 'المهام',
      steps: [
        'دوس «اعمل مهمة جديدة»، واكتب عنوان واضح ووصف فيه المطلوب بالضبط والروابط المرجعية ومعايير القبول.',
        'اختار مين هينفذها: كل الفريق، أو فريق داخلي أو أكتر (زي تيم الهارد)، أو أعضاء محددين بالاسم.',
        'حدد الموعد النهائي (فيه اختيارات سريعة زي النهارده أو بعد 3 أيام أو بعد أسبوع)، والبونص اللي العضو هياخده لما المهمة تتعتمد.',
        'لما العضو يسلّم، المهمة بتبقى «تحت المراجعة»: اعتمدها فتتضاف النقاط لرصيده، أو اطلب تعديل واكتب له المطلوب بالظبط.',
        'لو اعتمدت بالغلط، «إلغاء الاعتماد» بيرجّع المهمة للعضو ويعكس النقاط، والسبب بيتسجل في سجله.',
      ],
      pointsTitle: 'حالات المهمة',
      points: [
        { term: 'لسه مبدأش', detail: 'المهمة اتسندت للعضو ولسه ما بدأش فيها.' },
        { term: 'تحت التنفيذ', detail: 'العضو دوس «ابدأ الشغل» وشغال عليها.' },
        { term: 'تحت المراجعة', detail: 'العضو سلّم الرابط أو الملاحظة ومستني رأيك.' },
        { term: 'محتاجة تعديل', detail: 'رجعت للعضو ومعاها توجيهات التعديل.' },
        { term: 'اتعتمدت', detail: 'المهمة اتقفلت ونقاط البونص اتضافت لرصيد العضو.' },
      ],
      tips: [
        'المهام اللي عدّى موعدها بتظهر بعلامة تحذير تلقائيًا، والتسليم المتأخر بيتعلّم «اتسلّمت بعد الموعد».',
        'المهمة اللي اتسندت لفريق داخلي بتوصل تلقائيًا لأي عضو ينضم للفريق طول ما موعدها ما خلصش، وتقدر تفلتر المهام حسب الفريق من أعلى الصفحة.',
      ],
    },
    {
      id: 'evaluations',
      icon: 'evaluations',
      title: 'التقييمات',
      summary: 'تقييمات أداء مكتوبة بتوصل للأعضاء في بوابتهم، وتعرف منها مين اطّلع عليها.',
      audience: { kind: 'permission', permission: EVALUATION_PERMISSIONS },
      route: '/admin/evaluations',
      routeLabel: 'التقييمات',
      steps: [
        'دوس «إضافة تقييم جديد» واختار نوعه: الأداء الأسبوعي، أو الالتزام والاجتماعات، أو التعاون والمبادرة، أو جودة تسليم المهام.',
        'حدد التقدير العام، واكتب نقاط القوة والتوجيهات للفترة الجاية.',
        'اختار عضو أو أكتر — التقييم هيظهر لهم في بوابتهم أول ما يدخلوا.',
        'تابع حالة كل تقييم: «بانتظار اطلاع العضو» أو «اطّلع عليه العضو».',
      ],
      tips: [
        'القسم ده بيفتح لأي مشرف معاه صلاحية التقييمات أو الترتيب أو الملاحظات أو الأعضاء.',
      ],
    },
    {
      id: 'ranking',
      icon: 'ranking',
      title: 'ترتيب الفريق',
      summary: 'لوحة شرف الفريق حسب نقاط البونص، فيها منصة للمراكز الأولى وجدول ترتيب كامل.',
      audience: { kind: 'permission', permission: 'ranking' },
      route: '/admin/ranking',
      routeLabel: 'ترتيب الفريق',
      steps: [
        'الترتيب بيتحسب تلقائيًا من البونص: اعتماد المهام، والملاحظات اللي فيها بونص، والتعديلات اليدوية.',
        'من «تعديل البونص» تقدر تزوّد أو تخصم نقاط لعضو، مع سبب بيتسجل باسم حسابك ووقت الإجراء.',
        'علامة «بونص ∞» (البونص غير المحدود) بتحط العضو فوق كل الأرصدة الرقمية من غير ما تمسح نقاطه، وتقدر تلغيها في أي وقت.',
        'دوس على أي عضو عشان تشوف ملفه الكامل.',
      ],
      tips: [
        'تقدر توثّق ملاحظة تقييمية من غير نقاط، والترتيب مش هيتأثر.',
      ],
    },
    {
      id: 'notes',
      icon: 'notes',
      title: 'الملاحظات',
      summary: 'سجل التوجيهات العامة للفريق والملاحظات الموجّهة لعضو بعينه.',
      audience: { kind: 'permission', permission: 'notes' },
      route: '/admin/notes',
      routeLabel: 'الملاحظات',
      steps: [
        'دوس «اكتب ملاحظة» واختار: توجيه عام للفريق كله، أو ملاحظة لعضو محدد.',
        'في الملاحظة الموجّهة لعضو تقدر تضيف بونص بيتسجّل في رصيده.',
        'دوّر في الملاحظات بالكلمة أو باسم العضو، وفلتر حسب العضو أو النوع.',
      ],
    },
    {
      id: 'announcements',
      icon: 'announcements',
      title: 'الإعلانات',
      summary: 'إعلانات وتنبيهات للأعضاء بتظهر في بوابتهم، مع إحصائيات مين قراها.',
      audience: { kind: 'permission', permission: 'announcements' },
      route: '/admin/announcements',
      routeLabel: 'الإعلانات',
      steps: [
        'دوس «إعلان جديد» واكتب العنوان والمحتوى.',
        'اختار الجمهور: كل الأعضاء، أو فريق داخلي أو أكتر، أو أعضاء محددين — وعلّم الإعلان «أولوية عالية» لو مهم.',
        'إعلان الفريق بيوصل تلقائيًا لأي حد ينضم للفريق بعدين طول ما الإعلان ساري.',
        'فعّل «إشعار فوري» عشان يوصل للأعضاء كإشعار على الموبايل أو المتصفح، وتقدر تبعته كمان على واتساب.',
        'تابع الإحصائيات: إجمالي الجمهور، ومين فتح الإعلان وكام مرة.',
        'تقدر توقف الإعلان مؤقتًا وترجع تفعّله، أو تمسحه نهائيًا من عند كل الأعضاء.',
      ],
    },
    {
      id: 'whatsapp',
      icon: 'whatsapp',
      title: 'واتساب',
      summary: 'إرسال المهام للأعضاء على واتساب مباشرة من النظام، بطريقة من اتنين.',
      audience: { kind: 'permission', permission: 'whatsapp' },
      route: '/admin/whatsapp',
      routeLabel: 'واتساب',
      pointsTitle: 'طرق الربط',
      points: [
        { term: 'الربط بـ QR (جسر واتساب)', detail: 'بتربط رقم الفريق زي واتساب ويب: من الموبايل افتح «الأجهزة المرتبطة ← ربط جهاز» وامسح الرمز. محتاج خدمة الجسر تكون شغالة على السيرفر.' },
        { term: 'السحابة الرسمية (Meta Cloud API)', detail: 'طريقة رسمية ومعتمدة من Meta للإرسال على دفعات (لحد 50 رسالة في المرة)، ومحتاجة مفاتيح الخدمة تكون متظبطة على الخادم.' },
        { term: 'جسر واتساب (WhatsApp Bridge)', detail: 'خدمة منفصلة بتشتغل على السيرفر وبتفضل متصلة بواتساب ويب بعد الربط بالـ QR. لوحة الإدارة بتكلم الجسر عشان تبعت المهام؛ لو السيرفر أو الاتصال وقف، الإرسال يتوقف لحد ما الخدمة ترجع.' },
      ],
      steps: [
        'اختار المهمة، وبعدها اختار الأعضاء اللي هتتبعت لهم.',
        'عاين شكل الرسالة قبل الإرسال، وأكّد إن الأعضاء موافقين على استلام رسائل واتساب.',
        'ابدأ الإرسال وتابع النتيجة: اتبعت لمين وفشل لمين.',
      ],
      tips: [
        translate('الرسائل بتتكتب باسم «{p0}» تلقائيًا من إعدادات المنصة.', { p0: n.platform }),
        'ابعت بس للأعضاء اللي وافقوا؛ الإرسال الكتير لأرقام مش متوقعة ممكن يعرّض الرقم للإيقاف.',
        'لو فيه مشكلة في الربط، «التشخيص» بيطلع تقرير تقدر تنسخه وتبعته للدعم من غير أي أسرار.',
      ],
    },
    {
      id: 'assistant',
      icon: 'assistant',
      title: n.assistant,
      summary: 'مساعد ذكي فاهم بيانات الفريق: اسأله عن الأعضاء والمهام، أو اطلب منه يقترح أو يجهّز إجراء.',
      audience: { kind: 'permission', permission: 'ai_assistant' },
      route: '/admin/ai-assistant',
      routeLabel: n.assistant,
      steps: [
        'اكتب سؤالك بالعربي، زي: «إيه المهام المتأخرة دلوقتي؟» أو «مين متاح ومعاه لابتوب؟».',
        'اطلب اقتراح، زي: «اقترحلي توزيع مهمة جديدة لتطوير الموقع».',
        'لما المساعد يقترح إجراء (زي إنشاء مهمة أو إضافة ملاحظة)، بيظهر لك كـ«إجراء مقترح» ومش بيتنفّذ غير لما تأكّد بنفسك.',
      ],
      tips: [
        'المساعد مش بينفّذ أي إجراء على عضو غير لما يتأكد من اسمه الكامل، عشان يمنع أي استهداف بالغلط.',
      ],
    },
    {
      id: 'admins',
      icon: 'admins',
      title: 'إدارة المشرفين',
      summary: 'مساحة المالك لإضافة حسابات الإدارة وتحديد الأقسام اللي كل مشرف يقدر يوصلها.',
      audience: { kind: 'owner' },
      route: '/admin/admins',
      routeLabel: 'إدارة المشرفين',
      steps: [
        'دوس «إضافة مشرف جديد» واكتب بريده وكلمة مرور ابتدائية (8 حروف على الأقل) — يقدر يدخل على طول من غير بريد تفعيل.',
        'المشرف الجديد بياخد كل الأقسام افتراضيًا؛ اقفل اللي مش محتاجه من صلاحياته واحفظ.',
        'أي مشرف يقدر يغيّر كلمة المرور بتاعته من أيقونة المفتاح في الشريط العلوي (على الموبايل: من «المزيد» ← «تغيير كلمة المرور»).',
      ],
      tips: [
        'حساب المالك الأساسي محمي: مينفعش يتمسح أو تقل صلاحياته، والمشرفين مايقدروش يعدّلوا أو يمسحوا بعض.',
      ],
    },
    {
      id: 'settings',
      icon: 'settings',
      title: 'إعدادات المنصة',
      summary: translate('خصّص {p0} بهوية فريقك بالكامل — التغييرات بتتطبق على كل المستخدمين في لوحة الإدارة والبوابة وصفحات الدخول والإشعارات ورسائل واتساب.', { p0: n.platform }),
      audience: { kind: 'owner' },
      route: '/admin/settings',
      routeLabel: 'إعدادات المنصة',
      pointsTitle: 'إيه اللي يتخصص',
      points: [
        { term: 'الهوية والنصوص', detail: 'اسم المنصة، والاسم المختصر واللاتيني، والوصف، واسم الفريق، وتوقيع الإدارة، وأسماء البوابتين، واسم المساعد الذكي، ووسيلة التواصل مع المالك.' },
        { term: 'الشعار', detail: 'شعار للوضع الفاتح وشعار اختياري للوضع الداكن، ولو مفيش شعار بيظهر أول حرف من الاسم المختصر.' },
        { term: 'نظام التصميم', detail: 'قوالب ألوان جاهزة أو لون أساسي ولون مميز من اختيارك، وشكل الأسطح، واستدارة الحواف، والخط، والوضع الافتراضي (فاتح أو داكن أو حسب الجهاز)، والتأثيرات الخلفية.' },
      ],
      steps: [
        'عدّل اللي إنت عايزه وتابع النتيجة في «المعاينة المباشرة» قبل ما تحفظ.',
        'النظام بيظبط تباين الألوان تلقائيًا عشان النصوص تفضل مقروءة في الوضعين.',
        'دوس «حفظ التغييرات» — التغيير بيوصل لكل المستخدمين فورًا. وزرار «القيم الافتراضية» بيرجّع الهوية الأصلية في المسودة لحد ما تحفظ.',
      ],
    },
    {
      id: 'portal',
      icon: 'portal',
      title: n.portal,
      summary: 'المكان اللي كل عضو بيتابع منه شغله — بيدخلها بالبريد الإلكتروني المسجّل له في الفريق.',
      audience: { kind: 'members' },
      route: '/portal',
      routeLabel: n.portal,
      stepsTitle: 'رحلة العضو',
      steps: [
        'العضو بيفتح صفحة الدخول ويكتب بريده المسجّل، ويقدر يختار «احفظ تسجيل الدخول على الجهاز ده».',
        'بيشوف مهامه ومواعيدها، ويدوس «ابدأ الشغل» لما يبدأ فيها.',
        'لما يخلّص بيسلّم رابط الشغل (Google Drive أو GitHub مثلًا) وملاحظة باللي عمله، والمهمة بتبقى تحت المراجعة.',
        'بيوصله إشعار لما المهمة تتعتمد أو تحتاج تعديل، ورصيد البونص بيتحدّث قدامه.',
        'بيقرا التقييمات والإعلانات وبيأكّد إنه اطّلع عليها.',
      ],
      tips: [
        'على الموبايل، اسحب الشاشة لتحت عشان تحدّث البيانات.',
      ],
    },
    {
      id: 'apps',
      icon: 'apps',
      title: 'التطبيق والإشعارات',
      summary: 'النظام شغال من أي متصفح، وكمان ينفع يتثبت كتطبيق على الموبايل والكمبيوتر.',
      audience: { kind: 'everyone' },
      points: [
        { term: 'تثبيت من المتصفح', detail: 'من البوابة دوس «تثبيت التطبيق»، أو من قائمة المتصفح اختار «إضافة إلى الشاشة الرئيسية».' },
        { term: 'تطبيق أندرويد (APK)', detail: 'نسخة أندرويد بتتبني بنفس هوية المنصة وبتوصّل الإشعارات على الموبايل.' },
        { term: 'الإشعارات', detail: 'فعّل الإشعارات من البوابة واسمح بيها في المتصفح أو الموبايل، عشان المهام والإعلانات توصل أول بأول.' },
        { term: 'الوضع الداكن', detail: 'بدّل بين الفاتح والداكن من أيقونة الشمس والقمر في الشريط العلوي.' },
      ],
    },
    {
      id: 'security',
      icon: 'security',
      title: 'الأمان والخصوصية',
      summary: 'إزاي النظام بيحمي بيانات الفريق.',
      audience: { kind: 'everyone' },
      points: [
        { term: 'صلاحيات على الخادم', detail: 'كل صلاحية متطبقة في قاعدة البيانات نفسها (RLS)، مش مجرد إخفاء زرار في الشاشة.' },
        { term: 'روابط تسجيل آمنة', detail: 'كل رابط تسجيل لمرة واحدة وليه مدة صلاحية، وبيتقفل تلقائيًا بعد ما يُستخدم.' },
        { term: 'تأكيد قبل أي حذف', detail: 'أي مسح أو إجراء حساس بيطلب تأكيد قبل التنفيذ.' },
        { term: 'المالك محمي', detail: 'إدارة المشرفين وإعدادات المنصة متاحة للمالك بس، وحسابه مينفعش يتمسح.' },
      ],
    },
  ];
  return sections.map((section) => localizeGuideSection(section, n.configured));
}

export function buildGuideFaq(settings: GuideNames): GuideFaq[] {
  const n = names(settings);
  return [
    {
      id: 'admin-missing-section',
      question: 'مشرف مش شايف قسم معين؟',
      answer: 'المالك يفتح له القسم من «إدارة المشرفين» ويحفظ الصلاحيات، والتغيير بيوصل للمشرف خلال نص دقيقة تقريبًا أو أول ما يحدّث الصفحة.',
    },
    {
      id: 'invite-link',
      question: 'العضو بيقول رابط التسجيل مش شغال؟',
      answer: 'الرابط صالح لمرة واحدة ولمدة محددة. ولّد له رابط جديد من صفحة «الأعضاء».',
    },
    {
      id: 'member-login',
      question: translate('العضو مش عارف يدخل {p0}؟', { p0: n.portal }),
      answer: 'اتأكد إن بريده مكتوب صح في بياناته في «الأعضاء»، لأنه بيدخل بنفس البريد بالظبط.',
    },
    {
      id: 'notifications',
      question: 'الإشعارات مش بتوصل؟',
      answer: 'العضو لازم يفعّل الإشعارات من البوابة ويسمح بيها في إعدادات المتصفح أو الموبايل. على الآيفون، الإشعارات بتشتغل بعد تثبيت التطبيق على الشاشة الرئيسية.',
    },
    {
      id: 'undo-approval',
      question: 'اعتمدت مهمة بالغلط؟',
      answer: 'افتح المهمة ودوس «إلغاء الاعتماد»: المهمة هترجع للعضو والنقاط هتتعكس، والسبب هيتسجل في سجله.',
    },
    {
      id: 'reset-identity',
      question: 'عايز أرجّع شكل المنصة الأصلي؟',
      answer: 'من «إعدادات المنصة» دوس «القيم الافتراضية» وبعدها «حفظ التغييرات».',
    },
    {
      id: 'open-source',
      question: translate('ينفع فريق تاني يستخدم النظام اللي {p0} شغالة بيه؟', { p0: n.platform }),
      answer: translate('أيوه. النظام مفتوح المصدر بترخيص {p0} ومن تطوير {p1}، وأي فريق يقدر يركّبه ويخصّص اسمه وشعاره وألوانه من «إعدادات المنصة».', { p0: WASLA_CREDIT.license, p1: WASLA_CREDIT.teamName }),
    },
  ].map(localizeGuideFaq);
}

/** توحيد الكتابة العربية للبحث: التشكيل، الهمزات، التاء المربوطة، الألف المقصورة */
export function normalizeArabic(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/[«»"'.,،:؛!?؟()\-–—]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sectionSearchText(section: GuideSection): string {
  return normalizeArabic([
    section.title,
    section.summary,
    section.routeLabel ?? '',
    section.pointsTitle ?? '',
    section.stepsTitle ?? '',
    ...(section.points ?? []).flatMap((p) => [p.term, p.detail]),
    ...(section.steps ?? []),
    ...(section.tips ?? []),
  ].join(' '));
}

function matches(haystack: string, query: string): boolean {
  const tokens = normalizeArabic(query).split(' ').filter(Boolean);
  return tokens.every((token) => haystack.includes(token));
}

export function filterGuideSections(sections: GuideSection[], query: string): GuideSection[] {
  if (!normalizeArabic(query)) return sections;
  return sections.filter((section) => matches(sectionSearchText(section), query));
}

export function filterGuideFaq(faq: GuideFaq[], query: string): GuideFaq[] {
  if (!normalizeArabic(query)) return faq;
  return faq.filter((item) => matches(normalizeArabic(`${item.question} ${item.answer}`), query));
}

export interface GuideViewer {
  isOwner: boolean;
  permissions: Partial<AdminPermissions> | null | undefined;
}

/** هل الحساب الحالي يقدر يفتح القسم اللي الفقرة بتشرحه؟ */
export function canOpenGuideSection(section: GuideSection, viewer: GuideViewer): boolean {
  const { audience } = section;
  switch (audience.kind) {
    case 'everyone':
      return true;
    case 'members':
      return false;
    case 'owner':
      return viewer.isOwner;
    case 'permission':
      return hasAdminPermission(viewer.permissions, audience.permission, viewer.isOwner);
  }
}

export function audienceLabel(audience: GuideAudience): string {
  switch (audience.kind) {
    case 'everyone':
      return translate('لكل المشرفين');
    case 'members':
      return translate('للأعضاء');
    case 'owner':
      return translate('للمالك فقط');
    case 'permission':
      return translate('حسب صلاحيات المشرف');
  }
}
