#!/usr/bin/env python3
"""Copia inicial verificada. No sobrescribe una base con registros existentes."""
import datetime
import os
import sys
from pathlib import Path
import subprocess
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
PROFILE = ROOT / 'src/main/resources/application-supabase.properties'
settings = dict(line.split('=', 1) for line in PROFILE.read_text().splitlines() if '=' in line)
JDBC_URL = settings['spring.datasource.url'].removeprefix('${DB_URL:').removesuffix('}')
USER = settings['spring.datasource.username'].removeprefix('${DB_USER:').removesuffix('}')
target = urlsplit(JDBC_URL.removeprefix('jdbc:'))
URL = target._replace(netloc=f'{USER}@{target.netloc}').geturl()
LOCAL = 'repiano'
SEQUENCES = ['ajustes_perilla_id_seq', 'canciones_id_seq', 'configuraciones_id_seq',
             'funciones_perilla_id_seq', 'parametros_adicionales_id_seq',
             'partes_configuracion_id_seq']
TABLES = ['canciones', 'configuraciones', 'partes_configuracion', 'tonos',
          'funciones_perilla', 'ajustes_perilla', 'parametros_adicionales']
PASSWORD = os.environ.get('DB_PASSWORD', '')
if not PASSWORD and (ROOT / '.env.supabase').exists():
    for line in (ROOT / '.env.supabase').read_text().splitlines():
        if line.startswith('DB_PASSWORD='):
            PASSWORD = line.split('=', 1)[1]
if not PASSWORD:
    raise SystemExit('Falta DB_PASSWORD en .env.supabase o en el entorno.')
ENV = {**os.environ, 'PGPASSWORD': PASSWORD, 'PGCONNECT_TIMEOUT': '15'}
REMOTE = URL
CLI = ['npx', '--yes', 'supabase@2.122.0']

def run(args, **kwargs):
    result = subprocess.run(args, cwd=ROOT, capture_output=True, text=True, **kwargs)
    if result.returncode:
        error = (result.stderr + result.stdout).replace(PASSWORD, '[oculto]')
        raise SystemExit(error)
    return result.stdout

def signatures(database):
    statements = []
    for table in TABLES:
        key = 'numero' if table == 'tonos' else 'id'
        statements.append(
            f"select '{table}', count(*), "
            f"md5(coalesce(jsonb_agg(to_jsonb(t) order by {key})::text,'[]')) from public.{table} t"
        )
    return dict(line.split('|', 1) for line in query(database, ' UNION ALL '.join(statements)).splitlines())

def query(database, sql):
    env = ENV if database == REMOTE else os.environ
    return run(['psql', '-XAtw', '-d', database, '-c', sql], env=env).strip()

def sequences(database):
    sql = ' UNION ALL '.join(
        f"select '{name}', last_value, is_called from public.{name}" for name in SEQUENCES
    )
    return query(database, sql + ' ORDER BY 1')

def public_tables(database):
    return set(query(database, "select tablename from pg_tables where schemaname = 'public'").splitlines())

query(REMOTE, 'select 1')
if public_tables(LOCAL) != set(TABLES):
    raise SystemExit('Las tablas locales difieren del esquema de migraciones de RePiano.')
if public_tables(REMOTE) - set(TABLES):
    raise SystemExit('El destino tiene tablas adicionales en public.')
print('Conexión cifrada verificada.', flush=True)
backup = ROOT / 'backups' / datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
backup.mkdir(parents=True, mode=0o700)
for name, flags in [('local-completo.sql', []), ('local-datos.sql', ['--data-only'])]:
    path = backup / name
    path.touch(mode=0o600)
    run(['pg_dump', '-w', '-d', LOCAL, '--schema=public', '--no-owner', '--no-privileges', *flags, '-f', str(path)])
local = signatures(LOCAL)
local_sequences = sequences(LOCAL)
if '--record-dashboard-import' in sys.argv:
    # Se usa solo para registrar esta carga inicial hecha desde Safari.
    if signatures(REMOTE) != local:
        raise SystemExit('La carga del dashboard no coincide con la base local; no se registra.')
    version = next((ROOT / 'supabase/migrations').glob('*_repiano_cloud_schema.sql')).name.split('_')[0]
    run([*CLI, 'migration', 'repair', version, '--status', 'applied', '--db-url', URL, '--yes'], env=ENV)
run([*CLI, 'db', 'push', '--db-url', URL, '--skip-vault', '--yes'], env=ENV)
print('Migraciones aplicadas y registradas.', flush=True)
remote = signatures(REMOTE)
if any(int(value.split('|')[0]) for value in remote.values()):
    if local != remote:
        raise SystemExit('La nube ya tiene datos diferentes. Se conserva todo, sin sobrescribir.')
    print('Los registros ya coinciden; no se repite la importación.')
else:
    # COPY conserva IDs, relaciones y secuencias en una sola carga.
    run(['psql', '-Xw', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-d', REMOTE, '-f', str(backup / 'local-datos.sql')], env=ENV)
    if sequences(REMOTE) != local_sequences:
        raise SystemExit('Las secuencias no coinciden con la base local.')
    if signatures(REMOTE) != local:
        raise SystemExit('La verificación del contenido remoto no coincide con la base local.')
for table, value in local.items():
    print(f'{table}: {value.split("|")[0]} registros, contenido idéntico')
print('Copia inicial terminada. Respaldo privado:', backup)
