-- =============================================================================
-- CLUB AKL — SMK PL TARCISIUS
-- PostgreSQL Relational Schema, RLS & pg_cron (Supabase Free Tier Blueprint)
-- Sesuai BAB 6.1 & BAB 7.1 PRD v1.0
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "pg_cron";

-- Fungsi waktu standar Asia/Jakarta (UTC+7) untuk mencegah manipulasi jam klien
CREATE OR REPLACE FUNCTION public.wib_today()
RETURNS DATE AS $$
  SELECT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
$$ LANGUAGE SQL STABLE;

-- 1. TABEL USERS (RBAC: student | admin | super_admin)
CREATE TABLE IF NOT EXISTS public.users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  google_id TEXT UNIQUE NOT NULL,
  email TEXT UNIQUE NOT NULL,
  full_name TEXT NOT NULL,
  nis TEXT,
  avatar_url TEXT,
  role TEXT NOT NULL DEFAULT 'student' CHECK (role IN ('student', 'admin', 'super_admin')),
  grade TEXT CHECK (grade IN ('X', 'XI', 'XII')),
  is_competition_team BOOLEAN NOT NULL DEFAULT FALSE,
  total_xp INTEGER NOT NULL DEFAULT 0,
  weekly_xp INTEGER NOT NULL DEFAULT 0,
  current_streak INTEGER NOT NULL DEFAULT 0,
  longest_streak INTEGER NOT NULL DEFAULT 0,
  streak_freezes INTEGER NOT NULL DEFAULT 0,
  last_quiz_date DATE,
  avg_duration_sec INTEGER NOT NULL DEFAULT 0,
  is_onboarded BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. TABEL LEARNING_MODULES (4 Jalur Kurikulum: Kelas X, XI, XII, Lomba)
