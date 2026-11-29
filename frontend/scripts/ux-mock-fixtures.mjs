const iso = (days = 0, hour = 10) => {
  const d = new Date('2026-11-21T00:00:00+02:00');
  d.setDate(d.getDate() + days);
  d.setHours(hour, 0, 0, 0);
  return d.toISOString();
};

export const ADMIN_USER = {
  id: '11111111-2222-4333-8444-555555555555',
  aud: 'authenticated',
  role: 'authenticated',
  email: 'owner@wasla.test',
  user_metadata: { full_name: 'محمود عبدالسلام' },
  app_metadata: { provider: 'email', providers: ['email'] },
  created_at: iso(-180),
  updated_at: iso(-2),
};

const governorates = ['القاهرة', 'الجيزة', 'الإسكندرية', 'القليوبية', 'المنوفية', 'الدقهلية', 'الشرقية', 'البحيرة', 'أسيوط', 'سوهاج'];
const names = [
  'أحمد محمد السيد', 'سارة أحمد إبراهيم', 'محمد علاء الدين', 'نورهان محمود عبدالعزيز',
  'يوسف خالد حسن', 'منة الله سامح', 'عمر شريف مصطفى', 'آية وليد فوزي',
  'عبدالرحمن أشرف', 'جنى حمدي صابر', 'مصطفى طارق', 'ملك إيهاب زكي',
  'علياء عبدالفتاح', 'حسنين رجب', 'ريم محمد فتحي', 'إسلام راضي',
  'سلمى عبدالرحيم', 'كريم أحمد عبدالمقصود', 'عبدالله ياسر', 'بسملة عاطف',
  'عبدالملك محمود عبدالحميد محمد', 'ميار-سارة إبراهيم حسن',
];
const emails = [
  'ahmed.elsayed@example.test', 'sara.ibrahim@example.test', 'alaa.mo@example.test', 'norhan.abdelaziz@example.test',
  'youssef.khaled@example.test', 'menna.samah@example.test', 'omar.sherif@example.test', 'aya.walid@example.test',
  'abdelrahman.ashraf@example.test', 'jana.saber@example.test', 'mostafa.tarek@example.test', 'malak.ehab@example.test',
  'alia.abdelfattah@example.test', 'hassan.ragab@example.test', 'reem.fathy@example.test', 'eslam.rady@example.test',
  'salma.abdelrahim@example.test', 'karim.abdelmaksoud@example.test', 'abdullah.yasser@example.test', 'basmala.atif@example.test',
  'abdelmalek.mahmoud.abdelhamid.longname@example.test', 'mayar.sara.ibrahim.very-long@example.test',
];

export const MEMBERS = names.map((full_name, index) => ({
  id: index + 1,
  created_at: iso(-150 + index * 3),
  email: emails[index],
  full_name,
  completion_rank: [74, 68, 62, 59, 55, 51, 46, 42, 39, 34, 31, 27, 24, 21, 18, 15, 12, 9, 6, 4, 2, 0][index],
  team_notes: index % 4 === 0 ? 'متابعة أسبوعية وتطوير مهارات التواصل.' : index % 5 === 0 ? 'متاح لمهام الميديا والتوثيق.' : null,
  residence: governorates[index % governorates.length],
  work_conditions: ['متفرغ', 'جزئي', 'طالب'][index % 3],
  bio: index % 3 === 0 ? 'مهتم بالتقنية وبناء المنتجات الرقمية والعمل الجماعي.' : index % 3 === 1 ? 'بحب أتعلم وأحوّل الأفكار لحلول عملية.' : null,
  phone: `010${String(10000000 + index * 37129).slice(-8)}`,
  device: index % 4 === 0 ? 'لاب توب' : index % 4 === 1 ? 'كمبيوتر مكتبي' : index % 4 === 2 ? 'الاثنان' : 'لاب توب',
  gender: index % 3 === 0 ? 'ذكر' : 'أنثى',
  meeting_attendance: ['منتظم', 'متوسط', 'يحتاج متابعة'][index % 3],
  work_status: ['نشط', 'متوقف مؤقتاً', 'متاح'][index % 3],
  can_go_alexandria: index % 3 !== 1,
  bonus_infinite: index === 2 || index === 12,
  session_token: null,
  custom_fields: { '1': ['حاسبات', 'تجارة', 'هندسة', 'إعلام'][index % 4], '2': index % 2 === 0 ? 'نعم' : 'لا' },
  push_subscription: null,
}));

const assigned = (ids) => ids.map(String);
const trackingFor = (ids, statuses) => Object.fromEntries(ids.map((id, i) => [String(id), {
  status: statuses[i % statuses.length],
  note: statuses[i % statuses.length] === 'under_review' ? 'التسليم جاهز للمراجعة، راجع التفاصيل المرفقة.' : statuses[i % statuses.length] === 'revision_requested' ? 'محتاجين تحسين العناوين وإضافة مصدرين.' : '',
  submission_url: statuses[i % statuses.length] === 'under_review' || statuses[i % statuses.length] === 'approved' ? `https://example.com/submission/${id}` : '',
  updated_at: iso(-i - 1, 12),
  bonus_awarded: statuses[i % statuses.length] === 'approved' ? 10 : 0,
}]));

