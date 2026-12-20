# Start the local DeFormer engine on http://127.0.0.1:8765
# Usage: pwsh -File scripts/start-engine.ps1 [-Port 8765]
param([int]$Port = 8765)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$EngineDir = Join-Path $Root "engine"
$Python = Join-Path $EngineDir ".venv\Scripts\python.exe"

if (-not (Test-Path $Python)) {
    Write-Host "Engine virtualenv not found. Run scripts/setup-engine.ps1 first." -ForegroundColor Red
    exit 1
}
$Ckpt = Join-Path $EngineDir ".data\checkpoints\deformer_s.pt"
if (-not (Test-Path $Ckpt)) {
    Write-Host "Heads-up: no deformer_s.pt checkpoint yet. The engine will start, but jobs need a checkpoint." -ForegroundColor Yellow
    Write-Host "Run: pwsh -File scripts/setup-engine.ps1" -ForegroundColor Yellow
}

$env:DEFORMER_PORT = "$Port"
Write-Host "Starting DeFormer Studio engine on http://127.0.0.1:$Port (Ctrl+C to stop)" -ForegroundColor Cyan
Push-Location $EngineDir
try {
    & $Python -m uvicorn server:app --host 127.0.0.1 --port $Port
} finally {
    Pop-Location
}
