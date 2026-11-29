---
name: pre-deploy-qa
description: Run a structured security, state integrity, gamification anti-cheat, and mobile readiness audit on Club AKL before committing or deploying to Vercel.
---
# Pre-Deploy QA Audit Workflow

When invoked, inspect the modified and relevant codebase files and report **PASS / FAIL** for every item below with exact file paths and line numbers:

## 1. Auth & Mock Leak Check (`01-engineering-discipline.md`)
- Search for hardcoded dummy values (`2.840`, `2840`, `14 Hari`, `Freeze: 2`, `13:45:00`, or fallback mock objects) rendered when `session === null`.
- Confirm unauthenticated visitors only see the clean Login/Landing view without dashboard progress widgets or internal student navigation.

## 2. RBAC & Navigation Check (`02-security-and-gamification.md`)
- Confirm `Admin CMS` is completely removed from the mobile bottom navigation bar.
- Confirm `/admin` route is protected by a role guard (`role === 'admin'`).
- Confirm all Admin CMS, Parser, Material, and Question-Bank mutation APIs/RLS policies reject `role !== 'admin'` with HTTP `403`.

## 3. Quiz Anti-Cheat & WIB Server Time Check (`02-security-and-gamification.md`)
- Inspect GET quiz endpoints/queries to verify `correctAnswer` and `explanation` are stripped before leaving the server.
- Confirm `POST /api/quiz/submit` performs grading, XP calculation, and streak updates server-side using `Asia/Jakarta` (UTC+7).
- Confirm duplicate daily claims are blocked via a unique `(user_id, quiz_date_wib)` constraint or equivalent atomic check.

## 4. Mobile Accounting UI & Media Check (`03-mobile-accounting-ui.md`)
- Confirm accounting tables are wrapped in `overflow-x-auto` and numeric Debit/Kredit/Rupiah columns use `tabular-nums` and right alignment.
- Confirm video embeds use `aspect-video` + `loading="lazy"` (no static `.mp4` hosting).
- Confirm async views render monochrome skeleton loaders instead of blank containers.

## 5. Build & Regression Verification (`01-engineering-discipline.md`)
- Verify PWA manifest/service worker registration and Keep List features remain intact.
- Run typecheck and `npm run build` (or project equivalent) and confirm exit code `0`.
- End with a short **Commit Summary** (suggested Git commit message + list of touched files).
