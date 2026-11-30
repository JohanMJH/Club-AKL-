-- =============================================================================
-- MIGRATION: 20261130080500_quiz_and_rbac_hardening.sql
-- Tahap B — Pengerasan Keamanan Kuis Harian, Seleksi Paket Harian Anti-Duplikat,
--           Rata-rata Durasi Akurat, Aturan XP & Streak Lengkap, Pemisahan Bank
--           Soal Latihan Bab, Validasi Klaim XP Modul, Least-Privilege Grants,
--           Admin Tim Lomba, dan Penjadwalan pg_cron Reset Mingguan Idempoten.
-- CATATAN: Jangan pernah mengubah baseline 20261130070000_baseline_schema.sql.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. BANK SOAL LATIHAN BAB TERPISAH (public.practice_questions)
--    Mulai kosong (0 baris). Tidak memindahkan atau menghapus soal question_bank.
--    RLS diaktifkan secara eksplisit (tidak bergantung pada event trigger).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.practice_questions (
  id TEXT PRIMARY KEY DEFAULT ('pq-' || gen_random_uuid()::TEXT),
  number INTEGER NOT NULL DEFAULT 1,
  track TEXT NOT NULL DEFAULT 'kelas_x' CHECK (track IN ('kelas_x', 'kelas_xi', 'kelas_xii', 'lomba')),
  topic_id TEXT NOT NULL,
  topic_tag TEXT NOT NULL,
  question_text TEXT NOT NULL,
  image_url TEXT,
  table_data JSONB,
  options JSONB NOT NULL,
  correct_option CHAR(1) NOT NULL CHECK (correct_option IN ('A', 'B', 'C', 'D', 'E')),
  explanation_text TEXT NOT NULL,
  journal_illustration JSONB,
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  created_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.practice_questions OWNER TO postgres;

CREATE INDEX IF NOT EXISTS idx_practice_questions_topic_id
  ON public.practice_questions (topic_id);
CREATE INDEX IF NOT EXISTS idx_practice_questions_track
  ON public.practice_questions (track, number);
CREATE INDEX IF NOT EXISTS idx_practice_questions_created_by
  ON public.practice_questions (created_by);

ALTER TABLE public.practice_questions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Admins can select practice questions" ON public.practice_questions;
DROP POLICY IF EXISTS "Admins can insert practice questions" ON public.practice_questions;
DROP POLICY IF EXISTS "Admins can update practice questions" ON public.practice_questions;
DROP POLICY IF EXISTS "Admins can delete practice questions" ON public.practice_questions;

CREATE POLICY "Admins can select practice questions"
  ON public.practice_questions
  FOR SELECT
  TO authenticated
  USING ((SELECT private.is_admin()));

CREATE POLICY "Admins can insert practice questions"
  ON public.practice_questions
  FOR INSERT
  TO authenticated
  WITH CHECK ((SELECT private.is_admin()));

CREATE POLICY "Admins can update practice questions"
  ON public.practice_questions
  FOR UPDATE
  TO authenticated
  USING ((SELECT private.is_admin()))
  WITH CHECK ((SELECT private.is_admin()));

CREATE POLICY "Admins can delete practice questions"
  ON public.practice_questions
  FOR DELETE
  TO authenticated
  USING ((SELECT private.is_admin()));

-- -----------------------------------------------------------------------------
-- 1B. PENYESUAIAN avg_duration_sec: DEFAULT 0 + REKALKULASI DATA SISWA EKSISTING
-- -----------------------------------------------------------------------------
ALTER TABLE public.users
  ALTER COLUMN avg_duration_sec SET DEFAULT 0;

UPDATE public.users u
SET avg_duration_sec = COALESCE(
  (
    SELECT ROUND(AVG(qa.duration_used_sec))::INT
    FROM public.quiz_attempts qa
    WHERE qa.user_id = u.id
      AND qa.submitted_at IS NOT NULL
      AND qa.duration_used_sec IS NOT NULL
      AND qa.duration_used_sec > 0
  ),
  0
);

-- -----------------------------------------------------------------------------
-- 1C. HELPER STREAK EFEKTIF & LEADERBOARD (STREAK PUTUS TIDAK TAMPIL AKTIF)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.effective_active_streak(
  p_current_streak INTEGER,
  p_last_quiz_date DATE,
  p_streak_freezes INTEGER,
  p_ref_date DATE DEFAULT public.wib_today()
)
RETURNS INTEGER
LANGUAGE sql
STABLE
SET search_path TO ''
AS $$
  SELECT CASE
    WHEN COALESCE(p_current_streak, 0) <= 0 OR p_last_quiz_date IS NULL THEN 0
    WHEN (p_ref_date - p_last_quiz_date) <= 1 THEN p_current_streak
    WHEN (p_ref_date - p_last_quiz_date) = 2 AND COALESCE(p_streak_freezes, 0) > 0 THEN p_current_streak
    ELSE 0
  END;
$$;

ALTER FUNCTION public.effective_active_streak(INTEGER, DATE, INTEGER, DATE) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.get_leaderboard(
  p_period TEXT DEFAULT 'weekly'::TEXT,
  p_class_filter TEXT DEFAULT 'ALL'::TEXT
)
RETURNS TABLE(
  id UUID,
  full_name TEXT,
  grade TEXT,
  is_competition_team BOOLEAN,
  weekly_xp INTEGER,
  total_xp INTEGER,
  current_streak INTEGER,
  streak_freezes INTEGER,
  avg_duration_sec INTEGER
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
  SELECT
    u.id,
    u.full_name,
    COALESCE(u.grade, 'X') AS grade,
    u.is_competition_team,
    u.weekly_xp,
    u.total_xp,
    public.effective_active_streak(
      u.current_streak,
      u.last_quiz_date,
      u.streak_freezes,
      public.wib_today()
    ) AS current_streak,
    u.streak_freezes,
    u.avg_duration_sec
  FROM public.users u
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND u.role = 'student'
    AND u.is_onboarded = TRUE
    AND (
      p_class_filter IS NULL
      OR p_class_filter = 'ALL'
      OR (p_class_filter = 'LOMBA' AND u.is_competition_team = TRUE)
      OR (p_class_filter IN ('X', 'XI', 'XII') AND u.grade = p_class_filter)
    )
  ORDER BY
    CASE WHEN p_period = 'all_time' THEN u.total_xp ELSE u.weekly_xp END DESC,
    CASE WHEN u.avg_duration_sec > 0 THEN u.avg_duration_sec ELSE 999999 END ASC
  LIMIT 50;
$$;

ALTER FUNCTION public.get_leaderboard(TEXT, TEXT) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 2. PERBAIKAN POLICY RLS learning_modules UNTUK anon vs authenticated
--    Memisahkan policy anon agar anon tidak pernah memicu evaluasi private.is_admin()
--    ketika ada modul berstatus is_published = false.
-- -----------------------------------------------------------------------------
DROP POLICY IF EXISTS "Published learning modules readable by all" ON public.learning_modules;
DROP POLICY IF EXISTS "Published learning modules readable by anon" ON public.learning_modules;
DROP POLICY IF EXISTS "Published learning modules readable by authenticated" ON public.learning_modules;

CREATE POLICY "Published learning modules readable by anon"
  ON public.learning_modules
  FOR SELECT
  TO anon
  USING (is_published = TRUE);

CREATE POLICY "Published learning modules readable by authenticated"
  ON public.learning_modules
  FOR SELECT
  TO authenticated
  USING ((is_published = TRUE) OR (SELECT private.is_admin()));

-- -----------------------------------------------------------------------------
-- 3. PENGERASAN RPC KUIS HARIAN:
--    - Pemilihan paket harian: belum pernah dipakai dulu, lalu terlama tidak dipakai.
--      Gagal dengan pesan jelas jika question_bank < 10; tidak simpan paket parsial.
--    - Pre-start guard (questions = [] sebelum mulai), attempt_id wajib milik user,
--      batas draft expires_at, grace period +15s, lintas 00:00 WIB.
--    - Aturan XP (min. 1 jawaban valid A-E dalam paket; 0 jika kosong/palsu).
--    - Aturan Streak (SEMUA soal paket terjawab valid A-E; tidak ubah streak/freeze/
--      last_quiz_date jika tidak lengkap; last_quiz_date tidak pernah mundur).
--    - Rata-rata durasi sebenarnya dari seluruh quiz_attempts yang sudah submit.
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.save_quiz_draft_answers(jsonb);
DROP FUNCTION IF EXISTS public.submit_daily_quiz(jsonb);

CREATE OR REPLACE FUNCTION public.get_or_start_daily_quiz(p_autostart BOOLEAN DEFAULT FALSE)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_now TIMESTAMPTZ := NOW();
  v_today DATE := (v_now AT TIME ZONE 'Asia/Jakarta')::DATE;
  v_quiz public.daily_quizzes;
  v_attempt public.quiz_attempts;
  v_questions JSONB := '[]'::JSONB;
  v_review JSONB := '[]'::JSONB;
  v_item_count INT := 0;
  v_bank_count INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Wajib login sebelum mengakses kuis harian.' USING ERRCODE = '42501';
  END IF;

  -- Prioritaskan sesi in_progress yang masih dalam batas waktu + grace 15 detik
  -- (termasuk sesi yang dimulai sebelum 00:00 WIB dan berlanjut melewati tengah malam).
  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE user_id = v_uid
    AND submitted_at IS NULL
    AND (expires_at + INTERVAL '15 seconds') >= v_now
  ORDER BY started_at DESC
  LIMIT 1;

  IF v_attempt.id IS NOT NULL THEN
    SELECT * INTO v_quiz
    FROM public.daily_quizzes
    WHERE id = v_attempt.daily_quiz_id;
  END IF;

  -- Jika tidak ada sesi lintas tengah malam yang aktif, siapkan/ambil paket hari ini (WIB).
  IF v_quiz.id IS NULL THEN
    PERFORM pg_advisory_xact_lock(hashtext('daily_quiz_pkg:' || v_today::TEXT));

    SELECT * INTO v_quiz
    FROM public.daily_quizzes
    WHERE quiz_date = v_today
    LIMIT 1;

    IF v_quiz.id IS NOT NULL THEN
      SELECT COUNT(*)::INT INTO v_item_count
      FROM public.daily_quiz_items
      WHERE daily_quiz_id = v_quiz.id;
    ELSE
      v_item_count := 0;
    END IF;

    IF v_quiz.id IS NULL OR v_item_count = 0 THEN
      -- Validasi ketat SEBELUM insert agar tidak pernah menyimpan paket kosong/parsial!
      SELECT COUNT(*)::INT INTO v_bank_count
      FROM public.question_bank;

      IF v_bank_count < 10 THEN
        RAISE EXCEPTION 'INSUFFICIENT_QUESTION_BANK: Bank soal kuis harian minimal membutuhkan 10 soal (tersedia saat ini: % soal).', v_bank_count
          USING ERRCODE = 'P0002';
      END IF;

      IF v_quiz.id IS NULL THEN
        INSERT INTO public.daily_quizzes (id, package_code, quiz_date, title, duration_seconds, is_active)
        VALUES (
          'quiz-' || to_char(v_today, 'YYYY-MM-DD'),
          'PAKET-AKL-' || to_char(v_today, 'YYYYMMDD'),
          v_today,
          'Kuis Harian Club AKL • Siklus Akuntansi, Penyesuaian, HPP & Rekonsiliasi',
          900,
          TRUE
        )
        ON CONFLICT (quiz_date) DO UPDATE
          SET is_active = TRUE
        RETURNING * INTO v_quiz;
      ELSIF v_quiz.is_active IS DISTINCT FROM TRUE THEN
        UPDATE public.daily_quizzes
        SET is_active = TRUE
        WHERE id = v_quiz.id
        RETURNING * INTO v_quiz;
      END IF;

      -- Pilih 10 soal: prioritas soal yang belum pernah dipakai (last_used_date IS NULL),
      -- kemudian yang paling lama tidak dipakai (last_used_date ASC).
      INSERT INTO public.daily_quiz_items (daily_quiz_id, question_id, item_order)
      SELECT
        v_quiz.id,
        picked.id,
        ROW_NUMBER() OVER (
          ORDER BY
            picked.last_used_date ASC NULLS FIRST,
            picked.usage_count ASC,
            picked.number ASC,
            picked.created_at ASC,
            picked.id ASC
        )
      FROM (
        SELECT
          qb.id,
          qb.number,
          qb.created_at,
          u.last_used_date,
          COALESCE(u.usage_count, 0) AS usage_count
        FROM public.question_bank qb
        LEFT JOIN (
          SELECT
            dqi.question_id,
            MAX(dq.quiz_date) AS last_used_date,
            COUNT(*) AS usage_count
          FROM public.daily_quiz_items dqi
          JOIN public.daily_quizzes dq ON dq.id = dqi.daily_quiz_id
          GROUP BY dqi.question_id
        ) u ON u.question_id = qb.id
        ORDER BY
          u.last_used_date ASC NULLS FIRST,
          COALESCE(u.usage_count, 0) ASC,
          qb.number ASC,
          qb.created_at ASC,
          qb.id ASC
        LIMIT 10
      ) picked
      ON CONFLICT DO NOTHING;
    END IF;

    SELECT * INTO v_attempt
    FROM public.quiz_attempts
    WHERE user_id = v_uid AND quiz_date_wib = v_today
    LIMIT 1;

    IF v_attempt.id IS NOT NULL AND v_attempt.daily_quiz_id <> v_quiz.id THEN
      SELECT * INTO v_quiz
      FROM public.daily_quizzes
      WHERE id = v_attempt.daily_quiz_id;
    END IF;
  END IF;

  SELECT COUNT(*)::INT INTO v_item_count
  FROM public.daily_quiz_items
  WHERE daily_quiz_id = v_quiz.id;

  IF v_item_count < 10 THEN
    RAISE EXCEPTION 'INSUFFICIENT_QUESTION_BANK: Paket kuis harian tidak lengkap (% dari minimal 10 soal).', v_item_count
      USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.id IS NULL AND p_autostart = TRUE THEN
    INSERT INTO public.quiz_attempts (
      user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, answers
    )
    VALUES (
      v_uid,
      v_quiz.id,
      v_today,
      v_now,
      v_now + make_interval(secs => v_quiz.duration_seconds),
      '{}'::JSONB
    )
    ON CONFLICT (user_id, quiz_date_wib) DO UPDATE
      SET daily_quiz_id = public.quiz_attempts.daily_quiz_id
    RETURNING * INTO v_attempt;
  END IF;

  -- ANTI-LEAK PRE-START: Hanya kirim daftar soal jika sesi benar-benar sudah dimulai!
  IF v_attempt.id IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', qb.id,
          'number', dqi.item_order,
          'track', qb.track,
          'topic_id', qb.topic_id,
          'topic_tag', qb.topic_tag,
          'question_text', qb.question_text,
          'table_data', qb.table_data,
          'options', qb.options
        )
        ORDER BY dqi.item_order ASC
      ),
      '[]'::JSONB
    )
    INTO v_questions
    FROM public.daily_quiz_items dqi
    JOIN public.question_bank qb ON qb.id = dqi.question_id
    WHERE dqi.daily_quiz_id = v_quiz.id;
  END IF;

  IF v_attempt.id IS NOT NULL AND v_attempt.submitted_at IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', qb.id,
          'number', dqi.item_order,
          'track', qb.track,
          'topic_id', qb.topic_id,
          'topic_tag', qb.topic_tag,
          'question_text', qb.question_text,
          'table_data', qb.table_data,
          'options', qb.options,
          'correct_option', TRIM(qb.correct_option),
          'explanation_text', qb.explanation_text,
          'journal_illustration', qb.journal_illustration
        )
        ORDER BY dqi.item_order ASC
      ),
      '[]'::JSONB
    )
    INTO v_review
    FROM public.daily_quiz_items dqi
    JOIN public.question_bank qb ON qb.id = dqi.question_id
    WHERE dqi.daily_quiz_id = v_quiz.id;
  END IF;

  RETURN jsonb_build_object(
    'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
    'wibDate', COALESCE(v_attempt.quiz_date_wib, v_today)::TEXT,
    'attemptId', v_attempt.id,
    'package', jsonb_build_object(
      'id', v_quiz.id,
      'package_code', v_quiz.package_code,
      'title', v_quiz.title,
      'duration_seconds', v_quiz.duration_seconds,
      'question_count', v_item_count
    ),
    'status', CASE
      WHEN v_attempt.id IS NULL THEN 'idle'
      WHEN v_attempt.submitted_at IS NOT NULL THEN 'submitted'
      ELSE 'in_progress'
    END,
    'startedAtMs', CASE WHEN v_attempt.started_at IS NOT NULL THEN (EXTRACT(EPOCH FROM v_attempt.started_at) * 1000)::BIGINT ELSE NULL END,
    'expiresAtMs', CASE WHEN v_attempt.expires_at IS NOT NULL THEN (EXTRACT(EPOCH FROM v_attempt.expires_at) * 1000)::BIGINT ELSE NULL END,
    'savedAnswers', COALESCE(v_attempt.answers, '{}'::JSONB),
    'questions', v_questions,
    'result', CASE
      WHEN v_attempt.submitted_at IS NOT NULL THEN jsonb_build_object(
        'score', v_attempt.score,
        'correctCount', COALESCE((v_attempt.xp_breakdown->>'correctCount')::INT, 0),
        'answeredCount', COALESCE((v_attempt.xp_breakdown->>'answeredCount')::INT, 0),
        'streakEligible', COALESCE((v_attempt.xp_breakdown->>'streakEligible')::BOOLEAN, FALSE),
        'totalQuestions', COALESCE((v_attempt.xp_breakdown->>'totalQuestions')::INT, v_item_count),
        'totalXpEarned', v_attempt.xp_earned,
        'durationUsedSec', v_attempt.duration_used_sec,
        'xpBreakdown', COALESCE(v_attempt.xp_breakdown, '{}'::JSONB)
      )
      ELSE NULL
    END,
    'reviewQuestions', CASE WHEN v_attempt.submitted_at IS NOT NULL THEN v_review ELSE NULL END
  );
