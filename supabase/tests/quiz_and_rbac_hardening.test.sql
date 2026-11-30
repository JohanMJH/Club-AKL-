-- =============================================================================
-- pgTAP SECURITY & FUNCTIONAL TEST SUITE — TAHAP B (63 ASSERTIONS — FULL COVERAGE)
-- Jalankan via Docker + `supabase test db` (tanpa PGlite).
-- Seluruh pengujian berjalan di dalam transaksi BEGIN ... ROLLBACK.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS pgtap WITH SCHEMA extensions;

BEGIN;

SET LOCAL search_path TO public, extensions, pg_catalog;

SELECT plan(63);

-- -----------------------------------------------------------------------------
-- FIXTURES AWAL: 1 Admin + 12 Siswa (A..L) + 2 Modul + 9 Soal Bank (uji < 10)
-- -----------------------------------------------------------------------------
DO $$
BEGIN
  INSERT INTO private.admin_emails (email)
  VALUES ('admin-pgtap@example.invalid')
  ON CONFLICT (email) DO NOTHING;

  INSERT INTO auth.users (id, aud, role, email, raw_user_meta_data, created_at, updated_at)
  VALUES
    ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'authenticated', 'authenticated', 'admin-pgtap@example.invalid', '{"full_name":"Admin Uji","sub":"sub-admin"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000001', 'authenticated', 'authenticated', 'stu-a@example.invalid', '{"full_name":"Siswa A","sub":"sub-a"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000002', 'authenticated', 'authenticated', 'stu-b@example.invalid', '{"full_name":"Siswa B","sub":"sub-b"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000003', 'authenticated', 'authenticated', 'stu-c@example.invalid', '{"full_name":"Siswa C","sub":"sub-c"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000004', 'authenticated', 'authenticated', 'stu-d@example.invalid', '{"full_name":"Siswa D","sub":"sub-d"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000005', 'authenticated', 'authenticated', 'stu-e@example.invalid', '{"full_name":"Siswa E","sub":"sub-e"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000006', 'authenticated', 'authenticated', 'stu-f@example.invalid', '{"full_name":"Siswa F","sub":"sub-f"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000007', 'authenticated', 'authenticated', 'stu-g@example.invalid', '{"full_name":"Siswa G","sub":"sub-g"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000008', 'authenticated', 'authenticated', 'stu-h@example.invalid', '{"full_name":"Siswa H","sub":"sub-h"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000009', 'authenticated', 'authenticated', 'stu-i@example.invalid', '{"full_name":"Siswa I","sub":"sub-i"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000010', 'authenticated', 'authenticated', 'stu-j@example.invalid', '{"full_name":"Siswa J","sub":"sub-j"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000011', 'authenticated', 'authenticated', 'stu-k@example.invalid', '{"full_name":"Siswa K","sub":"sub-k"}'::jsonb, NOW(), NOW()),
    ('10000000-0000-4000-8000-000000000012', 'authenticated', 'authenticated', 'stu-l@example.invalid', '{"full_name":"Siswa L","sub":"sub-l"}'::jsonb, NOW(), NOW());

  UPDATE public.users
  SET is_onboarded = TRUE, grade = 'XI'
  WHERE role = 'student';

  INSERT INTO public.learning_modules (id, title, description, track, track_label, chapter_order, youtube_video_id, xp_reward, is_published)
  VALUES
    ('mod-pub-1', 'Bab 1: Jurnal Umum', 'Modul terbit', 'kelas_x', 'Bab 1', 1, 'M7lc1UVf-VE', 20, TRUE),
    ('mod-draft-1', 'Bab 2: Draft Rahasia', 'Modul belum terbit', 'kelas_x', 'Bab 2', 2, 'M7lc1UVf-VE', 20, FALSE);

  -- Masukkan hanya 9 soal terlebih dulu untuk menguji penolakan bank < 10
  INSERT INTO public.question_bank (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
  SELECT
    'qb-' || lpad(i::TEXT, 2, '0'),
    i,
    'kelas_x',
    'bab-1',
    'Topik Harian',
    'Pertanyaan Kuis Harian #' || i,
    '{"A":"Opsi A","B":"Opsi B","C":"Opsi C","D":"Opsi D","E":"Opsi E"}'::jsonb,
    'B',
    'Pembahasan soal harian #' || i
  FROM generate_series(1, 9) AS i;
END;
$$;

-- =============================================================================
-- PHASE 0: avg_duration_sec DEFAULT & BACKFILL + GUARD BANK SOAL < 10
-- =============================================================================
SELECT is(
  (SELECT avg_duration_sec FROM public.users WHERE id = '10000000-0000-4000-8000-000000000001'),
  0,
  'T01: Default avg_duration_sec untuk siswa baru adalah 0 (bukan 420)'
);

-- Simulasikan data legacy avg_duration_sec=420 lalu jalankan query backfill migrasi 20261130080500
DO $$
DECLARE
  v_d1 DATE := public.wib_today() - 20;
  v_d2 DATE := public.wib_today() - 21;
  v_d3 DATE := public.wib_today() - 22;
BEGIN
  UPDATE public.users
  SET avg_duration_sec = 420
  WHERE id IN ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000012');

  INSERT INTO public.daily_quizzes (id, package_code, quiz_date, title, duration_seconds, is_active)
  VALUES
    ('quiz-bf-1', 'PAKET-BF-1', v_d1, 'Paket Backfill 1', 900, TRUE),
    ('quiz-bf-2', 'PAKET-BF-2', v_d2, 'Paket Backfill 2', 900, TRUE),
    ('quiz-bf-3', 'PAKET-BF-3', v_d3, 'Paket Backfill 3', 900, TRUE);

  -- Siswa L punya 2 attempt submitted (120s & 240s -> avg 180) + 1 attempt belum submit (harus diabaikan)
  INSERT INTO public.quiz_attempts (user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, submitted_at, duration_used_sec, answers)
  VALUES
    ('10000000-0000-4000-8000-000000000012', 'quiz-bf-1', v_d1, NOW() - INTERVAL '20 days', NOW() - INTERVAL '19 days', NOW() - INTERVAL '20 days', 120, '{}'::jsonb),
    ('10000000-0000-4000-8000-000000000012', 'quiz-bf-2', v_d2, NOW() - INTERVAL '21 days', NOW() - INTERVAL '20 days', NOW() - INTERVAL '21 days', 240, '{}'::jsonb),
    ('10000000-0000-4000-8000-000000000012', 'quiz-bf-3', v_d3, NOW() - INTERVAL '22 days', NOW() - INTERVAL '21 days', NULL, 900, '{}'::jsonb);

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
  )
  WHERE u.id IN ('10000000-0000-4000-8000-000000000011', '10000000-0000-4000-8000-000000000012');

  DELETE FROM public.quiz_attempts WHERE user_id = '10000000-0000-4000-8000-000000000012';
  DELETE FROM public.daily_quizzes WHERE id IN ('quiz-bf-1', 'quiz-bf-2', 'quiz-bf-3');
END;
$$;