export const TASKS = [
  { id: 101, created_at: iso(-18), title: 'تحضير ملخص اجتماع الأسبوع', description: 'اكتب ملخصاً منظماً لأهم القرارات والنقاط المفتوحة مع روابط الملفات.', has_deadline: true, deadline_date: iso(-2, 23), assigned_to: 'ALL', tracking: trackingFor(MEMBERS.map(m => m.id), ['approved', 'under_review', 'in_progress', 'pending', 'revision_requested']), bonus_points: 10 },
  { id: 102, created_at: iso(-15), title: 'مراجعة صفحة الهبوط', description: 'راجع النصوص وتجربة الاستخدام على الهاتف وسجل 5 ملاحظات قابلة للتنفيذ.', has_deadline: true, deadline_date: iso(3, 18), assigned_to: assigned([1, 3, 7, 11, 18]), tracking: trackingFor([1, 3, 7, 11, 18], ['under_review', 'in_progress', 'pending', 'approved', 'revision_requested']), bonus_points: 15 },
  { id: 103, created_at: iso(-13), title: 'تصميم منشورات الحملة الجديدة', description: 'ثلاثة اقتراحات بصرية متناسقة مع هوية المنصة، مع نسخ مناسبة للموبايل.', has_deadline: true, deadline_date: iso(6, 12), assigned_to: assigned([2, 4, 8, 15]), tracking: trackingFor([2, 4, 8, 15], ['approved', 'approved', 'under_review', 'pending']), bonus_points: 20 },
  { id: 104, created_at: iso(-10), title: 'تجهيز تقرير أرقام الأعضاء', description: 'اجمع الإحصائيات الأساسية ووضح التغيرات المهمة مقارنة بالشهر السابق.', has_deadline: false, deadline_date: null, assigned_to: assigned([5, 6, 10]), tracking: trackingFor([5, 6, 10], ['in_progress', 'pending', 'revision_requested']), bonus_points: 8 },
  { id: 105, created_at: iso(-8), title: 'تسجيل فيديو تعريفي قصير', description: 'فيديو رأسي مدته من 30 إلى 60 ثانية يشرح فكرة الفريق.', has_deadline: true, deadline_date: iso(-1, 17), assigned_to: assigned([9, 12, 14, 20]), tracking: trackingFor([9, 12, 14, 20], ['revision_requested', 'under_review', 'approved', 'pending']), bonus_points: 25 },
  { id: 106, created_at: iso(-7), title: 'تدقيق محتوى دليل البداية', description: 'راجع الدليل بالعربية المصرية واقترح تحسينات على التسلسل والوضوح.', has_deadline: true, deadline_date: iso(1, 15), assigned_to: assigned([13, 16, 17, 21]), tracking: trackingFor([13, 16, 17, 21], ['pending', 'in_progress', 'under_review', 'approved']), bonus_points: 12 },
  { id: 107, created_at: iso(-5), title: 'تنظيم ملفات الفريق على Drive', description: 'أعد تسمية الملفات وطبّق هيكل المجلدات المتفق عليه.', has_deadline: false, deadline_date: null, assigned_to: assigned([22]), tracking: trackingFor([22], ['in_progress']), bonus_points: 5 },
  { id: 108, created_at: iso(-4), title: 'مقارنة أدوات إدارة المهام', description: 'قارن بين ثلاث أدوات من حيث السعر وسهولة الاستخدام ودعم العربية.', has_deadline: true, deadline_date: iso(10, 20), assigned_to: assigned([1, 6, 19]), tracking: trackingFor([1, 6, 19], ['pending', 'pending', 'in_progress']), bonus_points: 7 },
  { id: 109, created_at: iso(-3), title: '[[WASLA_EVAL]] تقييم الالتزام وجودة التسليم', description: JSON.stringify({ __wasla_eval: true, member_id: 3, grade: 'excellent', points: 8, feedback: 'التزام ممتاز وجودة ثابتة.', evaluator_name: 'محمود عبدالسلام', bonus_note_id: 401 }), has_deadline: false, deadline_date: null, assigned_to: ['3'], tracking: trackingFor([3], ['approved']), bonus_points: 0 },
  { id: 110, created_at: iso(-2), title: '[[WASLA_ANN]]#501 تذكير اجتماع الفريق', description: JSON.stringify({ __wasla_ann: true, ann_id: 501, title: 'تذكير اجتماع الفريق', content: 'الاجتماع القادم يوم الثلاثاء الساعة 7 مساءً. جهزوا تحديثاتكم القصيرة.', priority: 'normal', expires_at: null, created_at: iso(-2) }), has_deadline: false, deadline_date: null, assigned_to: 'ALL', tracking: trackingFor([1, 2, 3], ['pending', 'under_review', 'approved']), bonus_points: 0 },
  { id: 111, created_at: iso(-1), title: 'تحديث قائمة المهام المتكررة', description: 'راجع المهام المتكررة وحدد ما يحتاج أتمتة أو تبسيط.', has_deadline: true, deadline_date: iso(14, 18), assigned_to: 'ALL', tracking: trackingFor(MEMBERS.map(m => m.id), ['pending']), bonus_points: 3 },
  { id: 112, created_at: iso(0), title: 'اقتراح فكرة لنشاط اجتماعي', description: 'اكتب اقتراحاً عملياً لنشاط يناسب أعضاء الفريق في المحافظات المختلفة.', has_deadline: true, deadline_date: iso(5, 18), assigned_to: assigned([4, 8, 17]), tracking: trackingFor([4, 8, 17], ['pending', 'in_progress', 'under_review']), bonus_points: 6 },
];

export const NOTES = [
  { id: 301, created_at: iso(-1), text: '[B:+12] إنجاز ممتاز في تسليم ملخص الاجتماع في الموعد.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-20', target_member_id: 1, target_name: MEMBERS[0].full_name, source_task_id: 101, source_member_id: 1 },
  { id: 302, created_at: iso(-2), text: '[B:+8] متابعة جيدة وتعاون واضح مع الفريق.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-19', target_member_id: 3, target_name: MEMBERS[2].full_name, source_task_id: null, source_member_id: null },
  { id: 303, created_at: iso(-4), text: '[B:-3] نحتاج الالتزام بموعد رفع الملفات.', author: 'سلمى حسن', author_role: 'Admin', date: '2026-11-17', target_member_id: 7, target_name: MEMBERS[6].full_name, source_task_id: null, source_member_id: null },
  { id: 304, created_at: iso(-5), text: 'ملاحظة عامة: نستخدم قناة #updates لكل المستجدات المهمة.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-16', target_member_id: null, target_name: null, source_task_id: null, source_member_id: null },
  { id: 305, created_at: iso(-7), text: '[B:+15] مبادرة ممتازة في تنظيم ملفات الفريق.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-14', target_member_id: 22, target_name: MEMBERS[21].full_name, source_task_id: 107, source_member_id: 22 },
  { id: 306, created_at: iso(-9), text: 'اتفقنا على مراجعة التقدم كل يوم خميس.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-12', target_member_id: null, target_name: null, source_task_id: null, source_member_id: null },
  { id: 307, created_at: iso(-11), text: '[B:+5] تحسن واضح في جودة التسليم.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-10', target_member_id: 12, target_name: MEMBERS[11].full_name, source_task_id: null, source_member_id: null },
  { id: 308, created_at: iso(-13), text: '[B:+10] شغل قوي في مراجعة المحتوى.', author: 'محمود عبدالسلام', author_role: 'Admin', date: '2026-11-08', target_member_id: 16, target_name: MEMBERS[15].full_name, source_task_id: null, source_member_id: null },
];

