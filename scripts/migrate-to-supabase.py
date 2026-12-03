#!/usr/bin/env python3
"""Copia inicial verificada. No sobrescribe una base con registros existentes."""
import datetime
import os
import sys
from pathlib import Path
import subprocess
from urllib.parse import quote

ROOT = Path(__file__).resolve().parents[1]
HOST = 'aws-1-us-west-2.pooler.supabase.com'
USER = 'postgres.ezpjfgtryonbghldzonb'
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
REMOTE = f'host={HOST} port=5432 dbname=postgres user={USER} sslmode=require'
URL = f'postgresql://{USER}:{quote(PASSWORD, safe="")}@{HOST}:5432/postgres?sslmode=require'

def run(args, **kwargs):
    result = subprocess.run(args, cwd=ROOT, env=ENV, capture_output=True, text=True, **kwargs)
    if result.returncode:
        error = (result.stderr + result.stdout).replace(PASSWORD, '[oculto]').replace(quote(PASSWORD, safe=''), '[oculto]')
        raise SystemExit(error)
    return result.stdout

def signature(database, table):
    key = 'numero' if table == 'tonos' else 'id'
    sql = f"select count(*), md5(coalesce(jsonb_agg(to_jsonb(t) order by {key})::text,'[]')) from public.{table} t"
    return run(['psql', '-XAt', '-d', database, '-c', sql]).strip()

run(['psql', '-XAt', '-d', REMOTE, '-c', 'select 1'])
print('Conexión cifrada verificada.', flush=True)
backup = ROOT / 'backups' / datetime.datetime.now().strftime('%Y%m%d-%H%M%S')
backup.mkdir(parents=True, mode=0o700)
for name, flags in [('local-completo.sql', []), ('local-datos.sql', ['--data-only', '--column-inserts'])]:
    path = backup / name
    path.touch(mode=0o600)
    run(['pg_dump', '-d', 'repiano', '--schema=public', '--no-owner', '--no-privileges', *flags, '-f', str(path)])
local = {table: signature('repiano', table) for table in TABLES}
if '--record-dashboard-import' in sys.argv:
    # Se usa solo para registrar esta carga inicial hecha desde Safari.
    if any(signature(REMOTE, table) != local[table] for table in TABLES):
        raise SystemExit('La carga del dashboard no coincide con la base local; no se registra.')
    version = next((ROOT / 'supabase/migrations').glob('*_repiano_cloud_schema.sql')).name.split('_')[0]
    run(['npx', '--yes', 'supabase@2.122.0', 'migration', 'repair', version, '--status', 'applied', '--db-url', URL, '--yes'])
run(['npx', '--yes', 'supabase@2.122.0', 'db', 'push', '--db-url', URL, '--skip-vault', '--yes'])
print('Migraciones aplicadas y registradas.', flush=True)
remote = {table: signature(REMOTE, table) for table in TABLES}
if any(int(value.split('|')[0]) for value in remote.values()):
    if local != remote:
        raise SystemExit('La nube ya tiene datos diferentes. Se conserva todo, sin sobrescribir.')
    print('Los registros ya coinciden; no se repite la importación.')
else:
    # El dump conserva IDs, relaciones y secuencias. Todos los INSERT se confirman juntos.
    run(['psql', '-X', '-v', 'ON_ERROR_STOP=1', '--single-transaction', '-d', REMOTE, '-f', str(backup / 'local-datos.sql')])
    for table in TABLES:
        if signature(REMOTE, table) != local[table]:
            raise SystemExit(f'La verificación completa no coincide para {table}.')
for table, value in local.items():
    print(f'{table}: {value.split("|")[0]} registros, contenido idéntico')
print('Copia inicial terminada. Respaldo privado:', backup)
