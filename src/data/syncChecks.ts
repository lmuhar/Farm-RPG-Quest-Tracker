// Guards for `scripts/sync-buddyfarm.mjs`, so a broken scrape fails the run
// loudly instead of quietly dropping or freezing game data. Plain functions
// with no imports beyond schemas.ts: the sync script loads this file with
// Node's type stripping.
import { isPlaceholderName } from './schemas.ts';

// Item names in a quest item list ("5x Drum; 1x Valve", or "None"). Throws on
// an entry that doesn't parse rather than skipping it.
export function parseItemNames(list: string, context: string): string[] {
  if (list === 'None' || list === '') return [];
  return list.split('; ').map((entry) => {
    const m = entry.match(/^\d+x (.+)$/);
    if (!m) throw new Error(`${context}: can't parse item entry "${entry}" in "${list}"`);
    return m[1];
  });
}

// An item list from an earlier sync that's worth replacing: empty, or with a
// placeholder name buddy.farm hadn't filled in yet.
export const isStaleItemList = (list: string): boolean => list === '' || isPlaceholderName(list);

// The item list to keep for an existing quest. Other quest fields are never
// refreshed, but a stale list is replaced once buddy.farm has a real one.
export function refreshedItemList(local: string, upstream: string | undefined): string {
  if (upstream === undefined || !isStaleItemList(local) || isPlaceholderName(upstream)) return local;
  return upstream;
}

// Too many pages missing usually means buddy.farm changed its URLs, not that
// that many items or quests were removed. Allows a few (renamed or hand-added
// items), or `share` of the total, whichever is more.
export function assertFewMissing(what: string, missing: string[], total: number, { few = 10, share = 0.02 } = {}): void {
  const allowed = Math.max(few, Math.floor(total * share));
  if (missing.length <= allowed) return;
  const shown = missing.slice(0, 15).join(', ');
  throw new Error(
    `${missing.length} of ${total} ${what} pages are missing on buddy.farm (allowed ${allowed}), ` +
      `so its URLs or data may have changed: ${shown}${missing.length > 15 ? ', …' : ''}`,
  );
}

export const entryCount = (data: unknown): number =>
  Array.isArray(data) ? data.length : data && typeof data === 'object' ? Object.keys(data).length : 0;

// A regenerated file that loses more than `maxLoss` of its entries means a
// partial scrape, so the run stops before writing it.
// `what` names the entries, e.g. "quests with a towerLv".
export function assertNoShrink(file: string, before: unknown, after: unknown, maxLoss = 0.05, what = 'entries'): void {
  const was = entryCount(before);
  const now = entryCount(after);
  if (was === 0 || now >= was * (1 - maxLoss)) return;
  throw new Error(
    `${file} would shrink from ${was} to ${now} ${what} (more than ${Math.round(maxLoss * 100)}%), ` +
      'so buddy.farm probably returned partial data. Nothing was written for it.',
  );
}

// Walks `path` into a buddy.farm page result and returns the list there, or
// throws a clear "schema changed" error instead of a TypeError further on.
export function pageList(result: unknown, path: string[], page: string): unknown[] {
  let node: unknown = result;
  for (const key of path) {
    node = node && typeof node === 'object' ? (node as Record<string, unknown>)[key] : undefined;
  }
  if (!Array.isArray(node)) throw new Error(`buddy.farm schema changed: ${page} has no ${path.join('.')} list`);
  return node;
}

// Fields of an item page that the sync reads.
export const ITEM_LIST_FIELDS = [
  'dropRatesItems', 'recipeItems', 'npcRewards', 'wishingWellOutputItems', 'templeRewardItems',
  'exchangeCenterOutputs', 'skillLevelRewards', 'quizRewards', 'passwordItems', 'cardsTrades', 'rewardForQuests',
  'towerRewards', 'communityCenterOutputs', 'locksmithOutputItems',
] as const;

// Fields of a quest page that the sync reads.
export const QUEST_LIST_FIELDS = ['requiredItems', 'rewardItems'] as const;
// Quest page fields that may be null but must be there: if buddy.farm renamed
// one, every quest would quietly lose its Tower level or prerequisite.
export const QUEST_FIELDS = ['requiredTowerLevel', 'pred'] as const;

// Checks a page entry has a name, each of `lists` as an array, and each of
// `fields` present (null allowed).
export function assertPageShape(entry: unknown, lists: readonly string[], page: string, fields: readonly string[] = []): void {
  const obj = entry as Record<string, unknown> | null;
  if (!obj || typeof obj !== 'object' || typeof obj.name !== 'string') {
    throw new Error(`buddy.farm schema changed: ${page} has no name`);
  }
  const bad = lists.filter((f) => !Array.isArray(obj[f]));
  if (bad.length) throw new Error(`buddy.farm schema changed: ${page} has no ${bad.join(', ')} list`);
  const absent = fields.filter((f) => !(f in obj));
  if (absent.length) throw new Error(`buddy.farm schema changed: ${page} has no ${absent.join(', ')} field`);
}

// Item names on buddy.farm pages that are still placeholders.
export function placeholderNames(names: Iterable<string>): string[] {
  return [...new Set([...names].filter(isPlaceholderName))].sort();
}