END;
$$;

ALTER FUNCTION public.get_or_start_daily_quiz(BOOLEAN) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.save_quiz_draft_answers(
  p_attempt_id UUID,
  p_answers JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_now TIMESTAMPTZ := NOW();
  v_attempt public.quiz_attempts;
  v_clean_answers JSONB := COALESCE(p_answers, '{}'::JSONB);
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Wajib login untuk menyimpan draf jawaban.' USING ERRCODE = '42501';
  END IF;

  IF p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'SESSION_NOT_STARTED: attempt_id wajib disertakan.' USING ERRCODE = '22023';
  END IF;

  IF jsonb_typeof(v_clean_answers) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_ANSWERS: Format jawaban draf harus berupa objek JSON.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE id = p_attempt_id
    AND user_id = v_uid
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'SESSION_NOT_STARTED: Sesi kuis tidak ditemukan atau bukan milik Anda.' USING ERRCODE = 'P0002';
  END IF;

  IF v_attempt.submitted_at IS NOT NULL THEN
    RAISE EXCEPTION 'QUIZ_ALREADY_SUBMITTED: Sesi kuis sudah dikumpulkan.' USING ERRCODE = 'P0001';
  END IF;

  IF v_now > v_attempt.expires_at THEN
    RAISE EXCEPTION 'QUIZ_EXPIRED: Batas waktu penyimpanan draf kuis telah berakhir.' USING ERRCODE = 'P0001';
  END IF;

  UPDATE public.quiz_attempts
  SET answers = v_clean_answers
  WHERE id = v_attempt.id;

  RETURN jsonb_build_object(
    'saved', TRUE,
    'attemptId', v_attempt.id,
    'wibDate', v_attempt.quiz_date_wib::TEXT,
    'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT
  );
END;
$$;

ALTER FUNCTION public.save_quiz_draft_answers(UUID, JSONB) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.submit_daily_quiz(
  p_attempt_id UUID,
  p_answers JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_now TIMESTAMPTZ := NOW();
  v_now_wib_week DATE := date_trunc('week', (v_now AT TIME ZONE 'Asia/Jakarta'))::DATE;
  v_user public.users;
  v_quiz public.daily_quizzes;
  v_attempt public.quiz_attempts;
  v_quiz_date DATE;
  v_grace_deadline TIMESTAMPTZ;
  v_used_saved_draft BOOLEAN := FALSE;
  v_effective_answers JSONB := '{}'::JSONB;
  v_ans TEXT;
  v_total INT := 0;
  v_answered INT := 0;
  v_correct INT := 0;
  v_score INT := 0;
  v_duration_sec INT := 0;
  v_avg_duration_sec INT := 0;
  v_streak_eligible BOOLEAN := FALSE;
  v_base_xp INT := 0;
  v_correct_xp INT := 0;
  v_perfect_xp INT := 0;
  v_speed_xp INT := 0;
  v_total_xp INT := 0;
  v_weekly_xp_delta INT := 0;
  v_new_streak INT := 0;
  v_new_longest_streak INT := 0;
  v_new_freezes INT := 0;
  v_freeze_used BOOLEAN := FALSE;
  v_freeze_awarded BOOLEAN := FALSE;
  v_next_last_quiz_date DATE;
  v_breakdown JSONB;
  v_review JSONB := '[]'::JSONB;
  rec RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sesi pengguna tidak ditemukan.' USING ERRCODE = '42501';
  END IF;

  IF p_attempt_id IS NULL THEN
    RAISE EXCEPTION 'SESSION_NOT_STARTED: attempt_id wajib disertakan. Mulai sesi kuis terlebih dahulu.' USING ERRCODE = 'P0002';
  END IF;

  -- Kunci baris user untuk mencegah race condition double-submit paralel
  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_uid
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  -- Kunci baris attempt yang benar-benar milik user (mendukung lintas 00:00 WIB)
  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE id = p_attempt_id
    AND user_id = v_uid
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    RAISE EXCEPTION 'SESSION_NOT_STARTED: Sesi kuis belum dimulai atau bukan milik Anda.' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_quiz
  FROM public.daily_quizzes
  WHERE id = v_attempt.daily_quiz_id;

  IF v_quiz.id IS NULL THEN
    RAISE EXCEPTION 'QUIZ_PACKAGE_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  v_quiz_date := v_attempt.quiz_date_wib;

  -- IDEMPOTENSI KETAT: Jika sesi sudah disubmit, kembalikan hasil lama TANPA tambah XP/Streak lagi
  IF v_attempt.submitted_at IS NOT NULL THEN
    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', qb.id,
          'number', dqi.item_order,
          'track', qb.track,
          'topic_id', qb.topic_id,
          'topic_tag', qb.topic_tag,
          'question_text', qb.question_text,
          'table_data', qb.table_data,
          'options', qb.options,
          'correct_option', TRIM(qb.correct_option),
          'explanation_text', qb.explanation_text,
          'journal_illustration', qb.journal_illustration
        )
        ORDER BY dqi.item_order ASC
      ),
      '[]'::JSONB
    )
    INTO v_review
    FROM public.daily_quiz_items dqi
    JOIN public.question_bank qb ON qb.id = dqi.question_id
    WHERE dqi.daily_quiz_id = v_attempt.daily_quiz_id;

    RETURN jsonb_build_object(
      'alreadySubmitted', TRUE,
      'attemptId', v_attempt.id,
      'usedSavedDraft', COALESCE((v_attempt.xp_breakdown->>'usedSavedDraft')::BOOLEAN, FALSE),
      'answeredCount', COALESCE((v_attempt.xp_breakdown->>'answeredCount')::INT, 0),
      'streakEligible', COALESCE((v_attempt.xp_breakdown->>'streakEligible')::BOOLEAN, FALSE),
      'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
      'wibDate', v_quiz_date::TEXT,
      'savedAnswers', v_attempt.answers,
      'result', jsonb_build_object(
        'score', v_attempt.score,
        'correctCount', COALESCE((v_attempt.xp_breakdown->>'correctCount')::INT, 0),
        'answeredCount', COALESCE((v_attempt.xp_breakdown->>'answeredCount')::INT, 0),
        'streakEligible', COALESCE((v_attempt.xp_breakdown->>'streakEligible')::BOOLEAN, FALSE),
        'totalQuestions', COALESCE((v_attempt.xp_breakdown->>'totalQuestions')::INT, jsonb_array_length(v_review)),
        'totalXpEarned', v_attempt.xp_earned,
        'durationUsedSec', v_attempt.duration_used_sec,
        'xpBreakdown', COALESCE(v_attempt.xp_breakdown, '{}'::JSONB)
      ),
      'userStats', jsonb_build_object(
        'total_xp', v_user.total_xp,
        'weekly_xp', v_user.weekly_xp,
        'current_streak', v_user.current_streak,
        'effective_streak', public.effective_active_streak(v_user.current_streak, v_user.last_quiz_date, v_user.streak_freezes, public.wib_today()),
        'longest_streak', v_user.longest_streak,
        'streak_freezes', v_user.streak_freezes,
        'last_quiz_date', v_user.last_quiz_date,
        'avg_duration_sec', v_user.avg_duration_sec
      ),
      'reviewQuestions', v_review
    );
  END IF;

  -- Validasi batas waktu + grace period 15 detik:
  -- Lewat expires_at + 15 detik -> abaikan p_answers klien, nilai draf tersimpan terakhir!
  v_grace_deadline := v_attempt.expires_at + INTERVAL '15 seconds';
  IF v_now > v_grace_deadline THEN
    v_used_saved_draft := TRUE;
    v_effective_answers := COALESCE(v_attempt.answers, '{}'::JSONB);
  ELSE
    IF p_answers IS NOT NULL AND jsonb_typeof(p_answers) <> 'object' THEN
      RAISE EXCEPTION 'INVALID_ANSWERS: Format jawaban harus berupa objek JSON.' USING ERRCODE = '22023';
    END IF;
    v_effective_answers := COALESCE(p_answers, '{}'::JSONB);
  END IF;

  -- Hitung jumlah soal paket, jumlah jawaban valid (A-E) khusus ID dalam paket, dan jumlah benar
  FOR rec IN
    SELECT qb.id, TRIM(qb.correct_option) AS key_opt
    FROM public.daily_quiz_items dqi
    JOIN public.question_bank qb ON qb.id = dqi.question_id
    WHERE dqi.daily_quiz_id = v_attempt.daily_quiz_id
    ORDER BY dqi.item_order ASC
  LOOP
    v_total := v_total + 1;
    v_ans := UPPER(TRIM(COALESCE(v_effective_answers->>(rec.id::TEXT), '')));
    IF v_ans IN ('A', 'B', 'C', 'D', 'E') THEN
      v_answered := v_answered + 1;
      IF v_ans = rec.key_opt THEN
        v_correct := v_correct + 1;
      END IF;
    END IF;
  END LOOP;

  IF v_total = 0 THEN
    RAISE EXCEPTION 'EMPTY_QUIZ_PACKAGE' USING ERRCODE = 'P0002';
  END IF;

  v_score := ROUND((v_correct::NUMERIC / v_total::NUMERIC) * 100)::INT;

  IF v_used_saved_draft THEN
    v_duration_sec := v_quiz.duration_seconds;
  ELSE
    v_duration_sec := LEAST(
      v_quiz.duration_seconds,
      GREATEST(1, EXTRACT(EPOCH FROM (LEAST(v_now, v_attempt.expires_at) - v_attempt.started_at))::INT)
    );
  END IF;

  -- Aturan 4b: Streak hanya dihitung jika SEMUA soal paket memiliki jawaban valid (A-E)
  v_streak_eligible := (v_answered = v_total AND v_total > 0);

  -- Aturan 4a: Admin = 0 XP; Siswa mendapat XP hanya jika minimal 1 jawaban valid (A-E) dalam paket
  IF v_user.role = 'admin' OR v_answered = 0 THEN
    v_base_xp := 0;
    v_correct_xp := 0;
    v_perfect_xp := 0;
    v_speed_xp := 0;
    v_total_xp := 0;
    v_weekly_xp_delta := 0;
  ELSE
    v_base_xp := 100;
    v_correct_xp := v_correct * 15;
    v_perfect_xp := CASE WHEN v_correct = v_total THEN 50 ELSE 0 END;
    v_speed_xp := CASE
      WHEN NOT v_used_saved_draft
        AND v_correct >= CEIL(v_total * 0.6)
        AND v_duration_sec < (v_quiz.duration_seconds / 2)
      THEN 25
      ELSE 0
    END;
    v_total_xp := v_base_xp + v_correct_xp + v_perfect_xp + v_speed_xp;
    -- Weekly XP mengikuti minggu ISO (mulai Senin 00:00 WIB) milik quiz_date_wib sesi
    v_weekly_xp_delta := CASE
      WHEN date_trunc('week', v_quiz_date::TIMESTAMP)::DATE = v_now_wib_week THEN v_total_xp
      ELSE 0
    END;
  END IF;

  -- Siapkan state streak/freeze/last_quiz_date (4c: TIDAK berubah jika tidak lengkap atau role admin)
  v_new_streak := COALESCE(v_user.current_streak, 0);
  v_new_longest_streak := COALESCE(v_user.longest_streak, 0);
  v_new_freezes := COALESCE(v_user.streak_freezes, 0);
  v_next_last_quiz_date := v_user.last_quiz_date;

  IF v_user.role <> 'admin' AND v_streak_eligible THEN
    IF v_user.last_quiz_date IS NULL THEN
      v_new_streak := 1;
      v_next_last_quiz_date := v_quiz_date;
    ELSIF v_user.last_quiz_date > v_quiz_date THEN
      -- Sesi tanggal lebih lama diselesaikan belakangan: last_quiz_date TIDAK BOLEH MUNDUR
      v_new_streak := COALESCE(v_user.current_streak, 1);
      v_next_last_quiz_date := v_user.last_quiz_date;
    ELSIF v_user.last_quiz_date = v_quiz_date THEN
      v_new_streak := GREATEST(1, COALESCE(v_user.current_streak, 1));
      v_next_last_quiz_date := v_user.last_quiz_date;
    ELSIF v_user.last_quiz_date = (v_quiz_date - 1) THEN
      v_new_streak := COALESCE(v_user.current_streak, 0) + 1;
      v_next_last_quiz_date := v_quiz_date;
    ELSIF (v_quiz_date - v_user.last_quiz_date) = 2 AND v_new_freezes > 0 THEN
      -- Gunakan 1 Streak Freeze otomatis jika bolong tepat 1 hari relatif terhadap quiz_date_wib
      v_new_freezes := v_new_freezes - 1;
      v_new_streak := COALESCE(v_user.current_streak, 0) + 1;
      v_freeze_used := TRUE;
      v_next_last_quiz_date := v_quiz_date;
    ELSE
      v_new_streak := 1;
      v_next_last_quiz_date := v_quiz_date;
    END IF;

    IF v_new_streak > COALESCE(v_user.current_streak, 0) AND (v_new_streak % 7) = 0 THEN
      v_new_freezes := v_new_freezes + 1;
      v_freeze_awarded := TRUE;
    END IF;

    v_new_longest_streak := GREATEST(v_new_longest_streak, v_new_streak);
  END IF;

  v_breakdown := jsonb_build_object(
    'correctCount', v_correct,
    'answeredCount', v_answered,
    'streakEligible', v_streak_eligible,
    'totalQuestions', v_total,
    'baseXp', v_base_xp,
    'correctXp', v_correct_xp,
    'perfectBonusXp', v_perfect_xp,
    'speedBonusXp', v_speed_xp,
    'weeklyXpDelta', v_weekly_xp_delta,
    'usedSavedDraft', v_used_saved_draft,
    'quizDateWib', v_quiz_date::TEXT,
    'freezeUsed', v_freeze_used,
    'freezeAwarded', v_freeze_awarded
  );

  -- Simpan hasil submit attempt lebih dulu agar perhitungan AVG(duration_used_sec) menyertakan attempt ini
  UPDATE public.quiz_attempts
  SET submitted_at = v_now,
      answers = v_effective_answers,
      score = v_score,
      xp_earned = v_total_xp,
      duration_used_sec = v_duration_sec,
      xp_breakdown = v_breakdown
  WHERE id = v_attempt.id
  RETURNING * INTO v_attempt;

  -- Hitung rata-rata durasi sebenarnya dari seluruh quiz_attempts user yang sudah submit
  SELECT COALESCE(ROUND(AVG(qa.duration_used_sec))::INT, 0)
  INTO v_avg_duration_sec
  FROM public.quiz_attempts qa
  WHERE qa.user_id = v_uid
    AND qa.submitted_at IS NOT NULL
    AND qa.duration_used_sec IS NOT NULL
    AND qa.duration_used_sec > 0;

  IF v_user.role <> 'admin' THEN
    UPDATE public.users
    SET total_xp = total_xp + v_total_xp,
        weekly_xp = weekly_xp + v_weekly_xp_delta,
        current_streak = CASE WHEN v_streak_eligible THEN v_new_streak ELSE current_streak END,
        longest_streak = CASE WHEN v_streak_eligible THEN v_new_longest_streak ELSE longest_streak END,
        streak_freezes = CASE WHEN v_streak_eligible THEN v_new_freezes ELSE streak_freezes END,
        last_quiz_date = CASE
          WHEN v_streak_eligible THEN GREATEST(COALESCE(last_quiz_date, v_quiz_date), v_next_last_quiz_date)
          ELSE last_quiz_date
        END,
        avg_duration_sec = v_avg_duration_sec
    WHERE id = v_uid
    RETURNING * INTO v_user;
  END IF;

  -- Kembalikan pembahasan lengkap setelah status resmi submitted
  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', qb.id,
        'number', dqi.item_order,
        'track', qb.track,
        'topic_id', qb.topic_id,
        'topic_tag', qb.topic_tag,
        'question_text', qb.question_text,
        'table_data', qb.table_data,
        'options', qb.options,
        'correct_option', TRIM(qb.correct_option),
        'explanation_text', qb.explanation_text,
        'journal_illustration', qb.journal_illustration
      )
      ORDER BY dqi.item_order ASC
    ),
    '[]'::JSONB
  )
  INTO v_review
  FROM public.daily_quiz_items dqi
  JOIN public.question_bank qb ON qb.id = dqi.question_id
  WHERE dqi.daily_quiz_id = v_attempt.daily_quiz_id;

  RETURN jsonb_build_object(
    'alreadySubmitted', FALSE,
    'attemptId', v_attempt.id,
    'usedSavedDraft', v_used_saved_draft,
    'answeredCount', v_answered,
    'streakEligible', v_streak_eligible,
    'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
    'wibDate', v_quiz_date::TEXT,
    'savedAnswers', v_attempt.answers,
    'result', jsonb_build_object(
      'score', v_score,
      'correctCount', v_correct,
      'answeredCount', v_answered,
      'streakEligible', v_streak_eligible,
      'totalQuestions', v_total,
      'totalXpEarned', v_total_xp,
      'durationUsedSec', v_duration_sec,
      'xpBreakdown', v_breakdown
    ),
    'userStats', jsonb_build_object(
      'total_xp', v_user.total_xp,
      'weekly_xp', v_user.weekly_xp,
      'current_streak', v_user.current_streak,
      'effective_streak', public.effective_active_streak(v_user.current_streak, v_user.last_quiz_date, v_user.streak_freezes, public.wib_today()),
      'longest_streak', v_user.longest_streak,
      'streak_freezes', v_user.streak_freezes,
      'last_quiz_date', v_user.last_quiz_date,
      'avg_duration_sec', v_user.avg_duration_sec
    ),
    'reviewQuestions', v_review
  );
