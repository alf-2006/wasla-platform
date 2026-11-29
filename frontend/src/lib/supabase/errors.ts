import { translate } from '../../i18n';

// =====================================================
// تحويل أخطاء Supabase إلى رسائل مفهومة للمستخدم.
// الرسائل الفنية تفضل في console فقط ولا تظهر في الواجهة.
// =====================================================
const PERMISSION_RE = /permission|row-level security|rls|42501|forbidden|403/i;
const AUTH_RE = /jwt|token|expired|invalid api key|unauthorized|401|invalid.*session/i;
const NETWORK_RE = /failed to fetch|network|fetch failed|load failed|timeout|timed out|aborted|offline|econn|enotfound/i;
const DUPLICATE_RE = /duplicate key|unique constraint|23505/i;
const RATE_LIMIT_RE = /rate.?limit|too many requests|429/i;
const TECHNICAL_RE = /(?:postgres|postgrest|supabase|edge function|functions?httperror|internal server|syntax error|relation .* does not exist|failed to fetch|networkerror|\b(?:5\d\d|4\d\d)\b|\b(?:PGRST|JWT|SQLSTATE)[A-Z0-9_-]*)/i;
const ARABIC_RE = /[\u0600-\u06ff]/;

const CODE_MESSAGES: Record<string, string> = {
  '23505': 'الإيميل مستخدم قبل كده',
  '23503': 'مينفعش تمسح السجل ده عشان فيه بيانات مرتبطة بيه',
  '42501': 'معندكش صلاحية تعمل الإجراء ده',
  PGRST116: 'مفيش صف مطابق للمعرّف ده',
  PGRST301: 'الجلسة انتهت - سجل دخولك تاني',
  PGRST204: 'الخدمة مش متاحة بالبيانات الحالية. حدّث الصفحة وجرّب تاني.',
  P0001: 'تعذر حفظ البيانات في قاعدة البيانات. راجع المدخلات.',
  ADMIN_APPROVAL_FORBIDDEN: 'الاعتماد للإدارة بس.',
  ADMIN_ADD_FAILED: 'تعذر إضافة المشرف أو تعيين الصلاحيات. حاول مرة أخرى.',
  CREATE_USER_FAILED: 'تعذر إنشاء حساب المشرف. تأكد من صحة البريد وكلمة المرور.',
  ADMIN_DELETE_FAILED: 'معرفناش نحذف حساب الدخول. الحساب ما اتحذفش.',
  ADMIN_LIST_FAILED: 'معرفناش نتحقق من حسابات الإدارة.',
  ADMIN_NOT_FOUND: 'حساب المشرف ده مش موجود.',
  ADMIN_ONLY: 'الإجراء ده متاح للإدارة بس.',
  ADMIN_USER_NOT_FOUND: 'الحساب لازم يسجل في النظام قبل إضافته كمشرف.',
  ALREADY_ADMIN: 'الحساب مضاف للإدارة بالفعل.',
  ALREADY_APPROVED: 'التسليم ده اتعتمد قبل كده، والنقاط مش هتتحسب تاني.',
  DEVICE_CONFLICT: 'الحساب ده مفتوح على جهاز تاني. اخرج منه هناك وجرّب تاني.',
  DEVICE_REQUIRED: 'رمز الجهاز مش صحيح. سجّل دخولك تاني.',
  INVALID_DEVICE_TOKEN: 'رمز الجهاز غير صالح. سجّل دخولك تاني.',
  INVALID_MEMBER_SESSION: 'جلسة العضو غير صالحة. سجّل دخولك تاني.',
  SESSION_EXPIRED: 'جلسة الجهاز انتهت أو لم تعد صالحة. سجّل الدخول من جديد.',
  INVALID_BONUS: 'البونص لازم يكون من 0 لـ 50.',
  INVALID_BONUS_REQUEST: 'بيانات تعديل البونص غير صالحة.',
  BONUS_REASON_REQUIRED: 'اكتب سبباً من 3 إلى 500 حرف.',
  BONUS_STATE_UNCHANGED: 'حالة البونص اتغيرت قبل تنفيذ الطلب. حدّث البيانات وجرّب تاني.',
  BONUS_AUDIT_IMMUTABLE: 'سجل التغييرات محفوظ ولا يمكن تعديله أو حذفه.',
  BONUS_RPC_REQUIRED: 'غيّر حالة البونص من شاشة تقييم العضو.',
  RANKING_PERMISSION_REQUIRED: 'معندكش صلاحية ترتيب الفريق لتعديل البونص غير المحدود.',
  INVALID_EMAIL: 'اكتب بريد إلكتروني صحيح.',
  INVALID_ID: 'المعرّف مش صحيح.',
  INVALID_MEMBER_ID: 'معرّف العضو مش صحيح.',
  INVALID_PERMISSIONS: 'اختار صلاحية صحيحة لكل قسم.',
  INVALID_NOTE: 'الملاحظة طويلة أوي — أقصى حاجة 2000 حرف.',
  INVALID_STATUS: 'مينفعش تغيّر حالة المهمة للحالة دي من البوابة.',
  INVALID_SUBSCRIPTION: 'بيانات الاشتراك مش صحيحة.',
  INVALID_TASK_ID: 'معرّف المهمة مش صحيح.',
  INVALID_URL: 'رابط التسليم لازم يبدأ بـ http:// أو https://.',
  INVALID_VALUE: 'قيمة الجاهزية مش صحيحة.',
  INVITE_CREATED_GRANT_FAILED: 'اتعمل الحساب لكن منح الصلاحية ما اكتملش. أعد المحاولة من إدارة المشرفين.',
  INVITE_SEND_FAILED: 'معرفناش نبعت الدعوة. اتأكد من إعداد بريد Supabase وجرّب تاني.',
  MEMBER_NOT_FOUND: 'العضو ده مش موجود.',
  NOT_ASSIGNED: 'العضو ده مش متكلّف بالمهمة دي.',
  OWNER_IMMUTABLE: 'مينفعش حذف أو تخفيض صلاحيات مالك النظام.',
  OWNER_ONLY: 'إدارة حسابات المشرفين متاحة للمالك الأساسي فقط.',
  TASK_NOT_FOUND: 'المهمة دي مش موجودة.',
  SERVER_CONFIG: 'إعداد خدمة الدعوات مش مكتمل على الخادم.',
  UNAUTHORIZED: 'بيانات الدخول مش مطابقة. راجعها وجرّب تاني.',
  INVALID_MEMBER_INFO_VALUE: 'قيمة الحقل غير صالحة.',
  INVALID_MEMBER_INFO: 'البيانات المدخلة غير صالحة.',
  REQUIRED_MEMBER_INFO_MISSING: 'يرجى إكمال الحقول المطلوبة.',
  UNKNOWN_MEMBER_INFO_FIELD: 'بعض الحقول المطلوبة لم تعد متاحة.',
  EMAIL_EXISTS: 'البريد الإلكتروني ده مسجّل بالفعل في الفريق.',
  EMAIL_ALREADY_EXISTS: 'البريد الإلكتروني ده مسجّل بالفعل في الفريق.',
  ALREADY_USED: 'رابط التسجيل ده تم استخدامه بالفعل.',
  INVALID_OR_EXPIRED_INVITE: 'رابط التسجيل غير صالح أو انتهت صلاحيته أو تم استخدامه بالفعل.',
  INVALID_NAME: 'يرجى كتابة الاسم الكامل بشكل صحيح.',
  INVALID_INVITE_TOKEN: 'رمز الدعوة غير صالح أو غير مكتمل.',
  INVALID_SETTINGS: 'بيانات إعدادات المنصة غير صالحة.',
  INVALID_SETTING_KEY: 'في إعداد مش مدعوم في نسخة قاعدة البيانات الحالية. حدّث الهجرات وجرّب تاني.',
  INVALID_SETTING_VALUE: 'قيمة أحد إعدادات المنصة غير صالحة. راجع الحقول وجرّب تاني.',
  INVALID_PROFILE_PATCH: 'بيانات تعديل الملف الشخصي غير صالحة.',
  READ_ONLY_PROFILE_FIELD: 'الحقل ده للقراءة فقط ولا يمكن تعديله من البوابة.',
  INVALID_PROFILE_KEY: 'بعض الحقول غير مسموح بتعديلها من البوابة.',
  INVALID_PROFILE_VALUE: 'راجع بيانات الملف الشخصي وحدود طول النصوص.',
  INVALID_PHONE: 'اكتب رقم هاتف مصري صحيحاً أو اتركه فارغاً.',
  INVALID_CUSTOM_FIELDS: 'بيانات الحقول الإضافية غير صالحة.',
  UNKNOWN_CUSTOM_FIELD: 'بعض الحقول الإضافية لم تعد متاحة. حدّث الصفحة.',
  REQUIRED_CUSTOM_FIELD: 'أكمل الحقول الإضافية المطلوبة.',
  INVALID_CUSTOM_FIELD_VALUE: 'راجع نوع وقيمة الحقول الإضافية.',
};

