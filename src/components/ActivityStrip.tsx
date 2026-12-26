import { Download, HardDriveDownload, Info, LoaderCircle, Radio } from 'lucide-react';
import type { ActivityAction, ActivityItem } from '../lib/activity';

interface Props {
  items: ActivityItem[];
  onAction: (item: ActivityItem, action: ActivityAction) => void;
}

function ActivityIcon({ kind }: { kind: ActivityItem['kind'] }) {
  if (kind === 'download') return <HardDriveDownload size={15} aria-hidden="true" />;
  if (kind === 'setup') return <Download size={15} aria-hidden="true" />;
  if (kind === 'notice') return <Info size={15} aria-hidden="true" />;
  return <LoaderCircle size={15} className="spin" aria-hidden="true" />;
}

/**
 * Persistent bottom shelf on the DM-12 device. It appears whenever the local engine is doing
 * background work — first-run setup or migration cleanup, checkpoint downloads, the one-time
 * CUDA runtime download, or a separation — and stays visible on every face so the app is never
 * a black box.
 */
export function ActivityStrip({ items, onAction }: Props) {
  if (items.length === 0) return null;
  return (
    <section className="activity-strip" aria-label="Background activity" data-activity-count={items.length}>
      <div className="activity-head">
        <Radio size={12} aria-hidden="true" />
        <span>Activity</span>
      </div>
      <div className="activity-list">
        {items.map((item) => (
          <div key={item.id} className={`activity-row is-${item.kind}`} role="group" aria-label={`${item.label}: ${item.detail}`}>
            <span className="activity-icon" aria-hidden="true">
              <ActivityIcon kind={item.kind} />
            </span>
            <div className="activity-main">
              <div className="activity-copy">
                <b>{item.label}</b>
                <span className="activity-detail">{item.detail}</span>
              </div>
              {item.kind === 'notice' ? null : (
                <div className="activity-progress">
                  {item.percent != null ? (
                    <div
                      className="activity-bar"
                      role="progressbar"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={item.percent}
                      aria-label={`${item.label} progress`}
                    >
                      <span style={{ width: `${Math.max(2, item.percent)}%` }} />
                    </div>
                  ) : (
                    <div className="activity-bar is-indeterminate" role="progressbar" aria-label={`${item.label} in progress`}>
                      <span />
                    </div>
                  )}
                  <span className="activity-pct">{item.percent != null ? `${item.percent}%` : '···'}</span>
                </div>
              )}
            </div>
            <div className="activity-actions">
              {item.actions.map((action) => (
                <button
                  key={action.kind}
                  type="button"
                  className={`activity-btn${action.kind.startsWith('cancel') ? ' is-cancel' : ''}`}
                  onClick={() => onAction(item, action)}
                >
                  {action.label}
                </button>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
