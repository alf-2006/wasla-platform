## Summary | الملخص

<!-- What problem does this PR solve? Keep the change focused. -->

## Changes | التغييرات

-

## Validation | الفحوص

- [ ] `npx tsc -b --noEmit`
- [ ] `npm run lint`
- [ ] `npm run test:unit`
- [ ] `npm run test:security`
- [ ] `node ../tests/verify-wasla-attribution.mjs`
- [ ] `npm run ux:guard`
- [ ] UI mock audit run when applicable (Arabic + English, light + dark, mobile + desktop)

## Accessibility and i18n | الوصول والترجمة

- [ ] RTL and LTR were checked when this PR changes UI.
- [ ] New user-facing strings use `translate()`/`t()` and pending English translations are included when needed.
- [ ] Controls have labels, visible focus, keyboard support, and touch targets of at least 44×44px.
- [ ] Dark mode and reduced-motion behavior remain correct.

## Security and data | الأمان والبيانات

- [ ] No secrets, tokens, or real personal data are included.
- [ ] Supabase/RLS/API behavior is unchanged or explicitly described.
- [ ] I did not add a server secret to a `VITE_*` variable.

## Notes for reviewers | ملاحظات للمراجعين

<!-- Mention migration needs, screenshots, known limitations, or follow-up work. -->
