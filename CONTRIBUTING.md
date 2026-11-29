# Contributing to Admin وصلة

شكرًا لمساهمتك في **Admin وصلة**. المشروع مفتوح المصدر بترخيص MIT، والعربية هي اللغة الافتراضية للواجهة مع دعم كامل للإنجليزية. اقرأ هذا الملف قبل فتح Issue أو Pull Request.

## قبل ما تبدأ | Before you start

- راجع [مدونة قواعد السلوك](CODE_OF_CONDUCT.md) و[سياسة الأمان](SECURITY.md).
- ابحث في الـ Issues المفتوحة قبل إنشاء Issue جديدة.
- لا تضع أسرارًا أو بيانات أعضاء حقيقية في الكود، الاختبارات، اللقطات، أو سجلات CI.
- التزم بحدود المهمة/الـ work package عند العمل بالتوازي، ولا تعدّل ملفات يملكها مسار آخر بلا تنسيق.

## إعداد المشروع محليًا | Local setup

المتطلبات: Node.js 22 أو أحدث، npm، وGit. يحتاج تشغيل Supabase الفعلي إلى إعداد محلي منفصل؛ اختبارات الواجهة تستخدم mocks ولا تحتاج اتصالًا بقاعدة الإنتاج.

```sh
git clone https://github.com/alf-2006/wasla-platform.git
cd wasla-platform
grep '^VITE_' .env.example > frontend/.env.local
# املأ القيم العامة/المحلية في frontend/.env.local فقط؛ لا تحفظ أسرارًا في Git
cd frontend
npm install
npm run lint
npx tsc -b --noEmit
npm run test:unit
npm run test:security
npm run ux:guard
```

لا ترفع ملفات البيئة إلى المستودع. انسخ `frontend/.env.production.example` إلى `frontend/.env.production` محليًا (أو اضبط المتغيرات في منصة الاستضافة)؛ الملفات الحقيقية مستبعدة من Git. القيم العامة `VITE_*` فقط هي المسموح بها، وممنوع أي مفتاح service role أو سر خادم.

## الفروع والـ commits | Branches and commits

سمِّ الفرع بصيغة قصيرة تصف التغيير، مثل:

- `feat/member-filters`
- `fix/mobile-overflow`
- `docs/contributing-guide`
- `chore/ci-gitleaks`

