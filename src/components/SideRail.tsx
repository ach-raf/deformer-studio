import { BookOpen, Cpu, HardDrive, Library, SlidersHorizontal } from 'lucide-react';
import { cx } from '../lib/format';
import type { ViewId } from '../types';

interface Props {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  hasSession: boolean;
  hasProcessing: boolean;
}

const ITEMS: Array<{ id: ViewId; label: string; hint: string; icon: typeof SlidersHorizontal }> = [
  { id: 'studio', label: 'Studio', hint: 'Import, mix & practise', icon: SlidersHorizontal },
  { id: 'library', label: 'Library', hint: 'Finished separations', icon: Library },
  { id: 'models', label: 'Models', hint: 'Engine & checkpoints', icon: Cpu },
  { id: 'guide', label: 'Field guide', hint: 'How everything works', icon: BookOpen },
];

export function SideRail({ view, onNavigate, hasSession, hasProcessing }: Props) {
  return (
    <nav className="rail" aria-label="Main navigation">
      <div className="rail-section-label">Workspace</div>
      <ul className="rail-list">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={cx('rail-item', active && 'is-active')}
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.hint}
              >
                <span className="rail-icon">
                  <Icon size={18} />
                  {item.id === 'studio' && (hasSession || hasProcessing) ? <span className="rail-status-dot" aria-hidden="true" /> : null}
                </span>
                <span className="rail-copy">
                  <span className="rail-label">{item.label}</span>
                  <span className="rail-hint">{item.hint}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="rail-foot">
        <div className="rail-note">
          <HardDrive size={16} />
          <div>
            <strong>Local by design</strong>
            <span>Audio never leaves your machine in local mode.</span>
          </div>
        </div>
        <p className="rail-version">v0.1.0 · 12-stem workstation</p>
      </div>
    </nav>
  );
}
