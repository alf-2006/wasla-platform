# Admin وصلة

[![Quality and deployment](https://github.com/alf-2006/wasla-platform/actions/workflows/deploy.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/deploy.yml)
[![Supabase CI](https://github.com/alf-2006/wasla-platform/actions/workflows/supabase-ci.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/supabase-ci.yml)
[![Android APK](https://github.com/alf-2006/wasla-platform/actions/workflows/build-apk.yml/badge.svg)](https://github.com/alf-2006/wasla-platform/actions/workflows/build-apk.yml)
[![MIT License](https://img.shields.io/badge/License-MIT-yellow.svg)](LICENSE)

> **Admin وصلة** is an Arabic-first, bilingual team-management platform for volunteer and student teams: an admin workspace, a member portal, a PWA, and an optional Capacitor Android app.

**Full credit for this project goes to the [Wasla Tech](https://waslatech.tech) team** — they conceived, designed, and built it. This repository is their official open-source release.

[العربية](README.ar.md)

![Admin dashboard in Arabic](docs/screenshots/dashboard-ar.png)
![Admin dashboard in English](docs/screenshots/dashboard-en.png)
![Tasks workspace in Arabic](docs/screenshots/tasks-ar.png)
![Members workspace in English](docs/screenshots/members-en.png)
![Member portal on mobile](docs/screenshots/portal-mobile-ar.png)
![Platform settings in Arabic](docs/screenshots/settings-ar.png)

## Status and testing

The project is actively maintained. The suite currently covers 216 unit tests, 53 security tests, a database/RLS test suite, and an automated UI/UX audit harness (axe-core accessibility, overflow, and clipping checks across 38 routes, Arabic/English, light/dark, and multiple viewports). Lint is clean (`oxlint`, 0 warnings).

A fixture-only demo mode (running without a Supabase project) is on the roadmap; see [ROADMAP.md](ROADMAP.md).

## What it includes

- **Admin workspace:** dashboard and team analytics, member directory, internal teams, leaves and excuses, task assignment and deadline tracking, submission review and revision loops, bonus points, evaluations, ranking, notes, announcements, polls, resource library, AI assistant, WhatsApp task delivery, audit log, admin-account management, and platform settings.
- **Member portal:** device-bound member login, assigned tasks and submissions, readiness, bonus statements, evaluations, internal teams and team-lead tools, announcements, polls, resources, leave requests, badges, certificates with public QR verification, and unified notifications.
- **Communication and notifications:** browser/PWA push notifications, optional WhatsApp Cloud API delivery, and an optional QR/session bridge service.
- **White-label controls:** platform name, short name, team name, logos, typography, theme presets or generated palettes, surfaces, corner radius, default color scheme, effects, module visibility, and platform-specific copy from the owner-only settings page.
- **Arabic-first UX:** Arabic RTL by default, English LTR through the locale toggle, responsive layouts, dark mode, reduced-motion support, and Capacitor Android packaging.
- **Security boundaries:** Supabase Auth, PostgreSQL row-level security, permission-aware RPCs, server-only Edge Function secrets, device-bound member RPCs, audit events, and strict origin checks for server integrations.

## Tech stack

- React 19 and React Router 7
- TypeScript 6 and Vite 8
- Tailwind CSS 4
- TanStack Query 5 and Zustand 5
- Supabase Auth, PostgreSQL, RLS, RPCs, Storage, and Edge Functions
- Capacitor 8 for Android
- Lucide React, Recharts, SheetJS, `pdf-lib`, Playwright, and oxlint

This is a React + TypeScript application. It is not a Vanilla JavaScript project.

## Quick start

The frontend lives in `frontend/`. These five commands use the repository's existing scripts and local environment template:

```bash
git clone https://github.com/alf-2006/wasla-platform.git && cd wasla-platform/frontend
npm install
cp ../.env.example .env.local
npm run migrate:check
npm run dev
```

Set at least `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `frontend/.env.local` before opening the local URL printed by Vite. The remaining browser variables are optional until their features are enabled. See [`.env.example`](.env.example) and [deployment documentation](docs/DEPLOYMENT.md) for the complete split between browser variables, Edge Function secrets, and bridge-only variables.

Useful checks from `frontend/`:

```bash
npm run lint
npm run test:unit
npm run test:security
npm run ux:guard
```

## Architecture at a glance

The React app is a Vite SPA served by Vercel. It reads and writes business data through Supabase Auth, PostgreSQL RLS/RPCs, Storage, and narrowly scoped Edge Functions. The member portal uses a device token for member RPCs rather than exposing the server-side session token. The optional WhatsApp bridge runs outside the browser, and the same web bundle can be wrapped by Capacitor for Android.

See [ARCHITECTURE.md](docs/ARCHITECTURE.md) for the diagram, folder map, data flow, sessions, and permissions. See [DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full setup sequence.

## Deploy to Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/alf-2006/wasla-platform&root-directory=frontend&framework=vite)

For a Vercel deployment, set the project root to `frontend`, use the existing `npm run build` command, and publish `dist`. Configure these browser-safe variables:

| Variable | Required | Purpose |
| --- | --- | --- |
| `VITE_SUPABASE_URL` | Yes | Supabase project URL. |
| `VITE_SUPABASE_ANON_KEY` | Yes | Public anon key; PostgreSQL RLS remains the security boundary. |
| `VITE_VAPID_PUBLIC_KEY` | For web push | Public VAPID key used to subscribe browsers. |
| `VITE_WHATSAPP_BRIDGE_URL` | For QR bridge | HTTPS URL of the optional bridge. |
| `BRAND_PACK` | Optional build variable | Copies a pack from `frontend/branding/<name>` into the build. |

Never put `SUPABASE_SERVICE_ROLE_KEY`, `VAPID_PRIVATE_KEY`, `GROQ_API_KEY`, or other server secrets in a `VITE_*` variable. Full Edge Function, Vercel, bridge, and Android deployment instructions are in [DEPLOYMENT.md](docs/DEPLOYMENT.md).

A fresh Supabase project also needs its first owner account before anyone can sign in to `/admin/login`: create the owner's Auth user, then run the one-time bootstrap from the SQL Editor — step 2 in [DEPLOYMENT.md](docs/DEPLOYMENT.md#2-create-the-first-owner-account).

## Customization

Owners can change the live platform identity from `/admin/settings` after the platform-customization migration is applied. Build-time assets and defaults can be supplied through `frontend/branding/<pack-name>` and selected with `BRAND_PACK=<pack-name>`; the pack can contain icons, a manifest, logos, and an optional validated `brand.json`. Runtime settings remain the source of truth for the server and Edge Functions.

Read [CUSTOMIZATION.md](docs/CUSTOMIZATION.md) for the settings model, brand-pack layout, validation rules, and deployment examples.

## Internationalization

Arabic source strings are the translation keys and Arabic is the default RTL locale. English is selected at runtime and stored in `wasla_locale_v1`. Follow the pending-translation workflow, interpolation rules, plural helpers, and RTL/LTR guidance in [I18N.md](docs/I18N.md).

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Run the relevant frontend checks, keep database migrations ordered and reviewable, avoid committing environment files, and document changes that affect deployment or permissions. Preserve the original Wasla Tech attribution described in [ATTRIBUTION.md](docs/ATTRIBUTION.md).

## Security

Do not report secrets, personal data, or production access details in public issues. Follow [SECURITY.md](SECURITY.md) for responsible disclosure and repository security requirements. The frontend anon key is intentionally browser-visible; service-role keys, private VAPID keys, AI keys, and cron secrets are not.

## License and attribution

This project is licensed under the [MIT License](LICENSE).

**All credit belongs to the [Wasla Tech](https://waslatech.tech) team.** Admin وصلة is their project: they came up with the idea, designed the experience, and built the platform end to end — the admin workspace, the member portal, the database and security model, and the Android app. This repository is the team's official open-source release, maintained by Ahmed Eid (ALF) on the team's behalf.

If you use, redistribute, or build on this project, please keep the Wasla Tech attribution and repository link from [docs/ATTRIBUTION.md](docs/ATTRIBUTION.md) intact — the credit is theirs.