function readError(raw: unknown): { message: string; code?: string; status?: number } {
  if (raw instanceof Error) {
    const value = raw as Error & { code?: unknown; status?: unknown; statusCode?: unknown };
    return {
      message: raw.message || '',
      code: typeof value.code === 'string' ? value.code : undefined,
      status: typeof value.status === 'number' ? value.status : typeof value.statusCode === 'number' ? value.statusCode : undefined,
    };
  }
  if (raw && typeof raw === 'object') {
    const value = raw as { message?: unknown; code?: unknown; status?: unknown; statusCode?: unknown };
    return {
      message: typeof value.message === 'string' ? value.message : '',
      code: typeof value.code === 'string' ? value.code : undefined,
      status: typeof value.status === 'number' ? value.status : typeof value.statusCode === 'number' ? value.statusCode : undefined,
    };
  }
  return { message: '' };
}

function extractCode(message: string, explicitCode?: string): string | undefined {
  const messageCode = message.match(/\b(PGRST\d+|[A-Z][A-Z0-9_]{3,}|\d{5}):/)?.[1];
  if (messageCode) return messageCode;
  if (explicitCode && (CODE_MESSAGES[explicitCode] || /^[A-Z][A-Z0-9_]{3,}$/.test(explicitCode))) return explicitCode;
  return undefined;
}

