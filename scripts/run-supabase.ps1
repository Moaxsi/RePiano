param(
    [switch]$PrepareOnly,
    [switch]$SkipBuild,
    [switch]$Dev,
    [switch]$DevWeb
)

$ErrorActionPreference = "Stop"
Set-Location (Split-Path $PSScriptRoot -Parent)

function Test-RePianoEndpoint($Port, $Path, $Marker) {
    if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) {
        return $false
    }
    try {
        $response = Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:${Port}$Path" -TimeoutSec 5
        return $response.StatusCode -eq 200 -and (!$Marker -or $response.Content.Contains($Marker))
    } catch {
        return $false
    }
}

foreach ($tool in @("java", "npm.cmd")) {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Falta $tool. Instala Java 21 o superior y Node.js antes de iniciar RePiano."
    }
}
if ($DevWeb) {
    if (Test-RePianoEndpoint 5173 '/src/studio/LivePresets.jsx' 'ZoneMap') {
        Write-Host "Local: http://127.0.0.1:5173/"
        return
    }
    $env:REPIANO_API_PORT = "8082"
    & npm.cmd --prefix frontend run dev -- --port 5173 --strictPort
    exit $LASTEXITCODE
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
$audioPython = ".venv-audio/Scripts/python.exe"
if (Test-Path -LiteralPath $audioPython) {
    & $audioPython -c "from importlib.util import find_spec; raise SystemExit(find_spec('sounddevice') is None)"
    $motorReady = $LASTEXITCODE -eq 0
}
if (-not $motorReady) {
    & ./scripts/audio/preparar-motor.ps1
}
if ($PrepareOnly) { return }

if ($Dev) {
    if (Test-RePianoEndpoint 8082 '/' 'RePiano') {
        Write-Host "Started RepianoApplication (servidor ya activo)"
        return
    }
    & ./mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=supabase' '-Dspring-boot.run.arguments=--server.port=8082 --repiano.local-audio-prewarm=true' @args
} else {
    Write-Host "RePiano: http://localhost:8080/ (Ctrl+C para detener)"
    & ./mvnw.cmd spring-boot:run '-Dspring-boot.run.profiles=supabase' @args
}
exit $LASTEXITCODE