SELECT ok(
  (SELECT avg_duration_sec FROM public.users WHERE id = '10000000-0000-4000-8000-000000000011') = 0
  AND (SELECT avg_duration_sec FROM public.users WHERE id = '10000000-0000-4000-8000-000000000012') = 180,
  'T02: Backfill avg_duration_sec mereset siswa tanpa submit (420->0) dan menghitung rata-rata submitted (120,240->180, abaikan unsubmitted)'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT throws_ok(
  $$SELECT public.get_or_start_daily_quiz(FALSE)$$,
  'P0002',
  'INSUFFICIENT_QUESTION_BANK: Bank soal kuis harian minimal membutuhkan 10 soal (tersedia saat ini: 9 soal).',
  'T03: get_or_start_daily_quiz(false) gagal dengan pesan jelas jika question_bank < 10'
);

SELECT throws_ok(
  $$SELECT public.get_or_start_daily_quiz(TRUE)$$,
  'P0002',
  'INSUFFICIENT_QUESTION_BANK: Bank soal kuis harian minimal membutuhkan 10 soal (tersedia saat ini: 9 soal).',
  'T04: get_or_start_daily_quiz(true) gagal dengan pesan jelas jika question_bank < 10'
);

RESET ROLE;

SELECT ok(
  NOT EXISTS (SELECT 1 FROM public.daily_quizzes WHERE quiz_date = public.wib_today())
  AND NOT EXISTS (SELECT 1 FROM public.daily_quiz_items dqi JOIN public.daily_quizzes dq ON dq.id = dqi.daily_quiz_id WHERE dq.quiz_date = public.wib_today()),
  'T05: Tidak ada paket parsial (daily_quizzes / daily_quiz_items) yang tersimpan saat bank < 10'
);

-- =============================================================================
-- PHASE 1: ROTASI PAKET HARIAN & PRE-START GUARD (A1..A4 + ROTASI #1 & #2)
-- =============================================================================
DO $$
DECLARE
  v_today DATE := public.wib_today();
BEGIN
  -- Tambah 3 soal lagi -> total 12 soal (qb-01..qb-12)
  INSERT INTO public.question_bank (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
  SELECT
    'qb-' || lpad(i::TEXT, 2, '0'),
    i,
    'kelas_x',
    'bab-1',
    'Topik Harian',
    'Pertanyaan Kuis Harian #' || i,
    '{"A":"Opsi A","B":"Opsi B","C":"Opsi C","D":"Opsi D","E":"Opsi E"}'::jsonb,
    'B',
    'Pembahasan soal harian #' || i
  FROM generate_series(10, 12) AS i;

  -- Riwayat lama: qb-01 & qb-02 dipakai 10 hari lalu (terlama); qb-03..qb-10 dipakai 3 hari lalu; qb-11 & qb-12 BELUM PERNAH dipakai!
  INSERT INTO public.daily_quizzes (id, package_code, quiz_date, title, duration_seconds, is_active)
  VALUES
    ('quiz-hist-old', 'PAKET-HIST-OLD', v_today - 10, 'Paket 10 Hari Lalu', 900, TRUE),
    ('quiz-hist-mid', 'PAKET-HIST-MID', v_today - 3, 'Paket 3 Hari Lalu', 900, TRUE);

  INSERT INTO public.daily_quiz_items (daily_quiz_id, question_id, item_order)
  VALUES
    ('quiz-hist-old', 'qb-01', 1),
    ('quiz-hist-old', 'qb-02', 2),
    ('quiz-hist-mid', 'qb-03', 1),
    ('quiz-hist-mid', 'qb-04', 2),
    ('quiz-hist-mid', 'qb-05', 3),
    ('quiz-hist-mid', 'qb-06', 4),
    ('quiz-hist-mid', 'qb-07', 5),
    ('quiz-hist-mid', 'qb-08', 6),
    ('quiz-hist-mid', 'qb-09', 7),
    ('quiz-hist-mid', 'qb-10', 8);
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_idle JSONB;
BEGIN
  v_idle := public.get_or_start_daily_quiz(FALSE);
  PERFORM set_config('test.idle_status', v_idle->>'status', true);
  PERFORM set_config('test.idle_attempt', COALESCE(v_idle->>'attemptId', ''), true);
  PERFORM set_config('test.idle_qlen', jsonb_array_length(v_idle->'questions')::TEXT, true);
  PERFORM set_config('test.idle_qcount', v_idle->'package'->>'question_count', true);
END;
$$;

SELECT ok(
  current_setting('test.idle_status') = 'idle'
  AND current_setting('test.idle_attempt') = '',
  'T06: get_or_start_daily_quiz(false) mengembalikan status idle & attemptId NULL sebelum sesi dimulai'
);

SELECT is(
  current_setting('test.idle_qlen')::INT,
  0,
  'T07: get_or_start_daily_quiz(false) mengirim questions=[] (0 soal bocor) sebelum sesi dimulai'
);

SELECT is(
  current_setting('test.idle_qcount')::INT,
  10,
  'T08: get_or_start_daily_quiz(false) tetap menyertakan metadata package.question_count=10'
);

RESET ROLE;

SELECT is(
  (
    SELECT array_agg(dqi.question_id ORDER BY dqi.item_order ASC)
    FROM public.daily_quiz_items dqi
    JOIN public.daily_quizzes dq ON dq.id = dqi.daily_quiz_id
    WHERE dq.quiz_date = public.wib_today()
  ),
  ARRAY['qb-11','qb-12','qb-01','qb-02','qb-03','qb-04','qb-05','qb-06','qb-07','qb-08'],
  'T09: Rotasi #1 memilih soal belum pernah dipakai dulu (qb-11, qb-12), lalu terlama tidak dipakai (qb-01, qb-02), lalu qb-03..qb-08'
);

-- Rotasi #2: Setelah paket hari ini dibuat, seluruh 12 soal pernah dipakai; 2 soal paling lama tidak dipakai (qb-09, qb-10 dari today-3) harus teratas pada siklus berikutnya
SELECT is(
  (
    SELECT array_agg(picked.id ORDER BY picked.ord)
    FROM (
      SELECT
        qb.id,
        ROW_NUMBER() OVER (
          ORDER BY u.last_used_date ASC NULLS FIRST, COALESCE(u.usage_count, 0) ASC, qb.number ASC, qb.created_at ASC, qb.id ASC
        ) AS ord
      FROM public.question_bank qb
      LEFT JOIN (
        SELECT dqi.question_id, MAX(dq.quiz_date) AS last_used_date, COUNT(*) AS usage_count
        FROM public.daily_quiz_items dqi
        JOIN public.daily_quizzes dq ON dq.id = dqi.daily_quiz_id
        GROUP BY dqi.question_id
      ) u ON u.question_id = qb.id
      ORDER BY u.last_used_date ASC NULLS FIRST, COALESCE(u.usage_count, 0) ASC, qb.number ASC, qb.created_at ASC, qb.id ASC
      LIMIT 4
    ) picked
  ),
  ARRAY['qb-09','qb-10','qb-11','qb-12'],
  'T10: Rotasi #2 (semua soal sudah pernah dipakai) memprioritaskan 2 soal terlama tidak dipakai (qb-09, qb-10), lalu usage_count paling rendah (qb-11, qb-12)'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  PERFORM set_config('test.attempt_a', v_start->>'attemptId', true);
  PERFORM set_config('test.start_a_status', v_start->>'status', true);
  PERFORM set_config('test.start_a_qlen', jsonb_array_length(v_start->'questions')::TEXT, true);
  PERFORM set_config(
    'test.start_a_secret',
    ((v_start->'questions'->0 ? 'correct_option') OR (v_start->'questions'->0 ? 'explanation_text'))::TEXT,
    true
  );
END;
$$;

SELECT ok(
  current_setting('test.attempt_a') <> ''
  AND current_setting('test.start_a_status') = 'in_progress'
  AND current_setting('test.start_a_qlen')::INT = 10
  AND current_setting('test.start_a_secret') = 'false',
  'T11: get_or_start_daily_quiz(true) memulai sesi dan mengirim 10 soal tanpa correct_option/explanation_text'
);

-- =============================================================================
-- PHASE 2: OWNERSHIP, PRE-START, EXPIRY, GRACE +15s, LATE DRAFTS (B5..B13 + 4d)
-- =============================================================================
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

SELECT throws_ok(
  $$SELECT public.submit_daily_quiz(gen_random_uuid(), '{"qb-11":"B"}'::jsonb)$$,
  'P0002',
  'SESSION_NOT_STARTED: Sesi kuis belum dimulai atau bukan milik Anda.',
  'T12: submit_daily_quiz menolak jika sesi belum ada (tidak auto-create)'
);

SELECT throws_ok(
  format($$SELECT public.submit_daily_quiz(%L::uuid, '{"qb-11":"B"}'::jsonb)$$, current_setting('test.attempt_a')),
  'P0002',
  'SESSION_NOT_STARTED: Sesi kuis belum dimulai atau bukan milik Anda.',
  'T13: submit_daily_quiz menolak attempt_id milik user lain'
);

SELECT throws_ok(
  format($$SELECT public.save_quiz_draft_answers(%L::uuid, '{"qb-11":"B"}'::jsonb)$$, current_setting('test.attempt_a')),
  'P0002',
  'SESSION_NOT_STARTED: Sesi kuis tidak ditemukan atau bukan milik Anda.',
  'T14: save_quiz_draft_answers menolak attempt_id milik user lain'
);

RESET ROLE;

SELECT is(
  (
    SELECT COUNT(*)::INT
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND (
        (p.proname = 'submit_daily_quiz' AND pg_get_function_identity_arguments(p.oid) = 'p_answers jsonb')
        OR (p.proname = 'save_quiz_draft_answers' AND pg_get_function_identity_arguments(p.oid) = 'p_answers jsonb')
      )
  ),
  0,
  'T15: Overload legacy 1-arg submit_daily_quiz(jsonb) dan save_quiz_draft_answers(jsonb) telah dihapus'
);

-- Siswa A menyimpan draf tidak lengkap (9/10 soal valid: qb-08 sengaja kosong)
UPDATE public.users
SET current_streak = 4, longest_streak = 4, streak_freezes = 1, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000001';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT is(
  (
    SELECT (
      public.save_quiz_draft_answers(
        current_setting('test.attempt_a')::uuid,
        '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B"}'::jsonb
      )->>'saved'
    )::BOOLEAN
  ),
  TRUE,
  'T16: save_quiz_draft_answers berhasil menyimpan draf 9/10 sebelum expires_at'
);

RESET ROLE;
UPDATE public.quiz_attempts
SET expires_at = NOW() - INTERVAL '5 seconds'
WHERE id = current_setting('test.attempt_a')::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT throws_ok(
  format(
    $$SELECT public.save_quiz_draft_answers(%L::uuid, '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb)$$,
    current_setting('test.attempt_a')
  ),
  'P0001',
  'QUIZ_EXPIRED: Batas waktu penyimpanan draf kuis telah berakhir.',
  'T17: save_quiz_draft_answers menolak setelah expires_at'
);

RESET ROLE;
UPDATE public.quiz_attempts
SET expires_at = NOW() - INTERVAL '20 seconds'
WHERE id = current_setting('test.attempt_a')::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public.submit_daily_quiz(
    current_setting('test.attempt_a')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
  PERFORM set_config('test.a_used_draft', v_res->>'usedSavedDraft', true);
  PERFORM set_config('test.a_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.a_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.a_score', v_res->'result'->>'score', true);
  PERFORM set_config('test.a_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.a_speed', v_res->'result'->'xpBreakdown'->>'speedBonusXp', true);
  PERFORM set_config('test.a_total_xp_1', v_res->'userStats'->>'total_xp', true);
END;
$$;

SELECT ok(
  current_setting('test.a_used_draft') = 'true'
  AND current_setting('test.a_answered')::INT = 9
  AND current_setting('test.a_streak_elig') = 'false'
  AND current_setting('test.a_score')::INT = 90
  AND current_setting('test.a_xp')::INT = 235
  AND current_setting('test.a_speed')::INT = 0,
  'T18: Submit terlambat (> +15s) dengan draf tidak lengkap (9/10) mengabaikan p_answers, memberi XP 235 (speed=0), streakEligible=false'
);

RESET ROLE;
SELECT ok(
  (SELECT current_streak = 4 AND longest_streak = 4 AND streak_freezes = 1 AND last_quiz_date = public.wib_today() - 1
   FROM public.users WHERE id = '10000000-0000-4000-8000-000000000001'),
  'T19: Submit tidak lengkap TIDAK mengubah current_streak, longest_streak, streak_freezes, maupun last_quiz_date'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

DO $$
DECLARE
  v_res2 JSONB;
BEGIN
  v_res2 := public.submit_daily_quiz(current_setting('test.attempt_a')::uuid, '{}'::jsonb);
  PERFORM set_config('test.a_already_2', v_res2->>'alreadySubmitted', true);
  PERFORM set_config('test.a_answered_2', v_res2->>'answeredCount', true);
  PERFORM set_config('test.a_streak_elig_2', v_res2->>'streakEligible', true);
  PERFORM set_config('test.a_total_xp_2', v_res2->'userStats'->>'total_xp', true);
END;
$$;

SELECT ok(
  current_setting('test.a_already_2') = 'true'
  AND current_setting('test.a_answered_2')::INT = 9
  AND current_setting('test.a_streak_elig_2') = 'false'
  AND current_setting('test.a_total_xp_2')::INT = current_setting('test.a_total_xp_1')::INT,
  'T20: Re-submit attempt yang sama bersifat idempoten (alreadySubmitted=true, total_xp tidak bertambah ganda)'
);

-- T21: Siswa B — Submit DALAM masa tenggang (+5 detik <= +15 detik) & lengkap 10/10 valid meski salah semua ('A' != 'B')
RESET ROLE;
UPDATE public.users
SET current_streak = 2, longest_streak = 2, streak_freezes = 0, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000002';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  PERFORM set_config('test.attempt_b', v_start->>'attemptId', true);
END;
$$;

RESET ROLE;
UPDATE public.quiz_attempts
SET expires_at = NOW() - INTERVAL '5 seconds'
WHERE id = current_setting('test.attempt_b')::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated"}', true);

DO $$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public.submit_daily_quiz(
    current_setting('test.attempt_b')::uuid,
    '{"qb-11":"A","qb-12":"A","qb-01":"A","qb-02":"A","qb-03":"A","qb-04":"A","qb-05":"A","qb-06":"A","qb-07":"A","qb-08":"A"}'::jsonb
  );
  PERFORM set_config('test.b_used_draft', v_res->>'usedSavedDraft', true);
  PERFORM set_config('test.b_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.b_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.b_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.b_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.b_last_date', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.b_used_draft') = 'false'
  AND current_setting('test.b_answered')::INT = 10
  AND current_setting('test.b_streak_elig') = 'true'
  AND current_setting('test.b_xp')::INT = 100
  AND current_setting('test.b_streak')::INT = 3
  AND current_setting('test.b_last_date') = public.wib_today()::TEXT,
  'T21: Submit dalam grace period (<= +15s) menerima p_answers klien; lengkap 10/10 valid meski salah semua tetap streakEligible=true (2->3) & Base XP 100'
);

-- T22: Siswa K — Submit terlambat (> +15s) dengan DRAF KOSONG {} (sementara p_answers penuh 10/10) -> XP=0, streakEligible=false
RESET ROLE;
UPDATE public.users
SET total_xp = 30, weekly_xp = 30, current_streak = 2, longest_streak = 2, streak_freezes = 1, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000011';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000011","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  PERFORM set_config('test.attempt_k', v_start->>'attemptId', true);
END;
$$;

RESET ROLE;
UPDATE public.quiz_attempts
SET expires_at = NOW() - INTERVAL '25 seconds'
WHERE id = current_setting('test.attempt_k')::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000011","role":"authenticated"}', true);

DO $$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public.submit_daily_quiz(
    current_setting('test.attempt_k')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
  PERFORM set_config('test.k_used_draft', v_res->>'usedSavedDraft', true);
  PERFORM set_config('test.k_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.k_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.k_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.k_user_xp', v_res->'userStats'->>'total_xp', true);
  PERFORM set_config('test.k_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.k_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.k_used_draft') = 'true'
  AND current_setting('test.k_answered')::INT = 0
  AND current_setting('test.k_streak_elig') = 'false'
  AND current_setting('test.k_xp')::INT = 0
  AND current_setting('test.k_user_xp')::INT = 30
  AND current_setting('test.k_streak')::INT = 2
  AND current_setting('test.k_last') = (public.wib_today() - 1)::TEXT,
  'T22: Submit terlambat (> +15s) dengan draf kosong ({}) mengabaikan p_answers, XP=0, streakEligible=false, streak/last_quiz_date tidak berubah'
);

-- =============================================================================
-- PHASE 3: SKENARIO STREAK (4a-4h), FREEZE, MILESTONE 7 HARI, MIDNIGHT, AVG DUR
-- =============================================================================
-- T23: Siswa C — Submit kosong {} tepat waktu -> XP=0, streakEligible=false, streak/freeze/last_quiz_date tidak berubah
RESET ROLE;
UPDATE public.users
SET total_xp = 50, weekly_xp = 50, current_streak = 3, longest_streak = 5, streak_freezes = 1, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000003';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz((v_start->>'attemptId')::uuid, '{}'::jsonb);
  PERFORM set_config('test.c_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.c_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.c_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.c_user_xp', v_res->'userStats'->>'total_xp', true);
  PERFORM set_config('test.c_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.c_longest', v_res->'userStats'->>'longest_streak', true);
  PERFORM set_config('test.c_freeze', v_res->'userStats'->>'streak_freezes', true);
  PERFORM set_config('test.c_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.c_answered')::INT = 0
  AND current_setting('test.c_streak_elig') = 'false'
  AND current_setting('test.c_xp')::INT = 0
  AND current_setting('test.c_user_xp')::INT = 50
  AND current_setting('test.c_streak')::INT = 3
  AND current_setting('test.c_longest')::INT = 5
  AND current_setting('test.c_freeze')::INT = 1
  AND current_setting('test.c_last') = (public.wib_today() - 1)::TEXT,
  'T23: Submit kosong ({}) menghasilkan XP=0, answeredCount=0, streakEligible=false, dan tidak mengubah streak/freeze/last_quiz_date'
);

-- T24: Siswa D — ID palsu di luar paket + opsi tidak valid ('Z', '') -> answeredCount=0, XP=0, streakEligible=false
RESET ROLE;
UPDATE public.users
SET current_streak = 2, longest_streak = 2, streak_freezes = 0, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000004';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000004","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz(
    (v_start->>'attemptId')::uuid,
    '{"fake-id-1":"B","fake-id-2":"A","qb-09":"B","qb-10":"B","qb-11":"Z","qb-12":""}'::jsonb
  );
  PERFORM set_config('test.d_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.d_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.d_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.d_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.d_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.d_answered')::INT = 0
  AND current_setting('test.d_streak_elig') = 'false'
  AND current_setting('test.d_xp')::INT = 0
  AND current_setting('test.d_streak')::INT = 2
  AND current_setting('test.d_last') = (public.wib_today() - 1)::TEXT,
  'T24: Jawaban ID luar paket (qb-09/qb-10/fake) & opsi tidak valid (Z/"") dihitung 0 valid, XP=0, streakEligible=false'
);

-- T25: Siswa E — Kurang 1 (9 valid dalam paket + ID luar paket) -> answeredCount=9, XP>0, streakEligible=false
RESET ROLE;
UPDATE public.users
SET current_streak = 2, longest_streak = 2, streak_freezes = 1, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000005';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000005","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz(
    (v_start->>'attemptId')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-09":"B","fake-id":"B"}'::jsonb
  );
  PERFORM set_config('test.e_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.e_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.e_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.e_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.e_freeze', v_res->'userStats'->>'streak_freezes', true);
  PERFORM set_config('test.e_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.e_answered')::INT = 9
  AND current_setting('test.e_streak_elig') = 'false'
  AND current_setting('test.e_xp')::INT > 0
  AND current_setting('test.e_streak')::INT = 2
  AND current_setting('test.e_freeze')::INT = 1
  AND current_setting('test.e_last') = (public.wib_today() - 1)::TEXT,
  'T25: Kurang 1 soal paket (+ ID luar paket) tetap memberi XP tetapi answeredCount=9, streakEligible=false, streak/freeze/last_quiz_date tidak berubah'
);

-- T26: Siswa F — Submit terlambat (> +15s) dengan DRAF LENGKAP 10/10 -> streakEligible=true, XP=300 (speed=0), streak 2->3
RESET ROLE;
UPDATE public.users
SET current_streak = 2, longest_streak = 2, streak_freezes = 0, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000006';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  PERFORM set_config('test.attempt_f', v_start->>'attemptId', true);
  PERFORM public.save_quiz_draft_answers(
    (v_start->>'attemptId')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
END;
$$;

RESET ROLE;
UPDATE public.quiz_attempts
SET expires_at = NOW() - INTERVAL '20 seconds'
WHERE id = current_setting('test.attempt_f')::uuid;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000006","role":"authenticated"}', true);

DO $$
DECLARE
  v_res JSONB;
BEGIN
  v_res := public.submit_daily_quiz(current_setting('test.attempt_f')::uuid, '{}'::jsonb);
  PERFORM set_config('test.f_used_draft', v_res->>'usedSavedDraft', true);
  PERFORM set_config('test.f_answered', v_res->>'answeredCount', true);
  PERFORM set_config('test.f_streak_elig', v_res->>'streakEligible', true);
  PERFORM set_config('test.f_xp', v_res->'result'->>'totalXpEarned', true);
  PERFORM set_config('test.f_speed', v_res->'result'->'xpBreakdown'->>'speedBonusXp', true);
  PERFORM set_config('test.f_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.f_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.f_used_draft') = 'true'
  AND current_setting('test.f_answered')::INT = 10
  AND current_setting('test.f_streak_elig') = 'true'
  AND current_setting('test.f_xp')::INT = 300
  AND current_setting('test.f_speed')::INT = 0
  AND current_setting('test.f_streak')::INT = 3
  AND current_setting('test.f_last') = public.wib_today()::TEXT,
  'T26: Submit terlambat (> +15s) dengan draf lengkap 10/10 menghasilkan streakEligible=true, XP=300 (speed=0), streak 2->3'
);

-- T27: Siswa G — Hari berikutnya setelah hari tidak lengkap DENGAN Streak Freeze (gap=2, freeze 1->0, streak 3->4)
RESET ROLE;
UPDATE public.users
SET current_streak = 3, longest_streak = 3, streak_freezes = 1, last_quiz_date = public.wib_today() - 2
WHERE id = '10000000-0000-4000-8000-000000000007';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000007","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz(
    (v_start->>'attemptId')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
  PERFORM set_config('test.g_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.g_freeze', v_res->'userStats'->>'streak_freezes', true);
  PERFORM set_config('test.g_freeze_used', v_res->'result'->'xpBreakdown'->>'freezeUsed', true);
  PERFORM set_config('test.g_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.g_streak')::INT = 4
  AND current_setting('test.g_freeze')::INT = 0
  AND current_setting('test.g_freeze_used') = 'true'
  AND current_setting('test.g_last') = public.wib_today()::TEXT,
  'T27: Hari berikutnya setelah hari tidak lengkap DENGAN freeze: memakai 1 freeze (1->0) dan melanjutkan streak (3->4)'
);

-- T28: Siswa H — Hari berikutnya setelah hari tidak lengkap TANPA Streak Freeze (gap=2, freeze=0 -> streak reset 1)
RESET ROLE;
UPDATE public.users
SET current_streak = 3, longest_streak = 3, streak_freezes = 0, last_quiz_date = public.wib_today() - 2
WHERE id = '10000000-0000-4000-8000-000000000008';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000008","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz(
    (v_start->>'attemptId')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
  PERFORM set_config('test.h_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.h_longest', v_res->'userStats'->>'longest_streak', true);
  PERFORM set_config('test.h_freeze_used', v_res->'result'->'xpBreakdown'->>'freezeUsed', true);
  PERFORM set_config('test.h_last', v_res->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.h_streak')::INT = 1
  AND current_setting('test.h_longest')::INT = 3
  AND current_setting('test.h_freeze_used') = 'false'
  AND current_setting('test.h_last') = public.wib_today()::TEXT,
  'T28: Hari berikutnya setelah hari tidak lengkap TANPA freeze: streak reset ke 1 (longest_streak tetap 3)'
);

-- T29: Siswa L — Milestone kelipatan 7 hari streak (6->7) memberi +1 Streak Freeze (freezeAwarded=true)
RESET ROLE;
UPDATE public.users
SET current_streak = 6, longest_streak = 6, streak_freezes = 0, last_quiz_date = public.wib_today() - 1
WHERE id = '10000000-0000-4000-8000-000000000012';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000012","role":"authenticated"}', true);

DO $$
DECLARE
  v_start JSONB;
  v_res JSONB;
BEGIN
  v_start := public.get_or_start_daily_quiz(TRUE);
  v_res := public.submit_daily_quiz(
    (v_start->>'attemptId')::uuid,
    '{"qb-11":"B","qb-12":"B","qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B"}'::jsonb
  );
  PERFORM set_config('test.l_streak', v_res->'userStats'->>'current_streak', true);
  PERFORM set_config('test.l_freeze', v_res->'userStats'->>'streak_freezes', true);
  PERFORM set_config('test.l_awarded', v_res->'result'->'xpBreakdown'->>'freezeAwarded', true);
END;
$$;

SELECT ok(
  current_setting('test.l_streak')::INT = 7
  AND current_setting('test.l_freeze')::INT = 1
  AND current_setting('test.l_awarded') = 'true',
  'T29: Milestone streak kelipatan 7 hari (6->7) otomatis memberikan +1 Streak Freeze (freezeAwarded=true)'
);

-- T30: Siswa I — Sesi lintas 00:00 WIB (resume, draft, submit mengikuti quiz_date_wib kemarin)
RESET ROLE;
DO $$
DECLARE
  v_yesterday DATE := public.wib_today() - 1;
BEGIN
  INSERT INTO public.daily_quizzes (id, package_code, quiz_date, title, duration_seconds, is_active)
  VALUES ('quiz-yest-mid', 'PAKET-YEST-MID', v_yesterday, 'Paket Kemarin', 900, TRUE)
  ON CONFLICT (quiz_date) DO NOTHING;

  INSERT INTO public.daily_quiz_items (daily_quiz_id, question_id, item_order)
  SELECT dq.id, 'qb-' || lpad(i::TEXT, 2, '0'), i
  FROM public.daily_quizzes dq
  CROSS JOIN generate_series(1, 10) AS i
  WHERE dq.quiz_date = v_yesterday
  ON CONFLICT DO NOTHING;

  UPDATE public.users
  SET current_streak = 3, longest_streak = 3, last_quiz_date = v_yesterday - 1
  WHERE id = '10000000-0000-4000-8000-000000000009';

  INSERT INTO public.quiz_attempts (id, user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, answers)
  SELECT
    '91111111-1111-4111-8111-111111111111',
    '10000000-0000-4000-8000-000000000009',
    dq.id,
    v_yesterday,
    NOW() - INTERVAL '10 minutes',
    NOW() + INTERVAL '5 minutes',
    '{}'::jsonb
  FROM public.daily_quizzes dq
  WHERE dq.quiz_date = v_yesterday
  LIMIT 1;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000009","role":"authenticated"}', true);

DO $$
DECLARE
  v_resume JSONB;
  v_draft JSONB;
  v_sub JSONB;
BEGIN
  v_resume := public.get_or_start_daily_quiz(FALSE);
  v_draft := public.save_quiz_draft_answers('91111111-1111-4111-8111-111111111111'::uuid, '{"qb-01":"B"}'::jsonb);
  v_sub := public.submit_daily_quiz(
    '91111111-1111-4111-8111-111111111111'::uuid,
    '{"qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B","qb-09":"B","qb-10":"B"}'::jsonb
  );
  PERFORM set_config('test.i_resume_id', v_resume->>'attemptId', true);
  PERFORM set_config('test.i_draft_ok', v_draft->>'saved', true);
  PERFORM set_config('test.i_wib', v_sub->>'wibDate', true);
  PERFORM set_config('test.i_streak', v_sub->'userStats'->>'current_streak', true);
  PERFORM set_config('test.i_last', v_sub->'userStats'->>'last_quiz_date', true);
END;
$$;

SELECT ok(
  current_setting('test.i_resume_id') = '91111111-1111-4111-8111-111111111111'
  AND current_setting('test.i_draft_ok') = 'true'
  AND current_setting('test.i_wib') = (public.wib_today() - 1)::TEXT
  AND current_setting('test.i_streak')::INT = 4
  AND current_setting('test.i_last') = (public.wib_today() - 1)::TEXT,
  'T30: Sesi lintas 00:00 WIB dapat dilanjutkan, disimpan drafnya, dan disubmit mengikuti quiz_date_wib kemarin (streak 3->4)'
);

-- T31 & T32: Siswa J — weekly_xp minggu lalu=0, last_quiz_date tidak mundur, total_xp tetap naik (C19), avg_duration_sec=(100+200+600)/3=300
RESET ROLE;
DO $$
DECLARE
  v_prev_sun DATE := date_trunc('week', (NOW() AT TIME ZONE 'Asia/Jakarta'))::DATE - 1;
  v_older_1 DATE := v_prev_sun - 7;
  v_older_2 DATE := v_prev_sun - 8;
BEGIN
  INSERT INTO public.daily_quizzes (id, package_code, quiz_date, title, duration_seconds, is_active)
  VALUES
    ('quiz-prev-sun', 'PAKET-PREV-SUN', v_prev_sun, 'Paket Minggu Lalu', 900, TRUE),
    ('quiz-older-1', 'PAKET-OLDER-1', v_older_1, 'Paket Lama 1', 900, TRUE),
    ('quiz-older-2', 'PAKET-OLDER-2', v_older_2, 'Paket Lama 2', 900, TRUE)
  ON CONFLICT (quiz_date) DO NOTHING;

  INSERT INTO public.daily_quiz_items (daily_quiz_id, question_id, item_order)
  SELECT dq.id, 'qb-' || lpad(i::TEXT, 2, '0'), i
  FROM public.daily_quizzes dq
  CROSS JOIN generate_series(1, 10) AS i
  WHERE dq.quiz_date IN (v_prev_sun, v_older_1, v_older_2)
  ON CONFLICT DO NOTHING;

  INSERT INTO public.quiz_attempts (id, user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, answers)
  SELECT '92222222-2222-4222-8222-222222222221', '10000000-0000-4000-8000-000000000010', dq.id, v_prev_sun, NOW() - INTERVAL '100 seconds', NOW() + INTERVAL '800 seconds', '{}'::jsonb
  FROM public.daily_quizzes dq WHERE dq.quiz_date = v_prev_sun LIMIT 1;

  INSERT INTO public.quiz_attempts (id, user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, submitted_at, score, xp_earned, duration_used_sec, answers)
  SELECT '92222222-2222-4222-8222-222222222222', '10000000-0000-4000-8000-000000000010', dq.id, v_older_1, NOW() - INTERVAL '200 seconds', NOW() + INTERVAL '700 seconds', NOW() - INTERVAL '1 day', 100, 300, 200, '{}'::jsonb
  FROM public.daily_quizzes dq WHERE dq.quiz_date = v_older_1 LIMIT 1;

  INSERT INTO public.quiz_attempts (id, user_id, daily_quiz_id, quiz_date_wib, started_at, expires_at, answers)
  SELECT '92222222-2222-4222-8222-222222222223', '10000000-0000-4000-8000-000000000010', dq.id, v_older_2, NOW() - INTERVAL '600 seconds', NOW() + INTERVAL '300 seconds', '{}'::jsonb
  FROM public.daily_quizzes dq WHERE dq.quiz_date = v_older_2 LIMIT 1;
END;
$$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000010","role":"authenticated"}', true);

DO $$
DECLARE
  v_res1 JSONB;
BEGIN
  v_res1 := public.submit_daily_quiz(
    '92222222-2222-4222-8222-222222222221'::uuid,
    '{"qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B","qb-09":"B","qb-10":"B"}'::jsonb
  );
  PERFORM set_config('test.j_total_1', v_res1->'userStats'->>'total_xp', true);
  PERFORM set_config('test.j_weekly_1', v_res1->'userStats'->>'weekly_xp', true);
END;
$$;

RESET ROLE;
UPDATE public.users
SET last_quiz_date = public.wib_today(), current_streak = 5, longest_streak = 5
WHERE id = '10000000-0000-4000-8000-000000000010';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000010","role":"authenticated"}', true);

DO $$
DECLARE
  v_res3 JSONB;
BEGIN
  v_res3 := public.submit_daily_quiz(
    '92222222-2222-4222-8222-222222222223'::uuid,
    '{"qb-01":"B","qb-02":"B","qb-03":"B","qb-04":"B","qb-05":"B","qb-06":"B","qb-07":"B","qb-08":"B","qb-09":"B","qb-10":"B"}'::jsonb
  );
  PERFORM set_config('test.j_total_3', v_res3->'userStats'->>'total_xp', true);
  PERFORM set_config('test.j_last_3', v_res3->'userStats'->>'last_quiz_date', true);
  PERFORM set_config('test.j_streak_3', v_res3->'userStats'->>'current_streak', true);
  PERFORM set_config('test.j_avg_dur', v_res3->'userStats'->>'avg_duration_sec', true);
END;
$$;

SELECT ok(
  current_setting('test.j_total_1')::INT > 0
  AND current_setting('test.j_weekly_1')::INT = 0
  AND current_setting('test.j_total_3')::INT > current_setting('test.j_total_1')::INT
  AND current_setting('test.j_last_3') = public.wib_today()::TEXT
  AND current_setting('test.j_streak_3')::INT = 5,
  'T31: Sesi minggu lalu tidak menambah weekly_xp minggu baru, sesi sah tanggal lama tetap menambah total_xp, dan last_quiz_date tidak pernah mundur'
);

SELECT is(
  current_setting('test.j_avg_dur')::INT,
  300,
  'T32: avg_duration_sec dihitung sebagai rata-rata aritmetika sebenarnya dari quiz_attempts submitted ((100+200+600)/3 = 300)'
);

-- T33: Streak putus tidak tampil sebagai masih aktif di effective_active_streak maupun get_leaderboard
RESET ROLE;
UPDATE public.users
SET current_streak = 9, last_quiz_date = public.wib_today() - 3, streak_freezes = 2
WHERE id = '10000000-0000-4000-8000-000000000003';
UPDATE public.users
SET current_streak = 6, last_quiz_date = public.wib_today() - 2, streak_freezes = 0
WHERE id = '10000000-0000-4000-8000-000000000004';
UPDATE public.users
SET current_streak = 7, last_quiz_date = public.wib_today() - 2, streak_freezes = 1
WHERE id = '10000000-0000-4000-8000-000000000005';

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT ok(
  (SELECT current_streak FROM public.get_leaderboard('all_time', 'ALL') WHERE id = '10000000-0000-4000-8000-000000000003') = 0
  AND (SELECT current_streak FROM public.get_leaderboard('all_time', 'ALL') WHERE id = '10000000-0000-4000-8000-000000000004') = 0
  AND (SELECT current_streak FROM public.get_leaderboard('all_time', 'ALL') WHERE id = '10000000-0000-4000-8000-000000000005') = 7
  AND (SELECT current_streak FROM public.get_leaderboard('all_time', 'ALL') WHERE id = '10000000-0000-4000-8000-000000000002') = 3,
  'T33: Streak putus (gap>=3 atau gap=2 tanpa freeze) tampil 0 di leaderboard; gap=2 dengan freeze & aktif tetap tampil'
);

-- =============================================================================
-- PHASE 4: practice_questions, topic_id KETAT, ORDER BY SEBELUM LIMIT 5, KUNCI WAJIB
-- =============================================================================
RESET ROLE;

SELECT is(
  (SELECT c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relname = 'practice_questions'),
  TRUE,
  'T34: public.practice_questions memiliki RLS aktif secara eksplisit (relrowsecurity = true)'
);

SELECT ok(
  (SELECT COUNT(*) FROM public.practice_questions) = 0
  AND (SELECT COUNT(*) FROM public.question_bank) = 12,
  'T35: public.practice_questions mulai kosong (0 baris) dan question_bank tetap utuh (12 baris)'
);

SELECT is(
  (
    SELECT COUNT(*)::INT
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname = 'submit_topic_practice'
      AND pg_get_function_identity_arguments(p.oid) = 'p_question_ids uuid[], p_answers jsonb'
  ),
  0,
  'T36: Overload legacy submit_topic_practice(uuid[], jsonb) telah dihapus'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT is(
  (SELECT jsonb_array_length(public.get_topic_practice_questions('bab-1', 'kelas_x'))),
  0,
  'T37: get_topic_practice_questions tidak membocorkan soal question_bank saat practice_questions kosong'
);

SELECT ok(
  (SELECT (public.submit_topic_practice(ARRAY['qb-01','qb-02'], '{"qb-01":"B"}'::jsonb)->>'totalQuestions')::INT) = 0
  AND (SELECT jsonb_array_length(public.submit_topic_practice(ARRAY['qb-01','qb-02'], '{"qb-01":"B"}'::jsonb)->'reviewQuestions')) = 0,
  'T38: submit_topic_practice tidak dapat membuka kunci soal question_bank'
);

SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);

SELECT throws_ok(
  $$INSERT INTO public.practice_questions (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
    VALUES ('pq-nokey', 1, 'kelas_x', 'bab-1', 'Bab 1', 'Tanpa kunci', '{"A":"1"}'::jsonb, '', 'x')$$,
  '23514',
  NULL,
  'T39: Database menolak soal tanpa kunci jawaban valid (A-E) pada practice_questions'
);

SELECT throws_ok(
  $$INSERT INTO public.question_bank (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text)
    VALUES ('qb-nokey', 99, 'kelas_x', 'bab-1', 'Bab 1', 'Tanpa kunci', '{"A":"1"}'::jsonb, NULL, 'x')$$,
  '23502',
  NULL,
  'T40: Database menolak soal dengan correct_option NULL pada question_bank'
);

-- Admin menambahkan 7 soal bab-1 urutan acak (7,3,1,6,2,5,4) + 1 soal bab-1 draft (is_published=FALSE) + 2 soal bab-2 pada track sama
INSERT INTO public.practice_questions (id, number, track, topic_id, topic_tag, question_text, options, correct_option, explanation_text, is_published)
VALUES
  ('pq-n7', 7, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 7', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n3', 3, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 3', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n1', 1, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 1', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n6', 6, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 6', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n2', 2, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 2', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n5', 5, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 5', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-n4', 4, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan 4', '{"A":"1","B":"2","C":"3"}'::jsonb, 'C', 'Kunci C', TRUE),
  ('pq-draft-0', 0, 'kelas_x', 'bab-1', 'Bab 1', 'Latihan Draft Rahasia', '{"A":"1","B":"2","C":"3"}'::jsonb, 'A', 'Draft', FALSE),
  ('pq-b2-1', 1, 'kelas_x', 'bab-2', 'Bab 2', 'Latihan Bab 2 #1', '{"A":"1","B":"2","C":"3"}'::jsonb, 'A', 'Kunci A', TRUE),
  ('pq-b2-2', 2, 'kelas_x', 'bab-2', 'Bab 2', 'Latihan Bab 2 #2', '{"A":"1","B":"2","C":"3"}'::jsonb, 'A', 'Kunci A', TRUE);

SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.practice_questions),
  0,
  'T41: Siswa tidak bisa SELECT langsung public.practice_questions (terproteksi RLS admin)'
);

SELECT is(
  (SELECT jsonb_array_length(public.get_topic_practice_questions('bab-tidak-ada', 'kelas_x'))),
  0,
  'T42: get_topic_practice_questions hanya memfilter topic_id (tidak fallback ke track yang sama)'
);

SELECT ok(
  NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(public.get_topic_practice_questions('bab-1', 'kelas_x')) e
    WHERE e->>'id' = 'pq-draft-0'
  )
  AND (SELECT (public.submit_topic_practice(ARRAY['pq-draft-0'], '{"pq-draft-0":"A"}'::jsonb)->>'totalQuestions')::INT) = 0,
  'T43: Soal practice_questions berstatus is_published=false tidak dikirim dan tidak dinilai oleh RPC latihan bab'
);

SELECT ok(
  (
    SELECT array_agg(elem->>'id' ORDER BY ord)
    FROM jsonb_array_elements(public.get_topic_practice_questions('bab-1', 'kelas_x')) WITH ORDINALITY AS t(elem, ord)
  ) = ARRAY['pq-n1','pq-n2','pq-n3','pq-n4','pq-n5']
  AND (SELECT NOT (public.get_topic_practice_questions('bab-1', 'kelas_x')->0 ? 'correct_option'))
  AND (SELECT (public.submit_topic_practice(ARRAY['pq-n1','pq-n2'], '{"pq-n1":"C","pq-n2":"C"}'::jsonb)->>'score')::INT) = 100,
  'T44: get_topic_practice_questions menerapkan ORDER BY sebelum LIMIT 5 (pq-n1..pq-n5) tanpa kunci pre-submit & submit_topic_practice menilai dengan benar'
);

-- =============================================================================
-- PHASE 5: claim_module_xp, LEAST PRIVILEGE, private.is_admin() + RLS, pg_cron
-- =============================================================================
RESET ROLE;
SELECT ok(
  has_function_privilege('authenticated', 'public.claim_module_xp(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.claim_module_xp(text)', 'EXECUTE'),
  'T45: GRANT EXECUTE public.claim_module_xp(text) aktif untuk authenticated dan dicabut dari anon'
);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT throws_ok(
  $$SELECT public.claim_module_xp('mod-palsu-sembarang')$$,
  'P0002',
  'MODULE_NOT_FOUND_OR_UNPUBLISHED: ID modul tidak ditemukan atau belum diterbitkan.',
  'T46: claim_module_xp menolak ID modul fiktif (tidak terdaftar di learning_modules)'
);

SELECT throws_ok(
  $$SELECT public.claim_module_xp('mod-draft-1')$$,
  'P0002',
  'MODULE_NOT_FOUND_OR_UNPUBLISHED: ID modul tidak ditemukan atau belum diterbitkan.',
  'T47: claim_module_xp menolak ID modul yang belum diterbitkan (is_published = false)'
);

DO $$
DECLARE
  v_before_total INT;
  v_before_weekly INT;
  v_first JSONB;
  v_second JSONB;
BEGIN
  SELECT total_xp, weekly_xp INTO v_before_total, v_before_weekly
  FROM public.users
  WHERE id = '10000000-0000-4000-8000-000000000001';

  v_first := public.claim_module_xp('mod-pub-1');
  v_second := public.claim_module_xp('mod-pub-1');

  PERFORM set_config('test.claim_before_total', v_before_total::TEXT, true);
  PERFORM set_config('test.claim_before_weekly', v_before_weekly::TEXT, true);
  PERFORM set_config('test.claim_already_1', v_first->>'alreadyClaimed', true);
  PERFORM set_config('test.claim_xp_1', v_first->>'xpAwarded', true);
  PERFORM set_config('test.claim_total_1', v_first->>'totalXp', true);
  PERFORM set_config('test.claim_weekly_1', v_first->>'weeklyXp', true);
  PERFORM set_config('test.claim_already_2', v_second->>'alreadyClaimed', true);
  PERFORM set_config('test.claim_xp_2', v_second->>'xpAwarded', true);
  PERFORM set_config('test.claim_total_2', v_second->>'totalXp', true);
END;
$$;

SELECT ok(
  current_setting('test.claim_already_1') = 'false'
  AND current_setting('test.claim_xp_1')::INT = 20
  AND current_setting('test.claim_total_1')::INT = current_setting('test.claim_before_total')::INT + 20
  AND current_setting('test.claim_weekly_1')::INT = current_setting('test.claim_before_weekly')::INT + 20,
  'T48: claim_module_xp menerima ID modul terbit (mod-pub-1) dan menambah total_xp & weekly_xp sebesar +20'
);

SELECT ok(
  current_setting('test.claim_already_2') = 'true'
  AND current_setting('test.claim_xp_2')::INT = 0
  AND current_setting('test.claim_total_2')::INT = current_setting('test.claim_total_1')::INT,
  'T49: claim_module_xp bersifat idempoten pada klaim ulang modul yang sama (total_xp tidak bertambah)'
);

RESET ROLE;

SELECT is(
  (
    SELECT COUNT(*)::INT
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
    WHERE n.nspname = 'public' AND c.relkind = 'r'
      AND (
        has_table_privilege(r.role_name, format('%I.%I', n.nspname, c.relname), 'TRUNCATE')
        OR has_table_privilege(r.role_name, format('%I.%I', n.nspname, c.relname), 'REFERENCES')
        OR has_table_privilege(r.role_name, format('%I.%I', n.nspname, c.relname), 'TRIGGER')
        OR has_table_privilege(r.role_name, format('%I.%I', n.nspname, c.relname), 'MAINTAIN')
      )
  ),
  0,
  'T50: Hak tabel berlebih (TRUNCATE, REFERENCES, TRIGGER, MAINTAIN) dicabut dari anon & authenticated'
);

SELECT is(
  (
    SELECT COUNT(*)::INT
    FROM (VALUES ('public.users'),('public.quiz_attempts'),('public.module_completions'),('public.user_module_progress'),('public.daily_quizzes'),('public.daily_quiz_items'),('public.question_bank'),('public.practice_questions'),('public.import_batches'),('private.admin_emails')) AS t(tbl)
    WHERE has_table_privilege('anon', t.tbl, 'SELECT')
       OR has_table_privilege('anon', t.tbl, 'INSERT')
       OR has_table_privilege('anon', t.tbl, 'UPDATE')
       OR has_table_privilege('anon', t.tbl, 'DELETE')
  ),
  0,
  'T51: Role anon memiliki 0 hak akses pada semua 10 tabel selain public.learning_modules'
);

SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claims', '{}', true);

SELECT is(
  (SELECT COUNT(*)::INT FROM public.learning_modules),
  1,
  'T52: Role anon membaca modul terbit tanpa error permission denied for schema private dan tidak melihat modul draft'
);

RESET ROLE;
SELECT ok(
  has_function_privilege('authenticated', 'private.is_admin()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'private.is_admin()', 'EXECUTE')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    CROSS JOIN LATERAL unnest(p.proacl) AS a
    WHERE n.nspname = 'private' AND p.proname = 'is_admin' AND a::TEXT LIKE '=X/%'
  ),
  'T53: private.is_admin() di-GRANT ke authenticated, dicabut dari PUBLIC & anon'
);

-- T54: Uji RLS via private.is_admin() untuk Siswa A (dipulihkan dari F36!)
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT ok(
  (SELECT COUNT(*) FROM public.users) = 1
  AND (SELECT COUNT(*) FROM public.question_bank) = 0
  AND (SELECT COUNT(*) FROM public.learning_modules) = 1,
  'T54: RLS + private.is_admin() membatasi Siswa A (1 baris users sendiri, 0 question_bank, 1 modul terbit)'
);

-- T55: Uji RLS via private.is_admin() untuk Admin (F37)
SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);

