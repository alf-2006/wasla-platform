# Admin وصلة

[![فحوصات الجودة والنشر](https://github.com/alf-2006/wasla-platform/actions/workflows/deploy.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/deploy.yml)
[![فحوصات Supabase](https://github.com/alf-2006/wasla-platform/actions/workflows/supabase-ci.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/supabase-ci.yml)
[![حزمة Android](https://github.com/alf-2006/wasla-platform/actions/workflows/build-apk.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/build-apk.yml)
[![ترخيص MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Admin وصلة** منصة عربية أولًا وثنائية اللغة لإدارة فرق التطوع والطلاب: مساحة إدارة، وبوابة أعضاء، وتطبيق PWA، وتطبيق Android اختياري مبني بـ Capacitor.

**الفضل كله في المشروع ده لفريق [وصلة تك (Wasla Tech)](https://waslatech.tech)** — هما اللي فكروا فيه وصمموه وبنوه. والمستودع ده هو الإصدار الرسمي مفتوح المصدر بتاعهم.

[English](README.md)

![لوحة الإدارة بالعربية](docs/screenshots/dashboard-ar.png)
![لوحة الإدارة بالإنجليزية](docs/screenshots/dashboard-en.png)
![مساحة المهام بالعربية](docs/screenshots/tasks-ar.png)
![مساحة الأعضاء بالإنجليزية](docs/screenshots/members-en.png)
![بوابة الأعضاء على الموبايل](docs/screenshots/portal-mobile-ar.png)
![إعدادات المنصة بالعربية](docs/screenshots/settings-ar.png)

## الحالة والاختبارات

المشروع بيتطور بشكل مستمر. الاختبارات الحالية: 216 اختبار وحدة، و53 اختبار أمان، ومجموعة اختبارات قاعدة البيانات وRLS، وأداة فحص آلي للواجهة (axe-core للإتاحة، وفحص الـ overflow والقص عبر 38 مسار، عربي/إنجليزي، فاتح/داكن، وأحجام شاشات متعددة). الـ lint نظيف (`oxlint` بدون تحذيرات).

وضع الديمو ببيانات تجريبية من غير مشروع Supabase موجود في خطة الطريق: [ROADMAP.md](ROADMAP.md).

## إيه اللي موجود؟

- **مساحة الإدارة:** الرئيسية وتحليلات الفرق، دليل الأعضاء، الفرق الداخلية، الإجازات والأعذار، إنشاء المهام ومواعيدها، مراجعة التسليمات ومسار طلب التعديل، نقاط البونص، التقييمات، الترتيب، الملاحظات، الإعلانات، الاستبيانات، مكتبة الموارد، المساعد الذكي، إرسال المهام عبر واتساب، سجل التدقيق، إدارة حسابات المشرفين، وإعدادات المنصة.
- **بوابة الأعضاء:** دخول مرتبط بالجهاز، المهام والتسليمات، الجاهزية، كشوف البونص، التقييمات، الفرق الداخلية وأدوات مسؤول الفريق، الإعلانات، الاستبيانات، الموارد، طلبات الإجازة، الشارات، الشهادات مع التحقق العام عبر QR، ومركز الإشعارات الموحد.
- **التواصل والإشعارات:** إشعارات Push للمتصفح وPWA، إرسال اختياري عبر WhatsApp Cloud API، وجسر QR/جلسة اختياري.
- **تخصيص الهوية:** اسم المنصة والاسم المختصر واسم الفريق واللوجوهات والخطوط والثيمات أو الألوان المولّدة والأسطح واستدارة الزوايا والوضع الافتراضي والتأثيرات وإظهار الوحدات والنصوص الخاصة بالمنصة من صفحة المالك.
- **تجربة عربية أولًا:** العربية RTL افتراضيًا، والإنجليزية LTR من مفتاح اللغة، وتخطيطات متجاوبة، ووضع داكن، واحترام تقليل الحركة، وتجهيز Android عبر Capacitor.
- **حدود أمان واضحة:** Supabase Auth، وRow-Level Security في PostgreSQL، وRPCs مرتبطة بالصلاحيات، وأسرار Edge Functions على الخادم فقط، وجلسات أعضاء مرتبطة بالجهاز، وسجل تدقيق، وتقييد صارم للمصادر في التكاملات.

## التقنيات

- React 19 وReact Router 7
- TypeScript 6 وVite 8
- Tailwind CSS 4
- TanStack Query 5 وZustand 5
- Supabase Auth وPostgreSQL وRLS وRPCs وStorage وEdge Functions
- Capacitor 8 لتطبيق Android
- Lucide React وRecharts وSheetJS و`pdf-lib` وPlaywright وoxlint

ده مشروع React + TypeScript، ومش مشروع Vanilla JavaScript.

## التشغيل السريع

الواجهة موجودة في `frontend/`. الأوامر الخمسة دي بتستخدم السكربتات الموجودة وقالب البيئة المحلي:

```bash
git clone https://github.com/alf-2006/wasla-platform.git && cd wasla-platform/frontend
npm install
cp ../.env.example .env.local
npm run migrate:check
npm run dev
```

حط على الأقل `VITE_SUPABASE_URL` و`VITE_SUPABASE_ANON_KEY` في `frontend/.env.local` قبل فتح الرابط المحلي اللي هيطبعه Vite. باقي متغيرات المتصفح اختيارية لحد ما تفعّل ميزاتها. راجع [`.env.example`](.env.example) و[دليل النشر](docs/DEPLOYMENT.md) للتقسيم الكامل بين متغيرات المتصفح وأسرار Edge Functions ومتغيرات الجسر.

فحوصات مفيدة من داخل `frontend/`:

```bash
npm run lint
npm run test:unit
npm run test:security
npm run ux:guard
```

## المعمارية باختصار

التطبيق React وVite من نوع SPA وبيتخدم من Vercel. البيانات بتعدّي من خلال Supabase Auth وPostgreSQL مع RLS وRPCs وStorage وEdge Functions محددة. بوابة العضو بتستخدم رمز جهاز في RPCs بدل ما تكشف رمز جلسة الخادم. جسر واتساب الاختياري بيشتغل خارج المتصفح، ونفس حزمة الويب ممكن تتغلف بـ Capacitor لتطبيق Android.

راجع [ARCHITECTURE.md](docs/ARCHITECTURE.md) للرسم التخطيطي وخريطة المجلدات وتدفق البيانات والجلسات والصلاحيات. وراجع [DEPLOYMENT.md](docs/DEPLOYMENT.md) للتجهيز الكامل.

## النشر على Vercel

[![النشر باستخدام Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/alf-2006/wasla-platform&root-directory=frontend&framework=vite)

في نشر Vercel خلّي جذر المشروع `frontend`، واستخدم الأمر الموجود `npm run build`، وانشر مجلد `dist`. ظبّط متغيرات المتصفح الآتية:

| المتغير | مطلوب؟ | الاستخدام |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | نعم | رابط مشروع Supabase. |
| `VITE_SUPABASE_ANON_KEY` | نعم | المفتاح العام anon؛ وRLS تظل حد الأمان. |
| `VITE_VAPID_PUBLIC_KEY` | لإشعارات الويب | المفتاح العام للاشتراك في Push. |
| `VITE_WHATSAPP_BRIDGE_URL` | لجسر QR | رابط HTTPS للجسر الاختياري. |
| `BRAND_PACK` | متغير build اختياري | ينسخ حزمة من `frontend/branding/<name>` إلى الـ build. |

متحطّش `SUPABASE_SERVICE_ROLE_KEY` أو `VAPID_PRIVATE_KEY` أو `GROQ_API_KEY` أو أي سر خادم في متغير يبدأ بـ `VITE_`. كل تعليمات Edge Functions وVercel والجسر وAndroid موجودة في [DEPLOYMENT.md](docs/DEPLOYMENT.md).

مشروع Supabase جديد محتاج كمان أول حساب مالك قبل ما أي حد يقدر يدخل على `/admin/login`: اعمل مستخدم Auth للمالك، وبعدين شغّل خطوة التهيئة مرة واحدة من SQL Editor — الخطوة 2 في [DEPLOYMENT.md](docs/DEPLOYMENT.md#2-create-the-first-owner-account).

## التخصيص

مالك النظام يقدر يغيّر هوية المنصة من `/admin/settings` بعد تطبيق هجرة تخصيص المنصة. أصول الـ build والافتراضيات ممكن تتحط في `frontend/branding/<pack-name>` وتتحدد بـ `BRAND_PACK=<pack-name>`؛ الحزمة ممكن تحتوي أيقونات وmanifest ولوجوهات و`brand.json` اختياري بيتراجع قبل الاستخدام. إعدادات التشغيل تفضل مصدر الحقيقة للخادم وEdge Functions.

اقرأ [CUSTOMIZATION.md](docs/CUSTOMIZATION.md) لنموذج الإعدادات وهيكل حزم الهوية وقواعد التحقق وأمثلة النشر.

## تعدد اللغات

النص العربي هو مفتاح الترجمة، والعربية هي اللغة الافتراضية واتجاه RTL. اللغة الإنجليزية بتتحدد وقت التشغيل وبتتحفظ في `wasla_locale_v1`. اتبع طريقة الترجمات المعلّقة وقواعد interpolation ومساعدات الجمع وإرشادات RTL/LTR في [I18N.md](docs/I18N.md).

## المساهمة

اقرأ [CONTRIBUTING.md](CONTRIBUTING.md) قبل فتح Pull Request. شغّل فحوصات الواجهة المناسبة، وخلي هجرات قاعدة البيانات مرتبة وقابلة للمراجعة، ومترفعش ملفات البيئة، ووثّق أي تغيير يؤثر على النشر أو الصلاحيات. حافظ على نسبة الفضل لفريق وصلة تك الموضحة في [ATTRIBUTION.md](docs/ATTRIBUTION.md).

## الأمان

مترفعش أسرار أو بيانات شخصية أو تفاصيل وصول للإنتاج في Issues عامة. اتبع [SECURITY.md](SECURITY.md) للإبلاغ المسؤول ومتطلبات أمان المستودع. مفتاح anon ظاهر في المتصفح عن قصد؛ أما service-role والمفاتيح الخاصة بـ VAPID ومفاتيح الذكاء الاصطناعي وأسرار cron فمش سرية للنشر العام ولازم تفضل على الخادم.

## الترخيص ونسبة الفضل

المشروع مرخّص تحت [MIT License](LICENSE).

**الفضل كله لفريق [وصلة تك (Wasla Tech)](https://waslatech.tech).** منصة Admin وصلة هي مشروعهم: هما اللي جابوا الفكرة، وصمموا التجربة، وبنوا المنصة من الأول للآخر — مساحة الإدارة، وبوابة الأعضاء، وقاعدة البيانات ونموذج الأمان، وتطبيق أندرويد. والمستودع ده هو الإصدار الرسمي مفتوح المصدر بتاع الفريق، وبيتابع صيانته أحمد عيد (ALF) نيابة عن الفريق.

لو استخدمت المشروع ده أو وزعته أو بنيت عليه، حافظ على نسبة الفضل لفريق وصلة تك ورابط المستودع الموجودين في [ATTRIBUTION.md](docs/ATTRIBUTION.md) زي ما هما — الفضل بتاعهم.
