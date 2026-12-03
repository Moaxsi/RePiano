ALTER TABLE public.canciones
    ADD COLUMN IF NOT EXISTS instrumento varchar(255) NOT NULL DEFAULT 'piano'
    CHECK (instrumento IN ('piano', 'guitarra'));
