import { ArrowRight, BookOpen, CircleAlert, Cpu, ExternalLink, Keyboard, Layers, Play, SlidersHorizontal, Sparkles } from 'lucide-react';
import { STEM_LIST } from '../data/stems';

const SHORTCUTS: Array<[string, string]> = [
  ['Space', 'Play or pause (when focus is not on a control)'],
  ['← / →', 'Jump 2 seconds back or forward'],
  ['Home', 'Return the playhead to the start'],
  ['L', 'Turn the loop on or off'],
  ['↑ / ↓ on a fader', 'Nudge the level 2% — hold Shift for 10%; double-click resets to 0 dB'],
  ['Esc', 'Close the output bay or engine dialog'],
  ['Enter / Space on a focused control', 'Activates that control, as usual'],
];

/** MANUAL panel: three moves, first five minutes, transport, exports, shortcuts, DeFormer notes and the stem glossary. */
export function GuideView() {
  return (
    <div className="service manual-service">
      <div className="service-head">
        <div>
          <h1>
            Manual <span>/ how the DM-12 works</span>
          </h1>
          <p>
            The DM-12 is a listening room and a stem workbench in one window. Three moves: feed the input bay, work the twelve strips, take the session
            out through the output bay.
          </p>
        </div>
      </div>

      <div className="svc-steps">
        <article className="svc-step">
          <span className="num">A</span>
          <h3>Feed it</h3>
          <p>
            Drop a WAV, FLAC, MP3, M4A, OGG, AIFF, MP4 or MOV up to 1 GB on the platter, or load the demo. It is decoded locally and sent only to
            127.0.0.1. DeFormer runs 4-second windows with overlap and returns twelve stems; switch off any you do not need in the twelve-stem well.
          </p>
        </article>
        <article className="svc-step">
          <span className="num">B</span>
          <h3>Work the strips</h3>
          <p>
            Each strip is one instrument family: cap selects it for the scope, fader sets level, pan sets position, M mutes, S solos, ↓ takes that stem
            as a 24-bit WAV. Scene keys latch the listening presets; the practice rail handles loop, speed, transpose and click.
          </p>
        </article>
        <article className="svc-step">
          <span className="num">C</span>
          <h3>Take it out</h3>
          <p>
            Export opens the output bay: a stereo mixdown or a twelve-file stem pack as 16-, 24- or 32-bit WAV, normalised if you like. Preview speed and
            transpose are monitoring only and never baked into exports.
          </p>
        </article>
      </div>

      <div className="guide-grid">
        <section className="svc-well guide-quick" aria-labelledby="guide-quick-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><Play size={16} /></span>
            <div>
              <h2 id="guide-quick-title">Your first five minutes</h2>
              <p>Two routes: try the demo with zero setup, or run a real song through DeFormer.</p>
            </div>
          </div>
          <ol className="guide-steps">
            <li>
              <span className="step-num">1</span>
              <div>
                <strong>Start with the demo if the engine is offline</strong>
                <p>
                  Press <em>Load demo</em> in the input bay on the Load face. The app synthesizes &ldquo;Twelvefold Drive&rdquo;, a 20-second piece in
                  twelve real stems — no model, no GPU, no upload. A <span className="inline-demo-badge">Demo edition</span> tag stays on the scope the
                  whole time so you always know it is not DeFormer output.
                </p>
              </div>
            </li>
            <li>
              <span className="step-num">2</span>
              <div>
                <strong>Or connect the local engine</strong>
                <p>
                  Press the <em>Engine</em> key, follow the setup steps, then press <em>Recheck connection</em>. When the Engine key LED turns green,
                  pick a checkpoint and how many stems to keep on the Load face, then drop a song on the platter. It is sent only to <code>127.0.0.1</code>.
                </p>
              </div>
            </li>
            <li>
              <span className="step-num">3</span>
              <div>
                <strong>Listen part by part</strong>
                <p>
                  Use the <strong>M</strong> (mute) and <strong>S</strong> (solo) keys on any strip. Soloing one or more stems silences the rest without
                  changing their mute switches. The scene keys — Full mix, Rhythm, Band, Cinematic and Voice + strings — are shortcuts that reset
                  mute and solo states.
                </p>
              </div>
            </li>
            <li>
              <span className="step-num">4</span>
              <div>
                <strong>Shape the mix and practise</strong>
                <p>
                  Click a strip cap to bring that stem into the scope. Each strip has its own fader, pan slider, level meter and a quick take button for
                  a single-stem WAV. Click the scope wave to seek, drag across it to bracket a loop, and use the practice rail for speed, transpose and
                  the click track with its BPM field.
                </p>
              </div>
            </li>
            <li>
              <span className="step-num">5</span>
              <div>
                <strong>Export what you made</strong>
                <p>
                  Press the <strong>Export</strong> key to open the output bay. A <em>Mixdown</em> writes one stereo WAV of exactly what you hear,
                  including faders, pans, mutes and solos. A <em>Stem pack</em> writes a ZIP with one WAV per chosen stem plus a session-info sheet,
                  ready to drag into a DAW.
                </p>
              </div>
            </li>
          </ol>
        </section>

        <section className="svc-well guide-transport" aria-labelledby="guide-transport-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><SlidersHorizontal size={16} /></span>
            <div>
              <h2 id="guide-transport-title">Transport, loop and click</h2>
              <p>What each practice control actually does, without surprises.</p>
            </div>
          </div>
          <dl className="guide-defs">
            <div>
              <dt>Play / pause</dt>
              <dd>All active stems start together on one Web Audio clock and stay sample-aligned through seeks, speed changes and loops.</dd>
            </div>
            <div>
              <dt>Loop</dt>
              <dd>
                Turn the loop on from the transport, the <em>2 bars</em> key in the practice rail, or by dragging across the scope wave. Loop takes effect
                the next time the playhead reaches its end. Clicking outside the loop region while playing jumps to the loop start; clear the loop to
                play the full song again.
              </dd>
            </div>
            <div>
              <dt>Tape speed</dt>
              <dd>
                From 0.50× to 1.25× in 0.05 steps. Like a turntable, it bends pitch along with tempo. <strong>This is not pitch-preserving
                time-stretch</strong> — speed follows the tape rule, so plan around it.
              </dd>
            </div>
            <div>
              <dt>Transpose</dt>
              <dd>
                −7 to +7 semitones. It multiplies playback speed, so combine it with speed when you want a slower, lower or higher rendition of a part.
                Use it on a single soloed stem to learn a line in a friendlier register. The reset key beside each pair snaps back to 1.00× or 0.
              </dd>
            </div>
            <div>
              <dt>Click track</dt>
              <dd>
                A metronome on every beat with an accent on beat one. The BPM field is editable from 40 to 240. Demo sessions start at 96 BPM; real
                separations start at 100 BPM and do not detect tempo — set it to match your song. The click is monitoring only and never appears in exports.
              </dd>
            </div>
            <div>
              <dt>Seeking</dt>
              <dd>
                Click the scope wave, or focus it and use the arrow keys, Page Up / Page Down, Home and End. Drag at least a few pixels across the wave to
                set a loop region; the playhead and loop brackets are drawn in real time on the focused stem&apos;s wave.
              </dd>
            </div>
          </dl>
        </section>

        <section className="svc-well guide-export" aria-labelledby="guide-export-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><Layers size={16} /></span>
            <div>
              <h2 id="guide-export-title">Exports, exactly</h2>
              <p>Everything is rendered on your device. No export touches a server.</p>
            </div>
          </div>
          <ul className="guide-list">
            <li>
              <strong>Mixdown</strong> sums every stem that is audible right now using each strip&apos;s fader and pan, then writes a stereo WAV.
              Normalize peak is on by default to catch clipping in dense stacks; switch it off to print the faders exactly as set.
            </li>
            <li>
              <strong>Stem pack</strong> writes each chosen stem at its fader level and pan into a ZIP, plus a plain-text session-info sheet (title, model,
              range, format). Mute and solo only affect the mixdown — they never silence a stem inside a pack.
            </li>
            <li>
              <strong>Bit depth</strong> can be 16-bit PCM, 24-bit PCM or 32-bit float. Every export uses the session&apos;s own sample rate: 44.1 kHz for
              DeFormer jobs and the built-in demo. 24-bit is the sweet spot for DAW work.
            </li>
            <li>
              <strong>Range</strong> is the whole song by default. If a loop region is set, you can export just that section. Speed and transpose are
              monitoring tools only; they are not baked into exports.
            </li>
            <li>
              <strong>Quick take key</strong> — the ↓ on any strip downloads that single stem as a 24-bit WAV with its current fader and pan, across the
              full session.
            </li>
            <li>
              <strong>Where it goes</strong> — in the desktop app a native Save dialog writes the file; in a browser it is a normal download. Nothing
              leaves your machine.
            </li>
          </ul>
        </section>

        <section className="svc-well guide-shortcuts" aria-labelledby="guide-shortcuts-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><Keyboard size={16} /></span>
            <div>
              <h2 id="guide-shortcuts-title">Keyboard shortcuts</h2>
              <p>Shortcuts pause while you are typing in a field, using a slider, or when a dialog is open.</p>
            </div>
          </div>
          <div className="shortcut-table" role="table" aria-label="Keyboard shortcuts">
            {SHORTCUTS.map(([keys, action]) => (
              <div key={keys} role="row" className="shortcut-row">
                <kbd role="cell">{keys}</kbd>
                <span role="cell">{action}</span>
              </div>
            ))}
          </div>
          <div className="callout callout-accent">
            <Sparkles size={17} aria-hidden="true" />
            <p>
              <strong>Good to know:</strong> double-click a fader to reset it to 0 dB, or a pan slider to centre it. The strips follow DeFormer&apos;s
              output order: drums, bass, vocals, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar, SFX, strings.
            </p>
          </div>
        </section>

        <section className="svc-well guide-model" aria-labelledby="guide-model-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><Cpu size={16} /></span>
            <div>
              <h2 id="guide-model-title">DeFormer at a glance</h2>
              <p>What the model is, and what the DM-12 adds around it.</p>
            </div>
          </div>
          <div className="guide-model-cols">
            <div>
              <h3>Inside DeFormer</h3>
              <p>
                DeFormer is a music source separation model from Meta research that turns one stereo mix into twelve instrument-family stems in a single
                pass. Instead of independent per-stem networks, it separates inside a shared latent space where per-stem streams interact through
                time-frequency attention, then one shared decoder reconstructs each stream.
              </p>
              <p>
                Its paper reports a 6.59 dB mean cSDR on an internal held-out set, 1.06 dB ahead of the closest of four retrained baselines, plus better
                subjective quality and less bleeding in an expert listening study. The released DeFormer-M and DeFormer-S checkpoints improve further
                with two-stage training and adversarial fine-tuning.
              </p>
            </div>
            <div>
              <h3>What the DM-12 adds</h3>
              <ul className="guide-list guide-list-tight">
                <li>Local engine with progress, cancellation, error reporting and job history in Takes</li>
                <li>Twelve colour-coded channel strips with faders, pans, meters, mute and solo keys</li>
                <li>A recessed scope that draws the focused stem&apos;s waveform, seeks on click and loops on drag</li>
                <li>Scene keys for instant listening presets and a practice rail for loop, speed, transpose and click</li>
                <li>Mixdown and stem-pack export in three WAV formats, plus a quick single-stem take on every strip</li>
                <li>Built-in 12-stem demo session that works with no engine, in the browser and in the desktop app</li>
              </ul>
            </div>
          </div>
          <div className="callout">
            <CircleAlert size={17} aria-hidden="true" />
            <p>
              <strong>Licences:</strong> DeFormer code and weights are CC-BY-NC 4.0 (non-commercial). This studio is an independent, unofficial interface
              and ships no weights. Please respect the rights of the music you import, and check the official repository for the current licence before
              any commercial use.
            </p>
          </div>
          <div className="guide-links">
            <a className="btn btn-secondary btn-sm" href="https://github.com/facebookresearch/DeFormer" target="_blank" rel="noreferrer">
              <BookOpen size={15} aria-hidden="true" /> Official GitHub <ExternalLink size={13} aria-hidden="true" />
            </a>
            <a className="btn btn-secondary btn-sm" href="https://huggingface.co/facebook/DeFormer" target="_blank" rel="noreferrer">
              Model card <ExternalLink size={13} aria-hidden="true" />
            </a>
            <a className="btn btn-secondary btn-sm" href="https://arxiv.org/abs/2612.27220" target="_blank" rel="noreferrer">
              Paper <ExternalLink size={13} aria-hidden="true" />
            </a>
            <a className="btn btn-secondary btn-sm" href="https://facebookresearch.github.io/DeFormer/" target="_blank" rel="noreferrer">
              Project page <ArrowRight size={13} aria-hidden="true" />
            </a>
          </div>
        </section>

        <section className="svc-well guide-glossary" aria-labelledby="guide-glossary-title">
          <div className="svc-well-head">
            <span className="svc-well-icon" aria-hidden="true"><Layers size={16} /></span>
            <div>
              <h2 id="guide-glossary-title">The twelve stems</h2>
              <p>Instrument families DeFormer learns to separate. Each has its own cap colour, code and strip in the mixer.</p>
            </div>
          </div>
          <div className="glossary-grid">
            {STEM_LIST.map((stem, index) => {
              const Icon = stem.icon;
              return (
                <div key={stem.name} className="glossary-item" style={{ ['--stem' as string]: stem.color }}>
                  <span className="glossary-swatch" aria-hidden="true"><Icon size={15} /></span>
                  <div>
                    <strong>
                      {stem.label} <span className="mono glossary-index">{String(index + 1).padStart(2, '0')} · {stem.code}</span>
                    </strong>
                    <span>{stem.blurb}</span>
                    <code>{stem.name}</code>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
