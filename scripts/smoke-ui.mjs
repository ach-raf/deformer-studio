// Headless smoke test for the web build. Usage: node scripts/smoke-ui.mjs [url]
// Requires a running dev/preview server and a local Chrome/Edge install.
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const shots = path.join(root, 'shots');
mkdirSync(shots, { recursive: true });
const url = process.argv[2] || 'http://127.0.0.1:1420/';
const candidates = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
];
const executablePath = candidates.find((candidate) => existsSync(candidate));
if (!executablePath) {
  console.error('[smoke] No Chrome/Edge executable found.');
  process.exit(1);
}

const consoleErrors = [];
const pageErrors = [];
const consoleLogs = [];
let failures = 0;
function check(condition, label, detail = '') {
  if (condition) {
    console.log(`  PASS  ${label}${detail ? ` — ${detail}` : ''}`);
  } else {
    failures += 1;
    console.log(`  FAIL  ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=CalculateNativeWinOcclusion'],
});
const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
const page = await context.newPage();
page.on('console', (message) => {
  consoleLogs.push(`[${message.type()}] ${message.text()}`);
  if (message.type() === 'error') consoleErrors.push(message.text());
});
page.on('pageerror', (error) => pageErrors.push(String(error)));

console.log(`\n[smoke] Opening ${url}`);
await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#hero-title', { timeout: 15000 });
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(shots, '01-landing-1440.png') });
await page.screenshot({ path: path.join(shots, '01-landing-1440-full.png'), fullPage: true });
check(await page.locator('#hero-title').isVisible(), 'Landing hero renders');
check((await page.locator('.signal-stem').count()) === 12, 'Signal map lists 12 stems', `${await page.locator('.signal-stem').count()} found`);
check((await page.locator('.stem-index-card').count()) === 12, 'Stem index lists 12 cards');
check(await page.locator('.drop-card').isVisible(), 'Drop card is visible');
check(await page.locator('.engine-bay').isVisible(), 'Engine bay is visible');

// Open the demo session; this synthesizes twelve stems in the browser.
console.log('\n[smoke] Building the demo session…');
await page.getByRole('button', { name: /open demo session/i }).first().click();
try {
  await page.waitForSelector('.studio .mixer', { timeout: 60000 });
} catch (error) {
  console.error('[smoke] Studio did not appear after opening the demo.', error);
  await page.screenshot({ path: path.join(shots, 'failure-demo.png') });
}
await page.waitForTimeout(700);
const studioVisible = await page.locator('.studio .mixer').isVisible().catch(() => false);
check(studioVisible, 'Demo session opens the Studio');
if (studioVisible) {
  check((await page.locator('.track-row').count()) === 12, 'Twelve stem lanes rendered', `${await page.locator('.track-row').count()} rows`);
  check((await page.locator('.track-row .lane-canvas').count()) === 12, 'Twelve waveform canvases rendered');
  await page.screenshot({ path: path.join(shots, '02-studio-1440.png') });
  await page.screenshot({ path: path.join(shots, '02-studio-1440-full.png'), fullPage: true });

  const timeText = () => page.locator('.time-now').innerText();
  const before = await timeText();
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1400);
  const during = await timeText();
  check(before !== during, 'Playback advances the playhead', `${before} → ${during}`);
  await page.screenshot({ path: path.join(shots, '03-studio-playing.png') });

  const hasAudioContextLog = consoleLogs.some((line) => line.includes('AudioContext created'));
  check(hasAudioContextLog, 'Web Audio context was created');

  // Solo a stem and confirm its row state and preset label update.
  await page.getByRole('button', { name: 'Solo Drums', exact: true }).click();
  await page.waitForTimeout(250);
  check((await page.locator('.preset-now').innerText()).toLowerCase().includes('1 solo'), 'Soloing Drums updates the mixer status');
  await page.getByRole('button', { name: 'Mute Drums', exact: true }).click();
  await page.waitForTimeout(200);
  check((await page.getByRole('button', { name: 'Mute Drums', exact: true }).getAttribute('aria-pressed')) === 'true', 'Mute toggles on Drums');
  await page.getByRole('button', { name: 'Mute Drums', exact: true }).click();
  await page.getByRole('button', { name: 'Full mix', exact: true }).click();

  // Practice controls.
  await page.getByRole('button', { name: /2 bars/i }).click();
  await page.waitForTimeout(350);
  check((await page.locator('.loop-toggle').getAttribute('aria-pressed')) === 'true', 'Loop 2 bars switches loop on');
  const loopRange = await page.locator('.loop-range').innerText();
  check(loopRange.includes('0:05.0'), 'Two-bar loop starts at 0:05 for a 96 BPM demo', loopRange.replace(/\s+/g, ' '));
  await page.getByRole('button', { name: 'Transpose up one semitone' }).click();
  await page.getByRole('button', { name: 'Transpose up one semitone' }).click();
  await page.waitForTimeout(200);
  check((await page.locator('.practice-value-center').innerText()).includes('+2'), 'Transpose steps to +2 semitones');
  await page.locator('.pill-toggle').click();
  await page.waitForTimeout(1400);
  await page.screenshot({ path: path.join(shots, '04-studio-practice.png') });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.waitForTimeout(200);

  // Seek by clicking a waveform lane.
  const lane = page.locator('.track-row').first().locator('.lane-wrap');
  const box = await lane.boundingBox();
  if (box) {
    await page.mouse.click(box.x + box.width * 0.62, box.y + box.height / 2);
    await page.waitForTimeout(250);
    const pos = await page.locator('.time-now').innerText();
    check(/0:1[1-3]\./.test(pos), 'Clicking a waveform seeks the playhead', pos);
  }

  // Export mixdown via the dialog (browser download path).
  console.log('\n[smoke] Testing export…');
  await page.getByRole('button', { name: /^Export$/ }).click();
  await page.waitForSelector('.modal-export');
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(shots, '05-export-mix.png') });
  check(await page.locator('.modal-export').isVisible(), 'Export dialog opens');
  const downloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.getByRole('button', { name: /Export mixdown/i }).click();
  const download = await downloadPromise.catch((error) => {
    console.error('[smoke] Mixdown download did not happen.', error);
    return null;
  });
  if (download) {
    const target = path.join(shots, 'test-mixdown.wav');
    await download.saveAs(target);
    const size = statSync(target).size;
    check(size > 500000, 'Mixdown WAV downloaded', `${download.suggestedFilename()} · ${(size / 1e6).toFixed(1)} MB`);
  } else {
    check(false, 'Mixdown WAV downloaded');
  }
  await page.waitForSelector('.modal-export', { state: 'detached' }).catch(() => {});

  // Export a 2-stem zip through the dialog.
  await page.getByRole('button', { name: /^Export$/ }).click();
  await page.waitForSelector('.modal-export');
  await page.locator('.choice-card').nth(1).click();
  await page.locator('.export-stems-quick .text-btn', { hasText: 'All' }).click();
  await page.locator('.export-stem', { hasText: 'Drums' }).click();
  await page.locator('.export-stem', { hasText: 'Bass' }).click();
  await page.locator('.export-stem', { hasText: 'Piano' }).click();
  await page.locator('.export-stem', { hasText: 'Keys' }).click();
  await page.locator('.export-stem', { hasText: 'Sitar' }).click();
  await page.locator('.export-stem', { hasText: 'SFX' }).click();
  await page.locator('.export-stem', { hasText: 'Wind' }).click();
  await page.locator('.export-stem', { hasText: 'Pitched perc' }).click();
  await page.locator('.export-stem', { hasText: 'Acoustic guitar' }).click();
  await page.locator('.export-stem', { hasText: 'Electric guitar' }).click();
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(shots, '06-export-stems.png') });
  const zipDownloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.getByRole('button', { name: /Export 2 stems/i }).click();
  const zipDownload = await zipDownloadPromise.catch((error) => {
    console.error('[smoke] Stem pack download did not happen.', error);
    return null;
  });
  if (zipDownload) {
    const target = path.join(shots, 'test-stems.zip');
    await zipDownload.saveAs(target);
    const size = statSync(target).size;
    check(size > 500000, 'Stem pack ZIP downloaded', `${zipDownload.suggestedFilename()} · ${(size / 1e6).toFixed(1)} MB`);
  } else {
    check(false, 'Stem pack ZIP downloaded');
  }
}

// Navigate other views.
console.log('\n[smoke] Checking Library, Models and Field guide…');
await page.getByRole('button', { name: /^Library/ }).click();
await page.waitForTimeout(700);
check(await page.locator('.library-page').isVisible(), 'Library view renders');
check(await page.locator('.job-card-demo').isVisible(), 'Library shows the demo card');
await page.screenshot({ path: path.join(shots, '07-library-1440.png'), fullPage: true });

await page.getByRole('button', { name: /^Models/ }).click();
await page.waitForTimeout(500);
check(await page.locator('.models-page').isVisible(), 'Models view renders');
check((await page.locator('.model-card').count()) === 4, 'Four model cards shown');
await page.screenshot({ path: path.join(shots, '08-models-1440.png'), fullPage: true });

await page.getByRole('button', { name: /^Field guide/ }).click();
await page.waitForTimeout(400);
check(await page.locator('.guide-page').isVisible(), 'Field guide renders');
await page.screenshot({ path: path.join(shots, '09-guide-1440.png'), fullPage: true });

// Responsive checks at 390 and 768.
console.log('\n[smoke] Checking mobile and tablet widths…');
await page.setViewportSize({ width: 390, height: 844 });
await page.getByRole('button', { name: /^Studio/ }).click();
await page.waitForTimeout(600);
await page.screenshot({ path: path.join(shots, '10-studio-390.png') });
await page.evaluate(() => document.querySelector('.mixer')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(shots, '10b-studio-390-mixer.png') });
const overflow390 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check(overflow390 <= 1, 'No horizontal overflow at 390px in Studio', `overflow ${overflow390}px`);

await page.goto(url, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#hero-title');
await page.waitForTimeout(500);
await page.screenshot({ path: path.join(shots, '11-landing-390.png') });
const landingOverflow390 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check(landingOverflow390 <= 1, 'No horizontal overflow at 390px on Landing', `overflow ${landingOverflow390}px`);
await page.evaluate(() => document.querySelector('.import-section')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(shots, '11b-landing-390-import.png') });
await page.evaluate(() => document.querySelector('.stem-index-grid')?.scrollIntoView({ block: 'start' }));
await page.waitForTimeout(300);
await page.screenshot({ path: path.join(shots, '11c-landing-390-stems.png') });

await page.setViewportSize({ width: 768, height: 1024 });
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(shots, '12-landing-768.png'), fullPage: true });
const overflow768 = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check(overflow768 <= 1, 'No horizontal overflow at 768px on Landing', `overflow ${overflow768}px`);

await browser.close();

const actionableErrors = consoleErrors.filter((line) => !line.includes('ERR_CONNECTION_REFUSED'));
const skippedNetworkErrors = consoleErrors.length - actionableErrors.length;

console.log('\n[smoke] Console errors:', actionableErrors.length, skippedNetworkErrors ? `(+${skippedNetworkErrors} expected offline-engine connection refusals ignored)` : '');
for (const error of actionableErrors.slice(0, 20)) console.log('   console.error:', error);
console.log('[smoke] Page errors:', pageErrors.length);
for (const error of pageErrors.slice(0, 20)) console.log('   pageerror:', error);
console.log('\n[smoke] Demo synthesis log lines:');
for (const line of consoleLogs.filter((entry) => entry.includes('Demo stem ready') || entry.includes('Demo session rendered') || entry.includes('AudioContext created'))) {
  console.log('  ', line);
}
check(actionableErrors.length === 0, 'No actionable console errors');
check(pageErrors.length === 0, 'No uncaught page errors');

console.log(`\n[smoke] ${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
