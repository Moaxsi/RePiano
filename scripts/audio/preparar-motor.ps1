param([string]$Python = "python")

$ErrorActionPreference = "Stop"
Set-Location (Split-Path (Split-Path $PSScriptRoot -Parent) -Parent)
$audioPython = Join-Path (Get-Location) ".venv-audio/Scripts/python.exe"

if (-not (Test-Path -LiteralPath $audioPython)) {
    & $Python -c "import sys; assert sys.version_info[:2] == (3, 12), 'El motor requiere Python 3.12'"
    if ($LASTEXITCODE -ne 0) { throw "Instala Python 3.12 o indica su ruta con -Python." }
    & $Python -m venv .venv-audio
    if ($LASTEXITCODE -ne 0) { throw "No se pudo crear .venv-audio." }
}

& $audioPython -m pip install -r scripts/audio/requirements-motor.txt
if ($LASTEXITCODE -ne 0) { throw "No se pudieron instalar las dependencias del motor." }
& $audioPython -c "import numpy, pedalboard, mido; from pedalboard.io import AudioStream; print('Motor instalado. Salida:', AudioStream.default_output_device_name)"
if ($LASTEXITCODE -ne 0) { throw "No se pudo verificar el motor de audio." }
