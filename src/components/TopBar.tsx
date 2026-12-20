import { Upload } from 'lucide-react';
import { BrandMark } from './BrandMark';
import { EngineStatusPill, type EngineState } from './EngineStatusPill';
import { SideRail } from './SideRail';
import type { EngineHealth, ViewId } from '../types';

interface Props {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  onImport: () => void;
  engineState: EngineState;
  engineStarting: boolean;
  health: EngineHealth | null;
  hasSession: boolean;
  hasProcessing: boolean;
}

export function TopBar({ view, onNavigate, onImport, engineState, engineStarting, health, hasSession, hasProcessing }: Props) {
  const pillState = engineStarting ? 'starting' : engineState;
  return (
    <header className="topbar">
      <div className="topbar-inner">
        <button type="button" className="brand" onClick={() => onNavigate('studio')} aria-label="DeFormer Studio — go to Studio">
          <BrandMark size={34} />
          <span className="brand-word">
            <span className="brand-name">DeFormer</span>
            <span className="brand-sub">Studio</span>
          </span>
        </button>
        <SideRail view={view} onNavigate={onNavigate} hasSession={hasSession} hasProcessing={hasProcessing} />
        <div className="topbar-actions">
          <button
            type="button"
            className="engine-pill-btn"
            onClick={() => onNavigate('models')}
            title="Engine status — open Engine & models"
            aria-label={`Engine status: ${pillState}. Open Engine and models.`}
          >
            <EngineStatusPill state={pillState} health={health} />
          </button>
          <button type="button" className="btn btn-primary btn-sm topbar-import" onClick={onImport} aria-label="Import audio">
            <Upload size={15} />
            <span>Import audio</span>
          </button>
        </div>
      </div>
    </header>
  );
}
