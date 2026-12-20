#!/usr/bin/env node
// Cross-platform launcher: pnpm engine  (or: node scripts/start-engine.mjs)
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engineDir = path.join(root, 'engine');
const port = process.env.DEFORMER_PORT || '8765';
const candidates = [
  process.env.DEFORMER_PYTHON,
  path.join(engineDir, '.venv', 'Scripts', 'python.exe'),
  path.join(engineDir, '.venv', 'bin', 'python'),
  'python',
].filter(Boolean);
const python = candidates.find((candidate) => candidate === 'python' || existsSync(candidate));

if (!python) {
  console.error('[deformer-studio] No engine Python found. Run scripts/setup-engine.ps1 (Windows) or scripts/setup-engine.sh first.');
  process.exit(1);
}
if (!existsSync(path.join(engineDir, '.venv'))) {
  console.warn('[deformer-studio] engine/.venv is missing; trying system Python. If imports fail, run the setup script.');
}

console.info(`[deformer-studio] Starting engine ${python} -m uvicorn server:app --host 127.0.0.1 --port ${port}`);
const child = spawn(python, ['-m', 'uvicorn', 'server:app', '--host', '127.0.0.1', '--port', port], {
  cwd: engineDir,
  stdio: 'inherit',
  env: { ...process.env, DEFORMER_PORT: port },
});
child.on('error', (error) => {
  console.error('[deformer-studio] Engine failed to start:', error.message);
  process.exit(1);
});
child.on('exit', (code) => {
  console.info(`[deformer-studio] Engine exited with code ${code ?? 0}.`);
  process.exit(code ?? 0);
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    console.info(`[deformer-studio] Received ${signal}; stopping engine.`);
    child.kill(signal);
  });
}
