---
trigger: always_on
---
# Security, RBAC & Gamification Integrity (Club AKL)

- NEVER enforce authorization solely in the frontend UI. Every Admin CMS, parser, material, and question-bank mutation (POST/PUT/PATCH/DELETE) MUST verify `role === 'admin'` on the server/API and/or via Database Row Level Security (RLS), returning HTTP `403 Forbidden` for non-admin users.
- NEVER expose `Admin CMS` in the student mobile bottom navigation bar. Only render Admin CMS navigation entries (in desktop sidebar or profile menu) when the authenticated session confirms `role === 'admin'`.
- NEVER send quiz answer keys (`correctAnswer`) or explanations (`explanation`) in GET quiz payloads. Grade submissions strictly on the server via `POST /api/quiz/submit`.
- ALWAYS compute daily quiz dates, `00:00 WIB` resets, streaks, freezes, and XP rewards using server time in `Asia/Jakarta` (UTC+7)—NEVER trust client-side `new Date()`.
- ALWAYS enforce database-level idempotency (e.g., unique constraint on `(user_id, quiz_date_wib)`) so daily quiz XP cannot be double-claimed on the same WIB calendar day.