END;
$$;

ALTER FUNCTION public.submit_daily_quiz(UUID, JSONB) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 4. ISOLASI LATIHAN BAB KE public.practice_questions:
--    Hanya filter berdasarkan topic_id (tanpa fallback track), dengan ORDER BY
--    eksplisit sebelum LIMIT 5. Hapus overload legacy submit_topic_practice(uuid[], jsonb).
-- -----------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.submit_topic_practice(uuid[], jsonb);

CREATE OR REPLACE FUNCTION public.get_topic_practice_questions(
  p_topic_id TEXT,
  p_track TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_clean_topic TEXT := TRIM(COALESCE(p_topic_id, ''));
  v_list JSONB := '[]'::JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF v_clean_topic = '' THEN
    RETURN '[]'::JSONB;
  END IF;

  SELECT COALESCE(
    jsonb_agg(
      jsonb_build_object(
        'id', q.id,
        'number', q.rn,
        'track', q.track,
        'topic_id', q.topic_id,
        'topic_tag', q.topic_tag,
        'question_text', q.question_text,
        'table_data', q.table_data,
        'options', q.options
      )
      ORDER BY q.rn ASC
    ),
    '[]'::JSONB
  )
  INTO v_list
  FROM (
    SELECT
      picked.*,
      ROW_NUMBER() OVER (ORDER BY picked.number ASC, picked.created_at ASC, picked.id ASC) AS rn
    FROM (
      SELECT pq.*
      FROM public.practice_questions pq
      WHERE pq.is_published = TRUE
        AND pq.topic_id = v_clean_topic
      ORDER BY pq.number ASC, pq.created_at ASC, pq.id ASC
      LIMIT 5
    ) picked
  ) q;

  RETURN v_list;
END;
$$;

ALTER FUNCTION public.get_topic_practice_questions(TEXT, TEXT) OWNER TO postgres;

CREATE OR REPLACE FUNCTION public.submit_topic_practice(
  p_question_ids TEXT[],
  p_answers JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_clean_answers JSONB := COALESCE(p_answers, '{}'::JSONB);
  v_total INT := 0;
  v_correct INT := 0;
  v_review JSONB := '[]'::JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF jsonb_typeof(v_clean_answers) <> 'object' THEN
    RAISE EXCEPTION 'INVALID_ANSWERS' USING ERRCODE = '22023';
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (
      WHERE UPPER(TRIM(COALESCE(v_clean_answers->>(pq.id::TEXT), ''))) = TRIM(pq.correct_option)
    )::INT,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', pq.id,
          'number', pq.number,
          'track', pq.track,
          'topic_id', pq.topic_id,
          'topic_tag', pq.topic_tag,
          'question_text', pq.question_text,
          'table_data', pq.table_data,
          'options', pq.options,
          'correct_option', TRIM(pq.correct_option),
          'explanation_text', pq.explanation_text,
          'journal_illustration', pq.journal_illustration
        )
        ORDER BY pq.number ASC, pq.created_at ASC
      ),
      '[]'::JSONB
    )
  INTO v_total, v_correct, v_review
  FROM public.practice_questions pq
  WHERE pq.is_published = TRUE
    AND pq.id = ANY(COALESCE(p_question_ids, ARRAY[]::TEXT[]));

  RETURN jsonb_build_object(
    'score', CASE WHEN v_total > 0 THEN ROUND((v_correct::NUMERIC / v_total::NUMERIC) * 100)::INT ELSE 0 END,
    'correctCount', v_correct,
    'totalQuestions', v_total,
    'reviewQuestions', v_review
  );
