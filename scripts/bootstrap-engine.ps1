# First-run engine setup used by the installed DeFormer Studio desktop app.
# Creates a private Python environment next to the engine sources, installs PyTorch
# (CUDA 12.8 when an NVIDIA GPU is present, CPU otherwise), the FastAPI stack and the
# vendored DeFormer package, then downloads and verifies the default checkpoint.
# Progress is written to <DataDir>\setup-status.json for the desktop app to poll.
param(
    [Parameter(Mandatory = $true)][string]$EngineDir,
    [Parameter(Mandatory = $true)][string]$UvPath,
    [string]$DataDir = "",
    [string]$Model = "deformer_s.pt",
    [switch]$Cpu
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$EngineDir = (Resolve-Path -LiteralPath $EngineDir).Path
if (-not $DataDir) { $DataDir = Join-Path $EngineDir ".data" }
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$StatusFile = Join-Path $DataDir "setup-status.json"
$CompleteFile = Join-Path $DataDir "setup-complete"
$LogFile = Join-Path $DataDir "setup.log"
$VenvDir = Join-Path $EngineDir ".venv"
$Python = Join-Path $VenvDir "Scripts\python.exe"
$CheckpointDir = Join-Path $DataDir "checkpoints"
$VendorDir = Join-Path $EngineDir "vendor\DeFormer"
$ManifestPath = Join-Path $EngineDir "checkpoints.json"
$TorchVersion = "2.11.0"
$TritonVersion = "3.9.0.post30"

function Write-SetupLog([string]$Message) {
    $line = "{0} {1}" -f (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ"), $Message
    Add-Content -LiteralPath $LogFile -Value $line -Encoding UTF8
}

function Write-Status([string]$State, [string]$Stage, [string]$Message, [double]$Progress) {
    $payload = @{
        state     = $State
        stage     = $Stage
        message   = $Message
        progress  = $Progress
        updatedAt = [double][DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    }
    $json = $payload | ConvertTo-Json -Compress
    $temp = "$StatusFile.tmp"
    [IO.File]::WriteAllText($temp, $json, (New-Object System.Text.UTF8Encoding($false)))
    Move-Item -LiteralPath $temp -Destination $StatusFile -Force
    Write-SetupLog "[$State/$Stage] $Message"
}

function Get-Sha256Hex([string]$Path) {
    # Use .NET directly: Get-FileHash can fail to autoload in a stripped PowerShell environment.
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try {
        $stream = [System.IO.File]::OpenRead($Path)
        try {
            $bytes = $sha.ComputeHash($stream)
        } finally {
            $stream.Dispose()
        }
        return ([BitConverter]::ToString($bytes) -replace '-', '').ToLowerInvariant()
    } finally {
        $sha.Dispose()
    }
}

function Invoke-Native([string]$FilePath, [string[]]$Arguments) {
    # Windows PowerShell 5.1 turns native stderr into a terminating error when
    # $ErrorActionPreference is Stop, so relax it for the call and rely on the exit code.
    $previous = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    try {
        & $FilePath @Arguments *>> $LogFile
        return $LASTEXITCODE
    } finally {
        $ErrorActionPreference = $previous
    }
}

function Invoke-Uv([string[]]$UvArgs) {
    Write-SetupLog ("uv " + ($UvArgs -join " "))
    $code = Invoke-Native $UvPath $UvArgs
    if ($code -ne 0) {
        throw "uv $($UvArgs[0]) failed with exit code $code. See setup.log for details."
    }
}

try {
    if (Test-Path -LiteralPath $CompleteFile) { Remove-Item -LiteralPath $CompleteFile -Force }
    Write-SetupLog "=== DeFormer Studio engine setup started ==="
    Write-Status "installing" "preparing" "Preparing the local engine..." 2
    if (-not (Test-Path -LiteralPath $UvPath)) { throw "The bundled uv installer was not found at $UvPath." }
    if (-not (Test-Path -LiteralPath $ManifestPath)) { throw "The checkpoint manifest was not found at $ManifestPath." }

    $env:UV_PYTHON_INSTALL_DIR = Join-Path $DataDir "python"
    New-Item -ItemType Directory -Force -Path $env:UV_PYTHON_INSTALL_DIR | Out-Null

    $UseCuda = -not $Cpu
    if ($UseCuda) {
        $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
        if (-not $smi) {
            $UseCuda = $false
            Write-SetupLog "nvidia-smi was not found; installing the CPU PyTorch build."
        }
    }

    if (-not (Test-Path -LiteralPath $Python)) {
        Write-Status "installing" "python" "Downloading Python 3.12 and creating the engine environment..." 5
        Invoke-Uv @("venv", $VenvDir, "--python", "3.12", "--managed-python")
    }
    if (-not (Test-Path -LiteralPath $Python)) { throw "Python was not created at $Python." }

    if ($UseCuda) {
        Write-Status "installing" "pytorch" "Downloading PyTorch with CUDA 12.8 support (several GB, one time)..." 20
        Invoke-Uv @("pip", "install", "--python", $Python, "torch==$TorchVersion+cu128", "torchaudio==$TorchVersion+cu128", "--index-url", "https://download.pytorch.org/whl/cu128")
        Write-SetupLog "Installing optional Triton for compiled norm+RoPE attention..."
        $tritonCode = Invoke-Native $UvPath @("pip", "install", "--python", $Python, "triton-windows==$TritonVersion")
        if ($tritonCode -ne 0) {
            Write-SetupLog "triton-windows could not be installed (exit $tritonCode); the engine will use eager fused attention."
        }
    } else {
        Write-Status "installing" "pytorch" "Downloading PyTorch (CPU build, one time)..." 20
        Invoke-Uv @("pip", "install", "--python", $Python, "torch==$TorchVersion", "torchaudio==$TorchVersion", "--index-url", "https://download.pytorch.org/whl/cpu")
    }

    Write-Status "installing" "engine" "Installing the engine web stack and audio decoder..." 65
    Invoke-Uv @("pip", "install", "--python", $Python, "fastapi>=0.115", "uvicorn>=0.30", "python-multipart>=0.0.9", "soundfile>=0.12", "numpy>=1.24", "imageio-ffmpeg>=0.5")

    Write-Status "installing" "deformer" "Installing the vendored DeFormer package..." 72
    Invoke-Uv @("pip", "install", "--python", $Python, "--no-deps", $VendorDir)

    Write-Status "installing" "model" "Downloading $Model from Hugging Face..." 78
    New-Item -ItemType Directory -Force -Path $CheckpointDir | Out-Null
    $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    $entry = $manifest.PSObject.Properties[$Model]
    if (-not $entry) { throw "Unknown checkpoint '$Model'. See checkpoints.json." }
    $meta = $entry.Value
    $target = Join-Path $CheckpointDir $Model

    if (Test-Path -LiteralPath $target) {
        $existingHash = Get-Sha256Hex $target
        if ($existingHash -ne $meta.sha256) {
            Write-SetupLog "Existing $Model failed checksum verification; downloading it again."
            Remove-Item -LiteralPath $target -Force
        }
    }
    if (-not (Test-Path -LiteralPath $target)) {
        $partial = "$target.part"
        $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
        if ($curl) {
            $curlCode = Invoke-Native $curl.Source @("-L", "--fail", "--retry", "3", "-C", "-", "-sS", "-o", $partial, $meta.url)
            if ($curlCode -ne 0) { throw "Checkpoint download failed: $($meta.url)" }
        } else {
            Write-SetupLog "curl.exe not found; falling back to Invoke-WebRequest."
            Invoke-WebRequest -Uri $meta.url -OutFile $partial -UseBasicParsing
        }
        if (-not (Test-Path -LiteralPath $partial)) { throw "Checkpoint download failed: $($meta.url)" }
        $hash = Get-Sha256Hex $partial
        if ($hash -ne $meta.sha256) {
            Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
            throw "Checksum mismatch for $Model (got $hash)."
        }
        Move-Item -LiteralPath $partial -Destination $target -Force
        Write-SetupLog "Checkpoint verified: $Model sha256 $hash"
    }

    Write-Status "installing" "verify" "Checking the engine installation..." 95
    $smokeCode = Invoke-Native $Python @("-c", "import torch, fastapi, soundfile, imageio_ffmpeg; print('torch', torch.__version__, '| cuda available:', torch.cuda.is_available(), '| gpu:', torch.cuda.get_device_name(0) if torch.cuda.is_available() else 'none')")
    if ($smokeCode -ne 0) { throw "The engine smoke test failed. See setup.log for details." }

    [IO.File]::WriteAllText($CompleteFile, "ready`n", (New-Object System.Text.UTF8Encoding($false)))
    $summary = if ($UseCuda) { "Engine ready with CUDA PyTorch and $Model." } else { "Engine ready on CPU with $Model." }
    Write-Status "ready" "ready" $summary 100
    Write-SetupLog "=== Setup finished ==="
    exit 0
} catch {
    $message = $_.Exception.Message
    try {
        Write-Status "error" "error" $message 0
    } catch {
        Write-SetupLog "Could not write the error status: $($_.Exception.Message)"
    }
    Write-SetupLog ("ERROR: " + ($_ | Out-String))
    exit 1
}