استخدم [Conventional Commits](https://www.conventionalcommits.org/) باللغة الإنجليزية، مثل `feat(tasks): add team targeting` أو `fix(auth): preserve focus on errors`. اجعل كل commit صغيرًا وقابلًا للمراجعة، واربطه بالـ Issue عند الحاجة.

## الفحوص المطلوبة | Required checks

شغّل كل الأوامر التالية من `frontend/` قبل فتح PR. يجب أن تنجح بدون أخطاء:

```sh
npx tsc -b --noEmit
npm run lint
npm run test:unit
npm run test:security
node ../tests/verify-wasla-attribution.mjs
npm run ux:guard
```

لأي تغيير في الواجهة، شغّل أيضًا `scripts/ux-mock-audit.mjs` على اللقطات المطلوبة: العربية والإنجليزية، الوضع الفاتح والداكن، الهاتف وسطح المكتب. راجع اللقطات فعليًا وتأكد من عدم وجود overflow أو أهداف لمس أصغر من 44×44px أو مخالفات axe. لا ترفع لقطات مؤقتة أو ملفات تقارير محلية إلى المستودع.

```sh
UX_BASE_URL=http://127.0.0.1:5241 \
UX_OUT=/tmp/wasla-ux-audit \
UX_VIEWPORTS=390x844,1440x900 \
UX_LOCALE=en \
UX_SCHEME=dark \
node scripts/ux-mock-audit.mjs
```

## العربية، RTL، وإمكانية الوصول | Arabic, RTL, and accessibility

- صمّم RTL أولًا؛ استخدم الخصائص والأدوات المنطقية (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`) بدل `left` و`right`.
- اختبر اتجاهي RTL وLTR، ولا تضف حلول قلب محلية للأيقونات الاتجاهية؛ النظام العام يتولى ذلك.
- كل نص جديد يمر عبر `translate('المفتاح العربي')` أو `t()` من `useLocale()`. راجع [دليل الترجمة](docs/I18N.md)، وأضف ترجمة إنجليزية للمفاتيح الجديدة في ملف pending الخاص بمسار عملك بدل تعديل `en.json` مباشرة.
- استخدم عناصر HTML دلالية، أسماء واضحة للحقول والحوار، focus ظاهر، وترتيب لوحة مفاتيح منطقي. حافظ على هدف لمس لا يقل عن 44×44px، وعلى دعم الوضع الداكن و`prefers-reduced-motion`.
- يجب أن يكون لكل صفحة عنوان `h1` واحد، ولكل صورة مهمة نص بديل، ولكل زر/رابط اسم وصولي يطابق النص الظاهر.

## فتح Issue أو Pull Request

اختر نموذج Issue المناسب: bug، feature، أو translation. اذكر خطوات إعادة المشكلة، البيئة، اللغة/الاتجاه، ولقطات آمنة إن كانت مفيدة. في الـ PR اشرح المشكلة والحل، أرفق الاختبارات التي شغلتها، واذكر أي نقطة مؤجلة بوضوح. اجعل الـ PR مركزًا على هدف واحد.

للمساهمين الجدد، ابحث عن الوسمين `good first issue` و`help wanted`. إذا لم تكن متأكدًا من نقطة البداية، اترك تعليقًا على الـ Issue قبل تنفيذ تغيير كبير.

---

# English

Thank you for contributing to **Admin وصلة**. This MIT-licensed project is Arabic-first and supports English. Please read the [Code of Conduct](CODE_OF_CONDUCT.md) and [Security Policy](SECURITY.md) before opening an issue or pull request.

## Local setup

You need Node.js 22+, npm, and Git. Real Supabase access is not required for the mocked UI checks.

```sh
git clone https://github.com/alf-2006/wasla-platform.git
cd wasla-platform
grep '^VITE_' .env.example > frontend/.env.local
# Put local values in frontend/.env.local; never commit secrets
cd frontend
npm install
npm run lint
npx tsc -b --noEmit
npm run test:unit
npm run test:security
npm run ux:guard
```

Environment files are never committed. Copy `frontend/.env.production.example` to `frontend/.env.production` for local production builds, or configure the same variables in your hosting provider. Both `.env.production` and `.env.local` are ignored by Git. Never add a service-role key or server secret to a Vite environment file.

## Branches and commits

Use a short descriptive branch name, for example `feat/member-filters`, `fix/mobile-overflow`, `docs/contributing-guide`, or `chore/ci-gitleaks`. Use English [Conventional Commits](https://www.conventionalcommits.org/), such as `feat(tasks): add team targeting` or `fix(auth): preserve focus on errors`. Keep commits focused and easy to review.

## Required checks

Run these commands from `frontend/` before opening a PR:

```sh
npx tsc -b --noEmit
npm run lint
npm run test:unit
npm run test:security
node ../tests/verify-wasla-attribution.mjs
npm run ux:guard
```

For UI changes, also run the mocked UX audit for Arabic and English, light and dark mode, and mobile and desktop viewports. Inspect the generated screenshots and report for overflow, targets below 44×44px, console errors, and axe violations. Do not commit temporary screenshots or reports.

## RTL, LTR, and accessibility

Build RTL-first and use logical CSS utilities/properties (`ms-*`, `me-*`, `ps-*`, `pe-*`, `start-*`, `end-*`, `text-start`, `text-end`) rather than physical left/right rules. Test both directions. Directional Lucide icons are mirrored by the global rule; do not add local flip hacks.

Route every new user-facing string through `translate('Arabic source')` or `t()` from `useLocale()`. Follow the [internationalization guide](docs/I18N.md), and add English values to the relevant pending translation file instead of editing `en.json` directly. Use semantic HTML, visible focus, labelled controls/dialogs, keyboard support, 44×44px minimum touch targets, dark-mode tokens, and reduced-motion support. Each page should have exactly one `h1`.

## Issues and pull requests

Use the bug, feature, or translation issue form. Include reproduction steps, environment, locale/direction, and safe screenshots where useful. In a PR, describe the problem and solution, list the checks you ran, and call out anything deferred. Keep one focused goal per PR.

New contributors can start with issues labelled `good first issue` or `help wanted`. If a change is broad, comment on the issue before starting implementation.
