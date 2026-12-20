import { useEffect } from 'react';
import { X, Sparkles, ArrowRight, ServerCog } from 'lucide-react';
import { EngineSetup, type EngineSetupProps } from './EngineSetup';

interface Props extends EngineSetupProps {
  open: boolean;
  onClose: () => void;
  onOpenDemo: () => void;
  onOpenModels: () => void;
}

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
    <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="modal modal-engine" role="dialog" aria-modal="true" aria-labelledby="engine-modal-title">
        <header className="modal-head">
          <div>
            <span className="eyebrow-sm"><ServerCog size={14} /> Local engine</span>
            <h2 id="engine-modal-title">Start the local engine.</h2>
            <p>Your song is ready to go — it just needs DeFormer running on this machine. One setup, then everything stays local.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close engine setup" autoFocus>
            <X size={18} />
          </button>
        </header>
        <div className="modal-body">
          <EngineSetup {...setup} />
        </div>
        <footer className="modal-foot">
          <button type="button" className="btn btn-ghost" onClick={() => { onClose(); onOpenModels(); }}>
            Open Engine &amp; models <ArrowRight size={15} />
          </button>
          <button type="button" className="btn btn-secondary" onClick={() => { onClose(); onOpenDemo(); }}>
            <Sparkles size={15} /> Try the demo session instead
          </button>
        </footer>
      </section>
    </div>
  );
}
