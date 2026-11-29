---
name: safe-schema-migration
description: Safe database migration workflow for adding roles, quiz attempt constraints, and RLS policies without losing production data.
---
# Safe Schema Migration Workflow

Follow this checklist before creating or executing any database schema change (SQL, Prisma, Drizzle, Supabase, or Firebase rules):

1. **Plan First:** Output the exact diff of tables, columns, indexes, and RLS policies before writing migration files.
2. **Non-Destructive & Idempotent Changes:**
   - Use additive migrations (`ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`, safe defaults like `role TEXT NOT NULL DEFAULT 'student'`).
   - NEVER drop tables or columns containing live student/material data without an explicit backup/backfill step.
3. **Integrity Constraints:**
   - Enforce `CHECK (role IN ('student', 'admin'))` on user profiles.
   - Enforce a unique constraint on `(user_id, quiz_date_wib)` for daily quiz submissions to guarantee XP idempotency.
4. **Least-Privilege Security (RLS / Rules):**
   - Students can read published materials and their own profile/attempts, and read public leaderboard projections only.
   - Students CANNOT directly update their own `xp`, `streak`, `freeze`, or `role` columns from the client.
   - Only `role === 'admin'` (or server service role) can write/update/delete materials, parsed content, and question banks.
5. **Rollback Note:** Include a brief rollback SQL/instruction block for every migration generated.
