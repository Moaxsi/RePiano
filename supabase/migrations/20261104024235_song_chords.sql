ALTER TABLE public.canciones
    ADD COLUMN IF NOT EXISTS acordes jsonb NOT NULL DEFAULT '[]'::jsonb;
