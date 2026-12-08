CREATE TABLE IF NOT EXISTS public.studio_midi_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object')
);

ALTER TABLE public.studio_midi_settings ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public.studio_midi_settings FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public.studio_midi_settings FROM authenticated;
    END IF;
END $$;
