# First-run engine setup used by the installed DeFormer Studio desktop app.
# Inference runs in the bundled Rust + CUDA DeFormer CLI (engine\bin\deformer.exe).
# This script removes any legacy Python/PyTorch environment from older versions,
# creates a small Python environment for the FastAPI wrapper (no PyTorch), and
# downloads + verifies the default checkpoint. The Rust binary downloads its own
# NVIDIA CUDA runtime libraries (~1.3 GB, one time) during the first separation.
# Progress is written to <DataDir>\setup-status.json for the desktop app to poll.
param(
    [Parameter(Mandatory = $true)][string]$EngineDir,
    [Parameter(Mandatory = $true)][string]$UvPath,
    [string]$DataDir = "",
    [string]$Model = "deformer_s.pt"
)

$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"

$EngineDir = (Resolve-Path -LiteralPath $EngineDir).Path
if (-not $DataDir) { $DataDir = Join-Path $EngineDir ".data" }
New-Item -ItemType Directory -Force -Path $DataDir | Out-Null

$StatusFile = Join-Path $DataDir "setup-status.json"
$CompleteFile = Join-Path $DataDir "setup-complete"
$LogFile = Join-Path $DataDir "setup.log"
$RuntimeMarker = Join-Path $DataDir "runtime-backend"
$RuntimeValue = "rust-0.3.0"
$VenvDir = Join-Path $EngineDir ".venv"
$Python = Join-Path $VenvDir "Scripts\python.exe"
$CheckpointDir = Join-Path $DataDir "checkpoints"
$ManifestPath = Join-Path $EngineDir "checkpoints.json"
$RequirementsPath = Join-Path $EngineDir "requirements.txt"
$Binary = Join-Path $EngineDir "bin\deformer.exe"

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

function Get-PathSizeBytes([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path)) { return [int64]0 }
    $item = Get-Item -LiteralPath $Path -Force
    if (-not $item.PSIsContainer) { return [int64]$item.Length }
    $total = [int64]0
    foreach ($file in [System.IO.Directory]::EnumerateFiles($Path, "*", [System.IO.SearchOption]::AllDirectories)) {
        try { $total += (New-Object System.IO.FileInfo($file)).Length } catch { }
    }
    return $total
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

function Download-Checkpoint([string]$FileName, $Meta) {
    $target = Join-Path $CheckpointDir $FileName
    $partial = "$target.part"
    $expectedBytes = [int64]$Meta.size_mb * 1MB
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) {
        $curlArgs = "-L --fail --retry 3 -C - -sS -o `"$partial`" `"$($Meta.url)`""
        Write-SetupLog "curl.exe $curlArgs"
        $proc = Start-Process -FilePath $curl.Source -ArgumentList $curlArgs -WindowStyle Hidden -PassThru
        $lastUpdate = [DateTime]::MinValue
        while (-not $proc.HasExited) {
            Start-Sleep -Milliseconds 500
            if (((Get-Date) - $lastUpdate).TotalMilliseconds -ge 900) {
                $lastUpdate = Get-Date
                $have = Get-PathSizeBytes $partial
                $fraction = if ($expectedBytes -gt 0) { [Math]::Min(0.99, $have / $expectedBytes) } else { 0 }
                $haveMb = [math]::Round($have / 1MB)
                $totalMb = [math]::Round($expectedBytes / 1MB)
                Write-Status "installing" "model" "Downloading $FileName · $haveMb / $totalMb MB" (40 + 52 * $fraction)
            }
        }
        if ($proc.ExitCode -ne 0) { throw "Checkpoint download failed (curl exit $($proc.ExitCode)): $($Meta.url)" }
    } else {
        Write-SetupLog "curl.exe not found; falling back to Invoke-WebRequest."
        Write-Status "installing" "model" "Downloading $FileName ($($Meta.size_mb) MB)..." 55
        Invoke-WebRequest -Uri $Meta.url -OutFile $partial -UseBasicParsing
    }
    if (-not (Test-Path -LiteralPath $partial)) { throw "Checkpoint download failed: $($Meta.url)" }
    Write-Status "installing" "model" "Verifying $FileName checksum..." 93
    $hash = Get-Sha256Hex $partial
    if ($hash -ne $Meta.sha256) {
        Remove-Item -LiteralPath $partial -Force -ErrorAction SilentlyContinue
        throw "Checksum mismatch for $FileName (got $hash)."
    }
    Move-Item -LiteralPath $partial -Destination $target -Force
    Write-SetupLog "Checkpoint verified: $FileName sha256 $hash"
}

