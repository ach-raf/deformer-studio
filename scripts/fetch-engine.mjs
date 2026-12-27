import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The inference backend is the DeFormer Rust + CUDA CLI (a modified build of mryolkis/deformer).
// The Windows binary is committed in engine/bin so every checkout and release build bundles it
// as a Tauri resource; other platforms fall back to the pinned upstream GitHub release, verified
// against its SHA-256.
const ENGINE_VERSION = '0.1.1-rc.5';
const RELEASES = {
  'win32-x64': {
    url: `https://github.com/mryolkis/deformer/releases/download/v${ENGINE_VERSION}/deformer-${ENGINE_VERSION}-windows-x86_64-cuda.zip`,
    sha256: '793600987d431623ca40b4c40c390ca53d87e2b5516bb96b99697b0e54212ae5',
    binary: 'deformer.exe',
    archive: 'zip',
  },
  'linux-x64': {
    url: `https://github.com/mryolkis/deformer/releases/download/v${ENGINE_VERSION}/deformer-${ENGINE_VERSION}-linux-x86_64-cuda.tar.gz`,
    sha256: '5194afa22b333de9b75ea46bdbbb23ce342b8690af718f875b956d9b48cc4614',
    binary: 'deformer',
    archive: 'tar.gz',
  },
};

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const binDir = join(root, 'engine', 'bin');
const key = `${process.platform}-${process.arch}`;
const release = RELEASES[key];

if (!release) {
  console.info(`[fetch-engine] No prebuilt DeFormer Rust CUDA CLI for ${key}; skipping.`);
  if (!existsSync(join(binDir, 'deformer.exe')) && !existsSync(join(binDir, 'deformer'))) {
    console.warn('[fetch-engine] engine/bin/deformer is missing, so the local engine cannot run from this checkout.');
  }
  process.exit(0);
}

const binaryPath = join(binDir, release.binary);
const versionMarker = join(binDir, 'deformer.version');

if (existsSync(binaryPath) && existsSync(versionMarker) && readFileSync(versionMarker, 'utf8').trim() === ENGINE_VERSION) {
  console.info(`[fetch-engine] DeFormer Rust engine ${ENGINE_VERSION} is already present in engine/bin.`);
  process.exit(0);
}

mkdirSync(binDir, { recursive: true });
console.info(`[fetch-engine] Downloading DeFormer Rust engine ${ENGINE_VERSION} (${key}) from GitHub...`);
const response = await fetch(release.url);
if (!response.ok) throw new Error(`[fetch-engine] Download failed with HTTP ${response.status}: ${release.url}`);
const archive = Buffer.from(await response.arrayBuffer());
const digest = createHash('sha256').update(archive).digest('hex');
if (digest !== release.sha256) {
  throw new Error(`[fetch-engine] Checksum mismatch for DeFormer Rust archive (got ${digest}, expected ${release.sha256}).`);
}

const archivePath = join(binDir, `deformer-${ENGINE_VERSION}.${release.archive}`);
const extractDir = join(binDir, `.extract-${ENGINE_VERSION}`);
writeFileSync(archivePath, archive);
rmSync(extractDir, { recursive: true, force: true });
mkdirSync(extractDir, { recursive: true });

function findFile(dir, name) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      const found = findFile(full, name);
      if (found) return found;
    } else if (entry === name) {
      return full;
    }
  }
  return null;
}

let extracted = false;
if (release.archive === 'zip') {
  const tarCandidates = ['C:\\Windows\\System32\\tar.exe', 'tar.exe', 'tar'];
  for (const tar of tarCandidates) {
    const result = spawnSync(tar, ['-xf', archivePath, '-C', extractDir], { stdio: 'inherit' });
    if (result.status === 0) {
      extracted = true;
      break;
    }
    if (result.error && result.error.code !== 'ENOENT') {
      console.warn(`[fetch-engine] ${tar} could not extract the archive: ${result.error.message}`);
    }
  }
} else {
  const result = spawnSync('tar', ['-xzf', archivePath, '-C', extractDir], { stdio: 'inherit' });
  extracted = result.status === 0;
}
rmSync(archivePath, { force: true });

try {
  if (!extracted) throw new Error('[fetch-engine] Could not extract the DeFormer Rust archive.');
  const binary = findFile(extractDir, release.binary);
  if (!binary) throw new Error(`[fetch-engine] ${release.binary} was not found inside the archive.`);
  copyFileSync(binary, binaryPath);
  for (const extra of ['LICENSE', 'NOTICE']) {
    const file = findFile(extractDir, extra);
    if (file) copyFileSync(file, join(binDir, extra));
  }
} finally {
  rmSync(extractDir, { recursive: true, force: true });
}

if (!existsSync(binaryPath)) throw new Error(`[fetch-engine] ${release.binary} was not found in engine/bin after extraction.`);
writeFileSync(versionMarker, `${ENGINE_VERSION}\n`);
console.info(
  `[fetch-engine] DeFormer Rust engine ${ENGINE_VERSION} ready at engine/bin/${release.binary} (${(archive.length / 1024 / 1024).toFixed(1)} MB archive).`,
);
