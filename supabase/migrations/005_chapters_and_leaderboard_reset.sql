-- =============================================================================
-- MIGRATION 005: STRUKTUR MATERI PER BAB & RPC ADMIN RESET LEADERBOARD
-- Mematuhi: 02-security-and-gamification.md & SKILL3 safe-schema-migration
-- Sifat: 100% Aditif & Non-Destruktif
-- =============================================================================

ALTER TABLE public.learning_modules ALTER COLUMN track SET DEFAULT 'kelas_x';
ALTER TABLE public.learning_modules ALTER COLUMN track_label SET DEFAULT 'Materi Inti';

CREATE OR REPLACE FUNCTION public.admin_reset_leaderboard(p_scope TEXT DEFAULT 'all')
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_affected INT := 0;
BEGIN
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

REVOKE EXECUTE ON FUNCTION public.admin_reset_leaderboard(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_reset_leaderboard(TEXT) TO authenticated;

-- =============================================================================
-- ROLLBACK INSTRUCTIONS:
-- REVOKE EXECUTE ON FUNCTION public.admin_reset_leaderboard(TEXT) FROM authenticated;
-- =============================================================================
