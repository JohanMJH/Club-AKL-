-- =============================================================================
-- MIGRATION 002: RBAC PENUH, LEAST-PRIVILEGE RLS & ADMIN WHITELIST (TASK 2 - P0)
-- Mematuhi: 02-security-and-gamification.md & SKILL3 safe-schema-migration
-- Sifat: 100% Aditif & Non-Destruktif (Tanpa DROP tabel/kolom; memakai ALTER POLICY)
-- =============================================================================

CREATE SCHEMA IF NOT EXISTS private;
REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA private TO authenticated;

CREATE TABLE IF NOT EXISTS private.admin_emails (
  email TEXT PRIMARY KEY,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
REVOKE ALL ON TABLE private.admin_emails FROM PUBLIC, anon, authenticated;

-- [DIARSIPKAN & DISANITASI] Email admin pribadi dihapus dari kontrol versi.
-- Seed admin pertama dilakukan di luar repo melalui variabel lingkungan (lihat supabase/seed.sql).

UPDATE public.users SET role = 'admin' WHERE role = 'super_admin';
ALTER TABLE public.users ALTER COLUMN role SET DEFAULT 'student';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'users_role_strict_check'
  ) THEN
    ALTER TABLE public.users
      ADD CONSTRAINT users_role_strict_check CHECK (role IN ('student', 'admin'));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION private.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = (SELECT auth.uid())
      AND role = 'admin'
  );
$$;

REVOKE EXECUTE ON FUNCTION private.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated;

CREATE OR REPLACE FUNCTION public.is_email_admin_service(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.admin_emails
    WHERE LOWER(email) = LOWER(TRIM(COALESCE(p_email, '')))
  );
$$;

REVOKE EXECUTE ON FUNCTION public.is_email_admin_service(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.is_email_admin_service(TEXT) TO service_role;

CREATE OR REPLACE FUNCTION public.handle_new_google_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_clean_email TEXT := LOWER(TRIM(NEW.email));
  v_role TEXT := 'student';
BEGIN
  IF EXISTS (SELECT 1 FROM private.admin_emails WHERE LOWER(email) = v_clean_email) THEN
    v_role := 'admin';
  END IF;

  INSERT INTO public.users (
    id, google_id, email, full_name, avatar_url, role, is_onboarded
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'sub', NEW.id::TEXT),
    v_clean_email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(v_clean_email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    v_role,
    CASE WHEN v_role = 'admin' THEN TRUE ELSE FALSE END
  )
  ON CONFLICT (email) DO UPDATE SET
    id = EXCLUDED.id,
    google_id = COALESCE(EXCLUDED.google_id, public.users.google_id),
    full_name = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.users.full_name),
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url),
    role = v_role,
    is_onboarded = CASE WHEN v_role = 'admin' THEN TRUE ELSE public.users.is_onboarded END;

  RETURN NEW;
END;
$$;

-- Kunci hak akses tabel level kolom (Siswa DILARANG mengubah xp, streak, freeze, atau role)
REVOKE INSERT, UPDATE, DELETE ON public.users FROM anon, authenticated;
GRANT SELECT ON public.users TO authenticated;
GRANT UPDATE (full_name, nis, grade, is_competition_team, is_onboarded) ON public.users TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.learning_modules FROM anon;
GRANT SELECT ON public.learning_modules TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.learning_modules TO authenticated;

REVOKE ALL ON public.question_bank FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.question_bank TO authenticated;

REVOKE ALL ON public.import_batches FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.import_batches TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.daily_quizzes FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_quizzes TO authenticated;

REVOKE ALL ON public.daily_quiz_items FROM anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.daily_quiz_items TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.quiz_attempts FROM anon, authenticated;
GRANT SELECT ON public.quiz_attempts TO authenticated;

REVOKE INSERT, UPDATE, DELETE ON public.module_completions FROM anon, authenticated;
GRANT SELECT ON public.module_completions TO authenticated;

-- Perketat RLS Policy menggunakan ALTER POLICY & CREATE POLICY
ALTER POLICY "Allow student profile sync" ON public.users TO authenticated WITH CHECK (false);
ALTER POLICY "Allow student progress update" ON public.users TO authenticated USING (false) WITH CHECK (false);
ALTER POLICY "Authenticated users can insert own profile" ON public.users TO authenticated WITH CHECK (false);
ALTER POLICY "Users can update own profile" ON public.users TO authenticated
  USING ((SELECT auth.uid()) = id) WITH CHECK ((SELECT auth.uid()) = id);
ALTER POLICY "Users selectable by everyone for leaderboard" ON public.users TO authenticated
  USING ((SELECT auth.uid()) = id OR (SELECT private.is_admin()));

