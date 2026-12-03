ALTER TABLE public.canciones
    ADD COLUMN IF NOT EXISTS instrumento varchar(255) NOT NULL DEFAULT 'piano'
    CHECK (instrumento IN ('piano', 'guitarra'));

ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS rasgueo varchar(120);

ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS solos jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS solo_piano jsonb;

ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS solos_piano jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS solo_piano_predeterminado varchar(60);
ALTER TABLE public.canciones ADD COLUMN IF NOT EXISTS revision_solos bigint NOT NULL DEFAULT 0;

UPDATE public.canciones
SET solos_piano = jsonb_build_array(solo_piano || jsonb_build_object('id', 'legacy-' || id)),
    solo_piano_predeterminado = 'legacy-' || id
WHERE solo_piano IS NOT NULL AND solos_piano = '[]'::jsonb AND solo_piano_predeterminado IS NULL;
