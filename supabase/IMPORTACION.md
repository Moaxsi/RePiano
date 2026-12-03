# Importación inicial a Supabase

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
