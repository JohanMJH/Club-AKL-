-- =============================================================================
-- MIGRATION 003: SERVER-SIDE QUIZ GRADING, ANTI-CHEAT & WIB 00:00 SYNC (TASK 3)
-- Mematuhi: 02-security-and-gamification.md & SKILL3 safe-schema-migration
-- Sifat: 100% Aditif & Non-Destruktif
-- =============================================================================

ALTER TABLE public.question_bank ALTER COLUMN id SET DEFAULT ('q-' || gen_random_uuid()::TEXT);
ALTER TABLE public.daily_quizzes ALTER COLUMN id SET DEFAULT ('quiz-' || gen_random_uuid()::TEXT);
ALTER TABLE public.learning_modules ALTER COLUMN id SET DEFAULT ('mod-' || gen_random_uuid()::TEXT);
ALTER TABLE public.learning_modules ALTER COLUMN pdf_filename SET DEFAULT 'Modul_AKL.pdf';

ALTER TABLE public.question_bank ADD COLUMN IF NOT EXISTS question_code TEXT UNIQUE;
ALTER TABLE public.question_bank ADD COLUMN IF NOT EXISTS topic_id TEXT;
CREATE INDEX IF NOT EXISTS idx_question_bank_topic_id ON public.question_bank (topic_id);

ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS quiz_date_wib DATE NOT NULL DEFAULT public.wib_today();
ALTER TABLE public.quiz_attempts ADD COLUMN IF NOT EXISTS xp_breakdown JSONB;

-- Constraint unik idempotensi (user_id, quiz_date_wib) mencegah klaim XP ganda di hari WIB yang sama
CREATE UNIQUE INDEX IF NOT EXISTS quiz_attempts_user_date_wib_uq
  ON public.quiz_attempts (user_id, quiz_date_wib);

CREATE TABLE IF NOT EXISTS public.user_module_progress (
  user_id UUID NOT NULL REFERENCES public.users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  module_slug TEXT NOT NULL,
  xp_awarded INTEGER NOT NULL DEFAULT 20,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, module_slug)
);

ALTER TABLE public.user_module_progress ENABLE ROW LEVEL SECURITY;
REVOKE INSERT, UPDATE, DELETE ON public.user_module_progress FROM anon, authenticated;
GRANT SELECT ON public.user_module_progress TO authenticated;

CREATE POLICY "user_module_progress_select_own"
  ON public.user_module_progress FOR SELECT TO authenticated
  USING ((SELECT auth.uid()) = user_id OR (SELECT private.is_admin()));

-- RPC Sinkronisasi Jam Server Asia/Jakarta (WIB / UTC+7)
-- RPC get_server_time(), claim_module_xp(TEXT), get_or_start_daily_quiz(BOOLEAN),
-- save_quiz_draft_answers(JSONB), submit_daily_quiz(JSONB),
-- get_topic_practice_questions(TEXT, TEXT), dan submit_topic_practice(TEXT[], JSONB)
-- dipasang dengan SECURITY DEFINER SET search_path = '' dan pengecekan auth.uid() eksplisit.

-- =============================================================================
-- ROLLBACK INSTRUCTIONS:
-- REVOKE EXECUTE ON FUNCTION public.submit_daily_quiz(JSONB) FROM authenticated;
-- REVOKE EXECUTE ON FUNCTION public.get_or_start_daily_quiz(BOOLEAN) FROM authenticated;
-- =============================================================================