export const ANNOUNCEMENTS = [
  { id: 501, created_at: iso(-2), title: 'تذكير اجتماع الفريق', content: 'الاجتماع القادم يوم الثلاثاء الساعة 7 مساءً. جهزوا تحديثاتكم القصيرة.', target_audience: { type: 'all' }, priority: 'normal', send_push: true, send_whatsapp: false, whatsapp_sent_at: null, whatsapp_sent_count: 0, whatsapp_errors: [], expires_at: null, is_active: true, created_by: ADMIN_USER.id, read_receipts: { '2': { read_at: iso(-1) } } },
  { id: 502, created_at: iso(-4), title: 'مهم: تحديث سياسة تسليم الملفات', content: 'من فضلكم استخدموا أسماء ملفات واضحة وارفعوا النسخة النهائية داخل مجلد التسليم.', target_audience: { type: 'all' }, priority: 'high', send_push: true, send_whatsapp: true, whatsapp_sent_at: iso(-3), whatsapp_sent_count: 18, whatsapp_errors: [], expires_at: iso(12), is_active: true, created_by: ADMIN_USER.id, read_receipts: {} },
  { id: 503, created_at: iso(-8), title: 'فرصة مشاركة في تنظيم النشاط', content: 'محتاجين متطوعين من الإسكندرية والقاهرة للمساعدة في التنظيم والتوثيق.', target_audience: { type: 'specific', member_ids: [1, 4, 8, 15] }, priority: 'low', send_push: false, send_whatsapp: false, whatsapp_sent_at: null, whatsapp_sent_count: 0, whatsapp_errors: [], expires_at: iso(5), is_active: true, created_by: ADMIN_USER.id, read_receipts: { '1': { dismissed_at: iso(-6) } } },
  { id: 504, created_at: iso(-12), title: 'عاجل: تحديث بيانات التواصل', content: 'لو رقمك أو بريدك اتغير، حدّث بياناتك من خلال الإدارة قبل نهاية اليوم.', target_audience: { type: 'specific', member_ids: [2, 3, 5, 9, 12] }, priority: 'urgent', send_push: true, send_whatsapp: true, whatsapp_sent_at: null, whatsapp_sent_count: 0, whatsapp_errors: ['عضو اختار عدم استقبال الرسائل'], expires_at: iso(-1), is_active: false, created_by: ADMIN_USER.id, read_receipts: {} },
];

export const EVALUATIONS = [
  { id: 601, created_at: iso(-1), member_id: 1, title: 'الالتزام بالمواعيد', grade: 'excellent', points: 10, feedback: 'تسليم منظم وفي الموعد مع توضيح كل النقاط.', evaluator_name: 'محمود عبدالسلام', bonus_note_id: 301, viewed_at: null, read_at: null, created_by: ADMIN_USER.id },
  { id: 602, created_at: iso(-3), member_id: 3, title: 'جودة التنفيذ', grade: 'very_good', points: 8, feedback: 'جودة قوية وتعاون ممتاز، استمر بنفس الإيقاع.', evaluator_name: 'محمود عبدالسلام', bonus_note_id: 302, viewed_at: iso(-2), read_at: iso(-2), created_by: ADMIN_USER.id },
  { id: 603, created_at: iso(-5), member_id: 7, title: 'متابعة المهام', grade: 'needs_improvement', points: -3, feedback: 'محتاجين التزاماً أكبر بموعد تحديث الحالة.', evaluator_name: 'محمود عبدالسلام', bonus_note_id: 303, viewed_at: null, read_at: null, created_by: ADMIN_USER.id },
  { id: 604, created_at: iso(-7), member_id: 12, title: 'المبادرة والتعاون', grade: 'good', points: 5, feedback: 'مبادرة لطيفة في مساعدة باقي الأعضاء.', evaluator_name: 'سلمى حسن', bonus_note_id: 307, viewed_at: iso(-6), read_at: null, created_by: ADMIN_USER.id },
  { id: 605, created_at: iso(-10), member_id: 16, title: 'تقدم الشهر', grade: 'warning', points: 0, feedback: 'مراجعة قصيرة لنقاط التحسين للشهر القادم.', evaluator_name: 'محمود عبدالسلام', bonus_note_id: null, viewed_at: iso(-8), read_at: iso(-8), created_by: ADMIN_USER.id },
];

export const INTERNAL_TEAMS = [
  { id: 701, name: 'تيم الهارد', description: 'تطوير الأدوات والأنظمة والمهام التقنية.', lead_member_id: 1, created_at: iso(-60), updated_at: iso(-5), created_by: ADMIN_USER.id },
  { id: 702, name: 'تيم السوفت', description: 'المحتوى والتواصل وإدارة المجتمع.', lead_member_id: null, created_at: iso(-52), updated_at: iso(-4), created_by: ADMIN_USER.id },
  { id: 703, name: 'تيم الميديا', description: 'التصميم والتصوير والفيديو والتوثيق.', lead_member_id: 8, created_at: iso(-40), updated_at: iso(-3), created_by: ADMIN_USER.id },
];
export const INTERNAL_TEAM_MEMBERS = [
  { team_id: 701, member_id: 1, added_at: iso(-59) }, { team_id: 701, member_id: 3, added_at: iso(-58) }, { team_id: 701, member_id: 7, added_at: iso(-57) }, { team_id: 701, member_id: 18, added_at: iso(-50) },
  { team_id: 702, member_id: 2, added_at: iso(-51) }, { team_id: 702, member_id: 4, added_at: iso(-50) }, { team_id: 702, member_id: 12, added_at: iso(-49) }, { team_id: 702, member_id: 18, added_at: iso(-45) },
  { team_id: 703, member_id: 8, added_at: iso(-39) }, { team_id: 703, member_id: 9, added_at: iso(-38) }, { team_id: 703, member_id: 14, added_at: iso(-37) }, { team_id: 703, member_id: 20, added_at: iso(-36) },
];