ALTER POLICY "Published learning modules readable by all" ON public.learning_modules TO anon, authenticated
  USING (is_published = true OR (SELECT private.is_admin()));
ALTER POLICY "Authenticated users can insert modules" ON public.learning_modules TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

CREATE POLICY "Admins can update modules" ON public.learning_modules FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "Admins can delete modules" ON public.learning_modules FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

ALTER POLICY "Import batches readable by authenticated" ON public.import_batches TO authenticated
  USING ((SELECT private.is_admin()));
ALTER POLICY "Import batches insertable by authenticated" ON public.import_batches TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

ALTER POLICY "Question bank readable by all" ON public.question_bank TO authenticated
  USING ((SELECT private.is_admin()));
ALTER POLICY "Question bank insertable by authenticated" ON public.question_bank TO authenticated
  WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "Admins can update question bank" ON public.question_bank FOR UPDATE TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));
CREATE POLICY "Admins can delete question bank" ON public.question_bank FOR DELETE TO authenticated
  USING ((SELECT private.is_admin()));

ALTER POLICY "Daily quizzes readable by all" ON public.daily_quizzes TO authenticated
  USING (is_active = true OR (SELECT private.is_admin()));
CREATE POLICY "Admins can manage daily quizzes" ON public.daily_quizzes FOR ALL TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));

ALTER POLICY "Daily quiz items readable by all" ON public.daily_quiz_items TO authenticated
  USING ((SELECT private.is_admin()));
CREATE POLICY "Admins can manage daily quiz items" ON public.daily_quiz_items FOR ALL TO authenticated
  USING ((SELECT private.is_admin())) WITH CHECK ((SELECT private.is_admin()));

ALTER POLICY "Quiz attempts readable by all" ON public.quiz_attempts TO authenticated
  USING ((SELECT auth.uid()) = user_id OR (SELECT private.is_admin()));
ALTER POLICY "Quiz attempts insertable by owner" ON public.quiz_attempts TO authenticated WITH CHECK (false);
ALTER POLICY "Quiz attempts updatable by owner" ON public.quiz_attempts TO authenticated USING (false) WITH CHECK (false);

ALTER POLICY "Module completions readable by all" ON public.module_completions TO authenticated
  USING ((SELECT auth.uid()) = user_id OR (SELECT private.is_admin()));
ALTER POLICY "Users can insert own module completions" ON public.module_completions TO authenticated WITH CHECK (false);

CREATE OR REPLACE FUNCTION public.get_leaderboard(
  p_period TEXT DEFAULT 'weekly',
  p_class_filter TEXT DEFAULT 'ALL'
)
RETURNS TABLE (
  id UUID, full_name TEXT, grade TEXT, is_competition_team BOOLEAN,
  weekly_xp INTEGER, total_xp INTEGER, current_streak INTEGER, streak_freezes INTEGER, avg_duration_sec INTEGER
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = ''
AS $$
  SELECT u.id, u.full_name, COALESCE(u.grade, 'X'), u.is_competition_team,
         u.weekly_xp, u.total_xp, u.current_streak, u.streak_freezes, u.avg_duration_sec
  FROM public.users u
  WHERE (SELECT auth.uid()) IS NOT NULL AND u.role = 'student' AND u.is_onboarded = true
    AND (p_class_filter IS NULL OR p_class_filter = 'ALL'
         OR (p_class_filter = 'LOMBA' AND u.is_competition_team = true)
         OR (p_class_filter IN ('X', 'XI', 'XII') AND u.grade = p_class_filter))
  ORDER BY CASE WHEN p_period = 'all_time' THEN u.total_xp ELSE u.weekly_xp END DESC,
           CASE WHEN u.avg_duration_sec > 0 THEN u.avg_duration_sec ELSE 999999 END ASC
  LIMIT 50;
$$;
REVOKE EXECUTE ON FUNCTION public.get_leaderboard(TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(TEXT, TEXT) TO authenticated;

CREATE INDEX IF NOT EXISTS idx_quiz_attempts_user_id ON public.quiz_attempts (user_id);
CREATE INDEX IF NOT EXISTS idx_module_completions_user_id ON public.module_completions (user_id);
CREATE INDEX IF NOT EXISTS idx_users_role_onboarded ON public.users (role, is_onboarded);

-- =============================================================================
-- ROLLBACK INSTRUCTIONS:
-- GRANT UPDATE ON public.users TO authenticated;
-- ALTER POLICY "Users selectable by everyone for leaderboard" ON public.users TO anon, authenticated USING (true);
-- =============================================================================
