import { BookOpen, Cpu, Library, SlidersHorizontal } from 'lucide-react';
import { cx } from '../lib/format';
import type { ViewId } from '../types';

interface Props {
  view: ViewId;
  onNavigate: (view: ViewId) => void;
  hasSession: boolean;
  hasProcessing: boolean;
}

const ITEMS: Array<{ id: ViewId; label: string; hint: string; num: string; icon: typeof SlidersHorizontal }> = [
  { id: 'studio', label: 'Studio', hint: 'Import, mix & practise', num: '01', icon: SlidersHorizontal },
  { id: 'library', label: 'Library', hint: 'Finished separations', num: '02', icon: Library },
  { id: 'models', label: 'Models', hint: 'Engine & checkpoints', num: '03', icon: Cpu },
  { id: 'guide', label: 'Field guide', hint: 'How everything works', num: '04', icon: BookOpen },
];

export function SideRail({ view, onNavigate, hasSession, hasProcessing }: Props) {
  return (
    <nav className="mainnav" aria-label="Main navigation">
      <ul className="mainnav-list">
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = view === item.id;
          return (
            <li key={item.id}>
              <button
                type="button"
                className={cx('nav-item', active && 'is-active')}
                onClick={() => onNavigate(item.id)}
                aria-current={active ? 'page' : undefined}
                title={item.hint}
              >
                <span className="nav-num" aria-hidden="true">{item.num}</span>
                <span className="nav-icon" aria-hidden="true">
                  <Icon size={15} />
                  {item.id === 'studio' && (hasSession || hasProcessing) ? <span className="nav-status-dot" /> : null}
                </span>
                <span className="nav-label">{item.label}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
