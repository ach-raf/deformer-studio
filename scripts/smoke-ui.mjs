// Headless smoke test for the DM-12 web build. Usage: node scripts/smoke-ui.mjs [url]
// Requires a running dev/preview server and a local Chrome/Edge install.
// Covers the LOAD, MIX, TAKES, ENGINE and MANUAL faces, the output bay, exports,
// the offline engine dialog, a mocked online engine with a running separation,
// and horizontal-overflow checks at 390 and 768 px.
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
const shotPath = (name) => path.join(shots, name);
const text = async (page, selector) => (await page.locator(selector).first().innerText()).replace(/\s+/g, ' ').trim();

/** Horizontal overflow of the document and of any device element that is not inside a horizontal scroller. */
async function measureOverflow(page) {
  return page.evaluate(() => {
    const docOverflow = document.documentElement.scrollWidth - window.innerWidth;
    const offenders = [];
    for (const el of document.querySelectorAll('.device *')) {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      if (r.right > window.innerWidth + 1) {
        let clipped = false;
        for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
          const ox = getComputedStyle(p).overflowX;
          if (ox === 'auto' || ox === 'scroll' || ox === 'hidden') {
            clipped = true;
            break;
          }
        }
        if (!clipped) {
          offenders.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]}`);
          if (offenders.length > 6) break;
        }
      }
    }
    return { docOverflow, offenders };
  });
}
async function checkOverflow(page, label, maxOffenders) {
  const result = await measureOverflow(page);
  check(result.docOverflow <= 1, `No horizontal page overflow at ${label}`, `overflow ${result.docOverflow}px`);
  if (maxOffenders !== undefined) {
    check(result.offenders.length <= maxOffenders, `No escaping elements at ${label}`, result.offenders.join(', ') || 'none');
  }
  return result;
}

const browser = await chromium.launch({
  executablePath,
  headless: true,
  args: ['--autoplay-policy=no-user-gesture-required', '--disable-features=CalculateNativeWinOcclusion'],
});

try {
  // ═══════════════════════════════════════════════════════════════════════
  // 1 · Main flow against the offline engine (or whatever answers on 8765)
  // ═══════════════════════════════════════════════════════════════════════
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  // The offline flow must be deterministic even when a real engine happens to be running on 8765.
  await context.route('http://127.0.0.1:8765/**', (route) => route.abort('connectionrefused'));
  const page = await context.newPage();
  page.on('console', (message) => {
    consoleLogs.push(`[${message.type()}] ${message.text()}`);
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('pageerror', (error) => pageErrors.push(String(error)));

  console.log(`\n[smoke] Opening ${url}`);
  await page.goto(url, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.load-grid', { timeout: 15000 });
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(900);

  // ── LOAD face ───────────────────────────────────────────────────────────
  console.log('\n[smoke] LOAD face');
  await page.screenshot({ path: shotPath('01-load-1440.png') });
  await page.screenshot({ path: shotPath('01-load-1440-full.png'), fullPage: true });
  check(await page.locator('.load-grid').isVisible(), 'LOAD face renders');
  check(await page.locator('.platter').isVisible(), 'Platter is visible');
  check((await page.locator('.trace').count()) === 12, 'Signal map lists 12 stems', `${await page.locator('.trace').count()} traces`);
  check((await page.locator('.legend-stem').count()) === 12, 'Stem legend lists 12 toggles');
  check((await page.locator('.model-key').count()) === 4, 'Checkpoint module has 4 model keys');
  check((await page.locator('.okey').count()) === 6, 'Engine module has overlap and batch keys', `${await page.locator('.okey').count()} keys`);
  check(await page.locator('.scope.load-scope').isVisible(), 'Signal map scope is visible');
  check((await page.locator('.engine-module').innerText()).includes('SEPARATE 12 STEMS'), 'Separate key is present');

  // MIX refuses until there is a session.
  await page.locator('.mode-key[data-mode="mix"]').click();
  await page.waitForSelector('.toast');
  check(await page.locator('.load-grid').isVisible(), 'MIX key refuses an empty mix and stays on LOAD');
  check((await text(page, '.toast-stack')).toLowerCase().includes('nothing to mix yet'), 'MIX refusal shows a toast', await text(page, '.toast-stack'));
  await page.locator('.toast-close').first().click();

  // Stem keep toggles.
  const firstStem = page.locator('.legend-stem').first();
  await firstStem.click();
  await page.waitForTimeout(120);
  check((await firstStem.getAttribute('aria-pressed')) === 'false', 'Legend toggle switches a stem off');
  check((await text(page, '.li-fine')).includes('Keeping 11 of 12'), 'Keep counter follows the legend', await text(page, '.li-fine'));
  await firstStem.click();
  await page.waitForTimeout(120);
  check((await text(page, '.li-fine')).includes('Keeping 12 of 12'), 'Keep counter returns to 12');

  // Checkpoint and engine option keys.
  const paperKey = page.locator('.model-key', { hasText: 'Paper' }).first();
  await paperKey.click();
  check((await paperKey.getAttribute('aria-pressed')) === 'true', 'Checkpoint key selects a model');
  check((await text(page, '.model-readout > b')).toUpperCase().includes('PAPER'), 'Checkpoint readout follows the key', await text(page, '.model-readout > b'));
  await page.locator('.model-key', { hasText: 'DeFormer-S' }).click();
  const overlap25 = page.locator('.opt-group', { hasText: 'Overlap' }).locator('.okey', { hasText: '25%' });
  await overlap25.click();
  check((await overlap25.getAttribute('aria-pressed')) === 'true', 'Overlap key latches');
  check((await text(page, '.opt-note')).includes('25% overlap'), 'Overlap readout follows the key', await text(page, '.opt-note'));
  await page.locator('.opt-group', { hasText: 'Overlap' }).locator('.okey', { hasText: '50%' }).click();
  const batch4 = page.locator('.opt-group', { hasText: 'Batch' }).locator('.okey', { hasText: '4' });
  await batch4.click();
  check((await batch4.getAttribute('aria-pressed')) === 'true', 'Batch key latches');
  await page.locator('.opt-group', { hasText: 'Batch' }).locator('.okey', { hasText: '1' }).click();

  // Drag veil.
  const dataTransfer = await page.evaluateHandle(() => {
    const dt = new DataTransfer();
    dt.items.add(new File(['x'], 'dropped-song.wav', { type: 'audio/wav' }));
    return dt;
  });
  await page.dispatchEvent('.load-grid', 'dragenter', { dataTransfer });
  await page.waitForSelector('.drop-veil', { timeout: 3000 });
  check(await page.locator('.drop-veil').isVisible(), 'Drag veil appears when files are dragged over LOAD');
  await page.screenshot({ path: shotPath('01b-load-drop-veil-1440.png') });
  await page.dispatchEvent('.load-grid', 'dragleave', { dataTransfer });
  await page.waitForSelector('.drop-veil', { state: 'detached', timeout: 3000 });

  // ── Build the demo and enter MIX ────────────────────────────────────────
  console.log('\n[smoke] Building the demo session…');
  await page.getByRole('button', { name: /Load demo/i }).first().click();
  await page.waitForSelector('.mix-scope .scope-wave', { timeout: 60000 });
  await page.waitForSelector('.strips .strip', { timeout: 10000 });
  await page.waitForTimeout(700);
  check(await page.locator('.load-grid').count() === 0, 'LOAD face is replaced by the MIX face');
  const demoRendered = consoleLogs.some((line) => line.includes('Demo session rendered'));
  check(demoRendered, 'Demo session synthesis logged completion');
  await page.screenshot({ path: shotPath('02-mix-1440.png') });
  await page.screenshot({ path: shotPath('02-mix-1440-full.png'), fullPage: true });

  // ── MIX face ────────────────────────────────────────────────────────────
  console.log('\n[smoke] MIX face');
  check((await page.locator('.strips .strip').count()) === 12, 'Twelve channel strips rendered');
  check((await page.locator('.strip .fslot[role="slider"]').count()) === 12, 'Twelve faders are sliders');
  check((await page.locator('.strip .skey.mute').count()) === 12 && (await page.locator('.strip .skey.solo').count()) === 12, 'Each strip has mute and solo keys');
  check(await page.locator('.scope-wave[role="slider"]').isVisible(), 'Scope wave is a focusable slider');
  check((await text(page, '.scope-clock b')) === '0:00.0', 'Scope clock starts at 0:00.0', await text(page, '.scope-clock b'));
  check((await text(page, '.scope-meta')).includes('TWELVEFOLD DRIVE'), 'Scope meta shows the session title');

  // Click the scope wave to seek.
  const waveBox = await page.locator('.scope-wave').boundingBox();
  if (waveBox) {
    await page.mouse.click(waveBox.x + waveBox.width * 0.62, waveBox.y + waveBox.height / 2);
    await page.waitForTimeout(250);
    const clock = await text(page, '.scope-clock b');
    check(/^0:1[1-3]\.[0-9]$/.test(clock), 'Clicking the scope wave seeks the playhead', clock);
    // Drag across the scope wave to set a loop region.
    await page.mouse.move(waveBox.x + waveBox.width * 0.25, waveBox.y + waveBox.height / 2);
    await page.mouse.down();
    await page.mouse.move(waveBox.x + waveBox.width * 0.5, waveBox.y + waveBox.height / 2, { steps: 8 });
    await page.mouse.up();
    await page.waitForTimeout(250);
    check((await page.locator('.loop-key').getAttribute('aria-pressed')) === 'true', 'Dragging across the scope wave switches loop on');
    const dragRange = await text(page, '.rail-item output.wide');
    check(dragRange.includes('0:05.0') || dragRange.includes('0:04.9'), 'Dragging across the scope sets the loop readout', dragRange);
    check((await text(page, '.scope-caption')).startsWith('LOOP'), 'Scope caption shows the loop brackets', await text(page, '.scope-caption'));
    await page.getByRole('button', { name: 'Clear loop region' }).click();
    await page.waitForTimeout(150);
    check((await page.locator('.loop-key').getAttribute('aria-pressed')) === 'false', 'Clear loop region switches loop off');
    check((await text(page, '.rail-item output.wide')) === 'off', 'Loop readout returns to off');
  } else {
    check(false, 'Scope wave bounding box available');
  }

  // Playback.
  const beforePlay = await text(page, '.scope-clock b');
  await page.getByRole('button', { name: 'Play', exact: true }).click();
  await page.waitForTimeout(1400);
  const duringPlay = await text(page, '.scope-clock b');
  check(beforePlay !== duringPlay, 'Playback advances the scope clock', `${beforePlay} → ${duringPlay}`);
  check((await text(page, '.scope-meta')).includes('PLAYING'), 'Scope meta reports PLAYING');
  check(await page.getByRole('button', { name: 'Pause', exact: true }).isVisible(), 'Play key becomes Pause while playing');
  check(consoleLogs.some((line) => line.includes('AudioContext created')), 'Web Audio context was created');
  await page.screenshot({ path: shotPath('03-mix-playing-1440.png') });
  await page.getByRole('button', { name: 'Pause', exact: true }).click();
  await page.waitForTimeout(200);
  check(await page.getByRole('button', { name: 'Play', exact: true }).isVisible(), 'Pause key returns to Play');

  // Focus, solo, mute, scenes.
  const vocalsCap = page.locator('.strip[data-stem="vocals"] .strip-cap');
  await vocalsCap.click();
  await page.waitForTimeout(150);
  check((await page.locator('.strip[data-stem="vocals"]').getAttribute('class')).includes('is-focused'), 'Strip cap focuses the strip');
  check((await text(page, '.scope-tag')).startsWith('VOCALS'), 'Scope tag follows the focused strip', await text(page, '.scope-tag'));
  check((await text(page, '.scope-kicker')).includes('SCOPE · VOCALS'), 'Scope kicker names the focused stem');
  const soloVocals = page.getByRole('button', { name: 'Solo Vocals', exact: true });
  await soloVocals.click();
  await page.waitForTimeout(150);
  check((await soloVocals.getAttribute('aria-pressed')) === 'true', 'Solo toggles on Vocals');
  check((await page.locator('.strip[data-stem="vocals"]').getAttribute('class')).includes('is-solo'), 'Soloed strip is marked is-solo');
  check(await page.locator('.scene-key.is-custom').isVisible(), 'Custom scene chip appears for a manual solo');
  check((await text(page, '.scene-key.is-custom')).toLowerCase().includes('1 solo'), 'Custom scene chip counts solos', await text(page, '.scene-key.is-custom'));
  await page.screenshot({ path: shotPath('03b-mix-solo-1440.png') });
  const muteDrums = page.getByRole('button', { name: 'Mute Drums', exact: true });
  await muteDrums.click();
  check((await muteDrums.getAttribute('aria-pressed')) === 'true', 'Mute toggles on Drums');
  check((await page.locator('.strip[data-stem="drums"]').getAttribute('class')).includes('is-dim'), 'Muted strip is dimmed');
  await muteDrums.click();
  await page.getByRole('button', { name: 'Full mix', exact: true }).click();
  await page.waitForTimeout(150);
  check((await page.locator('.scene-key.is-custom').count()) === 0, 'Full mix scene clears the custom solo chip');
  check((await page.locator('.strip[data-stem="vocals"]').getAttribute('class')).includes('is-focused'), 'Focused strip stays focused after scene reset');
  await page.locator('.strip[data-stem="drums"] .strip-cap').click();

  // Fader keyboard + reset.
  const drumsFader = page.locator('.strip[data-stem="drums"] .fslot');
  const startGain = await drumsFader.getAttribute('aria-valuetext');
  await drumsFader.focus();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowUp');
  await page.waitForTimeout(120);
  const bumpedGain = await drumsFader.getAttribute('aria-valuetext');
  check(startGain !== bumpedGain, 'Arrow keys nudge the focused fader', `${startGain} → ${bumpedGain}`);
  check((await text(page, '.strip[data-stem="drums"] .strip-read')) === bumpedGain, 'Strip readout matches the fader value');
  await drumsFader.dblclick();
  await page.waitForTimeout(120);
  check((await drumsFader.getAttribute('aria-valuetext')) === '0.0 dB', 'Double-click resets the fader to 0 dB', await drumsFader.getAttribute('aria-valuetext'));

  // Quick single-stem take.
  console.log('\n[smoke] Quick stem take…');
  const stemDownloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.getByRole('button', { name: 'Download Drums stem', exact: true }).click();
  const stemDownload = await stemDownloadPromise.catch((error) => {
    console.error('[smoke] Quick stem download did not happen.', error);
    return null;
  });
  if (stemDownload) {
    const target = shotPath('test-stem-drums.wav');
    await stemDownload.saveAs(target);
    const size = statSync(target).size;
    check(size > 200000, 'Quick stem WAV downloaded', `${stemDownload.suggestedFilename()} · ${(size / 1e6).toFixed(1)} MB`);
  } else {
    check(false, 'Quick stem WAV downloaded');
  }
  await page.waitForSelector('.toast', { timeout: 5000 }).catch(() => {});

  // Practice rail.
  console.log('\n[smoke] Practice rail');
  await page.getByRole('button', { name: 'Rewind', exact: true }).click();
  await page.getByRole('button', { name: '2 bars', exact: true }).click();
  await page.waitForTimeout(350);
  check((await page.locator('.loop-key').getAttribute('aria-pressed')) === 'true', '2 bars switches loop on');
  const twoBarRange = await text(page, '.rail-item output.wide');
  check(twoBarRange.includes('0:00.0') && twoBarRange.includes('0:05.0'), 'Two-bar loop spans 0:05 for the 96 BPM demo', twoBarRange);
  await page.getByRole('button', { name: 'Faster', exact: true }).click();
  await page.waitForTimeout(120);
  check((await page.locator('.rail-item', { hasText: 'Speed' }).locator('output').innerText()).includes('1.05×'), 'Speed key steps up to 1.05×');
  await page.getByRole('button', { name: 'Reset speed to 1×' }).click();
  await page.getByRole('button', { name: 'Transpose up one semitone', exact: true }).click();
  await page.getByRole('button', { name: 'Transpose up one semitone', exact: true }).click();
  await page.waitForTimeout(150);
  check((await text(page, '.rail-item .tr-val')) === '+2', 'Transpose keys step to +2 semitones', await text(page, '.rail-item .tr-val'));
  await page.getByRole('button', { name: 'Reset transpose to original key' }).click();
  await page.waitForTimeout(120);
  check((await text(page, '.rail-item .tr-val')) === '0', 'Transpose reset returns to 0');
  await page.locator('.click-key').click();
  await page.waitForTimeout(150);
  check((await page.locator('.click-key').getAttribute('aria-pressed')) === 'true', 'Click key toggles the metronome');
  const bpmInput = page.getByRole('spinbutton', { name: 'Tempo in beats per minute' });
  await bpmInput.fill('120');
  await page.waitForTimeout(150);
  check((await bpmInput.inputValue()) === '120', 'BPM field accepts a new tempo');
  await page.screenshot({ path: shotPath('03c-mix-practice-1440.png') });
  await page.locator('.click-key').click();
  await page.getByRole('button', { name: 'Clear loop region' }).click();
  await bpmInput.fill('96');

  // ── Output bay: mixdown + stem pack ─────────────────────────────────────
  console.log('\n[smoke] Output bay');
  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.waitForSelector('.export-dialog');
  await page.waitForTimeout(350);
  check(await page.locator('.export-dialog').isVisible(), 'Output bay opens');
  check((await page.locator('.export-dialog .choice-card').count()) === 2, 'Output bay offers mixdown and stem pack');
  check((await text(page, '.export-dialog .export-summary')).toLowerCase().includes('mixdown wav'), 'Output bay summary names the mixdown');
  check((await page.locator('.export-dialog .dlg-seg button', { hasText: '24-bit' }).getAttribute('aria-pressed')) === 'true', '24-bit is the default bit depth');
  await page.screenshot({ path: shotPath('04-export-mix-1440.png') });
  const mixDownloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.getByRole('button', { name: /Export mixdown/i }).click();
  const mixDownload = await mixDownloadPromise.catch((error) => {
    console.error('[smoke] Mixdown download did not happen.', error);
    return null;
  });
  if (mixDownload) {
    const target = shotPath('test-mixdown.wav');
    await mixDownload.saveAs(target);
    const size = statSync(target).size;
    check(size > 500000, 'Mixdown WAV downloaded', `${mixDownload.suggestedFilename()} · ${(size / 1e6).toFixed(1)} MB`);
  } else {
    check(false, 'Mixdown WAV downloaded');
  }
  await page.waitForSelector('.export-dialog', { state: 'detached', timeout: 10000 }).catch(() => {});

  await page.getByRole('button', { name: 'Export', exact: true }).click();
  await page.waitForSelector('.export-dialog');
  await page.locator('.export-dialog .choice-card').nth(1).click();
  await page.waitForTimeout(200);
  check((await page.locator('.export-stem').count()) === 12, 'Stem pack tab lists 12 stems');
  check((await page.locator('.export-stem[aria-pressed="true"]').count()) === 12, 'All stems start selected in the pack');
  for (let i = 2; i < 12; i += 1) await page.locator('.export-stem').nth(i).click();
  await page.waitForTimeout(250);
  check((await page.locator('.export-stem[aria-pressed="true"]').count()) === 2, 'Stem toggles leave two stems selected');
  check((await text(page, '.export-dialog .count-badge')) === '2/12', 'Pack count badge follows the selection', await text(page, '.export-dialog .count-badge'));
  check((await text(page, '.export-dialog .export-summary')).toLowerCase().includes('2-stem zip'), 'Output bay summary names the 2-stem ZIP');
  await page.screenshot({ path: shotPath('05-export-stems-1440.png') });
  const zipDownloadPromise = page.waitForEvent('download', { timeout: 30000 });
  await page.getByRole('button', { name: /Export 2 stems/i }).click();
  const zipDownload = await zipDownloadPromise.catch((error) => {
    console.error('[smoke] Stem pack download did not happen.', error);
    return null;
  });
  if (zipDownload) {
    const target = shotPath('test-stems.zip');
    await zipDownload.saveAs(target);
    const size = statSync(target).size;
    check(size > 400000, 'Stem pack ZIP downloaded', `${zipDownload.suggestedFilename()} · ${(size / 1e6).toFixed(1)} MB`);
  } else {
    check(false, 'Stem pack ZIP downloaded');
  }
  await page.waitForSelector('.export-dialog', { state: 'detached', timeout: 10000 }).catch(() => {});

  // ── TAKES / ENGINE / MANUAL faces ───────────────────────────────────────
  console.log('\n[smoke] TAKES face');
  await page.locator('.mode-key[data-mode="takes"]').click();
  await page.waitForSelector('.takes-service');
  await page.waitForTimeout(400);
  check(await page.locator('.takes-service').isVisible(), 'TAKES face renders');
  check((await page.locator('.takes-service .summary-tile').count()) === 3, 'TAKES summary shows three tiles');
  const takesOffline = await page.locator('.takes-service .svc-empty').isVisible().catch(() => false);
  const takesDemoCard = await page.locator('.takes-service .job-card-demo').isVisible().catch(() => false);
  check(takesOffline || takesDemoCard, 'TAKES shows the offline empty state or the demo card', takesOffline ? 'offline state' : 'demo card');
  await page.screenshot({ path: shotPath('06-takes-1440.png') });
  await page.screenshot({ path: shotPath('06-takes-1440-full.png'), fullPage: true });

  console.log('\n[smoke] ENGINE face');
  await page.locator('.mode-key[data-mode="engine"]').click();
  await page.waitForSelector('.engine-service');
  await page.waitForTimeout(400);
  check(await page.locator('.engine-service').isVisible(), 'ENGINE face renders');
  check((await page.locator('.model-row-svc').count()) === 4, 'Four checkpoint rows listed');
  const selectedRow = page.locator('.model-row-svc[aria-pressed="true"]');
  check((await selectedRow.count()) === 1 && (await selectedRow.innerText()).includes('DEFORMER-S'), 'DeFormer-S is the default checkpoint row');
  check((await page.locator('#engine-url').inputValue()) === 'http://127.0.0.1:8765', 'Engine URL field shows the default URL');
  check(await page.locator('.engine-setup').isVisible(), 'Engine setup block is visible');
  check((await page.locator('.engine-service .svc-steps .svc-step').count()) === 3, 'ENGINE explains three steps');
  check((await page.locator('.engine-service .source-list a').count()) === 4, 'ENGINE lists four primary sources');
  const engineOffline = await page.locator('.engine-pill.tone-warn').isVisible().catch(() => false);
  if (engineOffline) {
    check(!(await page.locator('.model-row-svc').nth(0).isDisabled()), 'Offline engine leaves checkpoint rows selectable');
    await page.locator('.model-row-svc', { hasText: 'DeFormer-M' }).click();
    await page.waitForTimeout(150);
    check((await page.locator('.model-row-svc', { hasText: 'DeFormer-M' }).getAttribute('aria-pressed')) === 'true', 'Tapping a checkpoint row picks it as default');
    await page.locator('.model-row-svc', { hasText: 'DeFormer-S' }).click();
  }
  await page.screenshot({ path: shotPath('07-engine-1440.png') });

  console.log('\n[smoke] MANUAL face');
  await page.locator('.mode-key[data-mode="manual"]').click();
  await page.waitForSelector('.manual-service');
  await page.waitForTimeout(400);
  check(await page.locator('.manual-service').isVisible(), 'MANUAL face renders');
  check((await page.locator('.manual-service > .svc-steps .svc-step').count()) === 3, 'MANUAL opens with three moves');
  check((await page.locator('.guide-quick .guide-steps li').count()) === 5, 'First five minutes lists five steps');
  check((await page.locator('.guide-defs > div').count()) === 6, 'Transport glossary lists six definitions');
  check((await page.locator('.shortcut-row').count()) === 7, 'Shortcut table lists seven rows');
  check((await page.locator('.glossary-item').count()) === 12, 'Stem glossary lists twelve stems');
  await page.screenshot({ path: shotPath('08-manual-1440.png') });
  await page.locator('.manual-service').evaluate((el) => el.scrollTo(0, 560));
  await page.waitForTimeout(250);
  await page.screenshot({ path: shotPath('08b-manual-mid-1440.png') });

  // Mode keys with a live session: LOAD stays independent, MIX keeps the session.
  await page.locator('.mode-key[data-mode="load"]').click();
  await page.waitForSelector('.load-grid');
  check(await page.locator('.load-grid').isVisible(), 'LOAD face is reachable while a session exists');
  await page.locator('.mode-key[data-mode="mix"]').click();
  await page.waitForSelector('.strips .strip');
  await page.waitForTimeout(350);
  check((await page.locator('.strips .strip').count()) === 12, 'MIX key returns to the existing session');
  check((await text(page, '.scope-clock b')) === '0:00.0', 'Re-entering MIX resets the transport clock', await text(page, '.scope-clock b'));

  // ── Engine dialog when a separation needs the offline engine ────────────
  console.log('\n[smoke] Engine dialog (offline separation attempt)');
  await page.locator('.mode-key[data-mode="load"]').click();
  await page.waitForSelector('.load-grid');
  await page.locator('input[type="file"]').setInputFiles({ name: 'offline-test.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(4096) });
  const engineDialogAppeared = await page
    .waitForSelector('.engine-dialog', { timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  check(engineDialogAppeared, 'Choosing a file with the engine offline opens the engine dialog');
  if (engineDialogAppeared) {
    await page.waitForTimeout(350);
    check((await text(page, '.engine-dialog #engine-modal-title')).includes('START THE LOCAL ENGINE'), 'Engine dialog asks to start the local engine');
    check((await page.locator('.engine-dialog .setup-steps li').count()) === 3, 'Engine dialog shows the setup steps when offline');
    await page.screenshot({ path: shotPath('09-engine-modal-1440.png') });
    await page.keyboard.press('Escape');
    await page.waitForSelector('.engine-dialog', { state: 'detached', timeout: 5000 });
    check(await page.locator('.load-grid').isVisible(), 'Closing the engine dialog returns to the LOAD face');
  }

  // ── Responsive: 390 px and 768 px ───────────────────────────────────────
  console.log('\n[smoke] Responsive checks');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForTimeout(400);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForSelector('.load-grid');
  await checkOverflow(page, '390px LOAD', 0);
  await page.screenshot({ path: shotPath('12-load-390.png'), fullPage: true });

  await page.locator('.mode-key[data-mode="mix"]').click();
  await page.waitForSelector('.strips .strip');
  await page.waitForTimeout(450);
  await page.evaluate(() => window.scrollTo(0, 0));
  await checkOverflow(page, '390px MIX', 0);
  await page.screenshot({ path: shotPath('13-mix-390.png') });
  await page.screenshot({ path: shotPath('13-mix-390-full.png'), fullPage: true });

  for (const [mode, shot] of [
    ['takes', '16-takes-390.png'],
    ['engine', '15-engine-390.png'],
    ['manual', '14-manual-390.png'],
  ]) {
    await page.locator(`.mode-key[data-mode="${mode}"]`).click();
    await page.waitForSelector(`.${mode}-service`);
    await page.waitForTimeout(400);
    await page.evaluate(() => window.scrollTo(0, 0));
    await checkOverflow(page, `390px ${mode.toUpperCase()}`, 0);
    await page.screenshot({ path: shotPath(shot), fullPage: true });
  }

  await page.setViewportSize({ width: 768, height: 1024 });
  await page.locator('.mode-key[data-mode="load"]').click();
  await page.waitForSelector('.load-grid');
  await page.waitForTimeout(400);
  await checkOverflow(page, '768px LOAD', 0);
  await page.screenshot({ path: shotPath('17-load-768.png'), fullPage: true });
  await page.locator('.mode-key[data-mode="mix"]').click();
  await page.waitForSelector('.strips .strip');
  await page.waitForTimeout(400);
  await checkOverflow(page, '768px MIX', 0);
  await page.screenshot({ path: shotPath('18-mix-768.png'), fullPage: true });

  await context.close();

  // ═══════════════════════════════════════════════════════════════════════
  // 2 · Mocked online engine: online LOAD/ENGINE, running separation, cancel
  // ═══════════════════════════════════════════════════════════════════════
  console.log('\n[smoke] Mocked online engine');
  const mockContext = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const mockPage = await mockContext.newPage();
  const mockErrors = [];
  mockPage.on('console', (message) => {
    if (message.type() === 'error') mockErrors.push(message.text());
  });
  mockPage.on('pageerror', (error) => mockErrors.push(String(error)));

  const health = {
    status: 'ok',
    version: '0.1.0',
    device: 'cuda',
    gpu: 'NVIDIA GeForce RTX 3060',
    vram_gb: 12,
    torch: '2.5.1+cu128',
    cuda: '12.8',
    ffmpeg: true,
    stems: ['drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar', 'wind', 'pitched_perc', 'keys', 'sitar', 'sfx', 'strings'],
    allowed_origins: ['*'],
    setup: { checkpoints_dir: 'C:\\Users\\USER\\AppData\\Local\\deformer\\checkpoints', data_dir: 'C:\\Users\\USER\\AppData\\Local\\deformer\\data' },
    models: [
      { id: 'deformer_m', file: 'deformer_m.pt', label: 'DeFormer-M', available: false },
      { id: 'deformer_s', file: 'deformer_s.pt', label: 'DeFormer-S', available: true },
      { id: 'deformer_paper', file: 'deformer_paper.pt', label: 'DeFormer-paper', available: false },
      { id: 'deformer_paper_adv', file: 'deformer_paper_adv.pt', label: 'DeFormer-paper+adv', available: false },
    ],
  };
  let jobStatus = 'queued';
  let pollCount = 0;
  const nowSec = Math.floor(Date.now() / 1000);
  const savedJobs = [
    {
      id: 'job-saved-1',
      status: 'done',
      stage: 'Done',
      progress: 100,
      filename: 'midnight-rain.flac',
      title: 'Midnight Rain',
      model: 'deformer_s',
      model_label: 'DeFormer-S',
      created_at: nowSec - 5400,
      started_at: nowSec - 5380,
      finished_at: nowSec - 5200,
      duration: 214,
      sample_rate: 44100,
      stems: ['drums', 'bass', 'vocals', 'piano', 'ac_guitar', 'e_guitar', 'wind', 'pitched_perc', 'keys', 'sitar', 'sfx', 'strings'],
      device: 'cuda',
      bytes: 8_400_000,
      windows_total: 106,
      windows_done: 106,
    },
    {
      id: 'job-saved-2',
      status: 'error',
      stage: 'Failed',
      progress: 38,
      filename: 'long-live-the-night.wav',
      title: 'Long Live the Night',
      model: 'deformer_m',
      model_label: 'DeFormer-M',
      created_at: nowSec - 900,
      started_at: nowSec - 880,
      finished_at: nowSec - 860,
      duration: 187,
      device: 'cuda',
      error: 'CUDA ran out of memory while separating window 14. Try DeFormer-S or a smaller batch size.',
      windows_total: 92,
      windows_done: 14,
    },
  ];
  const baseJob = {
    id: 'job-demo-1',
    filename: 'mock-song.wav',
    title: 'Mock Song',
    model: 'deformer_s',
    model_label: 'DeFormer-S',
    created_at: Math.floor(Date.now() / 1000),
    windows_total: 37,
    overlap: 0.5,
    batch_size: 1,
    device: 'cuda',
    duration: 120,
  };
  await mockPage.route('**/*', async (route) => {
    const request = route.request();
    const target = new URL(request.url());
    if (target.port !== '8765') return route.continue();
    const headers = { 'access-control-allow-origin': '*', 'content-type': 'application/json' };
    if (request.method() === 'OPTIONS') {
      return route.fulfill({
        status: 204,
        headers: { ...headers, 'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS', 'access-control-allow-headers': '*' },
      });
    }
    if (target.pathname === '/api/health') return route.fulfill({ status: 200, headers, body: JSON.stringify(health) });
    if (target.pathname === '/api/jobs' && request.method() === 'GET') return route.fulfill({ status: 200, headers, body: JSON.stringify({ jobs: savedJobs }) });
    if (target.pathname === '/api/jobs' && request.method() === 'POST') {
      jobStatus = 'queued';
      pollCount = 0;
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ job_id: 'job-demo-1' }) });
    }
    if (target.pathname === '/api/jobs/job-demo-1' && request.method() === 'GET') {
      pollCount += 1;
      if (jobStatus !== 'cancelled') jobStatus = 'separating';
      const progress = Math.min(92, 34 + pollCount * 2);
      const windowsDone = Math.min(34, 12 + pollCount);
      return route.fulfill({
        status: 200,
        headers,
        body: JSON.stringify({
          ...baseJob,
          status: jobStatus,
          stage: jobStatus === 'cancelled' ? 'Cancelled' : 'Separating windows',
          progress: jobStatus === 'cancelled' ? progress : progress,
          windows_done: windowsDone,
        }),
      });
    }
    if (target.pathname === '/api/jobs/job-demo-1/cancel' && request.method() === 'POST') {
      jobStatus = 'cancelled';
      return route.fulfill({ status: 200, headers, body: JSON.stringify({ ...baseJob, status: 'cancelled', stage: 'Cancelled', progress: 40 }) });
    }
    return route.fulfill({ status: 404, headers, body: JSON.stringify({ detail: `Unmocked ${request.method()} ${target.pathname}` }) });
  });

  await mockPage.goto(url, { waitUntil: 'domcontentloaded' });
  await mockPage.waitForSelector('.load-grid');
  await mockPage.waitForFunction(() => document.querySelector('.engine-status b')?.textContent === 'ONLINE', null, { timeout: 10000 }).catch(() => {});
  await mockPage.waitForTimeout(500);

  check((await text(mockPage, '.engine-status b')) === 'ONLINE', 'Online engine reports ONLINE on LOAD', await text(mockPage, '.engine-status b'));
  check((await mockPage.locator('.mode-key[data-mode="engine"]').getAttribute('class')).includes('is-online'), 'Engine key LED shows the online state');
  check(await mockPage.locator('.model-key', { hasText: 'DeFormer-M' }).isDisabled(), 'Uninstalled checkpoint key is disabled when online');
  check((await text(mockPage, '.model-readout > b')).toUpperCase().includes('DEFORMER-S'), 'Installed default checkpoint stays selected');
  await mockPage.screenshot({ path: shotPath('10-load-online-1440.png') });

  await mockPage.locator('.mode-key[data-mode="engine"]').click();
  await mockPage.waitForSelector('.engine-service');
  await mockPage.waitForTimeout(400);
  check(await mockPage.locator('.engine-pill.tone-ok').isVisible(), 'ENGINE shows the online status pill');
  check((await mockPage.locator('.engine-setup .spec-tile').count()) === 3, 'ENGINE shows three compute/checkpoint/decoder tiles');
  check(await mockPage.locator('.model-missing').isVisible(), 'ENGINE lists the missing checkpoints with install commands');
  check(await mockPage.locator('.model-row-svc', { hasText: 'DeFormer-M' }).isDisabled(), 'Missing checkpoint rows are disabled when online');
  await mockPage.screenshot({ path: shotPath('10b-engine-online-1440.png') });
  await mockPage.locator('.engine-service').evaluate((el) => el.scrollTo(0, 300));
  await mockPage.waitForTimeout(250);
  await mockPage.screenshot({ path: shotPath('10c-engine-online-scrolled-1440.png') });

  // TAKES face with saved jobs from the mocked engine.
  await mockPage.locator('.mode-key[data-mode="takes"]').click();
  await mockPage.waitForSelector('.takes-service');
  const takesLoaded = await mockPage
    .waitForFunction(() => document.querySelectorAll('.takes-service .job-card').length === 3, null, { timeout: 8000 })
    .then(() => true)
    .catch(() => false);
  check(takesLoaded, 'TAKES lists the demo plus two saved jobs from the engine', `${await mockPage.locator('.takes-service .job-card').count()} cards`);
  if (takesLoaded) {
    check(await mockPage.locator('.takes-service .job-card-demo').isVisible(), 'TAKES keeps the built-in demo card on top');
    const jobText = (await mockPage.locator('.takes-service .job-list').innerText()).toLowerCase();
    check(jobText.includes('midnight rain') && jobText.includes('ready'), 'TAKES shows a finished job with its Ready chip');
    check(jobText.includes('long live the night') && jobText.includes('failed'), 'TAKES shows a failed job with its error message');
    check((await mockPage.locator('.takes-service .job-card', { hasText: 'Midnight Rain' }).locator('.job-stem-dot').count()) === 12, 'Finished job card lists twelve stem colours');
    check(await mockPage.getByRole('button', { name: 'Open in Mix', exact: true }).first().isVisible(), 'Finished job offers Open in Mix');
    await mockPage.getByRole('button', { name: 'Delete Midnight Rain', exact: true }).click();
    check(await mockPage.locator('.confirm-delete').isVisible(), 'Delete asks for confirmation before removing a job');
    await mockPage.getByRole('button', { name: 'Keep', exact: true }).click();
    await mockPage.screenshot({ path: shotPath('10d-takes-online-1440.png') });
  }

  // Upload a file through the hidden input; the mocked engine accepts it and stays in progress.
  await mockPage.locator('.mode-key[data-mode="load"]').click();
  await mockPage.waitForSelector('.load-grid');
  await mockPage.locator('input[type="file"]').setInputFiles({ name: 'mock-song.wav', mimeType: 'audio/wav', buffer: Buffer.alloc(96000) });
  const processingAppeared = await mockPage
    .waitForSelector('.proc-scope', { timeout: 15000 })
    .then(() => true)
    .catch(() => false);
  check(processingAppeared, 'Separation starts the MIX-face working state');
  if (processingAppeared) {
    await mockPage.waitForTimeout(1600);
    check(await mockPage.locator('.mode-panel[data-panel="mix"] .process-service').isVisible(), 'Working state renders inside the MIX face');
    check((await mockPage.locator('.proc-lane').count()) === 12, 'Working state shows twelve stem slots');
    check((await mockPage.locator('.proc-lane.is-included').count()) === 12, 'All twelve slots are included by default');
    check((await mockPage.locator('[role="progressbar"][aria-label="Separation progress"]').count()) === 1, 'Progress bar is announced');
    check((await text(mockPage, '.proc-stage')).length > 4, 'Working state names the current stage', await text(mockPage, '.proc-stage'));
    check((await mockPage.locator('.proc-scope .scope-head').innerText()).toUpperCase().includes('SEPARATION'), 'Progress scope is labelled SEPARATION');
    await mockPage.screenshot({ path: shotPath('11-processing-1440.png') });
    await mockPage.waitForTimeout(1200);
    await mockPage.screenshot({ path: shotPath('11b-processing-1440.png') });

    await mockPage.getByRole('button', { name: /Cancel separation/i }).click();
    const cancelled = await mockPage
      .waitForSelector('.proc-alert.is-calm', { timeout: 10000 })
      .then(() => true)
      .catch(() => false);
    check(cancelled, 'Cancelling a separation shows the calm cancelled state');
    if (cancelled) {
      check((await text(mockPage, '.process-service .service-head h1')).toUpperCase().includes('CANCELLED'), 'Cancelled headline is shown');
      await mockPage.screenshot({ path: shotPath('11c-processing-cancelled-1440.png') });
      await mockPage.getByRole('button', { name: 'Back to load', exact: true }).click();
      await mockPage.waitForTimeout(300);
      check(await mockPage.locator('.load-grid').isVisible(), 'Back to load returns to the LOAD face');
    }
  }

  // Engine dialog in the online demo: choose a file? Not needed; the dialog is covered in the offline flow.

  check(mockErrors.length === 0, 'Mocked online flow has no console or page errors', mockErrors.slice(0, 3).join(' | '));
  await mockContext.close();
} finally {
  await browser.close();
}

// ═════════════════════════════════════════════════════════════════════════
// Summary
// ═════════════════════════════════════════════════════════════════════════
const actionableErrors = consoleErrors.filter((line) => !line.includes('ERR_CONNECTION_REFUSED'));
const skippedNetworkErrors = consoleErrors.length - actionableErrors.length;

console.log('\n[smoke] Console errors:', actionableErrors.length, skippedNetworkErrors ? `(+${skippedNetworkErrors} expected offline-engine connection refusals ignored)` : '');
for (const error of actionableErrors.slice(0, 20)) console.log('   console.error:', error);
console.log('[smoke] Page errors:', pageErrors.length);
for (const error of pageErrors.slice(0, 20)) console.log('   pageerror:', error);
check(actionableErrors.length === 0, 'No actionable console errors');
check(pageErrors.length === 0, 'No uncaught page errors');

console.log(`\n[smoke] ${failures === 0 ? 'ALL CHECKS PASSED' : `${failures} CHECK(S) FAILED`}`);
process.exit(failures === 0 ? 0 : 1);
