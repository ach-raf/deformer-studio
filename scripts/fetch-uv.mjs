import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The installed Windows app bundles uv so it can create a private Python 3.12 engine
// environment on first run without requiring Python, uv or admin rights on the machine.
const UV_VERSION = '0.14.0';
const UV_URL = `https://github.com/astral-sh/uv/releases/download/${UV_VERSION}/uv-x86_64-pc-windows-msvc.zip`;
const UV_ZIP_SHA256 = '4599e5fcab7f4eb1c1524c2ead0a95f825971b5d32015cdc22477193b4b7e27f';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const binDir = join(root, 'src-tauri', 'bin');
const uvExe = join(binDir, 'uv.exe');
const versionMarker = join(binDir, 'uv.version');

if (process.platform !== 'win32') {
  console.info('[fetch-uv] Windows-only helper: skipping on this platform.');
  if (!existsSync(uvExe)) {
    console.warn('[fetch-uv] src-tauri/bin/uv.exe is missing, so a Windows desktop bundle cannot be produced from this checkout.');
  }
  process.exit(0);
}

if (existsSync(uvExe) && existsSync(versionMarker) && readFileSync(versionMarker, 'utf8').trim() === UV_VERSION) {
  console.info(`[fetch-uv] uv ${UV_VERSION} is already present in src-tauri/bin.`);
  process.exit(0);
}

mkdirSync(binDir, { recursive: true });
console.info(`[fetch-uv] Downloading uv ${UV_VERSION} from GitHub...`);
const response = await fetch(UV_URL);
if (!response.ok) throw new Error(`[fetch-uv] Download failed with HTTP ${response.status}: ${UV_URL}`);
const archive = Buffer.from(await response.arrayBuffer());
const digest = createHash('sha256').update(archive).digest('hex');
if (digest !== UV_ZIP_SHA256) {
  throw new Error(`[fetch-uv] Checksum mismatch for uv archive (got ${digest}, expected ${UV_ZIP_SHA256}).`);
}

const zipPath = join(binDir, 'uv-windows.zip');
writeFileSync(zipPath, archive);
// Windows' bundled bsdtar extracts zip archives reliably on both Windows PowerShell and PowerShell 7.
const tarCandidates = ['C:\\Windows\\System32\\tar.exe', 'tar.exe', 'tar'];
let extracted = false;
for (const tar of tarCandidates) {
  const result = spawnSync(tar, ['-xf', zipPath, '-C', binDir], { stdio: 'inherit' });
  if (result.status === 0) {
    extracted = true;
    break;
  }
  if (result.error && result.error.code !== 'ENOENT') {
    console.warn(`[fetch-uv] ${tar} could not extract the archive: ${result.error.message}`);
  }
}
rmSync(zipPath, { force: true });
if (!extracted) throw new Error(`[fetch-uv] Could not extract ${zipPath} with tar.`);
if (!existsSync(uvExe)) throw new Error(`[fetch-uv] uv.exe was not found in ${binDir} after extraction.`);
writeFileSync(versionMarker, `${UV_VERSION}\n`);
console.info(`[fetch-uv] uv ${UV_VERSION} ready at src-tauri/bin/uv.exe (${(archive.length / 1024 / 1024).toFixed(1)} MB).`);
