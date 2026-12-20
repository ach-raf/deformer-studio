import type { CSSProperties } from 'react';
import { STEM_LIST } from '../data/stems';
import { BrandMark } from './BrandMark';

const INPUT_BARS = [0.28, 0.52, 0.38, 0.7, 0.95, 0.62, 0.44, 0.78, 1, 0.56, 0.34, 0.66, 0.88, 0.48, 0.72, 1, 0.58, 0.36, 0.82, 0.64, 0.4, 0.74, 0.94, 0.5, 0.32, 0.68, 0.86, 0.46, 0.76, 0.55, 0.3, 0.6, 0.42, 0.8, 0.68, 0.38, 0.52, 0.72, 0.96, 0.6, 0.36, 0.78, 0.64, 0.44, 0.7, 0.5, 0.28];

/** A live "one goes in, twelve come out" diagram. Purely illustrative, labelled as such. */
export function SignalMap() {
  return (
    <div
      className="signal-card"
      role="img"
      aria-label="Signal map: one stereo mix enters DeFormer and comes out as twelve colored stems — drums, bass, vocals, piano, acoustic guitar, electric guitar, wind, pitched percussion, keys, sitar, SFX and strings."
    >
      <div className="signal-top">
        <span className="signal-kicker">Signal map</span>
        <span className="signal-live"><i aria-hidden="true" />1 in · 12 out</span>
      </div>

      <div className="signal-input">
        <div className="signal-input-head">
          <span>Input</span>
          <span className="mono">STEREO · 44.1 kHz · 4s WINDOWS</span>
        </div>
        <div className="signal-wave" aria-hidden="true">
          {INPUT_BARS.map((height, index) => (
            <i key={index} style={{ height: `${Math.round(height * 100)}%`, animationDelay: `${(index % 11) * -0.18}s` }} />
          ))}
        </div>
      </div>

      <div className="signal-core">
        <BrandMark size={40} />
        <div className="signal-core-copy">
          <strong>DeFormer</strong>
          <span>shared latent space · one forward pass</span>
        </div>
        <span className="signal-core-tag">12 streams</span>
      </div>

      <div className="signal-outputs">
        {STEM_LIST.map((stem, index) => {
          const Icon = stem.icon;
          return (
            <div key={stem.name} className="signal-stem" style={{ '--stem': stem.color, '--delay': `${(index * 0.14) % 1.4}s` } as CSSProperties}>
              <span className="signal-stem-dot" aria-hidden="true" />
              <Icon size={13} aria-hidden="true" />
              <span className="signal-stem-name">{stem.label}</span>
              <span className="signal-mini" aria-hidden="true"><i /><i /><i /></span>
            </div>
          );
        })}
      </div>

      <div className="signal-foot">
        <span>one finished mix</span>
        <span className="signal-foot-line" aria-hidden="true" />
        <span>twelve playable parts</span>
      </div>
    </div>
  );
}
