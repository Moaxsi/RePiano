CREATE TABLE public.studio_audio (
    hash varchar(64) PRIMARY KEY CHECK (hash ~ '^[a-f0-9]{64}$'),
    audio bytea NOT NULL CHECK (octet_length(audio) BETWEEN 1 AND 67108864)
);
ALTER TABLE public.studio_audio ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.studio_audio FROM anon, authenticated;