try {
    if (Test-Path -LiteralPath $CompleteFile) { Remove-Item -LiteralPath $CompleteFile -Force }
    Write-SetupLog "=== DeFormer Studio engine setup started (Rust CUDA backend) ==="
    Write-Status "installing" "preparing" "Preparing the local engine..." 2
    if (-not (Test-Path -LiteralPath $UvPath)) { throw "The bundled uv installer was not found at $UvPath." }
    if (-not (Test-Path -LiteralPath $ManifestPath)) { throw "The checkpoint manifest was not found at $ManifestPath." }
    if (-not (Test-Path -LiteralPath $RequirementsPath)) { throw "The engine requirements file was not found at $RequirementsPath." }
    if (-not (Test-Path -LiteralPath $Binary)) { throw "The DeFormer Rust engine binary was not found at $Binary. Reinstall DeFormer Studio." }

    # Older (0.1/0.2) installs had a multi-GB PyTorch virtualenv and vendored Python package.
    # The Rust engine does not use them, so remove them before creating the small wrapper env.
    $currentRuntime = ""
    if (Test-Path -LiteralPath $RuntimeMarker) {
        $currentRuntime = (Get-Content -LiteralPath $RuntimeMarker -Raw).Trim()
    }
    $legacyPaths = @((Join-Path $EngineDir "vendor"), (Join-Path $EngineDir "fast_attention.py"))
    $legacyBytes = [int64]0
    foreach ($legacyPath in $legacyPaths) { $legacyBytes += Get-PathSizeBytes $legacyPath }
    $needsLegacyCleanup = (Test-Path -LiteralPath $VenvDir) -and ($currentRuntime -ne $RuntimeValue)
    if ($needsLegacyCleanup) {
        $venvBytes = Get-PathSizeBytes $VenvDir
        $legacyPaths = @($VenvDir) + $legacyPaths
        $legacyBytes += $venvBytes
    }
    $hasLegacyLeftovers = $legacyBytes -gt 0
    if ($needsLegacyCleanup -or $hasLegacyLeftovers) {
        $legacyMb = [math]::Round($legacyBytes / 1MB)
        Write-Status "installing" "cleanup" "Removing old Python/PyTorch engine files ($legacyMb MB)..." 4
        Write-SetupLog "Removing legacy engine files ($legacyBytes bytes): $($legacyPaths -join ', ')"
        foreach ($legacyPath in $legacyPaths) {
            if (Test-Path -LiteralPath $legacyPath) {
                Remove-Item -LiteralPath $legacyPath -Recurse -Force
                Write-SetupLog "Removed $legacyPath"
            }
        }
    }

    $env:UV_PYTHON_INSTALL_DIR = Join-Path $DataDir "python"
    New-Item -ItemType Directory -Force -Path $env:UV_PYTHON_INSTALL_DIR | Out-Null

    if (-not (Test-Path -LiteralPath $Python)) {
        Write-Status "installing" "python" "Downloading Python 3.12 runtime (about 20 MB, one time)..." 9
        Invoke-Uv @("venv", $VenvDir, "--python", "3.12", "--managed-python")
    }
    if (-not (Test-Path -LiteralPath $Python)) { throw "Python was not created at $Python." }

    Write-Status "installing" "runtime" "Installing engine wrapper packages (FastAPI, SoundFile, ffmpeg helper — about 60 MB, no PyTorch)..." 18
    Invoke-Uv @("pip", "install", "--python", $Python, "-r", $RequirementsPath)

    Write-Status "installing" "model" "Checking $Model checkpoint..." 38
    New-Item -ItemType Directory -Force -Path $CheckpointDir | Out-Null
    $manifest = Get-Content -LiteralPath $ManifestPath -Raw | ConvertFrom-Json
    $entry = $manifest.PSObject.Properties[$Model]
    if (-not $entry) { throw "Unknown checkpoint '$Model'. See checkpoints.json." }
    $meta = $entry.Value
    $target = Join-Path $CheckpointDir $Model

    if (Test-Path -LiteralPath $target) {
        Write-Status "installing" "model" "Verifying existing $Model checksum..." 40
        $existingHash = Get-Sha256Hex $target
        if ($existingHash -ne $meta.sha256) {
            Write-SetupLog "Existing $Model failed checksum verification; downloading it again."
            Remove-Item -LiteralPath $target -Force
        }
    }
    if (-not (Test-Path -LiteralPath $target)) {
        Write-Status "installing" "model" "Downloading $Model ($($meta.size_mb) MB) from Hugging Face..." 40
        Download-Checkpoint $Model $meta
    }

    Write-Status "installing" "verify" "Checking the engine installation..." 97
    $versionCode = Invoke-Native $Binary @("--version")
    if ($versionCode -ne 0) { throw "The DeFormer Rust engine did not start (--version exit $versionCode)." }
    $smokeCode = Invoke-Native $Python @("-c", "import fastapi, soundfile, imageio_ffmpeg; print('engine runtime ready (no PyTorch needed)')")
    if ($smokeCode -ne 0) { throw "The engine runtime smoke test failed. See setup.log for details." }

    [IO.File]::WriteAllText($RuntimeMarker, "$RuntimeValue`n", (New-Object System.Text.UTF8Encoding($false)))
    [IO.File]::WriteAllText($CompleteFile, "ready`n", (New-Object System.Text.UTF8Encoding($false)))
    $summary = "Engine ready with the Rust CUDA engine and $Model."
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