function isEdgeFunctionError(raw: unknown, message: string, status?: number): boolean {
  const name = raw instanceof Error ? raw.name : '';
  return /functions?httperror|edge function/i.test(`${name} ${message}`) || (typeof status === 'number' && status >= 500);
}

function localizedFallback(fallback: string): string {
  return fallback && !TECHNICAL_RE.test(fallback) ? translate(fallback) : translate('حصلت مشكلة غير متوقعة');
}

/** Return a safe Error for UI code while preserving known backend codes for session logic. */
export function toAppError(raw: unknown, fallback: string): Error {
  const { message, code: explicitCode, status } = readError(raw);
  const code = extractCode(message, explicitCode);
  let userMessage: string;

  if (code && CODE_MESSAGES[code]) {
    userMessage = CODE_MESSAGES[code];
  } else if (status === 429 || RATE_LIMIT_RE.test(message)) {
    userMessage = 'الطلبات كتير دلوقتي. استنى لحظة وجرّب تاني.';
  } else if (isEdgeFunctionError(raw, message, status)) {
    userMessage = 'الخدمة مش متاحة دلوقتي. جرّب تاني بعد شوية.';
  } else if (NETWORK_RE.test(message)) {
    userMessage = 'معرفناش نتصل بالخادم. اتأكد من اتصالك بالإنترنت وجرّب تاني.';
  } else if (AUTH_RE.test(message)) {
    userMessage = 'الجلسة انتهت أو بيانات الدخول مش صحيحة. سجل دخولك تاني.';
  } else if (PERMISSION_RE.test(message)) {
    userMessage = 'معندكش صلاحية تعمل الإجراء ده. اتأكد إنك داخل بحساب إداري.';
  } else if (DUPLICATE_RE.test(message)) {
    userMessage = 'البيانات دي موجودة قبل كده. حدّث الصفحة وجرّب تاني.';
  } else if (message && ARABIC_RE.test(message) && !TECHNICAL_RE.test(message)) {
    userMessage = message.replace(/^[A-Z][A-Z0-9_]{3,}:\s*/, '').trim();
  } else {
    userMessage = localizedFallback(fallback);
  }

  const err = new Error(translate(userMessage));
  if (code) Object.assign(err, { code });
  return err;
}
