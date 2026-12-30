import { RefreshCw } from 'lucide-react';
import type { SyncPayload } from '../syncHash';
import { describeSyncPayload } from '../syncHash';

interface Props {
  payload: SyncPayload;
  onApply: () => void;
  onDiscard: () => void;
}

// Shown when the app is opened from a sync bookmarklet: says what the sync
// would change and applies it only when the user says so.
export function SyncConfirmBanner({ payload, onApply, onDiscard }: Props) {
  const lines = describeSyncPayload(payload);
  return (
    <div className="max-w-7xl mx-auto px-4 pt-4">
      <div
        role="alertdialog"
        aria-labelledby="sync-confirm-title"
        className="rounded-xl p-4 flex flex-col sm:flex-row sm:items-center gap-3"
        style={{ background: 'var(--surface-card)', border: '1px solid var(--accent-blue)' }}
      >
        <RefreshCw size={18} className="flex-shrink-0" style={{ color: 'var(--accent-blue)' }} />
        <div className="flex-1 min-w-0">
          <p id="sync-confirm-title" className="text-sm font-semibold" style={{ color: 'var(--text-primary)' }}>
            Apply data from Farm RPG?
          </p>
          <ul className="text-xs mt-1 space-y-0.5" style={{ color: 'var(--text-secondary)' }}>
            {lines.map((l) => <li key={l}>{l}</li>)}
          </ul>
          <p className="text-xs mt-1" style={{ color: 'var(--text-muted)' }}>
            Apply it if you just synced from Farm RPG with a bookmarklet.
          </p>
        </div>
        <div className="flex gap-2 flex-shrink-0">
          <button
            onClick={onDiscard}
            className="px-3 py-1.5 rounded-lg text-sm"
            style={{ border: '1px solid var(--border-subtle)', color: 'var(--text-muted)' }}
          >
            Discard
          </button>
          <button
            onClick={onApply}
            className="px-3 py-1.5 rounded-lg text-sm font-semibold"
            style={{ background: 'var(--accent-blue)', color: 'var(--surface-app)' }}
          >
            Apply
          </button>
        </div>
      </div>
    </div>
  );
}