// استهداف فرق داخلية (هجرة 0026): شارات الفرق في المهام والإعلانات والبوابة
const TASK_TEAM_TARGETS = { 103: [703], 108: [701, 702], 111: [701] };
for (const task of TASKS) task.target_team_ids = TASK_TEAM_TARGETS[task.id] || [];
const teamNames = (ids) => INTERNAL_TEAMS.filter((team) => ids.includes(team.id)).map((team) => team.name);
for (const announcement of ANNOUNCEMENTS) {
  if (announcement.id === 503) announcement.target_audience = { type: 'specific', member_ids: [2, 4, 12, 18], team_ids: [702] };
}
export const MEMBER_CUSTOM_FIELDS = [
  { id: 1, label: 'التخصص الدراسي', field_type: 'select', options: ['حاسبات', 'تجارة', 'هندسة', 'إعلام'], placeholder: 'اختار تخصصك', show_in_card: true, is_required: false, is_active: true, sort_order: 1, created_at: iso(-90), updated_at: iso(-10) },
  { id: 2, label: 'متاح للتدريب الصيفي؟', field_type: 'yes_no', options: [], placeholder: '', show_in_card: true, is_required: false, is_active: true, sort_order: 2, created_at: iso(-90), updated_at: iso(-10) },
  { id: 3, label: 'رابط الأعمال السابقة', field_type: 'short_text', options: [], placeholder: 'https://…', show_in_card: false, is_required: false, is_active: true, sort_order: 3, created_at: iso(-85), updated_at: iso(-10) },
];
export const PLATFORM_SETTINGS = {
  platform_name: 'وصلة', short_name: 'وصلة', team_name: 'فريق وصلة', tagline: 'إدارة الفريق بوضوح', admin_portal_label: 'لوحة الإدارة', member_portal_label: 'بوابة العضو', assistant_name: 'مساعد وصلة', admin_signature: 'محمود عبدالسلام', owner_contact: 'owner@wasla.test', footer_text: 'وصلة © 2026', default_theme: 'light', primary_color: '#6d28d9', accent_color: '#f59e0b', brand_font: 'Cairo', logo_url: null, logo_dark_url: null,
};

export const WHATSAPP_SETTINGS = { id: 1, enabled: true, updated_at: iso(-2), updated_by: ADMIN_USER.id };
export const ADMIN_ACCOUNTS = [{ user_id: ADMIN_USER.id, email: ADMIN_USER.email, role: 'owner', created_at: iso(-180), created_by: null, permissions: { dashboard: true, members: true, tasks: true, evaluations: true, ranking: true, notes: true, announcements: true, whatsapp: true, ai_assistant: true, member_info: true } }];

