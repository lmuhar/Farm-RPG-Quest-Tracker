import { BORGEN_SHOP_NAMES, toStock } from './borgenShop';
import type { AppState } from './types';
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

const MAX_NAME_LENGTH = 100;
const MAX_COUNT = 1e12;

function isItemName(name: string): boolean {
  return name.trim().length > 0 && name.length <= MAX_NAME_LENGTH && name !== '__proto__';
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= MAX_COUNT;
}

// Item name → whole-number count, keeping only well-formed entries. Null if the
// value isn't an object or no entry is usable.
function toCounts(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null;
  const counts: Record<string, number> = {};
  for (const [name, n] of Object.entries(value)) {
    if (isItemName(name) && isCount(n)) counts[name] = n;
  }
  return Object.keys(counts).length > 0 ? counts : null;
}

function toBorgen(value: unknown): BorgenShopCapture | null {
  if (!isPlainObject(value)) return null;
  const { shop, currency, items, balance } = value;
  if (shop !== 'mercantile' && shop !== 'camp') return null;
  if (typeof currency !== 'string' || currency.length > MAX_NAME_LENGTH) return null;
  if (!Array.isArray(items)) return null;
  const kept = items.filter((i): i is { item: string; price: number } =>
    isPlainObject(i) && typeof i.item === 'string' && isItemName(i.item) && isCount(i.price))
    .map(({ item, price }) => ({ item, price }));
  if (kept.length !== items.length) return null;
  const capture: BorgenShopCapture = { shop, currency, items: kept };
  if (isCount(balance)) capture.balance = balance;
  return capture;
}

// What a sync payload would change, one line per kind of data, for the user
// to confirm before it's applied. Empty if there's nothing to apply.
export function describeSyncPayload(payload: SyncPayload): string[] {
  const lines: string[] = [];
  const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
  if (payload.inventory) {
    lines.push(`Replace your inventory with ${plural(Object.keys(payload.inventory).length, 'item')}`);
  }
  const masteryItems = new Set([
    ...Object.keys(payload.masteryLevels ?? {}),
    ...Object.keys(payload.masteryProgress ?? {}),
  ]);
  if (masteryItems.size > 0) lines.push(`Update mastery for ${plural(masteryItems.size, 'item')}`);
  if (payload.borgen) {
    lines.push(`Replace ${BORGEN_SHOP_NAMES[payload.borgen.shop]} stock with ${plural(payload.borgen.items.length, 'item')}`);
  }
  return lines;
}

export function hasSyncData(payload: SyncPayload): boolean {
  return describeSyncPayload(payload).length > 0;
}

// Read a bookmarklet hash-sync payload (#sync-…=<json>) into the tab to open
// and the data to apply.
export function parseSyncHash(hash: string): SyncHashResult | null {
  if (hash.startsWith('#sync-inv=')) {
    const parsed = parseJson(hash.slice('#sync-inv='.length));
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'inventory', inventory: toCounts(parsed) };
  }

  if (hash.startsWith('#sync-borgen=')) {
    const parsed = parseJson(hash.slice('#sync-borgen='.length));
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'settings', borgen: toBorgen(parsed) };
  }

  if (hash.startsWith('#sync-masteries=')) {
    const parsed = parseJson(hash.slice('#sync-masteries='.length));
    let masteryLevels: Record<string, number> | null = null;
    let masteryProgress: Record<string, number> | null = null;
    if (isPlainObject(parsed)) {
      if ('levels' in parsed && 'progress' in parsed) {
        // New format: {levels: {item: tier}, progress: {item: count}}
        masteryLevels = toCounts(parsed.levels);
        masteryProgress = toCounts(parsed.progress);
      } else {
        // Old format: {item: tier}
        masteryLevels = toCounts(parsed);
      }
    }
    return { ...EMPTY_SYNC_PAYLOAD, tab: 'milestones', masteryLevels, masteryProgress };
  }

  return null;
}

// The store update a confirmed sync makes. Inventory and a Borgen shop's stock
// are replaced (an item missing from the inventory means its count dropped to
// 0); masteries are merged, as the bookmarklet only sees tracked items.
export function syncPatch(
  payload: SyncPayload,
  current: Pick<AppState, 'masteryLevels' | 'masteryProgress'>,
): Partial<AppState> {
  const patch: Partial<AppState> = {};
  if (payload.inventory) patch.inventory = payload.inventory;
  if (payload.masteryLevels) patch.masteryLevels = { ...current.masteryLevels, ...payload.masteryLevels };
  if (payload.masteryProgress) patch.masteryProgress = { ...current.masteryProgress, ...payload.masteryProgress };
  if (payload.borgen) patch.borgenShops = { [payload.borgen.shop]: toStock(payload.borgen) };
  return patch;
}
