# Usage:  pwsh -File scripts/setup-engine.ps1
#   -Model deformer_s.pt | deformer_m.pt | deformer_paper.pt | deformer_paper_adv.pt
#   -Cpu          install CPU-only torch instead of the CUDA 12.8 build
#   -SkipVenv     reuse an existing engine/.venv
#   -SkipModel    install the engine only
param(
    [string]$Model = "deformer_s.pt",
    [switch]$Cpu,
    [switch]$SkipVenv,
    [switch]$SkipModel
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
$EngineDir = Join-Path $Root "engine"
$VenvDir = Join-Path $EngineDir ".venv"
$Python = Join-Path $VenvDir "Scripts\python.exe"
$CkptDir = Join-Path $EngineDir ".data\checkpoints"
$Vendor = Join-Path $EngineDir "vendor\DeFormer"

Write-Host "==> DeFormer Studio engine setup" -ForegroundColor Cyan
Write-Host "    repo:   $Root"
Write-Host "    model:  $Model"
Write-Host "    torch:  $(if ($Cpu) { 'cpu' } else { 'cu128 (NVIDIA)' })"

if (-not $SkipVenv -or -not (Test-Path $Python)) {
    if (Test-Path $VenvDir) { Remove-Item -Recurse -Force $VenvDir }
    $uv = Get-Command uv -ErrorAction SilentlyContinue
    if ($uv) {
        Write-Host "==> Creating Python 3.12 virtualenv with uv" -ForegroundColor Cyan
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

Write-Host "==> Installing PyTorch and torchaudio (this is the big download)" -ForegroundColor Cyan
if ($Cpu) {
    & $pip "torch==2.11.0" "torchaudio==2.11.0" --index-url "https://download.pytorch.org/whl/cpu"
} else {
    & $pip "torch==2.11.0+cu128" "torchaudio==2.11.0+cu128" --index-url "https://download.pytorch.org/whl/cu128"
}
if ($LASTEXITCODE -ne 0) { throw "PyTorch install failed. Pass -Cpu to use the CPU build." }

Write-Host "==> Installing Triton for Windows (optional: faster compiled attention)" -ForegroundColor Cyan
& $pip "triton-windows==3.9.0.post30"
if ($LASTEXITCODE -ne 0) { Write-Host "    triton-windows could not be installed; the engine will run with eager fused attention." -ForegroundColor Yellow }

Write-Host "==> Installing the engine web stack" -ForegroundColor Cyan
& $pip "fastapi>=0.115" "uvicorn>=0.30" "python-multipart>=0.0.9" "soundfile>=0.12" "numpy>=1.24" "imageio-ffmpeg>=0.5"
if ($LASTEXITCODE -ne 0) { throw "Engine dependency install failed." }

Write-Host "==> Installing the vendored DeFormer package (editable, no deps)" -ForegroundColor Cyan
& $pip --no-deps --editable $Vendor
if ($LASTEXITCODE -ne 0) { throw "DeFormer install failed." }

if (-not $SkipModel) {
    New-Item -ItemType Directory -Force -Path $CkptDir | Out-Null
    $Target = Join-Path $CkptDir $Model
    if (Test-Path $Target) {
        Write-Host "==> Checkpoint already present: $Target" -ForegroundColor Green
    } else {
        $Manifest = Get-Content (Join-Path $EngineDir "checkpoints.json") -Raw | ConvertFrom-Json
        $Entry = $Manifest.PSObject.Properties[$Model]
        if (-not $Entry) { throw "Unknown checkpoint '$Model'. Choose one listed in engine/checkpoints.json." }
        $Meta = $Entry.Value
        Write-Host "==> Downloading $Model from Hugging Face (about $($Meta.size_mb) MB)" -ForegroundColor Cyan
        & curl.exe -L --fail --retry 3 -C - -o $Target $Meta.url
        if ($LASTEXITCODE -ne 0) { throw "Checkpoint download failed: $($Meta.url)" }
    }
    $Manifest = Get-Content (Join-Path $EngineDir "checkpoints.json") -Raw | ConvertFrom-Json
    $Entry = $Manifest.PSObject.Properties[$Model]
    if (-not $Entry) { throw "Unknown checkpoint '$Model'. Choose one listed in engine/checkpoints.json." }
    $Expected = $Entry.Value.sha256
    $Hash = (Get-FileHash $Target -Algorithm SHA256).Hash.ToLower()
    if ($Hash -ne $Expected) { throw "Checksum mismatch for $Model (got $Hash)" }
    Write-Host "==> Checksum verified (sha256 $($Hash.Substring(0, 12))...)" -ForegroundColor Green
}

Write-Host "==> Smoke test" -ForegroundColor Cyan
& $Python -c "import torch, fastapi, soundfile; print('torch', torch.__version__, '| cuda available:', torch.cuda.is_available(), '| gpu:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'none')"
if ($LASTEXITCODE -ne 0) { throw "Engine smoke test failed." }

Write-Host ""
Write-Host "Engine ready. Start it with:" -ForegroundColor Green
Write-Host "  pwsh -File scripts/start-engine.ps1"
Write-Host "or simply run the desktop app; it launches the engine automatically."
