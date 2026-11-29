# حزمة هوية «وصلة تك» (Brand Pack)

الفولدر ده فيه كل اللي يخص هوية وصلة، والكود نفسه بقى محايد:

| الملف | الاستخدام |
| --- | --- |
| `wasla-logo.png` | اللوجو الأساسي (بيتنسخ لـ `/wasla-logo.png` وقت الـ build) |
| `wasla-logo.svg` | علامة الوضع الداكن (بيتنسخ لـ `/wasla-logo.svg` وقت الـ build) |
| `icons/icon-192.png`، `icons/icon-512.png` | أيقونات الـ PWA والـ favicon بتاعة وصلة |
| `manifest.json` | اسم تطبيق الـ PWA وألوانه |
| `brand.json` | بيخلّي هوية وصلة هي «الافتراضي» في الـ build: قبل وصول الإعدادات من الخادم، وفي زر «رجّع الافتراضي»، وفي عنوان `index.html` ووصفه. الملف ده مش بيتنشر |
| `seed.sql` | بيضبط صف `platform_settings` على هوية وصلة (الاسم، والفريق، والتوقيع، والثيم البنفسجي) |

> `brand.json` و`seed.sql` لازم يفضلوا متطابقين، وفيه اختبار في `tests/unit/platformCustomization.test.mjs` بيتأكد من ده.

## التفعيل في نشر وصلة

1. طبّق الهجرة `backend/migrations/0024_platform_customization.sql`، وبعدها شغّل `seed.sql` من SQL Editor.
2. في Vercel، ضيف متغير البيئة `BRAND_PACK=wasla` لبيئة **Production**، واعمل redeploy. ملفات الفولدر ده هتتنسخ فوق `frontend/public` وقت الـ build.
3. في أسرار Edge Functions، اضبط `VAPID_SUBJECT=mailto:dev@wasla.com`، لأن الافتراضي بقى `mailto:admin@example.com`.

> قبل ما المستودع يبقى عام: امسح الفولدر ده (أو انقله لمستودع خاص)، لأنه خاص بوصلة ومش جزء من النسخة المفتوحة.
