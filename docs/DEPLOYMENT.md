# Deployment

This document describes the supported deployment surfaces for Admin وصلة. The web app is deployed from `frontend/`; the database and Edge Functions live in Supabase; the optional QR bridge is a separate Node service; and Android is built with Capacitor.

## Prerequisites

- Node.js 22 and npm
- A Supabase project and the Supabase CLI (`npx supabase ...` is supported)
- A Vercel project for the web app
- For the QR bridge: a persistent Railway service and a durable volume for the encrypted WhatsApp session
- For Android: JDK 21, Android SDK/Build Tools, Gradle wrapper support, and Capacitor Android requirements

Do not use production credentials while developing. Copy [`.env.example`](../.env.example) into the appropriate local service only; do not commit `.env.local`, bridge `.env`, or generated credentials.

## 1. Create and migrate Supabase

1. Create a Supabase project and record its URL, anon key, and project reference. Enable the Auth provider(s) required by the team; the application expects email/password admin accounts.
2. From the repository root, link the CLI to the intended project:

   ```bash
   npx supabase login
   npx supabase link --project-ref YOUR_PROJECT_REF
   ```

3. Validate the ordered repository migration source from `frontend/`:

   ```bash
   cd frontend
   npm run migrate:check
   ```

   This is a local integrity check for the ordered `backend/migrations/` files and their manifest. It does not claim that a remote database is current.
4. Apply the Supabase CLI migration chain from the repository root:

   ```bash
   npx supabase db push
   ```

   The CLI chain is in `supabase/migrations/`. The ordered `backend/migrations/` files and `manifest.json` are retained for the project's migration verification and historical tooling; keep migration changes reviewable and synchronized with the project workflow.
5. For local development, use the repository's local Supabase configuration and seed only a disposable local database. Never run a reset against production.
6. Verify the resulting Auth, RLS, RPC, Storage, and migration state with the Supabase dashboard/CLI before pointing a deployment at the project.

## 2. Deploy Edge Functions and secrets

The functions currently live under `backend/supabase/functions/`:

- `admin-invite`
- `admin-delete-account`
- `push-notify`
- `wasla-ai`
- `team-resources`
- `whatsapp-tasks`

Deploy each function with the Supabase CLI from the repository root, for example:

```bash
npx supabase functions deploy admin-invite --project-ref YOUR_PROJECT_REF
npx supabase functions deploy admin-delete-account --project-ref YOUR_PROJECT_REF
npx supabase functions deploy push-notify --project-ref YOUR_PROJECT_REF
npx supabase functions deploy wasla-ai --project-ref YOUR_PROJECT_REF
npx supabase functions deploy team-resources --project-ref YOUR_PROJECT_REF
npx supabase functions deploy whatsapp-tasks --project-ref YOUR_PROJECT_REF
```

Set server-only values in Supabase Edge Function secrets, never in a `VITE_*` variable:

| Secret | Used for |
| --- | --- |
| `SUPABASE_URL` | Project URL for server clients. |
| `SUPABASE_ANON_KEY` | Authenticated user-scoped Edge Function client. |
| `SUPABASE_SERVICE_ROLE_KEY` | Privileged server-side operations; never expose it. |
| `GROQ_API_KEY` or `GEMINI_API_KEY` | AI provider for `wasla-ai`. |
| `VAPID_SUBJECT` | `mailto:` or `https:` identity for Web Push. |
| `VAPID_PUBLIC_KEY` | Public half of the VAPID pair. |
| `VAPID_PRIVATE_KEY` | Private half of the VAPID pair. |
| `REMINDER_CRON_SECRET` | At least 16 random characters for reminder-triggered push requests. |
| `WASLA_APP_URL` | Canonical deployed origin. |
| `WASLA_ALLOWED_ORIGINS` | Comma-separated allowed browser origins. |

For WhatsApp Cloud delivery, also set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_TEMPLATE_LANGUAGE`, and `WHATSAPP_GRAPH_API_VERSION`. Configure the template and consent workflow in Meta before enabling delivery.

Set secrets using a secure shell or CI secret store, for example:

```bash
npx supabase secrets set \
  SUPABASE_URL=https://YOUR_PROJECT.supabase.co \
  SUPABASE_ANON_KEY=YOUR_ANON_KEY \
  SUPABASE_SERVICE_ROLE_KEY=YOUR_SERVICE_ROLE_KEY \
  WASLA_APP_URL=https://YOUR_APP.example \
  WASLA_ALLOWED_ORIGINS=https://YOUR_APP.example