// V4 fixtures are deliberately anchored to 2026-11-21 in iso() so screenshots and
// browser demo mode show the same useful story on every run.
export const LEAVE_REQUESTS = [
  { id: 901, member_id: 1, member_name: MEMBERS[0].full_name, member_email: MEMBERS[0].email, team_names: ['تيم الهارد'], leave_type: 'medical', start_date: '2026-11-20', end_date: '2026-11-24', reason: 'راحة قصيرة بعد وعكة صحية بسيطة، والعودة يوم الثلاثاء.', status: 'approved', reviewed_by_name: 'محمود عبدالسلام', review_note: 'سلامتك يا أحمد، ربنا يعافيك.', reviewed_at: iso(-1, 9), created_at: iso(-2, 18), is_active_now: true, can_review: true },
  { id: 902, member_id: 3, member_name: MEMBERS[2].full_name, member_email: MEMBERS[2].email, team_names: ['تيم الهارد'], leave_type: 'exam', start_date: '2026-11-25', end_date: '2026-11-29', reason: 'امتحانات منتصف الترم ومحتاج وقت للمذاكرة.', status: 'pending', reviewed_by_name: '', review_note: '', reviewed_at: null, created_at: iso(-1, 14), is_active_now: false, can_review: true },
  { id: 903, member_id: 7, member_name: MEMBERS[6].full_name, member_email: MEMBERS[6].email, team_names: ['تيم الهارد'], leave_type: 'personal', start_date: '2026-11-15', end_date: '2026-11-16', reason: 'ظرف عائلي طارئ احتاج يومين للمتابعة.', status: 'rejected', reviewed_by_name: 'محمود عبدالسلام', review_note: 'خلينا ننسّق الموعد مع قائد الفريق الأول.', reviewed_at: iso(-5, 16), created_at: iso(-8, 11), is_active_now: false, can_review: true },
  { id: 904, member_id: 12, member_name: MEMBERS[11].full_name, member_email: MEMBERS[11].email, team_names: ['تيم السوفت'], leave_type: 'travel', start_date: '2026-11-10', end_date: '2026-11-12', reason: 'سفر عائلي مخطط له من بدري.', status: 'approved', reviewed_by_name: 'محمود عبدالسلام', review_note: 'مقبول، نورتينا بعد الرجوع.', reviewed_at: iso(-12, 10), created_at: iso(-14, 13), is_active_now: false, can_review: true },
];
export const ACTIVE_LEAVES = LEAVE_REQUESTS.filter((request) => request.is_active_now).map(({ member_id, leave_type, start_date, end_date }) => ({ member_id, leave_type, start_date, end_date }));
const pollOption = (id, label, sort_order, vote_count, pct, voters = []) => ({ id, label, sort_order, vote_count, pct, voters });
export const POLLS = [
  { id: 1001, title: 'إيه أول أولوية للفريق الشهر الجاي؟', description: 'صوّت على الاتجاه اللي يساعدنا نركّز وقتنا ومجهودنا.', allow_multiple: false, is_anonymous: false, target_scope: 'all', target_teams: [], status: 'open', is_effective_open: true, closes_at: iso(7, 20), created_by_name: 'محمود عبدالسلام', created_at: iso(-2, 12), total_targeted: 21, total_voted: 8, options: [pollOption(1101, 'تحسين توثيق المهام', 1, 4, 50, [{ id: 2, full_name: MEMBERS[1].full_name }]), pollOption(1102, 'لقاء تدريبي قصير', 2, 3, 37.5), pollOption(1103, 'نشاط اجتماعي للفريق', 3, 1, 12.5)], non_voters: MEMBERS.slice(8, 13).map((m) => ({ id: m.id, full_name: m.full_name, email: m.email, phone: m.phone, on_approved_leave: false })) },
  { id: 1002, title: 'اختيار موضوع جلسة تيم الهارد', description: 'اختاروا الموضوع الأكثر فائدة في الاجتماع القادم.', allow_multiple: true, is_anonymous: true, target_scope: 'teams', target_teams: [{ id: 701, name: 'تيم الهارد' }], status: 'open', is_effective_open: true, closes_at: iso(4, 18), created_by_name: 'محمود عبدالسلام', created_at: iso(-1, 16), total_targeted: 4, total_voted: 2, options: [pollOption(1111, 'مراجعة الكود', 1, 1, 50), pollOption(1112, 'تنظيم الأولويات', 2, 1, 50), pollOption(1113, 'أدوات الأتمتة', 3, 0, 0)], non_voters: [3, 7].map((id) => ({ id, full_name: memberFor(id)?.full_name || '', email: memberFor(id)?.email, phone: memberFor(id)?.phone, on_approved_leave: false })) },
  { id: 1003, title: 'تقييم تجربة لوحة المهام', description: 'استبيان مقفول للاطلاع على النتائج وتوثيق ما اتفقنا عليه.', allow_multiple: false, is_anonymous: false, target_scope: 'teams', target_teams: [{ id: 703, name: 'تيم الميديا' }], status: 'closed', is_effective_open: false, closes_at: iso(-4, 18), created_by_name: 'محمود عبدالسلام', created_at: iso(-10, 10), total_targeted: 4, total_voted: 4, options: [pollOption(1121, 'ممتازة', 1, 2, 50, [{ id: 8, full_name: MEMBERS[7].full_name }]), pollOption(1122, 'جيدة وتحتاج تحسينات', 2, 2, 50)], non_voters: [] },
];
export const RESOURCES = [
  { id: 1201, team_id: null, title: 'دليل بداية العضو الجديد', description: 'خطوات بسيطة لفهم طريقة الشغل، القنوات، وتسليم المهام.', category: 'guide', resource_type: 'link', url: 'https://example.com/wasla/getting-started', storage_path: null, file_name: null, mime_type: null, file_size_bytes: null, is_pinned: true, created_by_name: 'محمود عبدالسلام', created_at: iso(-15, 10), updated_at: iso(-3, 10), internal_teams: null },
  { id: 1202, team_id: 701, title: 'قالب مراجعة التسليم', description: 'قائمة مراجعة مختصرة تساعد قائد الفريق قبل اعتماد أي تسليم.', category: 'template', resource_type: 'file', url: null, storage_path: 'teams/701/review-checklist.md', file_name: 'قائمة-مراجعة-التسليم.md', mime_type: 'text/markdown', file_size_bytes: 18432, is_pinned: true, created_by_name: 'أحمد محمد السيد', created_at: iso(-12, 14), updated_at: iso(-4, 15), internal_teams: { name: 'تيم الهارد' } },
  { id: 1203, team_id: 701, title: 'لوحة ترتيب أولويات الفريق', description: 'رابط عملي لتجميع البنود ومتابعة ما تم إنجازه أسبوعياً.', category: 'tool', resource_type: 'link', url: 'https://example.com/wasla/team-priorities', storage_path: null, file_name: null, mime_type: null, file_size_bytes: null, is_pinned: false, created_by_name: 'محمود عبدالسلام', created_at: iso(-7, 11), updated_at: iso(-7, 11), internal_teams: { name: 'تيم الهارد' } },
  { id: 1204, team_id: 702, title: 'إرشادات كتابة المحتوى', description: 'نصائح سريعة لنبرة وصلة وأسلوب الكتابة بالعربي المصري.', category: 'guide', resource_type: 'file', url: null, storage_path: 'teams/702/content-guide.pdf', file_name: 'إرشادات-المحتوى.pdf', mime_type: 'application/pdf', file_size_bytes: 248832, is_pinned: false, created_by_name: 'سارة أحمد إبراهيم', created_at: iso(-5, 13), updated_at: iso(-5, 13), internal_teams: { name: 'تيم السوفت' } },
];
export const CERTIFICATES = [
  { id: 1301, verification_code: 'WSL-202611-A1B2C3D4', member_id: 1, member_name: MEMBERS[0].full_name, rank_title: 'صانع الأثر في الفريق', period_label: 'نوفمبر 2026', citation: 'تقديراً للالتزام بالمواعيد والمبادرة في مساعدة أعضاء الفريق.', template_theme: 'royal', signature_label: 'إدارة وصلة', issued_by_name: 'محمود عبدالسلام', sent_via_whatsapp: true, whatsapp_campaign_id: 77, created_at: iso(-3, 17) },
  { id: 1302, verification_code: 'WSL-202610-E5F6G7H8', member_id: 3, member_name: MEMBERS[2].full_name, rank_title: 'مساهم متميز', period_label: 'أكتوبر 2026', citation: 'لجودة التنفيذ والتعاون الواضح في مهام الفريق.', template_theme: 'emerald', signature_label: 'إدارة وصلة', issued_by_name: 'محمود عبدالسلام', sent_via_whatsapp: false, whatsapp_campaign_id: null, created_at: iso(-28, 15) },
];
const BADGE_DEFINITIONS = [
  ['on_time_champion', 'ملتزم بلا تأخير', 'On-Time Champion', 'أتمّ 5 مهام معتمدة بموعد نهائي دون أي تأخير.', 'Completed 5+ deadlined approved tasks with zero late submissions.', 'clock-check', 'gold', 10],
  ['first_submitter', 'أول مسلّم', 'First Responder', 'كان أول من يسلّم في 3 مهام جماعية على الأقل.', 'First team member to submit on at least 3 multi-assignee tasks.', 'zap', 'gold', 20],
  ['bonus_hunter', 'صائد البونص', 'Bonus Hunter', 'جمع رصيداً صافياً لا يقل عن 50 نقطة بونص.', 'Accumulated at least 50 net bonus points in the ledger.', 'trophy', 'gold', 50],
  ['evaluation_star', 'نجم التقييم', 'Evaluation Star', 'حقق متوسط تقييمات رسمية مميزاً عبر تقييمين على الأقل.', 'Maintained a strong average across two or more formal evaluations.', 'star', 'platinum', 60],
  ['active_voter', 'صوت الفريق', 'Active Voice', 'شارك برأيه في استبيانات وتصويتات الفريق.', 'Participated in team polls and quick votes.', 'vote', 'bronze', 70],
  ['hall_of_famer', 'وسام الشرف', 'Hall of Fame', 'حصل على شهادة تقدير رسمية معتمدة.', 'Awarded an official verified certificate of appreciation.', 'award', 'silver', 80],
].map(([code, title_ar, title_en, description_ar, description_en, icon, tier, sort_order], index) => ({ code, title_ar, title_en, description_ar, description_en, icon, tier, sort_order, earned: index < 4 || index === 5, earned_at: index < 4 || index === 5 ? iso(-index - 1, 11) : null, metadata: { fixture: true } }));
export const NOTIFICATIONS = [
  { notification_key: 'poll:1001', kind: 'poll_open', title: 'تصويت جديد: إيه أول أولوية للفريق الشهر الجاي؟', body: 'صوّت على الاتجاه اللي يساعدنا نركّز وقتنا ومجهودنا.', created_at: iso(-2, 12), is_read: false, action_tab: 'polls', target_id: 1001, priority: 'high' },
  { notification_key: 'eval:602', kind: 'evaluation', title: 'تقييم جديد: جودة التنفيذ', body: 'جودة قوية وتعاون ممتاز، استمر بنفس الإيقاع.', created_at: iso(-3, 12), is_read: false, action_tab: 'evaluations', target_id: 602, priority: 'normal' },
  { notification_key: 'leave:901:approved', kind: 'leave_decision', title: 'تمت الموافقة على طلب الإجازة', body: 'فترة الإجازة المعتمدة: 2026-11-20 إلى 2026-11-24.', created_at: iso(-1, 9), is_read: true, action_tab: 'leaves', target_id: 901, priority: 'high' },
  { notification_key: 'cert:1301', kind: 'certificate_issued', title: 'شهادة تقدير جديدة: صانع الأثر في الفريق', body: 'مبروك! شهادتك الرسمية جاهزة للتحميل.', created_at: iso(-3, 17), is_read: false, action_tab: 'certificates', target_id: 1301, priority: 'high' },
];
export const TEAM_ANALYTICS = [
  { team_id: 701, team_name: 'تيم الهارد', lead_member_id: 1, lead_name: MEMBERS[0].full_name, member_count: 4, active_member_count: 4, on_leave_count: 1, total_assignments: 18, approved_assignments: 12, approval_rate: 66.7, on_time_submissions: 9, late_submissions: 3, on_time_rate: 75, total_revisions: 4, avg_revisions_per_task: 0.22, team_bonus_total: 86, avg_bonus_per_member: 21.5, evaluations_count: 3, avg_evaluation_score: 78.3 },
  { team_id: 703, team_name: 'تيم الميديا', lead_member_id: 8, lead_name: MEMBERS[7].full_name, member_count: 4, active_member_count: 4, on_leave_count: 0, total_assignments: 15, approved_assignments: 11, approval_rate: 73.3, on_time_submissions: 10, late_submissions: 1, on_time_rate: 90.9, total_revisions: 2, avg_revisions_per_task: 0.13, team_bonus_total: 92, avg_bonus_per_member: 23, evaluations_count: 4, avg_evaluation_score: 82.5 },
  { team_id: 702, team_name: 'تيم السوفت', lead_member_id: null, lead_name: '', member_count: 4, active_member_count: 4, on_leave_count: 1, total_assignments: 14, approved_assignments: 9, approval_rate: 64.3, on_time_submissions: 7, late_submissions: 2, on_time_rate: 77.8, total_revisions: 3, avg_revisions_per_task: 0.21, team_bonus_total: 64, avg_bonus_per_member: 16, evaluations_count: 3, avg_evaluation_score: 75 },
];
export const BONUS_STATEMENTS = [
  { id: 1401, created_at: iso(-14, 10), points: 15, running_balance: 15, reason: 'اعتماد تسليم مراجعة صفحة الهبوط', source_type: 'task_approval', source_task_id: 102, task_title: TASKS[1].title, source_evaluation_id: null, evaluation_title: null, author_name: 'محمود عبدالسلام', author_role: 'owner' },
  { id: 1402, created_at: iso(-10, 14), points: 10, running_balance: 25, reason: 'تقييم الالتزام وجودة التسليم', source_type: 'evaluation', source_task_id: null, task_title: null, source_evaluation_id: 601, evaluation_title: EVALUATIONS[0].title, author_name: 'محمود عبدالسلام', author_role: 'owner' },
  { id: 1403, created_at: iso(-5, 16), points: 12, running_balance: 37, reason: 'اعتماد تنظيم ملفات الفريق', source_type: 'task_approval', source_task_id: 107, task_title: TASKS[6].title, source_evaluation_id: null, evaluation_title: null, author_name: 'محمود عبدالسلام', author_role: 'owner' },
  { id: 1404, created_at: iso(-2, 11), points: 8, running_balance: 45, reason: 'تقييم جودة التنفيذ', source_type: 'evaluation', source_task_id: null, task_title: null, source_evaluation_id: 602, evaluation_title: EVALUATIONS[1].title, author_name: 'محمود عبدالسلام', author_role: 'owner' },
];
export const AUDIT_LOGS = [
  { id: 1501, occurred_at: iso(-1, 16), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'polls', action: 'create_poll', target_type: 'poll', target_id: '1001', target_label: POLLS[0].title, summary: 'إنشاء تصويت جديد: إيه أول أولوية للفريق الشهر الجاي؟', metadata: { scope: 'all', options_count: 3 } },
  { id: 1502, occurred_at: iso(-2, 12), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'resources', action: 'create_resource', target_type: 'team_resource', target_id: '1201', target_label: RESOURCES[0].title, summary: 'إضافة مورد جديد في مكتبة الموارد', metadata: { resource_type: 'link', team_id: null } },
  { id: 1503, occurred_at: iso(-3, 17), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'certificates', action: 'issue_certificate', target_type: 'member_certificate', target_id: '1301', target_label: MEMBERS[0].full_name, summary: 'إصدار شهادة تقدير للعضو أحمد محمد السيد', metadata: { member_id: 1, verification_code: CERTIFICATES[0].verification_code } },
  { id: 1504, occurred_at: iso(-4, 10), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'leaves', action: 'approve_leave_request', target_type: 'leave_request', target_id: '901', target_label: MEMBERS[0].full_name, summary: 'اعتماد طلب إجازة للعضو أحمد محمد السيد', metadata: { decision: 'approved', leave_type: 'medical' } },
  { id: 1505, occurred_at: iso(-5, 15), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'evaluations', action: 'create_evaluation', target_type: 'evaluation', target_id: '601', target_label: MEMBERS[0].full_name, summary: 'إضافة تقييم أداء جديد', metadata: { points: 10, grade: 'excellent' } },
  { id: 1506, occurred_at: iso(-7, 11), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'teams', action: 'update_team', target_type: 'internal_team', target_id: '701', target_label: 'تيم الهارد', summary: 'تحديث بيانات الفريق الداخلي', metadata: { member_count: 4 } },
  { id: 1507, occurred_at: iso(-9, 13), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'bonus', action: 'bonus.added', target_type: 'member', target_id: '1', target_label: MEMBERS[0].full_name, summary: 'إضافة بونص للعضو أحمد محمد السيد', metadata: { points: 12 } },
  { id: 1508, occurred_at: iso(-12, 9), actor_user_id: ADMIN_USER.id, actor_member_id: null, actor_email: ADMIN_USER.email, actor_role: 'owner', category: 'members', action: 'member.updated', target_type: 'member', target_id: '3', target_label: MEMBERS[2].full_name, summary: 'تحديث بيانات العضو محمد علاء الدين', metadata: { changed_fields: ['work_status'] } },
];
export const MEMBER_PROFILE = { ...MEMBERS[0], full_name: MEMBERS[0].full_name, phone: MEMBERS[0].phone, custom_fields: { ...MEMBERS[0].custom_fields } };
export const TEAM_LEAD_OVERVIEW = {
  teams: [{ id: 701, name: 'تيم الهارد', description: INTERNAL_TEAMS[0].description, members: [1, 3, 7, 18].map((id) => ({ ...memberFor(id), is_lead: id === 1, bonus_total: id === 1 ? 45 : 20 + id })), tasks: TASKS.filter((task) => task.target_team_ids?.includes(701) || task.assigned_to === 'ALL').filter((task) => !task.title.startsWith('[[WASLA_')).slice(0, 5).map((task) => ({ ...task, team_exclusive: task.target_team_ids?.length === 1 && task.target_team_ids[0] === 701 })), evaluations: EVALUATIONS.filter((evaluation) => [1, 3, 7, 18].includes(evaluation.member_id)), announcements: [ANNOUNCEMENTS[0]].map(({ id, title, content, priority, created_at, created_by }) => ({ id, title, content, priority, created_at, created_by })) }],
};

