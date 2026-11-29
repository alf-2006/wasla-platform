# Security Policy

## Supported Versions

Only the latest commit on the `main` branch receives security patches.

## Reporting a Vulnerability

**Please do NOT open a public GitHub issue for security vulnerabilities.**

Instead, report vulnerabilities privately via one of the following channels:
1. **GitHub Private Vulnerability Reporting** (Security tab → *Report a vulnerability* on this repository).
2. Or contact the maintainer through the public contact details on the maintainer's GitHub profile.

Please include:
- A clear description of the vulnerability and affected component (SQL RPC / RLS policy / Edge Function / Frontend / WhatsApp Bridge).
- Minimal steps to reproduce (using local synthetic data — never real user PII).
- Estimated impact and, if known, a suggested fix.

We aim to acknowledge reports within **48 hours** and provide a remediation timeline within **7 days**.

Do not commit environment files. No `.env.production` or `.env.local` file is tracked in this repository: copy `frontend/.env.production.example` (or set the variables in your hosting provider) and keep the real values local. Only public `VITE_*` values belong in a Vite environment file; never place `SUPABASE_SERVICE_ROLE_KEY` or any other server-side secret there. The CI health check reads `.env`, `.env.production`, `.env.local`, and process environment variables, in that order of precedence.

---

## Security Architecture & Key Boundaries

### 1. Public vs. Secret Keys
- **`VITE_SUPABASE_ANON_KEY` (Public by design)**: Safe to expose in the browser bundle *only because* every table in `public` enforces Row Level Security (RLS), `TRUNCATE`/`TRIGGER`/`REFERENCES` are revoked from client roles, and sensitive tables (`admin_accounts`, `admin_audit_logs`, `member_push_subscriptions`, `member_device_sessions`, etc.) have zero direct client grants.
- **`SUPABASE_SERVICE_ROLE_KEY` (Strictly Server-Only)**: Bypasses RLS completely. **MUST NEVER** be committed to git, prefixed with `VITE_`, or bundled into `frontend/`. It belongs exclusively in server environment variables (Supabase Edge Functions secrets, Railway/backend secrets).
- **Other Server Secrets**: `REMINDER_CRON_SECRET`, `VAPID_PRIVATE_KEY`, `GROQ_API_KEY` (stored in Supabase Vault or Edge Function secrets), `WHATSAPP_AUTH_KEY` / session files.

### 2. Documented Product Trade-Off: Email-Only Member Portal
- Member accounts sign in via email lookup (`public.lookup_member_by_email`) without OTP or passwords by explicit product design.
- After lookup, each browser binds a SHA-256 hashed random device token (`public.member_device_sessions`). All member mutations and private reads enforce `assert_member_device(p_member_id, p_device_token)`, preventing cross-member IDOR/BOLA and self-approval.
- Deployments requiring stronger member authentication should migrate member sessions to Supabase Auth OTP / Magic Link and enforce `auth.uid()` inside member RPCs. Adding an email OTP step is tracked on the [roadmap](ROADMAP.md) and is the single most important hardening item for member sign-in.
- **Admin & Owner access** always requires authenticated Supabase Auth accounts (`email` + `password`) verified against `public.admin_accounts` (never `user_metadata`), with HaveIBeenPwned leaked password protection enabled.

### 3. Incident Response & Key Rotation
If any secret, token, or personal access token is ever accidentally exposed in logs, chat, or git history:
1. **Supabase**: Rotate `service_role` / `anon` JWT secrets or revoke leaked Personal Access Tokens (`sbp_...`) immediately in *Supabase Dashboard → Account → Access Tokens* and *Project Settings → API*.
2. **Groq / VAPID / Cron**: Regenerate `GROQ_API_KEY`, `VAPID_PRIVATE_KEY`, and `REMINDER_CRON_SECRET`, then update Supabase Edge Function secrets and Railway variables.
3. **Git History**: Purge sensitive files from history with `git filter-repo` before making any private repository public (see the Pre-Publish Checklist in `docs/DATABASE.md` or audit notes).
