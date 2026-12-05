CREATE TABLE IF NOT EXISTS public.studio_presets (
    id uuid PRIMARY KEY,
    nombre varchar(120) NOT NULL CHECK (length(trim(nombre)) > 0),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object'),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    actualizado timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_presets ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public.studio_presets FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public.studio_presets FROM authenticated;
    END IF;
END $$;
