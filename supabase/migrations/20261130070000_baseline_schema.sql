-- =============================================================================
-- BASELINE MIGRATION: 20261130070000_baseline_schema.sql
-- Sumber: _audit/schema_live.sql + _audit/triggers.csv (on_auth_user_created)
-- Bebas Data Pribadi (0 email / PII). Seed admin pertama lihat supabase/seed.sql.
--
-- Catatan Ringkas Selisih _audit vs SQL Lama (supabase/migrations_archive/):
-- 1. Ekstensi & Cron : pg_cron belum aktif di DB live (cron.job belum ada).
-- 2. Tipe PK & FK    : learning_modules, question_bank, daily_quizzes memakai TEXT PK
--                      (bukan UUID seperti schema_legacy.sql).
-- 3. Kolom hilang    : track_label, pdf_filename, pdf_content, question_bank.number,
--                      daily_quizzes.package_code kini tercakup utuh.
-- 4. Fungsi & RPC    : 7 RPC kuis/progres yang sebelumnya hanya komentar di 003
--                      kini tersimpan lengkap sesuai definisi aktif.
-- 5. RLS & Grants    : 25 policy aktif + grants dicerminkan persis seperti _audit
--                      (dengan REVOKE pra-GRANT agar tidak tercemar default privileges lokal);
--                      pengerasan hak berlebih & anti-cheat dilakukan di migrasi Tahap B.
-- 6. Trigger Auth    : on_auth_user_created pada auth.users ditambahkan eksplisit.
-- =============================================================================



SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;


CREATE SCHEMA IF NOT EXISTS "private";


ALTER SCHEMA "private" OWNER TO "postgres";


CREATE SCHEMA IF NOT EXISTS "public";


ALTER SCHEMA "public" OWNER TO "pg_database_owner";


COMMENT ON SCHEMA "public" IS 'standard public schema';



CREATE OR REPLACE FUNCTION "private"."is_admin"() RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.users
    WHERE id = (SELECT auth.uid())
      AND role = 'admin'
  );
$$;


