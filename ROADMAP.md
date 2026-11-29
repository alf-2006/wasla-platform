# Roadmap

This roadmap is indicative, not a commitment. Priorities change with contributor capacity and owner feedback. Items marked **help wanted** are good starting points for new contributors; open an issue before starting large work.

## Next

- **Demo mode without a backend (help wanted).** A fixture-only mode (`npm run dev:demo`) that boots the full UI with in-memory data so anyone can evaluate the project without a Supabase project.
- **Email OTP for member login.** Member sign-in currently relies on email plus a device-bound token; adding a one-time-code step would remove the "know the email = sign in" risk. Tracked as a known limitation in [SECURITY.md](SECURITY.md).
- **Modals and drawers in the audit matrix.** Extend the UI audit harness to open dialogs and sheets in dark mode and English, not just full pages.

## Later

- **Performance budget in CI.** Fail the build when the main bundle or Lighthouse score regresses beyond a threshold.
- **Screen-reader walkthroughs.** Documented manual NVDA/VoiceOver passes for the admin workspace and member portal.
- **English translation coverage check.** Report untranslated strings as part of CI.
- **Docker / self-host guide.** A compose file for the frontend, the optional WhatsApp bridge, and a self-hosted Supabase stack.
- **Device testing for the Android build.** Verified push notifications and offline behaviour on real devices.

## Non-goals

- Replacing Supabase with a custom backend.
- Multi-tenant SaaS hosting as a supported deployment model.
