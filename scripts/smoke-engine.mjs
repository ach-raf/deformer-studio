// End-to-end test against the real local DeFormer engine.
// Start the engine first (pnpm engine), keep `pnpm dev` running, then: pnpm smoke:engine
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
mkdirSync(shots, { recursive: true });
const url = process.env.APP_URL || 'http://127.0.0.1:1420/';
const engineUrl = process.env.ENGINE_URL || 'http://127.0.0.1:8765';
const inputPath = path.join(shots, 'test-mixdown.wav');
if (!existsSync(inputPath)) {
  console.error(`[engine-smoke] Missing test input at ${inputPath}. Run "pnpm smoke" once to generate it, or pass a WAV at that path.`);
  process.exit(1);
}
const candidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const executablePath = candidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  console.error('[engine-smoke] No Chrome/Edge executable found.');
  process.exit(1);
}

let failures = 0;
function check(condition, label, detail = '') {
  if (condition) console.log(`  PASS  ${label}${detail ? ` — ${detail}` : ''}`);
  else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

async function api(pathname) {
  const response = await fetch(`${engineUrl}${pathname}`);
  if (!response.ok) throw new Error(`Engine API ${pathname} returned ${response.status}`);
  return response.json();
}

console.log('[engine-smoke] Engine health:');
const health = await api('/api/health').catch((error) => {
  console.error(`[engine-smoke] Engine is not reachable at ${engineUrl}: ${error.message}`);
  process.exit(1);
});
console.log(`  device=${health.device} gpu=${health.gpu ?? 'none'} runtime=${health.runtime} cuda_ready=${health.setup?.cuda_ready} ffmpeg=${health.ffmpeg}`);
const model = health.models.find((item) => item.id === 'deformer_s' && item.available) || health.models.find((item) => item.available);
if (!model) {
  console.error('[engine-smoke] No checkpoint installed on the engine. Run scripts/setup-engine.ps1 -Model deformer_s.pt first.');
  process.exit(1);
}
console.log(`  using checkpoint: ${model.label} (${model.file})`);

const browser = await chromium.launch({ executablePath, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const context = await browser.newContext({ viewport: { width: 1440, height: 920 }, acceptDownloads: true });
const page = await context.newPage();
const consoleErrors = [];
const pageErrors = [];
page.on('console', (message) => {
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(String(error)));

console.log(`\n[engine-smoke] Opening ${url}`);
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#hero-title');
await page.waitForSelector('.engine-pill.tone-ok', { timeout: 20000 });
check(true, 'UI reports the local engine online');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(shots, '20-landing-online.png') });

// Select the preferred installed checkpoint (DeFormer-S when available) in the engine bay.
const select = page.locator('#bay-model');
await select.selectOption(model.id);
const chosen = await select.inputValue();
check(chosen === model.id, 'Engine bay selects the default installed checkpoint', chosen);

// Upload the 20-second demo mixdown as a real user file.
console.log('\n[engine-smoke] Uploading test WAV to the engine through the UI…');
const buffer = readFileSync(inputPath);
await page.locator('input[type=file]').setInputFiles({ name: 'deformer-ui-test.wav', mimeType: 'audio/wav', buffer });
await page.waitForSelector('.processing', { timeout: 15000 });
check(await page.locator('.processing').isVisible(), 'Processing view appears');
await page.waitForTimeout(1400);
await page.screenshot({ path: path.join(shots, '20-processing.png') });

const started = Date.now();
let lastStage = '';
let finished = false;
while (Date.now() - started < 8 * 60 * 1000) {
  if (await page.locator('.studio .mixer').count()) {
    finished = true;
    break;
  }
  try {
    const { jobs } = await api('/api/jobs');
    const current = jobs[0];
    if (current && current.stage !== lastStage) {
      lastStage = current.stage;
      console.log(`  [${((Date.now() - started) / 1000).toFixed(0)}s] ${current.status} · ${current.progress}% · ${current.stage}`);
    }
  } catch (error) {
    console.log('  (poll failed, will retry)', error.message);
  }
  await page.waitForTimeout(900);
}
check(finished, 'Real DeFormer job finishes and opens in Studio', `${((Date.now() - started) / 1000).toFixed(1)}s`);
if (!finished) {
  await page.screenshot({ path: path.join(shots, 'failure-engine.png') });
  await browser.close();
  process.exit(1);
}
await page.waitForTimeout(700);
check((await page.locator('.track-row').count()) === 12, 'Real session shows twelve stem lanes', `${await page.locator('.track-row').count()} rows`);
check((await page.locator('.source-badge.is-deformer').count()) === 1, 'Session is labeled as DeFormer output');
await page.screenshot({ path: path.join(shots, '21-studio-real.png') });
await page.screenshot({ path: path.join(shots, '21-studio-real-full.png'), fullPage: true });

const before = await page.locator('.time-now').innerText();
await page.getByRole('button', { name: 'Play', exact: true }).click();
await page.waitForTimeout(1500);
const during = await page.locator('.time-now').innerText();
check(before !== during, 'Real stems play in the browser', `${before} → ${during}`);
await page.getByRole('button', { name: 'Pause', exact: true }).click();
await page.waitForTimeout(250);

// Solo one part, then reset.
await page.getByRole('button', { name: 'Solo Vocals', exact: true }).click();
await page.waitForTimeout(350);
check((await page.locator('.preset-now').innerText()).toLowerCase().includes('1 solo'), 'Solo works on real DeFormer stems');
await page.screenshot({ path: path.join(shots, '22-studio-real-vocals.png') });
await page.getByRole('button', { name: 'Full mix', exact: true }).click();

// Real export of the mixdown.
const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
await page.getByRole('button', { name: /^Export$/ }).click();
await page.waitForSelector('.modal-export');
await page.getByRole('button', { name: /Export mixdown/i }).click();
const download = await downloadPromise.catch((error) => {
  console.error('[engine-smoke] mixdown download failed', error);
  return null;
});
if (download) {
  const target = path.join(shots, 'test-real-mixdown.wav');
  await download.saveAs(target);
  check(statSync(target).size > 1_000_000, 'Real session mixdown downloads', `${download.suggestedFilename()} · ${(statSync(target).size / 1e6).toFixed(1)} MB`);
} else {
  check(false, 'Real session mixdown downloads');
}
await page.waitForSelector('.modal-export', { state: 'detached' }).catch(() => {});

// Library: reopen then delete the job.
console.log('\n[engine-smoke] Library reopen + delete…');
await page.getByRole('button', { name: /^Library/ }).click();
await page.waitForSelector('.library-page');
const testCard = page.locator('.job-card:not(.job-card-demo)').filter({ hasText: 'deformer-ui-test' });
const otherJobs = (await page.locator('.job-card:not(.job-card-demo)').count()) - (await testCard.count());
check((await testCard.count()) >= 1 && (await testCard.first().isVisible()), 'Finished job appears in Library', otherJobs > 0 ? `${otherJobs} other saved job(s) left untouched` : '');
await page.screenshot({ path: path.join(shots, '23-library-real.png'), fullPage: true });

const openPromise = page.waitForSelector('.studio .mixer', { timeout: 60000 });
await testCard.first().getByRole('button', { name: /Open in Studio/i }).click();
await openPromise;
await page.waitForTimeout(900);
check((await page.locator('.track-row').count()) === 12, 'Job reopens from Library without re-running DeFormer');
check((await page.locator('.session-title h1').innerText()).includes('deformer-ui-test'), 'Reopened job keeps its title', await page.locator('.session-title h1').innerText());

await page.getByRole('button', { name: /^Library/ }).click();
await page.waitForSelector('.job-card:not(.job-card-demo)');
const cardToDelete = page.locator('.job-card:not(.job-card-demo)').filter({ hasText: 'deformer-ui-test' }).first();
const beforeDelete = await page.locator('.job-card:not(.job-card-demo)').count();
await cardToDelete.locator('.icon-btn-danger').click();
await cardToDelete.getByRole('button', { name: /^Delete$/ }).click();
await page.waitForFunction((expected) => document.querySelectorAll('.job-card:not(.job-card-demo)').length === expected, beforeDelete - 1, { timeout: 10000 }).catch(() => {});
await page.waitForTimeout(400);
check((await page.locator('.job-card:not(.job-card-demo)').filter({ hasText: 'deformer-ui-test' }).count()) === 0, 'Deleting a job removes it from the Library');
const remaining = await api('/api/jobs');
check(remaining.jobs.every((job) => job.filename !== 'deformer-ui-test.wav'), 'Deleted job is gone from engine storage');
await page.screenshot({ path: path.join(shots, '24-library-after-delete.png') });

await browser.close();
console.log('\n[engine-smoke] Console errors:', consoleErrors.length);
for (const error of consoleErrors.slice(0, 10)) console.log('   ', error);
console.log('[engine-smoke] Page errors:', pageErrors.length);
for (const error of pageErrors.slice(0, 10)) console.log('   ', error);
check(consoleErrors.length === 0, 'No console errors during the real flow');
check(pageErrors.length === 0, 'No uncaught page errors');
console.log(`\n[engine-smoke] ${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