CREATE TABLE IF NOT EXISTS public.learning_modules (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  track TEXT NOT NULL CHECK (track IN ('kelas_x', 'kelas_xi', 'kelas_xii', 'lomba')),
  chapter_order INTEGER NOT NULL DEFAULT 1,
  duration_minutes INTEGER NOT NULL DEFAULT 30,
  pdf_url TEXT NOT NULL,
  pdf_size_kb INTEGER NOT NULL DEFAULT 1240,
  youtube_video_id TEXT NOT NULL,
  video_chapters JSONB NOT NULL DEFAULT '[]'::JSONB,
  xp_reward INTEGER NOT NULL DEFAULT 20,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. TABEL MODULE_COMPLETIONS (Klaim Idempoten +20 XP per Modul)
CREATE TABLE IF NOT EXISTS public.module_completions (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  module_id UUID NOT NULL REFERENCES public.learning_modules(id) ON DELETE CASCADE,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(user_id, module_id)
);

-- 4. TABEL IMPORT_BATCHES (Multi-Document Parser Staging History)
CREATE TABLE IF NOT EXISTS public.import_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  file_name TEXT NOT NULL,
  file_type TEXT NOT NULL CHECK (file_type IN ('docx', 'pdf', 'xlsx')),
  raw_extracted_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'staging' CHECK (status IN ('staging', 'published')),
  uploaded_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. TABEL QUESTION_BANK (Soal Pilihan Ganda A-E + Pembahasan & Tabel)
CREATE TABLE IF NOT EXISTS public.question_bank (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  track TEXT NOT NULL CHECK (track IN ('kelas_x', 'kelas_xi', 'kelas_xii', 'lomba')),
  topic_tag TEXT NOT NULL,
  question_text TEXT NOT NULL,
  image_url TEXT,
  table_data JSONB,
  options JSONB NOT NULL, -- { "A": "...", "B": "...", "C": "...", "D": "...", "E": "..." }
  correct_option CHAR(1) NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D', 'E')),
  explanation_text TEXT NOT NULL,
  journal_illustration JSONB,
  source_batch_id UUID REFERENCES public.import_batches(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. TABEL DAILY_QUIZZES (1 Paket Seragam Tiap 24 Jam)
CREATE TABLE IF NOT EXISTS public.daily_quizzes (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  quiz_date DATE UNIQUE NOT NULL DEFAULT public.wib_today(),
  title TEXT NOT NULL,
  duration_seconds INTEGER NOT NULL DEFAULT 900, -- Default 15 menit
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. TABEL DAILY_QUIZ_ITEMS (Relasi Soal pada Paket Kuis Harian)
CREATE TABLE IF NOT EXISTS public.daily_quiz_items (
  daily_quiz_id UUID NOT NULL REFERENCES public.daily_quizzes(id) ON DELETE CASCADE,
  question_id UUID NOT NULL REFERENCES public.question_bank(id) ON DELETE CASCADE,
  item_order INTEGER NOT NULL,
  PRIMARY KEY (daily_quiz_id, question_id)
);

-- 8. TABEL QUIZ_ATTEMPTS (Single Official Attempt per Hari + Strict Server Timer)
CREATE TABLE IF NOT EXISTS public.quiz_attempts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  daily_quiz_id UUID NOT NULL REFERENCES public.daily_quizzes(id) ON DELETE CASCADE,
  started_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  submitted_at TIMESTAMPTZ,
  answers JSONB NOT NULL DEFAULT '{}'::JSONB,
  score INTEGER,
  xp_earned INTEGER,
  duration_used_sec INTEGER,
  UNIQUE(user_id, daily_quiz_id)
);

-- =============================================================================
-- CRON JOB: Rotasi Paket Kuis Harian Otomatis Setiap 00:00 WIB (17:00 UTC)
-- =============================================================================
SELECT cron.schedule(
  'rotate-daily-quiz-00-wib',
  '0 17 * * *',
  $$
    UPDATE public.daily_quizzes SET is_active = FALSE WHERE quiz_date < public.wib_today();
    UPDATE public.daily_quizzes SET is_active = TRUE WHERE quiz_date = public.wib_today();
  $$
);

-- CRON JOB: Reset Weekly XP Leaderboard Setiap Senin 00:00 WIB
SELECT cron.schedule(
  'reset-weekly-leaderboard-monday-wib',
  '0 17 * * 0',
  $$
    UPDATE public.users SET weekly_xp = 0;
  $$
);


-- =============================================================================
-- TRIGGER OTOMATIS SAAT MURID LOGIN DENGAN AKUN GOOGLE PERTAMA KALI (FR-AUTH-03)
-- Menyinkronkan auth.users (Google OAuth) -> public.users secara otomatis
-- =============================================================================
CREATE OR REPLACE FUNCTION public.handle_new_google_user()
RETURNS TRIGGER AS $$
DECLARE
  assigned_role TEXT := 'student';
BEGIN
  -- Whitelist Email Guru / Mentor otomatis menjadi admin (FR-AUTH-03)
  IF NEW.email IN ('kaprodi.akl@smkpltarcisius.sch.id') THEN
    assigned_role := 'super_admin';
  ELSIF NEW.email IN ('hendra.wijaya@smkpltarcisius.sch.id', 'guru.akuntansi@smkpltarcisius.sch.id') THEN
    assigned_role := 'admin';
  END IF;

  INSERT INTO public.users (
    id,
    google_id,
    email,
    full_name,
    avatar_url,
    role,
    is_onboarded
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'sub', NEW.id::TEXT),
    NEW.email,
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', split_part(NEW.email, '@', 1)),
    NEW.raw_user_meta_data->>'avatar_url',
    assigned_role,
    FALSE -- Memicu layar Onboarding Kelas X/XI/XII & NIS saat login pertama kali (FR-AUTH-02)
  )
  ON CONFLICT (email) DO UPDATE SET
    full_name = EXCLUDED.full_name,
    avatar_url = COALESCE(EXCLUDED.avatar_url, public.users.avatar_url);

  RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_google_user();

-- =============================================================================
-- ROW LEVEL SECURITY (RLS) POLICIES (PRD BAB 5.1 & 7.1)
-- =============================================================================
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.learning_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.module_completions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.quiz_attempts ENABLE ROW LEVEL SECURITY;

-- Semua murid terautentikasi dapat melihat daftar profil untuk Leaderboard
CREATE POLICY "Users readable by authenticated students"
  ON public.users FOR SELECT
  TO authenticated
  USING (true);

-- Murid hanya bisa meng-update profil onboarding miliknya sendiri
CREATE POLICY "Students can update own onboarding profile"
  ON public.users FOR UPDATE
  TO authenticated
  USING (auth.uid() = id);

-- Modul belajar dapat dibaca semua murid yang sudah login Google
CREATE POLICY "Modules readable by authenticated users"
  ON public.learning_modules FOR SELECT
  TO authenticated
  USING (is_published = true);

-- Klaim selesai modul (+20 XP) hanya untuk diri sendiri
CREATE POLICY "Students insert own module completions"
  ON public.module_completions FOR INSERT
  TO authenticated
  WITH CHECK (auth.uid() = user_id);
