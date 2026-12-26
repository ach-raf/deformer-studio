# Usage:  pwsh -File scripts/setup-engine.ps1
#   -Model deformer_s.pt | deformer_m.pt | deformer_paper.pt | deformer_paper_adv.pt
#   -SkipVenv     reuse an existing engine/.venv
#   -SkipModel    install the engine only
#
# DeFormer Studio 0.3 runs inference in the bundled Rust + CUDA binary (engine\bin\deformer.exe,
# fetched from the pinned mryolkis/deformer release). Python is only used for the small localhost
# job API (FastAPI + SoundFile + ffmpeg helper); PyTorch is no longer installed.
param(
    [string]$Model = "deformer_s.pt",
    [switch]$SkipVenv,
    [switch]$SkipModel
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$EngineDir = Join-Path $Root "engine"
$VenvDir = Join-Path $EngineDir ".venv"
$Python = Join-Path $VenvDir "Scripts\python.exe"
$CkptDir = Join-Path $EngineDir ".data\checkpoints"
$Binary = Join-Path $EngineDir "bin\deformer.exe"

Write-Host "==> DeFormer Studio engine setup (Rust CUDA inference)" -ForegroundColor Cyan
Write-Host "    repo:   $Root"
Write-Host "    model:  $Model"

Write-Host "==> Fetching the pinned DeFormer Rust engine binary" -ForegroundColor Cyan
& node (Join-Path $Root "scripts\fetch-engine.mjs")
if ($LASTEXITCODE -ne 0) { throw "Could not fetch the DeFormer Rust engine binary." }
if (-not (Test-Path -LiteralPath $Binary)) { throw "The Rust engine binary was not found at $Binary." }

if (-not (Get-Command nvidia-smi -ErrorAction SilentlyContinue)) {
    Write-Host "    WARNING: nvidia-smi was not found. The Rust CUDA engine needs an NVIDIA RTX 20-series or newer GPU." -ForegroundColor Yellow
}

# Remove the old multi-GB PyTorch environment from 0.1/0.2 checkouts before creating the small wrapper env.
$HasLegacyTorch = (Test-Path (Join-Path $VenvDir "Lib\site-packages\torch")) -or (Test-Path (Join-Path $VenvDir "lib\python3.12\site-packages\torch"))
if ($HasLegacyTorch) {
    Write-Host "==> Removing old Python/PyTorch engine environment" -ForegroundColor Yellow
    Remove-Item -Recurse -Force $VenvDir
    $SkipVenv = $false
}
foreach ($legacy in @((Join-Path $EngineDir "vendor"), (Join-Path $EngineDir "fast_attention.py"))) {
    if (Test-Path -LiteralPath $legacy) {
        Write-Host "==> Removing old engine file $legacy" -ForegroundColor Yellow
        Remove-Item -LiteralPath $legacy -Recurse -Force
    }
}

if (-not $SkipVenv -or -not (Test-Path $Python)) {
    if (Test-Path $VenvDir) { Remove-Item -Recurse -Force $VenvDir }
    $uv = Get-Command uv -ErrorAction SilentlyContinue
    if ($uv) {
        Write-Host "==> Creating Python 3.12 virtualenv with uv (small wrapper env, no PyTorch)" -ForegroundColor Cyan
        & uv venv $VenvDir --python 3.12
    } else {
        Write-Host "==> uv not found, creating virtualenv with python -m venv" -ForegroundColor Yellow
        & python -m venv $VenvDir
    }
}
if (-not (Test-Path $Python)) { throw "Python was not found at $Python" }

$uvCmd = Get-Command uv -ErrorAction SilentlyContinue
if ($uvCmd) {
    $pip = { param([Parameter(ValueFromRemainingArguments = $true)]$Args) & uv pip install --python $Python @Args }
} else {
    $pip = { param([Parameter(ValueFromRemainingArguments = $true)]$Args) & $Python -m pip install @Args }
}

Write-Host "==> Installing the engine wrapper dependencies (fastapi, uvicorn, soundfile, imageio-ffmpeg)" -ForegroundColor Cyan
& $pip -r (Join-Path $EngineDir "requirements.txt")
if ($LASTEXITCODE -ne 0) { throw "Engine dependency install failed." }

if (-not $SkipModel) {
    New-Item -ItemType Directory -Force -Path $CkptDir | Out-Null
    $Manifest = Get-Content (Join-Path $EngineDir "checkpoints.json") -Raw | ConvertFrom-Json
    $Entry = $Manifest.PSObject.Properties[$Model]
    if (-not $Entry) { throw "Unknown checkpoint '$Model'. Choose one listed in engine/checkpoints.json." }
    $Meta = $Entry.Value
    $Target = Join-Path $CkptDir $Model
    if (Test-Path $Target) {
        $Existing = (Get-FileHash $Target -Algorithm SHA256).Hash.ToLower()
        if ($Existing -ne $Meta.sha256) {
            Write-Host "==> Existing $Model failed checksum verification; downloading it again" -ForegroundColor Yellow
            Remove-Item $Target -Force
        }
    }
    if (-not (Test-Path $Target)) {
        $Partial = "$Target.part"
        Write-Host "==> Downloading $Model from Hugging Face (about $($Meta.size_mb) MB)" -ForegroundColor Cyan
        & curl.exe -L --fail --retry 3 -C - -sS -o $Partial $Meta.url
        if ($LASTEXITCODE -ne 0) { throw "Checkpoint download failed: $($Meta.url)" }
        $Hash = (Get-FileHash $Partial -Algorithm SHA256).Hash.ToLower()
        if ($Hash -ne $Meta.sha256) {
            Remove-Item $Partial -Force -ErrorAction SilentlyContinue
            throw "Checksum mismatch for $Model (got $Hash)"
        }
        Move-Item $Partial $Target -Force
    }
    $Hash = (Get-FileHash $Target -Algorithm SHA256).Hash.ToLower()
    if ($Hash -ne $Meta.sha256) { throw "Checksum mismatch for $Model (got $Hash)" }
    Write-Host "==> Checksum verified (sha256 $($Hash.Substring(0, 12))...)" -ForegroundColor Green
}

Write-Host "==> Smoke test" -ForegroundColor Cyan
$Version = & $Binary --version
if ($LASTEXITCODE -ne 0) { throw "The DeFormer Rust engine did not start." }
Write-Host "    $Version"
& $Python -c "import fastapi, soundfile, imageio_ffmpeg; print('engine wrapper ready (no PyTorch needed)')"
if ($LASTEXITCODE -ne 0) { throw "Engine smoke test failed." }

Write-Host ""
Write-Host "Engine ready. Start it with:" -ForegroundColor Green
Write-Host "  pwsh -File scripts/start-engine.ps1"
Write-Host "or simply run the desktop app; it launches the engine automatically."
Write-Host "The first separation downloads ~1.3 GB of NVIDIA CUDA runtime libraries once (into %LOCALAPPDATA%\DeFormer)."
