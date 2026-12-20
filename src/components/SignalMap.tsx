import { STEM_LIST } from '../data/stems';
import { clamp } from '../lib/format';
import type { EngineState } from './EngineStatusPill';

interface Props {
  engineState: EngineState;
  engineStarting: boolean;
  overlap: number;
}

function mulberry32(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Deterministic illustrative trace for one channel of the signal map (140 × 12 viewBox). */
function tracePoints(index: number): string {
  const random = mulberry32(300 + index * 53);
  const points: string[] = [];
  for (let x = 0; x <= 140; x += 4) {
    const envelope = 0.35 + 0.65 * Math.abs(Math.sin((x / 140) * Math.PI * (2 + (index % 3)) + index));
    const y = 6 + (random() - 0.5) * 10 * envelope;
    points.push(`${x},${clamp(y, 0.6, 11.4).toFixed(1)}`);
  }
  return points.join(' ');
}

const TRACES = STEM_LIST.map((_, index) => tracePoints(index));

function statusLabel(state: EngineState, starting: boolean): string {
  if (starting || state === 'starting') return 'STARTING ENGINE…';
  if (state === 'checking') return 'CHECKING ENGINE…';
  if (state === 'online') return 'ENGINE ONLINE · 12 CHANNELS READY';
  return 'ENGINE OFFLINE · DEMO READY';
}

/** LOAD-face scope: one stereo mix fans out into twelve labelled channel traces. Purely illustrative. */
export function SignalMap({ engineState, engineStarting, overlap }: Props) {
  return (
    <div className="scope-well">
      <div
        className="scope load-scope"
        role="img"
        aria-label="Signal map: one stereo mix enters DeFormer and comes out as twelve colour-coded stems — drums, bass, vocals, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar, SFX and strings."
      >
        <div className="scope-head">
          <span>
            <i className="blink" aria-hidden="true" />
            <b>SIGNAL MAP</b> — twelve channels
          </span>
          <span>{statusLabel(engineState, engineStarting)}</span>
        </div>
        <div className="trace-set">
          {STEM_LIST.map((stem, index) => (
            <div key={stem.name} className="trace" style={{ ['--c' as string]: stem.color }}>
              <b>{stem.code}</b>
              <svg viewBox="0 0 140 12" preserveAspectRatio="none" aria-hidden="true">
                <polyline
                  points={TRACES[index]}
                  fill="none"
                  stroke={stem.color}
                  strokeWidth="1.6"
                  vectorEffect="non-scaling-stroke"
                  opacity="0.92"
                />
              </svg>
            </div>
          ))}
        </div>
        <div className="scope-foot">
          <span>4-SECOND WINDOWS · OVERLAP {overlap} · 44.1 KHZ STEREO</span>
          <span>12 STEMS, NOT FOUR</span>
        </div>
      </div>
    </div>
  );
}