export const ALL_ROWS = {
  members: MEMBERS,
  tasks: TASKS,
  notes: NOTES,
  announcements: ANNOUNCEMENTS,
  member_evaluations: EVALUATIONS,
  internal_teams: INTERNAL_TEAMS,
  internal_team_members: INTERNAL_TEAM_MEMBERS,
  team_resources: RESOURCES,
  member_custom_fields: MEMBER_CUSTOM_FIELDS,
  whatsapp_settings: [WHATSAPP_SETTINGS],
  admin_accounts: ADMIN_ACCOUNTS,
  member_info_fields: MEMBER_CUSTOM_FIELDS,
  member_info_submissions: [],
  member_device_sessions: [],
  member_infinite_bonus_events: [],
  member_registration_invites: [{ id: 801, token_hash: 'mock-token', note: 'دعوة تجريبية', expires_at: iso(30), used_at: null, registered_member_id: null, is_revoked: false, created_by: ADMIN_USER.id, created_at: iso(-1) }],
};

export function memberFor(id) { return MEMBERS.find((m) => Number(m.id) === Number(id)) || MEMBERS[0]; }
export function memberTeams(id) {
  return INTERNAL_TEAMS.filter((team) => INTERNAL_TEAM_MEMBERS.some((row) => row.team_id === team.id && row.member_id === Number(id))).map((team) => ({
    team_id: team.id, name: team.name, description: team.description, is_lead: team.lead_member_id === Number(id), lead_name: team.lead_member_id ? memberFor(team.lead_member_id).full_name : null, member_count: INTERNAL_TEAM_MEMBERS.filter((row) => row.team_id === team.id).length,
  }));
}
export function tasksForMember(id) {
  const n = Number(id);
  return TASKS.filter((task) => task.title.startsWith('[[WASLA_') || task.assigned_to === 'ALL' || (Array.isArray(task.assigned_to) && task.assigned_to.map(Number).includes(n))).map((task) => ({ ...task, tracking: task.tracking || {}, team_names: teamNames(task.target_team_ids || []) }));
}
export function announcementsForMember(id) {
  const n = Number(id);
  return ANNOUNCEMENTS.filter((a) => a.is_active && (!a.expires_at || new Date(a.expires_at) > new Date()) && (a.target_audience.type === 'all' || a.target_audience.member_ids.includes(n))).map((a) => ({ id: a.id, created_at: a.created_at, title: a.title, content: a.content, priority: a.priority, is_read: Boolean(a.read_receipts[String(n)]?.read_at), is_dismissed: Boolean(a.read_receipts[String(n)]?.dismissed_at) }));
}
export function leavesForMember(id) { return LEAVE_REQUESTS.filter((request) => request.member_id === Number(id)); }
export function pollsForMember(id) {
  const n = Number(id);
  return POLLS.filter((poll) => poll.target_scope === 'all' || poll.target_teams.some((team) => INTERNAL_TEAM_MEMBERS.some((row) => row.team_id === team.id && row.member_id === n) || INTERNAL_TEAMS.some((teamRow) => teamRow.id === team.id && teamRow.lead_member_id === n))).map((poll) => {
    const voted = poll.id === 1002 ? [1111] : [];
    return { ...poll, my_option_ids: voted, has_voted: voted.length > 0, options: poll.options.map(({ voters: _voters, ...option }) => option) };
  });
}
export function resourcesForMember(id) {
  const n = Number(id);
  return RESOURCES.filter((resource) => resource.team_id === null || INTERNAL_TEAM_MEMBERS.some((row) => row.team_id === resource.team_id && row.member_id === n) || INTERNAL_TEAMS.some((team) => team.id === resource.team_id && team.lead_member_id === n)).map(({ internal_teams, ...resource }) => ({ ...resource, team_name: resource.team_id === null ? null : (internal_teams?.name ?? null) }));
}
function teamLeadLeaveRows(teamId) {
  const memberIds = INTERNAL_TEAM_MEMBERS.filter((row) => row.team_id === teamId).map((row) => row.member_id);
  return LEAVE_REQUESTS.filter((request) => memberIds.includes(request.member_id));
}
function teamLeadPollRows(teamId) { return POLLS.filter((poll) => poll.target_teams.some((team) => team.id === teamId)).map(({ non_voters, target_teams: _targetTeams, ...poll }) => ({ ...poll, can_manage: true, total_targeted: 4, total_voted: poll.total_voted, non_voters, options: poll.options.map(({ voters: _voters, pct: _pct, ...option }) => option) })); }
export function rpcFixture(fn, body = {}) {
  const memberId = Number(body.p_member_id || body.member_id || 1);
  switch (fn) {
    case 'get_admin_access': return { data: { is_admin: true, is_owner: true, role: 'owner', email: ADMIN_USER.email, permissions: ADMIN_ACCOUNTS[0].permissions }, error: null };
    case 'admin_list_accounts': return { data: ADMIN_ACCOUNTS, error: null };
    case 'get_platform_settings': return { data: [PLATFORM_SETTINGS], error: null };
    case 'lookup_member_by_email': { const member = MEMBERS.find((m) => m.email.toLowerCase() === String(body.p_email || '').toLowerCase()); return { data: member ? { ...member, session_token: null } : null, error: null }; }
    case 'get_member_tasks': return { data: tasksForMember(memberId), error: null };
    case 'get_member_bonus_total': return { data: NOTES.filter((n) => n.target_member_id === memberId).reduce((sum, n) => sum + (Number(n.text.match(/\[B:([+-]?\d+)\]/)?.[1] || 0)), 0), error: null };
    case 'get_member_bonus_infinite': return { data: Boolean(memberFor(memberId).bonus_infinite), error: null };
    case 'get_member_internal_teams': return { data: memberTeams(memberId), error: null };
    case 'get_member_evaluations': return { data: EVALUATIONS.filter((e) => e.member_id === memberId), error: null };
    case 'get_member_announcements': return { data: announcementsForMember(memberId), error: null };
    case 'get_member_leave_requests': return { data: leavesForMember(memberId), error: null };
    case 'admin_get_leave_requests': return { data: body.p_status ? LEAVE_REQUESTS.filter((request) => request.status === body.p_status) : LEAVE_REQUESTS, error: null };
    case 'get_active_leaves': return { data: ACTIVE_LEAVES, error: null };
    case 'team_lead_get_leave_requests': return { data: teamLeadLeaveRows(Number(body.p_team_id)), error: null };
    case 'admin_review_leave_request': case 'team_lead_review_leave_request': return { data: LEAVE_REQUESTS.find((request) => request.id === Number(body.p_request_id)) || LEAVE_REQUESTS[0], error: null };
    case 'get_admin_polls': return { data: POLLS, error: null };
    case 'get_member_polls': return { data: pollsForMember(memberId), error: null };
    case 'team_lead_get_polls': return { data: teamLeadPollRows(Number(body.p_team_id)), error: null };
    case 'get_member_resources': return { data: resourcesForMember(memberId), error: null };
    case 'get_member_certificates': return { data: CERTIFICATES.filter((certificate) => certificate.member_id === memberId), error: null };
    case 'get_admin_certificates': return { data: body.p_member_id ? CERTIFICATES.filter((certificate) => certificate.member_id === Number(body.p_member_id)) : CERTIFICATES, error: null };
    case 'get_member_badges': return { data: BADGE_DEFINITIONS, error: null };
    case 'get_all_member_badges': return { data: BADGE_DEFINITIONS.filter((badge) => badge.earned).map((badge) => ({ member_id: 1, ...badge })), error: null };
    case 'get_member_notifications': return { data: NOTIFICATIONS, error: null };
    case 'get_team_analytics': return { data: TEAM_ANALYTICS, error: null };
    case 'get_member_bonus_statement': return { data: memberId === 1 ? BONUS_STATEMENTS : [], error: null };
    case 'get_admin_audit_logs': return { data: { total: AUDIT_LOGS.length, rows: AUDIT_LOGS }, error: null };
    case 'get_member_self_profile': return { data: { profile: MEMBER_PROFILE, custom_fields: MEMBER_CUSTOM_FIELDS }, error: null };
    case 'update_member_self_profile': return { data: { ...MEMBER_PROFILE, ...body.p_patch }, error: null };
    case 'get_team_lead_overview': return { data: TEAM_LEAD_OVERVIEW, error: null };
    case 'get_member_nudges': return { data: [], error: null };
    case 'get_announcement_stats': return { data: { total_recipients: 22, read_count: 9, dismissed_count: 2, pending_count: 11, viewed_count: 14 }, error: null };
    case 'get_announcement_details': return { data: MEMBERS.slice(0, 8).map((m, i) => ({ member_id: m.id, full_name: m.full_name, email: m.email, viewed_at: i % 2 ? iso(-1) : null, last_viewed_at: i % 2 ? iso(-1) : null, view_count: i % 3 + 1, read_at: i % 2 ? iso(-1) : null, dismissed_at: i === 3 ? iso(-1) : null })), error: null };
    case 'get_member_info_form': return { data: { fields: MEMBER_CUSTOM_FIELDS, submissions: [] }, error: null };
    case 'admin_save_internal_team': return { data: Number(body.p_team_id || 704), error: null };
    case 'admin_set_member_internal_teams': return { data: true, error: null };
    case 'admin_update_permissions': return { data: true, error: null };
    case 'approve_task_submission': return { data: { bonus_awarded: Number(body.p_bonus || 0), total_bonus: 42, completion_rank: 88 }, error: null };
    case 'revoke_task_approval': return { data: { task_id: body.p_task_id, member_id: body.p_member_id, status: 'revision_requested', completion_rank: 74, rank_reversed: 5, bonus_reversed: 5 }, error: null };
    case 'admin_add_member_rating': return { data: 999, error: null };
    case 'set_member_bonus_infinite': return { data: true, error: null };
    case 'submit_task_status': case 'update_member_readiness': case 'mark_announcement_read': case 'mark_announcement_viewed': case 'dismiss_announcement': case 'mark_member_evaluation_read': case 'logout_member_device': case 'save_push_subscription': case 'submit_leave_request': case 'cancel_leave_request': case 'cast_poll_vote': case 'admin_set_poll_status': case 'admin_delete_poll': case 'team_lead_close_poll': case 'mark_member_notifications_read': case 'mark_member_nudge_read': case 'team_lead_delete_resource': return { data: true, error: null };
    case 'admin_upsert_resource': case 'team_lead_upsert_resource': return { data: RESOURCES[0], error: null };
    case 'admin_delete_resource': return { data: null, error: null };
    case 'admin_create_poll': case 'team_lead_create_poll': return { data: 1099, error: null };
    case 'team_lead_create_task': return { data: { id: 1199, title: String(body.p_title || 'مهمة الفريق'), team_id: Number(body.p_team_id || 701), assigned_count: 3 }, error: null };
    case 'team_lead_create_evaluation': case 'team_lead_add_evaluation': case 'team_lead_create_announcement': case 'team_lead_request_task_revision': case 'team_lead_approve_task_submission': case 'team_lead_revoke_task_approval': return { data: true, error: null };
    case 'get_team_lead_submission_history': return { data: [{ id: 1601, task_id: Number(body.p_task_id || 102), member_id: Number(body.p_target_member_id || 3), round_number: 1, event_type: 'submitted', actor_type: 'member', actor_name: memberFor(Number(body.p_target_member_id || 3)).full_name, submission_url: 'https://example.com/submission/102', message: 'تم رفع التسليم للمراجعة.', created_at: iso(-2, 13) }], error: null };
    case 'team_lead_nudge_members': return { data: { sent: Number(body.p_target_member_ids?.length || 1), skipped_rate_limited: 0 }, error: null };
    case 'get_my_admin_permissions': case 'has_admin_permission': return { data: true, error: null };
    case 'create_member_invite': return { data: { id: 802, token: 'mock-invite-token', expires_at: iso(30) }, error: null };
    default: return { data: null, error: null };
  }
}
