import { useEffect } from 'react';
import { ArrowRight, ServerCog, Sparkles, X } from 'lucide-react';
import { EngineSetup, type EngineSetupProps } from './EngineSetup';

interface Props extends EngineSetupProps {
  open: boolean;
  onClose: () => void;
  onOpenDemo: () => void;
  onOpenModels: () => void;
}

/** Celadon hardware dialog used when a separation needs the local engine to be started. */
export function EngineModal({ open, onClose, onOpenDemo, onOpenModels, ...setup }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div
      className="scrim is-open"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section className="dialog engine-dialog" role="dialog" aria-modal="true" aria-labelledby="engine-modal-title">
        <div className="dialog-head">
          <div>
            <div className="kicker">
              <ServerCog size={12} aria-hidden="true" /> Local engine — setup
            </div>
            <h2 id="engine-modal-title">Start the local engine.</h2>
            <p>Your song is ready to go — it just needs DeFormer running on this machine. One setup, then everything stays local.</p>
          </div>
          <button type="button" className="dialog-close" onClick={onClose} aria-label="Close engine setup" autoFocus>
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="dialog-well engine-modal-well">
          <EngineSetup {...setup} />
        </div>

        <div className="dialog-foot">
          <button
            type="button"
            className="hkey"
            onClick={() => {
              onClose();
              onOpenModels();
            }}
          >
            Open the Engine panel <ArrowRight size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="hkey signal"
            onClick={() => {
              onClose();
              onOpenDemo();
            }}
          >
            <Sparkles size={15} aria-hidden="true" /> Try the demo instead
          </button>
        </div>
      </section>
    </div>
  );
}
