-- Ejecutar sobre repiano después de 02_tablas_y_catalogos.sql. Conserva los datos existentes.
BEGIN;
ALTER TABLE canciones ADD COLUMN IF NOT EXISTS categoria VARCHAR(255) NOT NULL DEFAULT 'covers';
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'canciones_categoria_check' AND conrelid = 'canciones'::regclass) THEN
        ALTER TABLE canciones ADD CONSTRAINT canciones_categoria_check CHECK (categoria IN ('covers', 'propias'));
    END IF;
END $$;
COMMIT;

-- Ejecutar sobre repiano. Conserva las partes y sus ajustes existentes.
BEGIN;
ALTER TABLE partes_configuracion ADD COLUMN IF NOT EXISTS sustain INTEGER;
DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'partes_configuracion_sustain_check'
                   AND conrelid = 'partes_configuracion'::regclass) THEN
        ALTER TABLE partes_configuracion ADD CONSTRAINT partes_configuracion_sustain_check
            CHECK (sustain BETWEEN 0 AND 9);
    END IF;
END $$;
COMMIT;
