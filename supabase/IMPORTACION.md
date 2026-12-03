# Importaciones de RePiano a Supabase

## Proyecto vigente

El 3 de diciembre de 2026 se aplicaron las ocho migraciones al proyecto `jwtddxyufvpuzbjdrgxn`, hasta `20261109160000_persistent_solos`. La copia inicial conservó el contenido de las siete tablas de PostgreSQL local y el estado de sus seis secuencias.

Después se incorporó la biblioteca del proyecto anterior. En las tres canciones compartidas se completaron los campos vacíos de solos, letra o enlaces. Las configuraciones de ambos orígenes conservaron sus IDs y valores, incluso cuando compartían nombre. Las seis secuencias quedaron por delante de los IDs conservados.

| Tabla | Filas verificadas |
| --- | ---: |
| canciones | 32 |
| configuraciones | 36 |
| partes_configuracion | 96 |
| tonos | 802 |
| funciones_perilla | 24 |
| ajustes_perilla | 58 |
| parametros_adicionales | 49 |

La unificación se verificó fila por fila antes de confirmar la transacción y después de volver a conectarse. Se guardaron respaldos privados de los dos orígenes. RLS sigue habilitado en las siete tablas, con las operaciones de datos revocadas para `anon` y `authenticated`.

## Importación inicial al proyecto anterior

Fecha: 1 de noviembre de 2026 (America/Lima).
Proyecto: ezpjfgtryonbghldzonb (RePiano).
Migración: 20261102024955_repiano_cloud_schema.sql, registrada y coincidente con el historial remoto.

| Tabla | Registros | MD5 del contenido JSONB ordenado |
| --- | ---: | --- |
| canciones | 3 | bd48690c3527c71bf1015441b2cfa59b |
| configuraciones | 3 | 6513b986be822b67eaf04692b2bdaa33 |
| partes_configuracion | 9 | 816aa2d77a898be15fc17021d1a64dd9 |
| tonos | 802 | 0a46f9747a6bc32b5a615775cdda1bb6 |
| funciones_perilla | 24 | d8b7a10891a82dde4f5efda8a720f86a |
| ajustes_perilla | 0 | d751713988987e9331980363e24189ce |
| parametros_adicionales | 0 | d751713988987e9331980363e24189ce |

Las huellas de las siete tablas coinciden entre local y remoto. Se conservaron IDs, claves foráneas, restricciones, categoría, sustain y secuencias. Respaldo privado en backups/inicial-safari y backups/20261101-215707.

RLS habilitado en las siete tablas, sin acceso para anon/authenticated. Security Advisor: cero errores, cero advertencias, siete sugerencias informativas por RLS sin políticas. Es deliberado: el acceso se hace desde Java mediante JDBC, sin Data API pública.

Validación: 13 pruebas existentes aprobadas contra una copia temporal; API de canciones, catálogos y detalle consultada desde Java conectado a Supabase. Perfil supabase disponible desde VS Code y scripts/run-supabase.sh. Credencial local en .env.supabase con permisos 600 y exclusión de Git.

Los datos están en la nube; el backend y el frontend se ejecutan en esta Mac. El perfil supabase escucha en 127.0.0.1.