END;
$$;

ALTER FUNCTION public.submit_topic_practice(TEXT[], JSONB) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 5. VALIDASI claim_module_xp HANYA UNTUK ID MODUL TERBIT (learning_modules)
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_module_xp(p_module_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_module_id TEXT := TRIM(COALESCE(p_module_slug, ''));
  v_module public.learning_modules;
  v_user public.users;
  v_xp_reward INT := 0;
  v_inserted INT := 0;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF v_module_id = '' THEN
    RAISE EXCEPTION 'INVALID_MODULE: ID modul wajib diisi.' USING ERRCODE = '22023';
  END IF;

  SELECT * INTO v_module
  FROM public.learning_modules
  WHERE id = v_module_id
    AND is_published = TRUE;

  IF v_module.id IS NULL THEN
    RAISE EXCEPTION 'MODULE_NOT_FOUND_OR_UNPUBLISHED: ID modul tidak ditemukan atau belum diterbitkan.'
      USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_uid
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  v_xp_reward := CASE
    WHEN v_user.role = 'admin' THEN 0
    ELSE GREATEST(0, COALESCE(v_module.xp_reward, 20))
  END;

  INSERT INTO public.user_module_progress (user_id, module_slug, xp_awarded)
  VALUES (v_uid, v_module.id, v_xp_reward)
  ON CONFLICT (user_id, module_slug) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 AND v_xp_reward > 0 THEN
    UPDATE public.users
    SET total_xp = total_xp + v_xp_reward,
        weekly_xp = weekly_xp + v_xp_reward
    WHERE id = v_uid
    RETURNING * INTO v_user;
  END IF;

  RETURN jsonb_build_object(
    'alreadyClaimed', (v_inserted = 0),
    'moduleId', v_module.id,
    'xpAwarded', CASE WHEN v_inserted > 0 THEN v_xp_reward ELSE 0 END,
    'totalXp', COALESCE(v_user.total_xp, 0),
    'weeklyXp', COALESCE(v_user.weekly_xp, 0)
  );
END;
$$;

ALTER FUNCTION public.claim_module_xp(TEXT) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 6. RPC KHUSUS ADMIN UNTUK MENGATUR is_competition_team SISWA
-- -----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_competition_team(
  p_user_id UUID,
  p_is_competition_team BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $$
DECLARE
  v_updated public.users;
BEGIN
  IF NOT (SELECT private.is_admin()) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hanya akun Admin yang diizinkan mengubah status Tim Lomba siswa.'
      USING ERRCODE = '42501';
  END IF;

  IF p_user_id IS NULL OR p_is_competition_team IS NULL THEN
    RAISE EXCEPTION 'INVALID_INPUT: ID siswa dan status Tim Lomba wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  UPDATE public.users
  SET is_competition_team = p_is_competition_team
  WHERE id = p_user_id
    AND role = 'student'
  RETURNING * INTO v_updated;

  IF v_updated.id IS NULL THEN
    RAISE EXCEPTION 'STUDENT_NOT_FOUND: Akun siswa tidak ditemukan.'
      USING ERRCODE = 'P0002';
  END IF;

  RETURN jsonb_build_object(
    'id', v_updated.id,
    'full_name', v_updated.full_name,
    'grade', v_updated.grade,
    'is_competition_team', v_updated.is_competition_team
  );
END;
$$;

ALTER FUNCTION public.admin_set_competition_team(UUID, BOOLEAN) OWNER TO postgres;

-- -----------------------------------------------------------------------------
-- 7. PENCABUTAN HAK BERLEBIH (LEAST PRIVILEGE) — TABEL, KOLOM, DAN FUNGSI
--    Catatan: Default EXECUTE ke PUBLIC tidak dapat dicabut dengan
--    ALTER DEFAULT PRIVILEGES per skema; wajib REVOKE eksplisit per fungsi.
-- -----------------------------------------------------------------------------
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON SEQUENCES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public
  REVOKE ALL ON FUNCTIONS FROM PUBLIC, anon, authenticated;

REVOKE ALL ON SCHEMA private FROM PUBLIC, anon, authenticated, service_role;
GRANT USAGE ON SCHEMA private TO authenticated, service_role;

REVOKE ALL ON TABLE private.admin_emails FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON TABLE public.users FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.learning_modules FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.module_completions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.user_module_progress FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.question_bank FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.practice_questions FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.daily_quizzes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.daily_quiz_items FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.quiz_attempts FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.import_batches FROM PUBLIC, anon, authenticated;

GRANT SELECT ON TABLE public.users TO authenticated;
GRANT UPDATE (full_name, nis, grade, is_onboarded) ON TABLE public.users TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.users TO service_role;

GRANT SELECT ON TABLE public.learning_modules TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON TABLE public.learning_modules TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.learning_modules TO service_role;

GRANT SELECT ON TABLE public.module_completions TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.module_completions TO service_role;

GRANT SELECT ON TABLE public.user_module_progress TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_module_progress TO service_role;

GRANT SELECT ON TABLE public.quiz_attempts TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.quiz_attempts TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.question_bank TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.practice_questions TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.daily_quizzes TO authenticated, service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.daily_quiz_items TO authenticated, service_role;
GRANT SELECT, INSERT ON TABLE public.import_batches TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.import_batches TO service_role;

-- REVOKE EXECUTE eksplisit PER FUNGSI (termasuk PUBLIC!) lalu GRANT minimal:
REVOKE ALL ON FUNCTION private.is_admin() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_server_time() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_server_time() TO anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.wib_today() FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.wib_today() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.effective_active_streak(INTEGER, DATE, INTEGER, DATE) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.effective_active_streak(INTEGER, DATE, INTEGER, DATE) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.claim_module_xp(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.claim_module_xp(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_leaderboard(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_leaderboard(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_or_start_daily_quiz(BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_or_start_daily_quiz(BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.save_quiz_draft_answers(UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.save_quiz_draft_answers(UUID, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.submit_daily_quiz(UUID, JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_daily_quiz(UUID, JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.get_topic_practice_questions(TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_topic_practice_questions(TEXT, TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.submit_topic_practice(TEXT[], JSONB) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.submit_topic_practice(TEXT[], JSONB) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_reset_leaderboard(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_reset_leaderboard(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.admin_set_competition_team(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.admin_set_competition_team(UUID, BOOLEAN) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.handle_new_google_user() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_email_admin_service(TEXT) FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.is_email_admin_service(TEXT) TO service_role;

REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.sync_student_progress(
  TEXT, TEXT, TEXT, TEXT, TEXT, BOOLEAN, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, INTEGER, BOOLEAN
) FROM PUBLIC, anon, authenticated, service_role;

REVOKE ALL ON FUNCTION public.verify_admin_google_login(TEXT, TEXT, TEXT) FROM PUBLIC, anon, authenticated, service_role;

-- -----------------------------------------------------------------------------
-- 8. PG_CRON IDEMPOTEN: RESET weekly_xp SETIAP SENIN 00:00 WIB ('0 17 * * 0')
-- -----------------------------------------------------------------------------
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;

DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  FOR v_job_id IN
    SELECT jobid
    FROM cron.job
    WHERE jobname = 'reset-weekly-leaderboard-monday-wib'
  LOOP
    PERFORM cron.unschedule(v_job_id);
  END LOOP;

  PERFORM cron.schedule(
    'reset-weekly-leaderboard-monday-wib',
    '0 17 * * 0',
    $cron$UPDATE public.users SET weekly_xp = 0 WHERE weekly_xp <> 0;$cron$
  );
END;
$$;
