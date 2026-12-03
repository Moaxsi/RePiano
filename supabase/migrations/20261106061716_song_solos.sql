ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS solos jsonb NOT NULL DEFAULT '[]'::jsonb;