SELECT ok(
  (SELECT COUNT(*) FROM public.users) >= 13
  AND (SELECT COUNT(*) FROM public.question_bank) = 12
  AND (SELECT COUNT(*) FROM public.learning_modules) = 2,
  'T55: RLS + private.is_admin() mengizinkan Admin membaca seluruh users, question_bank, dan modul (terbit + draft)'
);

-- T56: Siswa A tetap dapat memperbarui profil non-privileged sendiri (dipulihkan dari F38!)
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT lives_ok(
  $$UPDATE public.users SET full_name = 'Siswa A Terverifikasi', nis = '250099', grade = 'XII', is_onboarded = TRUE WHERE id = '10000000-0000-4000-8000-000000000001'$$,
  'T56: Siswa A tetap dapat memperbarui kolom profil sendiri (full_name, nis, grade, is_onboarded)'
);

SELECT throws_ok(
  $$UPDATE public.users SET is_competition_team = TRUE WHERE id = '10000000-0000-4000-8000-000000000001'$$,
  '42501',
  NULL,
  'T57: Siswa A ditolak (42501) saat UPDATE public.users.is_competition_team secara langsung'
);

SELECT throws_ok(
  $$SELECT public.admin_set_competition_team('10000000-0000-4000-8000-000000000001'::uuid, TRUE)$$,
  '42501',
  'FORBIDDEN: Hanya akun Admin yang diizinkan mengubah status Tim Lomba siswa.',
  'T58: Siswa A ditolak (42501) saat memanggil RPC public.admin_set_competition_team'
);

