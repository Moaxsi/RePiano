CREATE TABLE IF NOT EXISTS public.studio_projects (
    id uuid PRIMARY KEY,
    nombre varchar(120) NOT NULL CHECK (length(trim(nombre)) > 0),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object'),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    actualizado timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_projects ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.studio_presets (
    id uuid PRIMARY KEY,
    nombre varchar(120) NOT NULL CHECK (length(trim(nombre)) > 0),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object'),
    revision bigint NOT NULL DEFAULT 1 CHECK (revision > 0),
    actualizado timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.studio_presets ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.studio_audio (
    hash varchar(64) PRIMARY KEY CHECK (hash ~ '^[a-f0-9]{64}$'),
    audio bytea NOT NULL CHECK (octet_length(audio) BETWEEN 1 AND 67108864)
);
ALTER TABLE public.studio_audio ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.studio_midi_settings (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    documento jsonb NOT NULL CHECK (jsonb_typeof(documento) = 'object')
);

ALTER TABLE public.studio_midi_settings ENABLE ROW LEVEL SECURITY;