```

Add the remaining provider-specific values in the same command or through the Supabase dashboard. Rotate any secret that has been exposed.

## 3. Deploy the web app to Vercel

1. Import the repository into Vercel and set **Root Directory** to `frontend`.
2. Use `npm run build` as the build command and `dist` as the output directory. The checked-in `frontend/vercel.json` supplies the SPA rewrite, security headers, and no-store rules for `/admin` and `/portal`.
3. Add these Vercel environment variables for Preview and Production as appropriate:

   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_VAPID_PUBLIC_KEY` when push notifications are enabled
   - `VITE_WHATSAPP_BRIDGE_URL` when the QR bridge is enabled
   - `BRAND_PACK` as a build variable when using a brand pack

4. Deploy from Vercel or from the repository's CI workflow. A direct clone/deploy shortcut is available in the root [README](../README.md).
5. After deployment, add the final HTTPS origin to `WASLA_APP_URL` and `WASLA_ALLOWED_ORIGINS`, then redeploy functions if those secrets changed. Test both `/login` and `/admin/login`, a protected `/portal` or `/admin` route, push configuration if enabled, and the public certificate verifier.

The browser anon key is expected to be visible. PostgreSQL RLS, RPC authorization, and Edge Function checks—not key secrecy—protect data.

## 4. Optional WhatsApp QR bridge on Railway

Use the bridge only when a WhatsApp Web/QR session is required. For WhatsApp Cloud API, use the `whatsapp-tasks` Edge Function instead.

1. Create a Railway Node service rooted at `backend/whatsapp-bridge`.
2. Use Node 22. Install and build with:

   ```bash
   npm install
   npm run build
   npm start
   ```

3. Configure the service from [`backend/whatsapp-bridge/.env.example`](../backend/whatsapp-bridge/.env.example). Required values include `PORT`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `WHATSAPP_SESSION_ENCRYPTION_KEY`, `WHATSAPP_SESSION_FILE`, and `WHATSAPP_BRIDGE_ORIGINS`. Add `SUPABASE_SERVICE_ROLE_KEY` and `REMINDER_CRON_SECRET` only when the scheduled reminder worker is enabled.
4. Mount durable storage for `WHATSAPP_SESSION_FILE`; losing it requires scanning the QR code again. Keep the encryption key stable and secret.
5. Set `VITE_WHATSAPP_BRIDGE_URL` in Vercel to the bridge's HTTPS URL and include the Vercel origin in `WHATSAPP_BRIDGE_ORIGINS`.
6. Check the bridge health/diagnostics and test a non-production recipient before enabling operational sends.

## 5. Build and release Android

The Capacitor project is in `frontend/android`. For a local debug APK, install Android/JDK prerequisites and run:

```bash
cd frontend
npm run apk
```

The script runs the web build, `npx cap sync android`, and the Gradle debug build, then copies the result to `wasla-app.apk` at the repository root. Use `npm run apk:sync` when you only need to rebuild/sync the web bundle before opening Android Studio.

For CI releases, `.github/workflows/build-apk.yml` builds on pushes to `main`. Set the repository variable `BRAND_PACK` when a fork uses a different brand pack. For a persistent release signature, configure `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, and `ANDROID_KEY_PASSWORD` as GitHub secrets. Without them, CI intentionally produces a debug APK with a temporary key and it cannot update an existing signed installation.

Before distributing an APK, verify the package identity in `frontend/capacitor.config.json`, the brand assets, version code/name, signature, and the Supabase/Edge Function origins used by the mobile runtime.

## Post-deploy checklist

- [ ] Supabase migrations are applied and RLS/RPC tests pass.
- [ ] Edge Function secrets are present and no service secret is in a `VITE_*` variable.
- [ ] `WASLA_APP_URL` and `WASLA_ALLOWED_ORIGINS` match the deployed origins.
- [ ] The owner can sign in and create an admin; a limited admin cannot open owner-only pages.
- [ ] Member device binding, logout, session expiry, and certificate verification work.
- [ ] Push/WhatsApp integrations are disabled until their consent, provider, and secret configuration is verified.
- [ ] Vercel security headers and SPA rewrites are active.
- [ ] Android release artifacts are signed with a stable key before production distribution.
