# Architecture

Admin وصلة is a React/Vite single-page application with two protected audiences: Supabase-authenticated administrators and device-bound members. Vercel serves the web bundle. Supabase is the system of record for authentication, PostgreSQL data, row-level security, RPCs, Storage, and narrowly scoped Edge Functions. WhatsApp and Android are optional integrations.

## System diagram

```mermaid
flowchart LR
  Browser[Browser / PWA\nReact 19 + Vite + Tailwind 4]
  Vercel[Vercel\nstatic SPA + rewrites + security headers]
  Auth[Supabase Auth\nadmin email/password sessions]
  DB[(Supabase Postgres\nRLS + RPCs + Storage)]
  Edge[Supabase Edge Functions\nDeno services]
  Bridge[Optional WhatsApp QR bridge\nNode + Baileys on Railway]
  Cloud[Optional WhatsApp Cloud API]
  Android[Capacitor Android app\nweb bundle + native notifications]
  AI[Groq or Gemini\ncalled by wasla-ai]

  Browser -->|HTTPS| Vercel
  Vercel --> Browser
  Browser -->|Auth and data requests| Auth
  Browser -->|RLS-protected queries/RPCs| DB
  Browser -->|authenticated function calls| Edge
  Edge --> DB
  Edge --> Cloud
  Edge --> AI
  Browser -->|optional QR bridge API| Bridge
  Bridge --> DB
  Bridge -->|WhatsApp Web session| Cloud
  Browser -->|same built bundle| Android
  Android --> Auth
  Android --> DB
  Android --> Edge
```

The browser never receives service-role credentials. Edge Functions authenticate the caller, check the relevant RPC permission, and use service-role access only for server-side work that requires it. The QR bridge is an independent server process and should be deployed only when the team needs that integration.

## Repository map

```text
.
├── frontend/
│   ├── src/
│   │   ├── features/*       Domain modules: dashboard, members, tasks, portal, etc.
│   │   ├── components/ui/    Shared accessible UI primitives
│   │   ├── components/layout/ Layout, navigation, auth shells
│   │   ├── i18n/             Arabic source keys, English dictionary, locale core
│   │   ├── styles/            Design tokens and global styles
│   │   ├── lib/              Supabase client, API helpers, notifications, utilities
│   │   ├── router/            Admin and member route guards
│   │   └── store/             Zustand auth, locale-adjacent, toast, and UI state
│   ├── public/                PWA manifest, icons, service worker inputs
│   ├── branding/              Optional build-time brand packs
│   ├── android/               Capacitor Android project
│   └── scripts/               Checks, migration planner, health, APK tooling
├── backend/
│   ├── migrations/            Ordered SQL source and SHA-256 manifest checks
│   ├── supabase/functions/    Deno Edge Functions
│   └── whatsapp-bridge/       Optional Node/Baileys QR bridge
├── supabase/
│   ├── migrations/            Supabase CLI migration chain
│   ├── seed.sql               Local seed data
│   └── config.toml             Local Supabase configuration
├── docs/                      Architecture, deployment, customization, i18n
├── tests/                     Unit, end-to-end, SQL, and repository checks
└── .github/workflows/         Quality/deploy, database CI, and APK workflows
```

`frontend/src/features/*` owns domain behavior. Shared primitives belong in `components/ui`; route-level composition belongs in `components/layout` and the router. New data access should use the existing Supabase/API and TanStack Query patterns instead of bypassing RLS with ad-hoc endpoints.

## Data flow

1. A browser or Capacitor app loads the Vite bundle from Vercel (or the local dev server). The app applies the saved locale and platform settings before rendering the main UI.
2. An administrator signs in with Supabase Auth. The client obtains a Supabase session, then calls `get_admin_access` to load the account role, owner status, and section permissions.
3. A member submits an email address. The app creates a cryptographically random device token and uses the guarded member lookup RPC. The server-side session token is not stored in client state; subsequent member RPCs include the device token and are checked against the bound device session.
4. TanStack Query fetches domain data through the Supabase client and RPCs. Mutations call permission-aware RPCs or the appropriate Edge Function, then invalidate the relevant query keys.
5. PostgreSQL RLS and RPC authorization enforce access again on the server. Client route guards improve UX but are not the security boundary.
6. Edge Functions handle server-only tasks: admin invites and account deletion, push notifications, AI requests, resource uploads, and WhatsApp Cloud task delivery. They validate origin, authentication, input, and required permission before using privileged clients.
7. Optional integrations fan out from the server: `wasla-ai` calls Groq or Gemini; `whatsapp-tasks` calls WhatsApp Cloud API; `push-notify` sends Web Push; and the Railway bridge manages a separate WhatsApp Web session.

## Auth and sessions

### Administrator session

- The admin login uses Supabase Auth email/password.
- `admin_accounts` maps the Auth user to an owner or admin account and stores section permissions.
- The app waits for the initial Auth session check, then loads `get_admin_access` before rendering protected admin routes.
- Owners bypass section permission checks and alone can manage admin accounts, the audit log, and platform settings.
- The Supabase access token is kept in the Supabase client session storage according to the user's “remember me” choice. The database and RLS policies remain authoritative.

### Member session

- The member login looks up the registered email through a guarded RPC rather than exposing an unrestricted member table query.
- The client generates a random device token and sends it with member RPC calls. The database binds and verifies that token through `member_device_sessions`.
- The server-side `session_token` is intentionally not returned to or persisted by the browser. A device-session failure clears member state and member queries.
- Members are routed to `/portal`; public certificate verification is available at `/verify` and `/verify/:code` without a member session.

## Permissions

The admin permission keys are `dashboard`, `members`, `tasks`, `evaluations`, `ranking`, `notes`, `announcements`, `whatsapp`, and `ai_assistant`. The router combines these with module flags for analytics, internal teams, leaves, evaluations, ranking, notes, announcements, polls, resources, WhatsApp, and the AI assistant.

- **Owner:** full access; manages admins, audit log, and platform settings.
- **Admin:** receives only the sections granted in `admin_accounts.permissions`; route guards hide and redirect, while database policies/RPCs enforce the same boundary server-side.
- **Member:** can read and mutate only the data exposed by device-verified member RPCs for that member. Team leads receive additional isolated RPCs for their own internal teams.
- **Edge Functions:** require a valid Auth bearer token and the relevant permission, except narrowly scoped cron paths protected by `REMINDER_CRON_SECRET`.

Evaluation access intentionally follows the database policy: an owner or an admin with `evaluations`, `ranking`, `notes`, or `members` access can use the evaluation surfaces. Keep frontend permission definitions and SQL policies aligned when adding a module.
