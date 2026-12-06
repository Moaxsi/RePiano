param(
    [switch]$PrepareOnly,
    [switch]$SkipBuild
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

foreach ($tool in @("java", "npm.cmd")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Falta $tool. Instala Java 21 o superior y Node.js antes de iniciar RePiano."
    }
}
if (-not $env:DB_PASSWORD -and -not (Test-Path -LiteralPath ".env.supabase")) {
    throw "Falta .env.supabase en la raiz. Copia .env.supabase.example y configura DB_PASSWORD."
}

if (-not $SkipBuild) {
    if (-not (Test-Path -LiteralPath "frontend/node_modules/.package-lock.json")) {
        & npm.cmd --prefix frontend ci
        if ($LASTEXITCODE -ne 0) { throw "No se pudieron instalar las dependencias de React." }
    }
    & npm.cmd --prefix frontend run build
    if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion de React." }
    & ./mvnw.cmd -q compile
    if ($LASTEXITCODE -ne 0) { throw "Fallo la compilacion de Java." }
}
if (-not (Test-Path -LiteralPath ".venv-audio/Scripts/python.exe")) {
    & ./scripts/audio/preparar-motor.ps1
}
if ($PrepareOnly) { return }

Write-Host "RePiano: http://localhost:8080/ (Ctrl+C para detener)"
& ./mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=supabase' @args
exit $LASTEXITCODE
