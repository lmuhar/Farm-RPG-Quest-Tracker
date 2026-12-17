import type { BorgenShopCapture } from './borgenShop';

export type SyncTab = 'inventory' | 'milestones' | 'settings';

// The data a bookmarklet sync carries, applied once the cloud load finishes.
export interface SyncPayload {
  inventory: Record<string, number> | null;
  masteryLevels: Record<string, number> | null;
  masteryProgress: Record<string, number> | null;
  borgen: BorgenShopCapture | null;
}

export interface SyncHashResult extends SyncPayload {
  tab: SyncTab;
}

export const EMPTY_SYNC_PAYLOAD: SyncPayload = {
  inventory: null, masteryLevels: null, masteryProgress: null, borgen: null,
};

function parseJson(encoded: string): unknown {
  try {
    return JSON.parse(decodeURIComponent(encoded));
  } catch {
    return null; // malformed hash
  }
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// Read a bookmarklet hash-sync payload (#sync-…=<json>) into the tab to open
// and the data to apply.
export function parseSyncHash(hash: string): SyncHashResult | null {
  if (hash.startsWith('#sync-inv=')) {
    const parsed = parseJson(hash.slice('#sync-inv='.length));
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'inventory', inventory: isPlainObject(parsed) ? (parsed as Record<string, number>) : null };
  }

  if (hash.startsWith('#sync-borgen=')) {
    const parsed = parseJson(hash.slice('#sync-borgen='.length));
    const valid = isPlainObject(parsed)
      && (parsed.shop === 'mercantile' || parsed.shop === 'camp')
      && Array.isArray(parsed.items);
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'settings', borgen: valid ? (parsed as unknown as BorgenShopCapture) : null };
  }

  if (hash.startsWith('#sync-masteries=')) {
    const parsed = parseJson(hash.slice('#sync-masteries='.length));
    let masteryLevels: Record<string, number> | null = null;
    let masteryProgress: Record<string, number> | null = null;
    if (isPlainObject(parsed)) {
      if ('levels' in parsed && 'progress' in parsed) {
        // New format: {levels: {item: tier}, progress: {item: count}}
        masteryLevels = parsed.levels as Record<string, number>;
        masteryProgress = parsed.progress as Record<string, number>;
      } else {
        // Old format: {item: tier}
        masteryLevels = parsed as Record<string, number>;
      }
    }
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'milestones', masteryLevels, masteryProgress };
  }

  return null;
}