SELECT set_config('request.jwt.claims', '{"sub":"aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa","role":"authenticated"}', true);

SELECT is(
  (SELECT (public.admin_set_competition_team('10000000-0000-4000-8000-000000000001'::uuid, TRUE)->>'is_competition_team')::BOOLEAN),
  TRUE,
  'T59: Admin berhasil menetapkan is_competition_team = true melalui RPC public.admin_set_competition_team'
);

-- T60: Filter leaderboard LOMBA menampilkan Siswa A setelah ditetapkan Admin (dipulihkan dari F43!)
SELECT set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated"}', true);

SELECT ok(
  EXISTS (
    SELECT 1
    FROM public.get_leaderboard('all_time', 'LOMBA') lb
    WHERE lb.id = '10000000-0000-4000-8000-000000000001'
      AND lb.is_competition_team = TRUE
  ),
  'T60: Filter leaderboard LOMBA menampilkan Siswa A setelah ditetapkan Admin'
);

RESET ROLE;

SELECT ok(
  NOT has_function_privilege('anon', 'public.handle_new_google_user()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.handle_new_google_user()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.is_email_admin_service(text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.is_email_admin_service(text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.rls_auto_enable()', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.rls_auto_enable()', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.verify_admin_google_login(text,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.verify_admin_google_login(text,text,text)', 'EXECUTE')
  AND NOT has_function_privilege('anon', 'public.sync_student_progress(text,text,text,text,text,boolean,integer,integer,integer,integer,integer,integer,boolean)', 'EXECUTE')
  AND NOT has_function_privilege('authenticated', 'public.sync_student_progress(text,text,text,text,text,boolean,integer,integer,integer,integer,integer,integer,boolean)', 'EXECUTE')
  AND NOT EXISTS (
    SELECT 1
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname IN ('public', 'private')
      AND (p.proacl IS NULL OR EXISTS (SELECT 1 FROM unnest(p.proacl) AS a WHERE a::TEXT LIKE '=X/%'))
  ),
  'T61: REVOKE EXECUTE eksplisit per fungsi aktif (termasuk sync_student_progress & verify_admin_google_login; 0 fungsi public/private ber-grant PUBLIC)'
);

SELECT ok(
  (SELECT COUNT(*) FROM cron.job WHERE jobname = 'reset-weekly-leaderboard-monday-wib') = 1
  AND EXISTS (
    SELECT 1
    FROM cron.job
    WHERE jobname = 'reset-weekly-leaderboard-monday-wib'
      AND schedule = '0 17 * * 0'
      AND command ILIKE '%weekly_xp = 0%'
  ),
  'T62: Job pg_cron reset-weekly-leaderboard-monday-wib terpasang pada jadwal 0 17 * * 0 dengan perintah reset weekly_xp = 0'
);

DO $$
DECLARE
  v_job_id BIGINT;
BEGIN
  FOR v_job_id IN SELECT jobid FROM cron.job WHERE jobname = 'reset-weekly-leaderboard-monday-wib'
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

SELECT is(
  (SELECT COUNT(*)::INT FROM cron.job WHERE jobname = 'reset-weekly-leaderboard-monday-wib' AND schedule = '0 17 * * 0'),
  1,
  'T63: Penjadwalan ulang pg_cron bersifat idempoten (tetap tepat 1 job, tanpa duplikat)'
);

SELECT * FROM finish();
ROLLBACK;
