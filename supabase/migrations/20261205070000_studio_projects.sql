CREATE TABLE IF NOT EXISTS public.studio_projects (
    id uuid PRIMARY KEY,
    nombre varchar(120) NOT NULL CHECK (length(trim(nombre)) > 0),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object'),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    actualizado timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_projects ENABLE ROW LEVEL SECURITY;

DO $$
BEGIN
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
        REVOKE ALL ON public.studio_projects FROM anon;
    END IF;
    IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'authenticated') THEN
        REVOKE ALL ON public.studio_projects FROM authenticated;
    END IF;
END $$;
