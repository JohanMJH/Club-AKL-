-- =============================================================================
-- MIGRATION 004: OPTIMASI MATERI MOBILE-FIRST, MARKDOWN & VIDEO ADAPTIF (TASK 4)
-- Mematuhi: 03-mobile-accounting-ui.md, SKILL1 accounting-content-pipeline & SKILL3
-- Sifat: 100% Aditif & Non-Destruktif
-- =============================================================================

ALTER TABLE public.learning_modules ADD COLUMN IF NOT EXISTS topic_id TEXT;
ALTER TABLE public.learning_modules ADD COLUMN IF NOT EXISTS content_markdown TEXT;
ALTER TABLE public.learning_modules ADD COLUMN IF NOT EXISTS youtube_url TEXT;

CREATE INDEX IF NOT EXISTS idx_learning_modules_track_order
  ON public.learning_modules (track, chapter_order);
CREATE INDEX IF NOT EXISTS idx_learning_modules_topic_id
  ON public.learning_modules (topic_id);

-- =============================================================================
-- ROLLBACK INSTRUCTIONS:
-- DROP INDEX IF EXISTS public.idx_learning_modules_topic_id;
-- DROP INDEX IF EXISTS public.idx_learning_modules_track_order;
-- =============================================================================