ALTER FUNCTION "private"."is_admin"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."admin_reset_leaderboard"("p_scope" "text" DEFAULT 'all'::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_affected INT := 0;
BEGIN
  -- Verifikasi RBAC ketat sisi server: hanya role === 'admin' yang diizinkan!
  IF NOT (SELECT private.is_admin()) THEN
    RAISE EXCEPTION 'FORBIDDEN: Hanya akun Admin yang diizinkan mereset Papan Peringkat.'
      USING ERRCODE = '42501';
  END IF;

  IF p_scope = 'weekly' THEN
    UPDATE public.users
    SET weekly_xp = 0
    WHERE role = 'student';
    GET DIAGNOSTICS v_affected = ROW_COUNT;
  ELSE
    UPDATE public.users
    SET total_xp = 0,
        weekly_xp = 0,
        current_streak = 0,
        longest_streak = 0,
        streak_freezes = 0,
        last_quiz_date = NULL,
        avg_duration_sec = 0
    WHERE role = 'student';
    GET DIAGNOSTICS v_affected = ROW_COUNT;
  END IF;

  RETURN jsonb_build_object(
    'resetScope', CASE WHEN p_scope = 'weekly' THEN 'weekly' ELSE 'all' END,
    'affectedStudents', v_affected,
    'resetAt', NOW()
  );
END;
$$;


ALTER FUNCTION "public"."admin_reset_leaderboard"("p_scope" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."claim_module_xp"("p_module_slug" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_inserted INT := 0;
  v_user public.users;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  IF p_module_slug IS NULL OR TRIM(p_module_slug) = '' THEN
    RAISE EXCEPTION 'INVALID_MODULE' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.user_module_progress (user_id, module_slug, xp_awarded)
  VALUES (v_uid, TRIM(p_module_slug), 20)
  ON CONFLICT (user_id, module_slug) DO NOTHING;

  GET DIAGNOSTICS v_inserted = ROW_COUNT;

  IF v_inserted > 0 THEN
    UPDATE public.users
    SET total_xp = total_xp + 20,
        weekly_xp = weekly_xp + 20
    WHERE id = v_uid
    RETURNING * INTO v_user;
  ELSE
    SELECT * INTO v_user FROM public.users WHERE id = v_uid;
  END IF;

  RETURN jsonb_build_object(
    'alreadyClaimed', (v_inserted = 0),
    'xpAwarded', CASE WHEN v_inserted > 0 THEN 20 ELSE 0 END,
    'totalXp', COALESCE(v_user.total_xp, 0),
    'weeklyXp', COALESCE(v_user.weekly_xp, 0)
  );
END;
$$;


ALTER FUNCTION "public"."claim_module_xp"("p_module_slug" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_leaderboard"("p_period" "text" DEFAULT 'weekly'::"text", "p_class_filter" "text" DEFAULT 'ALL'::"text") RETURNS TABLE("id" "uuid", "full_name" "text", "grade" "text", "is_competition_team" boolean, "weekly_xp" integer, "total_xp" integer, "current_streak" integer, "streak_freezes" integer, "avg_duration_sec" integer)
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT
    u.id,
    u.full_name,
    COALESCE(u.grade, 'X') AS grade,
    u.is_competition_team,
    u.weekly_xp,
    u.total_xp,
    u.current_streak,
    u.streak_freezes,
    u.avg_duration_sec
  FROM public.users u
  WHERE (SELECT auth.uid()) IS NOT NULL
    AND u.role = 'student'
    AND u.is_onboarded = true
    AND (
      p_class_filter IS NULL
      OR p_class_filter = 'ALL'
      OR (p_class_filter = 'LOMBA' AND u.is_competition_team = true)
      OR (p_class_filter IN ('X', 'XI', 'XII') AND u.grade = p_class_filter)
    )
  ORDER BY
    CASE WHEN p_period = 'all_time' THEN u.total_xp ELSE u.weekly_xp END DESC,
    CASE WHEN u.avg_duration_sec > 0 THEN u.avg_duration_sec ELSE 999999 END ASC
  LIMIT 50;
$$;


ALTER FUNCTION "public"."get_leaderboard"("p_period" "text", "p_class_filter" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_or_start_daily_quiz"("p_autostart" boolean DEFAULT false) RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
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
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Wajib login sebelum mengakses kuis harian.' USING ERRCODE = '42501';
  END IF;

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

  SELECT COUNT(*) INTO v_item_count
  FROM public.daily_quiz_items
  WHERE daily_quiz_id = v_quiz.id;

  IF v_item_count = 0 THEN
    INSERT INTO public.daily_quiz_items (daily_quiz_id, question_id, item_order)
    SELECT v_quiz.id, q.id, ROW_NUMBER() OVER (ORDER BY q.number ASC, q.id ASC)
    FROM (
      SELECT id, number
      FROM public.question_bank
      ORDER BY number ASC, created_at ASC
      LIMIT 10
    ) q
    ON CONFLICT DO NOTHING;
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE user_id = v_uid AND quiz_date_wib = v_today
  LIMIT 1;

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
      SET daily_quiz_id = EXCLUDED.daily_quiz_id
    RETURNING * INTO v_attempt;
  END IF;

  -- Susun daftar soal TANPA correct_option, TANPA explanation_text, TANPA journal_illustration!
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
    'wibDate', v_today::TEXT,
    'package', jsonb_build_object(
      'id', v_quiz.id,
      'package_code', v_quiz.package_code,
      'title', v_quiz.title,
      'duration_seconds', v_quiz.duration_seconds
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
        'totalQuestions', COALESCE((v_attempt.xp_breakdown->>'totalQuestions')::INT, jsonb_array_length(v_questions)),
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


ALTER FUNCTION "public"."get_or_start_daily_quiz"("p_autostart" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_server_time"() RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE
    SET "search_path" TO ''
    AS $$
DECLARE
  v_now TIMESTAMPTZ := NOW();
  v_wib TIMESTAMP := v_now AT TIME ZONE 'Asia/Jakarta';
  v_next_midnight TIMESTAMP := date_trunc('day', v_wib) + INTERVAL '1 day';
  v_rem_sec INTEGER := GREATEST(0, EXTRACT(EPOCH FROM (v_next_midnight - v_wib))::INTEGER);
BEGIN
  RETURN jsonb_build_object(
    'serverTimeIso', v_now,
    'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
    'wibDate', (v_wib::DATE)::TEXT,
    'secondsUntilMidnightWib', v_rem_sec
  );
END;
$$;


ALTER FUNCTION "public"."get_server_time"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."get_topic_practice_questions"("p_topic_id" "text", "p_track" "text" DEFAULT NULL::"text") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_list JSONB := '[]'::JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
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
      qb.*,
      ROW_NUMBER() OVER (
        ORDER BY CASE WHEN qb.topic_id = p_topic_id THEN 0 ELSE 1 END, qb.created_at ASC
      ) AS rn
    FROM public.question_bank qb
    WHERE qb.topic_id = p_topic_id
       OR (p_track IS NOT NULL AND qb.track = p_track)
    LIMIT 5
  ) q;

  RETURN v_list;
END;
$$;


ALTER FUNCTION "public"."get_topic_practice_questions"("p_topic_id" "text", "p_track" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."handle_new_google_user"() RETURNS "trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_clean_email TEXT := LOWER(TRIM(NEW.email));
  v_role TEXT := 'student';
BEGIN
  IF EXISTS (SELECT 1 FROM private.admin_emails WHERE LOWER(email) = v_clean_email) THEN
    v_role := 'admin';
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


ALTER FUNCTION "public"."handle_new_google_user"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."is_email_admin_service"("p_email" "text") RETURNS boolean
    LANGUAGE "sql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
  SELECT EXISTS (
    SELECT 1
    FROM private.admin_emails
    WHERE LOWER(email) = LOWER(TRIM(COALESCE(p_email, '')))
  );
$$;


ALTER FUNCTION "public"."is_email_admin_service"("p_email" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."rls_auto_enable"() RETURNS "event_trigger"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO 'pg_catalog'
    AS $$
DECLARE
  cmd record;
  tbl name;
BEGIN
  FOR cmd IN
    SELECT *
    FROM pg_event_trigger_ddl_commands()
    WHERE command_tag IN ('CREATE TABLE', 'CREATE TABLE AS', 'SELECT INTO')
      AND object_type IN ('table','partitioned table')
  LOOP
     IF cmd.schema_name IS NOT NULL AND cmd.schema_name IN ('public') AND cmd.schema_name NOT IN ('pg_catalog','information_schema') AND cmd.schema_name NOT LIKE 'pg_toast%' AND cmd.schema_name NOT LIKE 'pg_temp%' THEN
      BEGIN
        SELECT c.relname INTO tbl FROM pg_catalog.pg_class c WHERE c.oid = cmd.objid;
        EXECUTE format('alter table if exists %I.%I enable row level security', cmd.schema_name, tbl);
        RAISE LOG 'rls_auto_enable: enabled RLS on %', cmd.object_identity;
      EXCEPTION
        WHEN OTHERS THEN
          RAISE LOG 'rls_auto_enable: failed to enable RLS on %', cmd.object_identity;
      END;
     ELSE
        RAISE LOG 'rls_auto_enable: skip % (either system schema or not in enforced list: %.)', cmd.object_identity, cmd.schema_name;
     END IF;
  END LOOP;
END;
$$;


ALTER FUNCTION "public"."rls_auto_enable"() OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."save_quiz_draft_answers"("p_answers" "jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_today DATE := (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  UPDATE public.quiz_attempts
  SET answers = COALESCE(p_answers, '{}'::JSONB)
  WHERE user_id = v_uid
    AND quiz_date_wib = v_today
    AND submitted_at IS NULL;

  RETURN jsonb_build_object('saved', TRUE, 'serverEpochMs', (EXTRACT(EPOCH FROM NOW()) * 1000)::BIGINT);
END;
$$;


ALTER FUNCTION "public"."save_quiz_draft_answers"("p_answers" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_daily_quiz"("p_answers" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_now TIMESTAMPTZ := NOW();
  v_today DATE := (v_now AT TIME ZONE 'Asia/Jakarta')::DATE;
  v_user public.users;
  v_quiz public.daily_quizzes;
  v_attempt public.quiz_attempts;
  v_answers JSONB := COALESCE(p_answers, '{}'::JSONB);
  v_total INT := 0;
  v_correct INT := 0;
  v_score INT := 0;
  v_duration_sec INT := 0;
  v_base_xp INT := 100;
  v_correct_xp INT := 0;
  v_perfect_xp INT := 0;
  v_speed_xp INT := 0;
  v_total_xp INT := 0;
  v_new_streak INT := 0;
  v_new_freezes INT := 0;
  v_freeze_used BOOLEAN := FALSE;
  v_freeze_awarded BOOLEAN := FALSE;
  v_breakdown JSONB;
  v_review JSONB := '[]'::JSONB;
  rec RECORD;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED: Sesi pengguna tidak ditemukan.' USING ERRCODE = '42501';
  END IF;

  -- Kunci baris user untuk mencegah race condition double-submit paralel
  SELECT * INTO v_user
  FROM public.users
  WHERE id = v_uid
  FOR UPDATE;

  IF v_user.id IS NULL THEN
    RAISE EXCEPTION 'USER_NOT_FOUND' USING ERRCODE = 'P0002';
  END IF;

  SELECT * INTO v_quiz
  FROM public.daily_quizzes
  WHERE quiz_date = v_today
  LIMIT 1;

  IF v_quiz.id IS NULL THEN
    PERFORM public.get_or_start_daily_quiz(TRUE);
    SELECT * INTO v_quiz FROM public.daily_quizzes WHERE quiz_date = v_today LIMIT 1;
  END IF;

  SELECT * INTO v_attempt
  FROM public.quiz_attempts
  WHERE user_id = v_uid AND quiz_date_wib = v_today
  FOR UPDATE;

  IF v_attempt.id IS NULL THEN
    INSERT INTO public.quiz_attempts (
      user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, answers
    )
    VALUES (
      v_uid, v_quiz.id, v_today, v_now, v_now + make_interval(secs => v_quiz.duration_seconds), v_answers
    )
    RETURNING * INTO v_attempt;
  END IF;

  -- IDEMPOTENSI KETAT: Jika sudah disubmit hari ini (WIB), kembalikan hasil lama TANPA tambah XP lagi!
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
      'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
      'wibDate', v_today::TEXT,
      'savedAnswers', v_attempt.answers,
      'result', jsonb_build_object(
        'score', v_attempt.score,
        'totalXpEarned', v_attempt.xp_earned,
        'durationUsedSec', v_attempt.duration_used_sec,
        'xpBreakdown', COALESCE(v_attempt.xp_breakdown, '{}'::JSONB)
      ),
      'userStats', jsonb_build_object(
        'total_xp', v_user.total_xp,
        'weekly_xp', v_user.weekly_xp,
        'current_streak', v_user.current_streak,
        'longest_streak', v_user.longest_streak,
        'streak_freezes', v_user.streak_freezes,
        'last_quiz_date', v_user.last_quiz_date
      ),
      'reviewQuestions', v_review
    );
  END IF;

  -- Hitung jumlah benar di sisi server
  FOR rec IN
    SELECT qb.id, TRIM(qb.correct_option) AS key_opt
    FROM public.daily_quiz_items dqi
    JOIN public.question_bank qb ON qb.id = dqi.question_id
    WHERE dqi.daily_quiz_id = v_attempt.daily_quiz_id
    ORDER BY dqi.item_order ASC
  LOOP
    v_total := v_total + 1;
    IF UPPER(TRIM(COALESCE(v_answers->>(rec.id::TEXT), ''))) = rec.key_opt THEN
      v_correct := v_correct + 1;
    END IF;
  END LOOP;

  IF v_total = 0 THEN
    RAISE EXCEPTION 'EMPTY_QUIZ_PACKAGE' USING ERRCODE = 'P0002';
  END IF;

  v_score := ROUND((v_correct::NUMERIC / v_total::NUMERIC) * 100)::INT;
  v_duration_sec := LEAST(
    v_quiz.duration_seconds,
    GREATEST(1, EXTRACT(EPOCH FROM (v_now - v_attempt.started_at))::INT)
  );

  v_correct_xp := v_correct * 15;
  v_perfect_xp := CASE WHEN v_correct = v_total THEN 50 ELSE 0 END;
  v_speed_xp := CASE
    WHEN v_correct >= CEIL(v_total * 0.6) AND v_duration_sec < (v_quiz.duration_seconds / 2) THEN 25
    ELSE 0
  END;

  -- Admin tidak mendapatkan XP/Streak siswa agar Leaderboard murni untuk murid
  IF v_user.role = 'admin' THEN
    v_total_xp := 0;
    v_new_streak := v_user.current_streak;
    v_new_freezes := v_user.streak_freezes;
  ELSE
    v_total_xp := v_base_xp + v_correct_xp + v_perfect_xp + v_speed_xp;
    v_new_freezes := COALESCE(v_user.streak_freezes, 0);

    IF v_user.last_quiz_date = v_today THEN
      v_new_streak := GREATEST(1, COALESCE(v_user.current_streak, 1));
    ELSIF v_user.last_quiz_date = (v_today - 1) THEN
      v_new_streak := COALESCE(v_user.current_streak, 0) + 1;
    ELSIF v_user.last_quiz_date IS NOT NULL
      AND (v_today - v_user.last_quiz_date) = 2
      AND v_new_freezes > 0 THEN
      -- Gunakan 1 Streak Freeze otomatis jika bolong tepat 1 hari
      v_new_freezes := v_new_freezes - 1;
      v_new_streak := COALESCE(v_user.current_streak, 0) + 1;
      v_freeze_used := TRUE;
    ELSE
      v_new_streak := 1;
    END IF;

    IF v_new_streak > COALESCE(v_user.current_streak, 0) AND (v_new_streak % 7) = 0 THEN
      v_new_freezes := v_new_freezes + 1;
      v_freeze_awarded := TRUE;
    END IF;

    UPDATE public.users
    SET total_xp = total_xp + v_total_xp,
        weekly_xp = weekly_xp + v_total_xp,
        current_streak = v_new_streak,
        longest_streak = GREATEST(COALESCE(longest_streak, 0), v_new_streak),
        streak_freezes = v_new_freezes,
        last_quiz_date = v_today,
        avg_duration_sec = CASE
          WHEN COALESCE(avg_duration_sec, 0) = 0 THEN v_duration_sec
          ELSE ROUND((avg_duration_sec + v_duration_sec) / 2.0)::INT
        END
    WHERE id = v_uid
    RETURNING * INTO v_user;
  END IF;

  v_breakdown := jsonb_build_object(
    'correctCount', v_correct,
    'totalQuestions', v_total,
    'baseXp', CASE WHEN v_user.role = 'admin' THEN 0 ELSE v_base_xp END,
    'correctXp', CASE WHEN v_user.role = 'admin' THEN 0 ELSE v_correct_xp END,
    'perfectBonusXp', CASE WHEN v_user.role = 'admin' THEN 0 ELSE v_perfect_xp END,
    'speedBonusXp', CASE WHEN v_user.role = 'admin' THEN 0 ELSE v_speed_xp END,
    'freezeUsed', v_freeze_used,
    'freezeAwarded', v_freeze_awarded
  );

  UPDATE public.quiz_attempts
  SET submitted_at = v_now,
      answers = v_answers,
      score = v_score,
      xp_earned = v_total_xp,
      duration_used_sec = v_duration_sec,
      xp_breakdown = v_breakdown
  WHERE id = v_attempt.id
  RETURNING * INTO v_attempt;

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
    'serverEpochMs', (EXTRACT(EPOCH FROM v_now) * 1000)::BIGINT,
    'wibDate', v_today::TEXT,
    'savedAnswers', v_attempt.answers,
    'result', jsonb_build_object(
      'score', v_score,
      'correctCount', v_correct,
      'totalQuestions', v_total,
      'totalXpEarned', v_total_xp,
      'durationUsedSec', v_duration_sec,
      'xpBreakdown', v_breakdown
    ),
    'userStats', jsonb_build_object(
      'total_xp', v_user.total_xp,
      'weekly_xp', v_user.weekly_xp,
      'current_streak', v_user.current_streak,
      'longest_streak', v_user.longest_streak,
      'streak_freezes', v_user.streak_freezes,
      'last_quiz_date', v_user.last_quiz_date
    ),
    'reviewQuestions', v_review
  );
END;
$$;


ALTER FUNCTION "public"."submit_daily_quiz"("p_answers" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_topic_practice"("p_question_ids" "text"[], "p_answers" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_total INT := 0;
  v_correct INT := 0;
  v_review JSONB := '[]'::JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE UPPER(TRIM(COALESCE(p_answers->>(qb.id::TEXT), ''))) = TRIM(qb.correct_option))::INT,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', qb.id,
          'number', qb.number,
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
        ORDER BY qb.number ASC
      ),
      '[]'::JSONB
    )
  INTO v_total, v_correct, v_review
  FROM public.question_bank qb
  WHERE qb.id = ANY(p_question_ids);

  RETURN jsonb_build_object(
    'score', CASE WHEN v_total > 0 THEN ROUND((v_correct::NUMERIC / v_total::NUMERIC) * 100)::INT ELSE 0 END,
    'correctCount', v_correct,
    'totalQuestions', v_total,
    'reviewQuestions', v_review
  );
END;
$$;


ALTER FUNCTION "public"."submit_topic_practice"("p_question_ids" "text"[], "p_answers" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."submit_topic_practice"("p_question_ids" "uuid"[], "p_answers" "jsonb" DEFAULT '{}'::"jsonb") RETURNS "jsonb"
    LANGUAGE "plpgsql" STABLE SECURITY DEFINER
    SET "search_path" TO ''
    AS $$
DECLARE
  v_uid UUID := (SELECT auth.uid());
  v_total INT := 0;
  v_correct INT := 0;
  v_review JSONB := '[]'::JSONB;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'UNAUTHORIZED' USING ERRCODE = '42501';
  END IF;

  SELECT
    COUNT(*)::INT,
    COUNT(*) FILTER (WHERE UPPER(TRIM(COALESCE(p_answers->>(qb.id::TEXT), ''))) = TRIM(qb.correct_option))::INT,
    COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', qb.id,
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
      ),
      '[]'::JSONB
    )
  INTO v_total, v_correct, v_review
  FROM public.question_bank qb
  WHERE qb.id = ANY(p_question_ids);

  RETURN jsonb_build_object(
    'score', CASE WHEN v_total > 0 THEN ROUND((v_correct::NUMERIC / v_total::NUMERIC) * 100)::INT ELSE 0 END,
    'correctCount', v_correct,
    'totalQuestions', v_total,
    'reviewQuestions', v_review
  );
END;
$$;


ALTER FUNCTION "public"."submit_topic_practice"("p_question_ids" "uuid"[], "p_answers" "jsonb") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."sync_student_progress"("p_google_id" "text", "p_email" "text", "p_full_name" "text", "p_nis" "text", "p_grade" "text", "p_is_competition_team" boolean, "p_total_xp" integer, "p_weekly_xp" integer, "p_current_streak" integer, "p_longest_streak" integer, "p_streak_freezes" integer, "p_avg_duration_sec" integer, "p_is_onboarded" boolean) RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: Penulisan XP/Streak langsung dari klien dinonaktifkan (RBAC & Anti-Cheat).'
    USING ERRCODE = '42501';
END;
$$;


ALTER FUNCTION "public"."sync_student_progress"("p_google_id" "text", "p_email" "text", "p_full_name" "text", "p_nis" "text", "p_grade" "text", "p_is_competition_team" boolean, "p_total_xp" integer, "p_weekly_xp" integer, "p_current_streak" integer, "p_longest_streak" integer, "p_streak_freezes" integer, "p_avg_duration_sec" integer, "p_is_onboarded" boolean) OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."verify_admin_google_login"("p_email" "text", "p_google_id" "text", "p_full_name" "text") RETURNS "jsonb"
    LANGUAGE "plpgsql"
    SET "search_path" TO ''
    AS $$
BEGIN
  RAISE EXCEPTION 'FORBIDDEN: Verifikasi admin kini dilakukan penuh di server via sesi JWT.'
    USING ERRCODE = '42501';
END;
$$;


ALTER FUNCTION "public"."verify_admin_google_login"("p_email" "text", "p_google_id" "text", "p_full_name" "text") OWNER TO "postgres";


CREATE OR REPLACE FUNCTION "public"."wib_today"() RETURNS "date"
    LANGUAGE "sql" STABLE
    SET "search_path" TO ''
    AS $$
  SELECT (NOW() AT TIME ZONE 'Asia/Jakarta')::DATE;
$$;


ALTER FUNCTION "public"."wib_today"() OWNER TO "postgres";

SET default_tablespace = '';

SET default_table_access_method = "heap";


CREATE TABLE IF NOT EXISTS "private"."admin_emails" (
    "email" "text" NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "private"."admin_emails" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."daily_quiz_items" (
    "daily_quiz_id" "text" NOT NULL,
    "question_id" "text" NOT NULL,
    "item_order" integer NOT NULL
);


ALTER TABLE "public"."daily_quiz_items" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."daily_quizzes" (
    "id" "text" DEFAULT ('quiz-'::"text" || ("gen_random_uuid"())::"text") NOT NULL,
    "package_code" "text" NOT NULL,
    "quiz_date" "date" DEFAULT "public"."wib_today"() NOT NULL,
    "title" "text" NOT NULL,
    "duration_seconds" integer DEFAULT 900 NOT NULL,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."daily_quizzes" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."import_batches" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "file_name" "text" NOT NULL,
    "file_type" "text" NOT NULL,
    "raw_extracted_count" integer DEFAULT 0 NOT NULL,
    "status" "text" DEFAULT 'staging'::"text" NOT NULL,
    "uploaded_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "import_batches_file_type_check" CHECK (("file_type" = ANY (ARRAY['docx'::"text", 'pdf'::"text", 'xlsx'::"text"]))),
    CONSTRAINT "import_batches_status_check" CHECK (("status" = ANY (ARRAY['staging'::"text", 'published'::"text"])))
);


ALTER TABLE "public"."import_batches" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."learning_modules" (
    "id" "text" DEFAULT ('mod-'::"text" || ("gen_random_uuid"())::"text") NOT NULL,
    "title" "text" NOT NULL,
    "description" "text" NOT NULL,
    "track" "text" DEFAULT 'kelas_x'::"text" NOT NULL,
    "track_label" "text" DEFAULT 'Materi Inti'::"text" NOT NULL,
    "chapter_order" integer DEFAULT 1 NOT NULL,
    "duration_minutes" integer DEFAULT 35 NOT NULL,
    "pdf_filename" "text" DEFAULT 'Modul_AKL.pdf'::"text" NOT NULL,
    "pdf_url" "text",
    "pdf_size_kb" integer DEFAULT 1420 NOT NULL,
    "youtube_video_id" "text" NOT NULL,
    "video_chapters" "jsonb" DEFAULT '[]'::"jsonb" NOT NULL,
    "pdf_content" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "xp_reward" integer DEFAULT 20 NOT NULL,
    "is_published" boolean DEFAULT true NOT NULL,
    "created_by" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "topic_id" "text",
    "content_markdown" "text",
    "youtube_url" "text",
    CONSTRAINT "learning_modules_track_check" CHECK (("track" = ANY (ARRAY['kelas_x'::"text", 'kelas_xi'::"text", 'kelas_xii'::"text", 'lomba'::"text"])))
);


ALTER TABLE "public"."learning_modules" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."module_completions" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "module_id" "text" NOT NULL,
    "completed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."module_completions" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."question_bank" (
    "id" "text" DEFAULT ('q-'::"text" || ("gen_random_uuid"())::"text") NOT NULL,
    "number" integer DEFAULT 1 NOT NULL,
    "track" "text" NOT NULL,
    "topic_tag" "text" NOT NULL,
    "question_text" "text" NOT NULL,
    "image_url" "text",
    "table_data" "jsonb",
    "options" "jsonb" NOT NULL,
    "correct_option" character(1) NOT NULL,
    "explanation_text" "text" NOT NULL,
    "journal_illustration" "jsonb",
    "source_batch_id" "uuid",
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "question_code" "text",
    "topic_id" "text",
    CONSTRAINT "question_bank_correct_option_check" CHECK (("correct_option" = ANY (ARRAY['A'::"bpchar", 'B'::"bpchar", 'C'::"bpchar", 'D'::"bpchar", 'E'::"bpchar"]))),
    CONSTRAINT "question_bank_track_check" CHECK (("track" = ANY (ARRAY['kelas_x'::"text", 'kelas_xi'::"text", 'kelas_xii'::"text", 'lomba'::"text"])))
);


ALTER TABLE "public"."question_bank" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."quiz_attempts" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "user_id" "uuid" NOT NULL,
    "daily_quiz_id" "text" NOT NULL,
    "started_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    "expires_at" timestamp with time zone NOT NULL,
    "submitted_at" timestamp with time zone,
    "answers" "jsonb" DEFAULT '{}'::"jsonb" NOT NULL,
    "score" integer,
    "xp_earned" integer,
    "duration_used_sec" integer,
    "quiz_date_wib" "date" DEFAULT "public"."wib_today"() NOT NULL,
    "xp_breakdown" "jsonb"
);


ALTER TABLE "public"."quiz_attempts" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."user_module_progress" (
    "user_id" "uuid" NOT NULL,
    "module_slug" "text" NOT NULL,
    "xp_awarded" integer DEFAULT 20 NOT NULL,
    "completed_at" timestamp with time zone DEFAULT "now"() NOT NULL
);


ALTER TABLE "public"."user_module_progress" OWNER TO "postgres";


CREATE TABLE IF NOT EXISTS "public"."users" (
    "id" "uuid" DEFAULT "gen_random_uuid"() NOT NULL,
    "google_id" "text" NOT NULL,
    "email" "text" NOT NULL,
    "full_name" "text" NOT NULL,
    "nis" "text",
    "avatar_url" "text",
    "role" "text" DEFAULT 'student'::"text" NOT NULL,
    "grade" "text" DEFAULT 'X'::"text",
    "is_competition_team" boolean DEFAULT false NOT NULL,
    "total_xp" integer DEFAULT 0 NOT NULL,
    "weekly_xp" integer DEFAULT 0 NOT NULL,
    "current_streak" integer DEFAULT 0 NOT NULL,
    "longest_streak" integer DEFAULT 0 NOT NULL,
    "streak_freezes" integer DEFAULT 0 NOT NULL,
    "last_quiz_date" "date",
    "avg_duration_sec" integer DEFAULT 420 NOT NULL,
    "is_onboarded" boolean DEFAULT false NOT NULL,
    "created_at" timestamp with time zone DEFAULT "now"() NOT NULL,
    CONSTRAINT "users_grade_check" CHECK (("grade" = ANY (ARRAY['X'::"text", 'XI'::"text", 'XII'::"text"]))),
    CONSTRAINT "users_role_check" CHECK (("role" = ANY (ARRAY['student'::"text", 'admin'::"text", 'super_admin'::"text"]))),
    CONSTRAINT "users_role_strict_check" CHECK (("role" = ANY (ARRAY['student'::"text", 'admin'::"text"])))
);


ALTER TABLE "public"."users" OWNER TO "postgres";


ALTER TABLE ONLY "private"."admin_emails"
    ADD CONSTRAINT "admin_emails_pkey" PRIMARY KEY ("email");



ALTER TABLE ONLY "public"."daily_quiz_items"
    ADD CONSTRAINT "daily_quiz_items_pkey" PRIMARY KEY ("daily_quiz_id", "question_id");



ALTER TABLE ONLY "public"."daily_quizzes"
    ADD CONSTRAINT "daily_quizzes_package_code_key" UNIQUE ("package_code");



ALTER TABLE ONLY "public"."daily_quizzes"
    ADD CONSTRAINT "daily_quizzes_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."daily_quizzes"
    ADD CONSTRAINT "daily_quizzes_quiz_date_key" UNIQUE ("quiz_date");



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."learning_modules"
    ADD CONSTRAINT "learning_modules_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."module_completions"
    ADD CONSTRAINT "module_completions_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."module_completions"
    ADD CONSTRAINT "module_completions_user_id_module_id_key" UNIQUE ("user_id", "module_id");



ALTER TABLE ONLY "public"."question_bank"
    ADD CONSTRAINT "question_bank_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."question_bank"
    ADD CONSTRAINT "question_bank_question_code_key" UNIQUE ("question_code");



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_pkey" PRIMARY KEY ("id");



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_user_id_daily_quiz_id_key" UNIQUE ("user_id", "daily_quiz_id");



ALTER TABLE ONLY "public"."user_module_progress"
    ADD CONSTRAINT "user_module_progress_pkey" PRIMARY KEY ("user_id", "module_slug");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_email_key" UNIQUE ("email");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_google_id_key" UNIQUE ("google_id");



ALTER TABLE ONLY "public"."users"
    ADD CONSTRAINT "users_pkey" PRIMARY KEY ("id");



CREATE INDEX "idx_daily_quiz_items_question_id" ON "public"."daily_quiz_items" USING "btree" ("question_id");



CREATE INDEX "idx_daily_quizzes_created_by" ON "public"."daily_quizzes" USING "btree" ("created_by");



CREATE INDEX "idx_import_batches_uploaded_by" ON "public"."import_batches" USING "btree" ("uploaded_by");



CREATE INDEX "idx_learning_modules_created_by" ON "public"."learning_modules" USING "btree" ("created_by");



CREATE INDEX "idx_learning_modules_topic_id" ON "public"."learning_modules" USING "btree" ("topic_id");



CREATE INDEX "idx_learning_modules_track" ON "public"."learning_modules" USING "btree" ("track", "chapter_order");



CREATE INDEX "idx_learning_modules_track_order" ON "public"."learning_modules" USING "btree" ("track", "chapter_order");



CREATE INDEX "idx_module_completions_module_id" ON "public"."module_completions" USING "btree" ("module_id");



CREATE INDEX "idx_module_completions_user_id" ON "public"."module_completions" USING "btree" ("user_id");



CREATE INDEX "idx_question_bank_source_batch_id" ON "public"."question_bank" USING "btree" ("source_batch_id");



CREATE INDEX "idx_question_bank_topic_id" ON "public"."question_bank" USING "btree" ("topic_id");



CREATE INDEX "idx_quiz_attempts_daily_quiz_id" ON "public"."quiz_attempts" USING "btree" ("daily_quiz_id");



CREATE INDEX "idx_quiz_attempts_user_id" ON "public"."quiz_attempts" USING "btree" ("user_id");



CREATE INDEX "idx_users_role_onboarded" ON "public"."users" USING "btree" ("role", "is_onboarded");



CREATE INDEX "idx_users_total_xp" ON "public"."users" USING "btree" ("total_xp" DESC, "avg_duration_sec");



CREATE INDEX "idx_users_weekly_xp" ON "public"."users" USING "btree" ("weekly_xp" DESC, "avg_duration_sec");



CREATE UNIQUE INDEX "quiz_attempts_user_date_wib_uq" ON "public"."quiz_attempts" USING "btree" ("user_id", "quiz_date_wib");



ALTER TABLE ONLY "public"."daily_quiz_items"
    ADD CONSTRAINT "daily_quiz_items_daily_quiz_id_fkey" FOREIGN KEY ("daily_quiz_id") REFERENCES "public"."daily_quizzes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."daily_quiz_items"
    ADD CONSTRAINT "daily_quiz_items_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "public"."question_bank"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."daily_quizzes"
    ADD CONSTRAINT "daily_quizzes_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."import_batches"
    ADD CONSTRAINT "import_batches_uploaded_by_fkey" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."learning_modules"
    ADD CONSTRAINT "learning_modules_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."module_completions"
    ADD CONSTRAINT "module_completions_module_id_fkey" FOREIGN KEY ("module_id") REFERENCES "public"."learning_modules"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."module_completions"
    ADD CONSTRAINT "module_completions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."question_bank"
    ADD CONSTRAINT "question_bank_source_batch_id_fkey" FOREIGN KEY ("source_batch_id") REFERENCES "public"."import_batches"("id") ON DELETE SET NULL;



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_daily_quiz_id_fkey" FOREIGN KEY ("daily_quiz_id") REFERENCES "public"."daily_quizzes"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."quiz_attempts"
    ADD CONSTRAINT "quiz_attempts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE CASCADE;



ALTER TABLE ONLY "public"."user_module_progress"
    ADD CONSTRAINT "user_module_progress_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON UPDATE CASCADE ON DELETE CASCADE;



CREATE POLICY "Admins can delete modules" ON "public"."learning_modules" FOR DELETE TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Admins can delete question bank" ON "public"."question_bank" FOR DELETE TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Admins can manage daily quiz items" ON "public"."daily_quiz_items" TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin")) WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Admins can manage daily quizzes" ON "public"."daily_quizzes" TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin")) WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Admins can update modules" ON "public"."learning_modules" FOR UPDATE TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin")) WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Admins can update question bank" ON "public"."question_bank" FOR UPDATE TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin")) WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Allow student profile sync" ON "public"."users" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "Allow student progress update" ON "public"."users" FOR UPDATE TO "authenticated" USING (false) WITH CHECK (false);



CREATE POLICY "Authenticated users can insert modules" ON "public"."learning_modules" FOR INSERT TO "authenticated" WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Authenticated users can insert own profile" ON "public"."users" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "Daily quiz items readable by all" ON "public"."daily_quiz_items" FOR SELECT TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Daily quizzes readable by all" ON "public"."daily_quizzes" FOR SELECT TO "authenticated" USING ((("is_active" = true) OR ( SELECT "private"."is_admin"() AS "is_admin")));



CREATE POLICY "Import batches insertable by authenticated" ON "public"."import_batches" FOR INSERT TO "authenticated" WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Import batches readable by authenticated" ON "public"."import_batches" FOR SELECT TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Module completions readable by all" ON "public"."module_completions" FOR SELECT TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") = "user_id") OR ( SELECT "private"."is_admin"() AS "is_admin")));



CREATE POLICY "Published learning modules readable by all" ON "public"."learning_modules" FOR SELECT TO "authenticated", "anon" USING ((("is_published" = true) OR ( SELECT "private"."is_admin"() AS "is_admin")));



CREATE POLICY "Question bank insertable by authenticated" ON "public"."question_bank" FOR INSERT TO "authenticated" WITH CHECK (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Question bank readable by all" ON "public"."question_bank" FOR SELECT TO "authenticated" USING (( SELECT "private"."is_admin"() AS "is_admin"));



CREATE POLICY "Quiz attempts insertable by owner" ON "public"."quiz_attempts" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "Quiz attempts readable by all" ON "public"."quiz_attempts" FOR SELECT TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") = "user_id") OR ( SELECT "private"."is_admin"() AS "is_admin")));



CREATE POLICY "Quiz attempts updatable by owner" ON "public"."quiz_attempts" FOR UPDATE TO "authenticated" USING (false) WITH CHECK (false);



CREATE POLICY "Users can insert own module completions" ON "public"."module_completions" FOR INSERT TO "authenticated" WITH CHECK (false);



CREATE POLICY "Users can update own profile" ON "public"."users" FOR UPDATE TO "authenticated" USING ((( SELECT "auth"."uid"() AS "uid") = "id")) WITH CHECK ((( SELECT "auth"."uid"() AS "uid") = "id"));



CREATE POLICY "Users selectable by everyone for leaderboard" ON "public"."users" FOR SELECT TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") = "id") OR ( SELECT "private"."is_admin"() AS "is_admin")));



ALTER TABLE "public"."daily_quiz_items" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."daily_quizzes" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."import_batches" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."learning_modules" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."module_completions" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."question_bank" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."quiz_attempts" ENABLE ROW LEVEL SECURITY;


ALTER TABLE "public"."user_module_progress" ENABLE ROW LEVEL SECURITY;


CREATE POLICY "user_module_progress_select_own" ON "public"."user_module_progress" FOR SELECT TO "authenticated" USING (((( SELECT "auth"."uid"() AS "uid") = "user_id") OR ( SELECT "private"."is_admin"() AS "is_admin")));



ALTER TABLE "public"."users" ENABLE ROW LEVEL SECURITY;


GRANT USAGE ON SCHEMA "private" TO "authenticated";



GRANT USAGE ON SCHEMA "public" TO "postgres";
GRANT USAGE ON SCHEMA "public" TO "anon";
GRANT USAGE ON SCHEMA "public" TO "authenticated";
GRANT USAGE ON SCHEMA "public" TO "service_role";



REVOKE ALL ON FUNCTION "private"."is_admin"() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "private"."is_admin"() TO "authenticated";



REVOKE ALL ON FUNCTION "public"."admin_reset_leaderboard"("p_scope" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."admin_reset_leaderboard"("p_scope" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."admin_reset_leaderboard"("p_scope" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."claim_module_xp"("p_module_slug" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."claim_module_xp"("p_module_slug" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."claim_module_xp"("p_module_slug" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_leaderboard"("p_period" "text", "p_class_filter" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."get_leaderboard"("p_period" "text", "p_class_filter" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_leaderboard"("p_period" "text", "p_class_filter" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_or_start_daily_quiz"("p_autostart" boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."get_or_start_daily_quiz"("p_autostart" boolean) TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_or_start_daily_quiz"("p_autostart" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_server_time"() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."get_server_time"() TO "anon";
GRANT ALL ON FUNCTION "public"."get_server_time"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_server_time"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."get_topic_practice_questions"("p_topic_id" "text", "p_track" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."get_topic_practice_questions"("p_topic_id" "text", "p_track" "text") TO "authenticated";
GRANT ALL ON FUNCTION "public"."get_topic_practice_questions"("p_topic_id" "text", "p_track" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."handle_new_google_user"() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."handle_new_google_user"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."is_email_admin_service"("p_email" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."is_email_admin_service"("p_email" "text") TO "service_role";



REVOKE ALL ON FUNCTION "public"."rls_auto_enable"() FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."rls_auto_enable"() TO "service_role";



REVOKE ALL ON FUNCTION "public"."save_quiz_draft_answers"("p_answers" "jsonb") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."save_quiz_draft_answers"("p_answers" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."save_quiz_draft_answers"("p_answers" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_daily_quiz"("p_answers" "jsonb") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."submit_daily_quiz"("p_answers" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."submit_daily_quiz"("p_answers" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_topic_practice"("p_question_ids" "text"[], "p_answers" "jsonb") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."submit_topic_practice"("p_question_ids" "text"[], "p_answers" "jsonb") TO "authenticated";
GRANT ALL ON FUNCTION "public"."submit_topic_practice"("p_question_ids" "text"[], "p_answers" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."submit_topic_practice"("p_question_ids" "uuid"[], "p_answers" "jsonb") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."submit_topic_practice"("p_question_ids" "uuid"[], "p_answers" "jsonb") TO "service_role";



REVOKE ALL ON FUNCTION "public"."sync_student_progress"("p_google_id" "text", "p_email" "text", "p_full_name" "text", "p_nis" "text", "p_grade" "text", "p_is_competition_team" boolean, "p_total_xp" integer, "p_weekly_xp" integer, "p_current_streak" integer, "p_longest_streak" integer, "p_streak_freezes" integer, "p_avg_duration_sec" integer, "p_is_onboarded" boolean) FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."sync_student_progress"("p_google_id" "text", "p_email" "text", "p_full_name" "text", "p_nis" "text", "p_grade" "text", "p_is_competition_team" boolean, "p_total_xp" integer, "p_weekly_xp" integer, "p_current_streak" integer, "p_longest_streak" integer, "p_streak_freezes" integer, "p_avg_duration_sec" integer, "p_is_onboarded" boolean) TO "service_role";



REVOKE ALL ON FUNCTION "public"."verify_admin_google_login"("p_email" "text", "p_google_id" "text", "p_full_name" "text") FROM PUBLIC, anon, authenticated;
GRANT ALL ON FUNCTION "public"."verify_admin_google_login"("p_email" "text", "p_google_id" "text", "p_full_name" "text") TO "service_role";



GRANT ALL ON FUNCTION "public"."wib_today"() TO "anon";
GRANT ALL ON FUNCTION "public"."wib_today"() TO "authenticated";
GRANT ALL ON FUNCTION "public"."wib_today"() TO "service_role";




REVOKE ALL ON TABLE "private"."admin_emails" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."daily_quiz_items" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."daily_quizzes" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."import_batches" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."learning_modules" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."module_completions" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."question_bank" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."quiz_attempts" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."user_module_progress" FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE "public"."users" FROM PUBLIC, anon, authenticated;

GRANT ALL ON TABLE "public"."daily_quiz_items" TO "authenticated";
GRANT ALL ON TABLE "public"."daily_quiz_items" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."daily_quizzes" TO "anon";
GRANT ALL ON TABLE "public"."daily_quizzes" TO "authenticated";
GRANT ALL ON TABLE "public"."daily_quizzes" TO "service_role";



GRANT ALL ON TABLE "public"."import_batches" TO "authenticated";
GRANT ALL ON TABLE "public"."import_batches" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."learning_modules" TO "anon";
GRANT ALL ON TABLE "public"."learning_modules" TO "authenticated";
GRANT ALL ON TABLE "public"."learning_modules" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."module_completions" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."module_completions" TO "authenticated";
GRANT ALL ON TABLE "public"."module_completions" TO "service_role";



GRANT ALL ON TABLE "public"."question_bank" TO "authenticated";
GRANT ALL ON TABLE "public"."question_bank" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."quiz_attempts" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."quiz_attempts" TO "authenticated";
GRANT ALL ON TABLE "public"."quiz_attempts" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."user_module_progress" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."user_module_progress" TO "authenticated";
GRANT ALL ON TABLE "public"."user_module_progress" TO "service_role";



GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."users" TO "anon";
GRANT SELECT,REFERENCES,TRIGGER,TRUNCATE,MAINTAIN ON TABLE "public"."users" TO "authenticated";
GRANT ALL ON TABLE "public"."users" TO "service_role";



GRANT UPDATE("full_name") ON TABLE "public"."users" TO "authenticated";



GRANT UPDATE("nis") ON TABLE "public"."users" TO "authenticated";



GRANT UPDATE("grade") ON TABLE "public"."users" TO "authenticated";



GRANT UPDATE("is_competition_team") ON TABLE "public"."users" TO "authenticated";



GRANT UPDATE("is_onboarded") ON TABLE "public"."users" TO "authenticated";



ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON SEQUENCES TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON FUNCTIONS TO "service_role";






ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "postgres";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "anon";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "authenticated";
ALTER DEFAULT PRIVILEGES FOR ROLE "postgres" IN SCHEMA "public" GRANT ALL ON TABLES TO "service_role";








-- =============================================================================
-- AUTH.USERS TRIGGER (Dari _audit/triggers.csv — tidak ter-ekspor dump public)
-- =============================================================================
DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_google_user();

SET check_function_bodies = true;
SET row_security = on;
SELECT pg_catalog.set_config('search_path', 'public, extensions', false);
