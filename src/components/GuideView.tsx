import { ArrowRight, BookOpen, CircleAlert, Cpu, ExternalLink, Keyboard, Layers, Play, SlidersHorizontal, Sparkles } from 'lucide-react';
import { STEM_LIST } from '../data/stems';

const SHORTCUTS: Array<[string, string]> = [
  ['Space', 'Play or pause (when focus is not on a control)'],
  ['← / →', 'Jump 2 seconds back or forward'],
  ['Home', 'Return the playhead to the start'],
  ['L', 'Turn the loop on or off'],
  ['Esc', 'Close the export or engine dialog'],
  ['Enter / Space on a focused control', 'Activates that control, as usual'],
];

export function GuideView() {
  return (
    <div className="page guide-page">
      <header className="page-head">
        <div>
          <p className="eyebrow-sm">Field guide</p>
          <h1>Everything here, explained plainly.</h1>
          <p className="page-lede">
            DeFormer Studio is a listening room and a stem workbench in one window. This short guide covers the fastest path from a song to twelve parts, what every control does, and what happens under the hood.
          </p>
        </div>
      </header>

      <div className="guide-grid">
        <section className="panel guide-quick" aria-labelledby="guide-quick-title">
          <div className="panel-head">
            <span className="panel-icon"><Play size={18} /></span>
            <div>
              <h2 id="guide-quick-title">Your first five minutes</h2>
              <p>Two routes: try the demo with zero setup, or run a real song through DeFormer.</p>
            </div>
          </div>
          <ol className="guide-steps">
            <li>
              <span className="step-num">1</span>
              <div><strong>Start with the demo if the engine is offline</strong><p>Press <em>Open demo session</em> on the Studio screen. The app synthesizes “Twelvefold Drive”, a 20-second piece in twelve real audio lanes — no model, no GPU, no upload. A <span className="inline-demo-badge">Demo session</span> badge stays visible the whole time so you always know it is not DeFormer output.</p></div>
            </li>
            <li>
              <span className="step-num">2</span>
              <div><strong>Or connect the local engine</strong><p>On the Models screen, follow the three setup steps, then press <em>Recheck connection</em>. When the status pill turns green, choose a model and how many stems to keep, then drop a song into Studio. It is sent only to <code>127.0.0.1</code>.</p></div>
            </li>
            <li>
              <span className="step-num">3</span>
              <div><strong>Listen part by part</strong><p>Use the <strong>M</strong> (mute) and <strong>S</strong> (solo) buttons on any channel. Soloing one or more stems silences the rest without changing their mute switches. The <em>Listen to</em> presets are shortcuts that reset mute/solo states: Full mix, Rhythm section, Band, Cinematic and Voice + strings.</p></div>
            </li>
            <li>
              <span className="step-num">4</span>
              <div><strong>Shape the mix and practise</strong><p>Each channel has its own volume fader, pan slider, level meter and a download button for a quick single-stem WAV. Drag across the <strong>timeline ruler</strong> to bracket a loop, click any waveform to seek, and use <em>Tape speed</em>, <em>Transpose</em> and the <em>Click track</em> to learn a part slowly.</p></div>
            </li>
            <li>
              <span className="step-num">5</span>
              <div><strong>Export what you made</strong><p>Press <strong>Export</strong>. A <em>Mixdown</em> writes one stereo WAV of exactly what you hear, including faders, pans, mutes and solos. A <em>Stem pack</em> writes a ZIP with one WAV per chosen stem plus a session-info sheet, ready to drag into a DAW.</p></div>
            </li>
          </ol>
        </section>

        <section className="panel guide-transport" aria-labelledby="guide-transport-title">
          <div className="panel-head">
            <span className="panel-icon"><SlidersHorizontal size={18} /></span>
            <div>
              <h2 id="guide-transport-title">Transport, loop and click</h2>
              <p>What each practice control actually does, without surprises.</p>
            </div>
          </div>
          <dl className="guide-defs">
            <div><dt>Play / pause</dt><dd>All active stems start together on one Web Audio clock and stay sample-aligned through seeks, speed changes and loops.</dd></div>
            <div><dt>Loop</dt><dd>Turn on the loop from the transport, the <em>2 bars</em> button, or by dragging across the ruler. Loop takes effect the next time the playhead reaches its end. Clicking outside the loop region while playing jumps to the loop start; clear the loop to play the full song again.</dd></div>
            <div><dt>Tape speed</dt><dd>From 0.50× to 1.25× in 0.05 steps. Like a turntable, it bends pitch along with tempo. <strong>This is not pitch-preserving time-stretch</strong> — the UI says “pitch follows” so you can plan around it.</dd></div>
            <div><dt>Transpose</dt><dd>−7 to +7 semitones. It multiplies playback speed, so combine it with Tape speed when you want a slower, lower or higher rendition of a part. Use it on a single soloed stem to learn a line in a friendlier register.</dd></div>
            <div><dt>Click track</dt><dd>A metronome on every beat with an accent on beat one. The BPM field is editable from 40 to 240. Demo sessions start at 96 BPM; real separations start at 100 BPM and do not detect tempo — set it to match your song. The click is monitoring only and never appears in exports.</dd></div>
            <div><dt>Seeking</dt><dd>Click or drag on any waveform lane, click or drag on the ruler, or use the keyboard. Both the playhead and the loop bracket are drawn on every lane in real time.</dd></div>
          </dl>
        </section>

        <section className="panel guide-export" aria-labelledby="guide-export-title">
          <div className="panel-head">
            <span className="panel-icon"><Layers size={18} /></span>
            <div>
              <h2 id="guide-export-title">Exports, exactly</h2>
              <p>Everything is rendered on your device. No export touches a server.</p>
            </div>
          </div>
          <ul className="guide-list">
            <li><strong>Mixdown</strong> sums every stem that is audible right now using each channel&apos;s fader and pan, then writes a stereo WAV. Normalize to −1 dBFS is on by default to catch clipping in dense stacks; switch it off to keep levels untouched.</li>
            <li><strong>Stem pack</strong> writes each chosen stem at its fader level and pan into a ZIP, plus a plain-text session-info sheet (title, model, range, format). Mute and solo only affect the mixdown — they never silence a stem inside a pack.</li>
            <li><strong>Bit depth</strong> can be 16-bit PCM, 24-bit PCM or 32-bit float. Every export uses the session&apos;s own sample rate: 44.1 kHz for DeFormer jobs and the built-in demo. 24-bit is the sweet spot for DAW work.</li>
            <li><strong>Range</strong> is the full session by default. If a loop region is set, you can export just that section. Speed and transpose are monitoring tools only; they are not baked into exports.</li>
            <li><strong>Quick stem button</strong> on any channel downloads that single stem as a 24-bit WAV with its current fader and pan, across the full session.</li>
            <li><strong>Where it goes</strong> — in the desktop app a native Save dialog writes the file; in a browser it is a normal download. Nothing leaves your machine.</li>
          </ul>
        </section>

        <section className="panel guide-shortcuts" aria-labelledby="guide-shortcuts-title">
          <div className="panel-head">
            <span className="panel-icon"><Keyboard size={18} /></span>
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
            <Sparkles size={17} />
            <p><strong>Good to know:</strong> double-click a volume or pan slider to reset it (0 dB or centre). The stem index on the Studio landing screen is the same order DeFormer outputs: drums, bass, vocals, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar, SFX, strings.</p>
          </div>
        </section>

        <section className="panel guide-model" aria-labelledby="guide-model-title">
          <div className="panel-head">
            <span className="panel-icon"><Cpu size={18} /></span>
            <div>
              <h2 id="guide-model-title">DeFormer at a glance</h2>
              <p>What the model is, and what this studio adds around it.</p>
            </div>
          </div>
          <div className="guide-model-cols">
            <div>
              <h3>Inside DeFormer</h3>
              <p>DeFormer is a music source separation model from Meta research that turns one stereo mix into twelve instrument-family stems in a single pass. Instead of independent per-stem networks, it separates inside a shared latent space where per-stem streams interact through time-frequency attention, then one shared decoder reconstructs each stream.</p>
              <p>Its paper reports a 6.59 dB mean cSDR on an internal held-out set, 1.06 dB ahead of the closest of four retrained baselines, plus better subjective quality and less bleeding in an expert listening study. The released DeFormer-M and DeFormer-S checkpoints improve further with two-stage training and adversarial fine-tuning.</p>
            </div>
            <div>
              <h3>What the studio adds</h3>
              <ul className="guide-list guide-list-tight">
                <li>Local engine with progress, cancellation, error reporting and job history</li>
                <li>Waveform mixer with 12 colour-coded lanes, faders, pans, meters, mute and solo</li>
                <li>Practice tools: loop region, tape speed, transpose, click track</li>
                <li>Mixdown and stem-pack export in three WAV formats</li>
                <li>Built-in 12-stem demo session that works with no engine</li>
                <li>Web build and a Tauri desktop shell around the same interface</li>
              </ul>
            </div>
          </div>
          <div className="callout">
            <CircleAlert size={17} />
            <p><strong>Licences:</strong> DeFormer code and weights are CC-BY-NC 4.0 (non-commercial). This studio is an independent, unofficial interface and ships no weights. Please respect the rights of the music you import, and check the official repository for the current licence before any commercial use.</p>
          </div>
          <div className="guide-links">
            <a className="btn btn-secondary btn-sm" href="https://github.com/facebookresearch/DeFormer" target="_blank" rel="noreferrer"><BookOpen size={15} /> Official GitHub <ExternalLink size={13} /></a>
            <a className="btn btn-secondary btn-sm" href="https://huggingface.co/facebook/DeFormer" target="_blank" rel="noreferrer">Model card <ExternalLink size={13} /></a>
            <a className="btn btn-secondary btn-sm" href="https://arxiv.org/abs/2612.27220" target="_blank" rel="noreferrer">Paper <ExternalLink size={13} /></a>
            <a className="btn btn-secondary btn-sm" href="https://facebookresearch.github.io/DeFormer/" target="_blank" rel="noreferrer">Project page <ArrowRight size={13} /></a>
          </div>
        </section>

        <section className="panel guide-glossary" aria-labelledby="guide-glossary-title">
          <div className="panel-head">
            <span className="panel-icon"><Layers size={18} /></span>
            <div>
              <h2 id="guide-glossary-title">The twelve stems</h2>
              <p>Instrument families DeFormer learns to separate. Each has its own colour and lane in the mixer.</p>
            </div>
          </div>
          <div className="glossary-grid">
            {STEM_LIST.map((stem, index) => {
              const Icon = stem.icon;
              return (
                <div key={stem.name} className="glossary-item" style={{ ['--stem' as string]: stem.color }}>
                  <span className="glossary-swatch"><Icon size={15} /></span>
                  <div>
                    <strong>{stem.label} <span className="mono glossary-index">{String(index + 1).padStart(2, '0')}</span></strong>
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
