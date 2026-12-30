import { describe, it, expect } from 'vitest';
import { parseBorgenShop } from './borgenShop';
import { parseSyncHash, describeSyncPayload, hasSyncData, syncPatch, EMPTY_SYNC_PAYLOAD } from './syncHash';

function hashFor(prefix: string, payload: unknown): string {
  return `#${prefix}=${encodeURIComponent(JSON.stringify(payload))}`;
}

describe('parseSyncHash', () => {
  it('opens Milestone Plan with levels and progress for a mastery sync', () => {
    const result = parseSyncHash(hashFor('sync-masteries', {
      levels: { Wood: 1, Stone: 2 },
      progress: { Wood: 12000, Stone: 150000 },
    }));
    expect(result).toEqual({
      tab: 'milestones',
      inventory: null,
      masteryLevels: { Wood: 1, Stone: 2 },
      masteryProgress: { Wood: 12000, Stone: 150000 },
      borgen: null,
    });
  });

  it('reads the old mastery format (levels only, no progress)', () => {
    const result = parseSyncHash(hashFor('sync-masteries', { Wood: 3, Stone: 1 }));
    expect(result?.tab).toBe('milestones');
    expect(result?.masteryLevels).toEqual({ Wood: 3, Stone: 1 });
    expect(result?.masteryProgress).toBeNull();
  });

  it('still opens Milestone Plan, with no data, when the mastery JSON is malformed', () => {
    expect(parseSyncHash('#sync-masteries=%7Bnot-json')).toEqual({
      tab: 'milestones',
      inventory: null,
      masteryLevels: null,
      masteryProgress: null,
      borgen: null,
    });
    expect(parseSyncHash(hashFor('sync-masteries', [1, 2]))?.masteryLevels).toBeNull();
  });

  it('opens Inventory with the counts for an inventory sync', () => {
    const result = parseSyncHash(hashFor('sync-inv', { Wood: 500, Stone: 20 }));
    expect(result).toEqual({
      tab: 'inventory',
      inventory: { Wood: 500, Stone: 20 },
      masteryLevels: null,
      masteryProgress: null,
      borgen: null,
    });
  });

  it('opens Settings with the shop capture for a Borgen sync', () => {
    const capture = { shop: 'camp', currency: 'Ancient Coins', items: [{ item: 'Magic Bean', price: 25 }] };
    const result = parseSyncHash(hashFor('sync-borgen', capture));
    expect(result?.tab).toBe('settings');
    expect(result?.borgen).toEqual(capture);
    expect(result?.inventory).toBeNull();
  });

  it('ignores a Borgen capture from an unknown shop', () => {
    const result = parseSyncHash(hashFor('sync-borgen', { shop: 'elsewhere', items: [] }));
    expect(result?.tab).toBe('settings');
    expect(result?.borgen).toBeNull();
  });

  it('accepts what the Borgen bookmarklet parser produces', () => {
    const capture = parseBorgenShop('Take a look\nMagic Bean\nA bean\n− + +MAX\n25 Borgen Bucks\nYou currently have 1,200 Borgen Bucks');
    expect(capture).not.toBeNull();
    expect(parseSyncHash(hashFor('sync-borgen', capture))?.borgen).toEqual(capture);
  });

  it('keeps a Borgen balance only when it is a whole number', () => {
    const items = [{ item: 'Magic Bean', price: 25, extra: true }];
    expect(parseSyncHash(hashFor('sync-borgen', { shop: 'mercantile', currency: 'Borgen Bucks', items, balance: 40 }))?.borgen)
      .toEqual({ shop: 'mercantile', currency: 'Borgen Bucks', items: [{ item: 'Magic Bean', price: 25 }], balance: 40 });
    expect(parseSyncHash(hashFor('sync-borgen', { shop: 'mercantile', currency: 'Borgen Bucks', items, balance: 'lots' }))?.borgen)
      .toEqual({ shop: 'mercantile', currency: 'Borgen Bucks', items: [{ item: 'Magic Bean', price: 25 }] });
  });

  it('ignores a Borgen capture with a bad currency or bad items', () => {
    const borgen = (v: unknown) => parseSyncHash(hashFor('sync-borgen', v))?.borgen;
    const item = { item: 'Magic Bean', price: 25 };
    expect(borgen({ shop: 'camp', items: [item] })).toBeNull();
    expect(borgen({ shop: 'camp', currency: 'x'.repeat(101), items: [item] })).toBeNull();
    expect(borgen({ shop: 'camp', currency: 'Ancient Coins', items: 'none' })).toBeNull();
    expect(borgen({ shop: 'camp', currency: 'Ancient Coins', items: [item, { item: 'Gem', price: -1 }] })).toBeNull();
    expect(borgen({ shop: 'camp', currency: 'Ancient Coins', items: [item, { item: 7, price: 1 }] })).toBeNull();
    expect(borgen({ shop: 'camp', currency: 'Ancient Coins', items: [item, 'Gem'] })).toBeNull();
    expect(borgen([item])).toBeNull();
  });

  it('keeps only inventory entries with a sensible name and a whole, non-negative count', () => {
    const result = parseSyncHash(hashFor('sync-inv', {
      Wood: 500, Stone: 0, Fraction: 1.5, Negative: -3, Text: '12', Huge: 1e13, Nothing: null,
      '': 4, '   ': 4, ['x'.repeat(101)]: 4, ['y'.repeat(100)]: 4,
    }));
    expect(result?.inventory).toEqual({ Wood: 500, Stone: 0, ['y'.repeat(100)]: 4 });
  });

  it('drops a __proto__ entry from the counts', () => {
    const result = parseSyncHash('#sync-inv=' + encodeURIComponent('{"__proto__":5,"Wood":1}'));
    expect(result?.inventory).toEqual({ Wood: 1 });
    expect(Object.getPrototypeOf(result?.inventory)).toBe(Object.prototype);
  });

  it('gives no inventory when no entry is usable', () => {
    expect(parseSyncHash(hashFor('sync-inv', { Wood: 'lots' }))?.inventory).toBeNull();
    expect(parseSyncHash(hashFor('sync-inv', {}))?.inventory).toBeNull();
    expect(parseSyncHash(hashFor('sync-inv', [1]))?.inventory).toBeNull();
  });

  it('checks mastery levels and progress the same way', () => {
    const result = parseSyncHash(hashFor('sync-masteries', {
      levels: { Wood: 1, Bad: 'x' }, progress: 'nope',
    }));
    expect(result?.masteryLevels).toEqual({ Wood: 1 });
    expect(result?.masteryProgress).toBeNull();
  });

  it('does nothing when there is no sync hash', () => {
    expect(parseSyncHash('')).toBeNull();
    expect(parseSyncHash('#settings')).toBeNull();
    expect(parseSyncHash('#sync-unknown=%7B%7D')).toBeNull();
  });
});

describe('describeSyncPayload', () => {
  it('lists each kind of data the sync would change', () => {
    expect(describeSyncPayload({
      inventory: { Wood: 1, Stone: 2 },
      masteryLevels: { Wood: 1 },
      masteryProgress: { Wood: 12000, Iron: 5 },
      borgen: { shop: 'camp', currency: 'Ancient Coins', items: [{ item: 'Gem', price: 1 }] },
    })).toEqual([
      'Replace your inventory with 2 items',
      'Update mastery for 2 items',
      "Replace Borgen's Camp stock with 1 item",
    ]);
  });

  it('formats large counts and the singular', () => {
    const inventory = Object.fromEntries(Array.from({ length: 1200 }, (_, i) => [`Item ${i}`, 1]));
    expect(describeSyncPayload({ ...EMPTY_SYNC_PAYLOAD, inventory })).toEqual(['Replace your inventory with 1,200 items']);
    expect(describeSyncPayload({ ...EMPTY_SYNC_PAYLOAD, masteryProgress: { Wood: 1 } })).toEqual(['Update mastery for 1 item']);
  });

  it('is empty, and hasSyncData false, when there is nothing to apply', () => {
    expect(describeSyncPayload(EMPTY_SYNC_PAYLOAD)).toEqual([]);
    expect(hasSyncData(EMPTY_SYNC_PAYLOAD)).toBe(false);
    expect(hasSyncData({ ...EMPTY_SYNC_PAYLOAD, inventory: { Wood: 1 } })).toBe(true);
  });
});

describe('syncPatch', () => {
  const current = { masteryLevels: { Wood: 1, Stone: 2 }, masteryProgress: { Wood: 10000 } };

  it('replaces the inventory and merges masteries', () => {
    expect(syncPatch({
      ...EMPTY_SYNC_PAYLOAD,
      inventory: { Wood: 5 },
      masteryLevels: { Wood: 2 },
      masteryProgress: { Iron: 3 },
    }, current)).toEqual({
      inventory: { Wood: 5 },
      masteryLevels: { Wood: 2, Stone: 2 },
      masteryProgress: { Wood: 10000, Iron: 3 },
    });
  });

  it('stores a Borgen capture under its shop with a capture time', () => {
    const patch = syncPatch({
      ...EMPTY_SYNC_PAYLOAD,
      borgen: { shop: 'mercantile', currency: 'Borgen Bucks', items: [{ item: 'Gem', price: 1 }], balance: 9 },
    }, current);
    expect(Object.keys(patch)).toEqual(['borgenShops']);
    expect(patch.borgenShops?.mercantile).toMatchObject({ items: [{ item: 'Gem', price: 1 }], currency: 'Borgen Bucks', balance: 9 });
    expect(typeof patch.borgenShops?.mercantile?.capturedAt).toBe('string');
  });

  it('changes nothing for an empty payload', () => {
    expect(syncPatch(EMPTY_SYNC_PAYLOAD, current)).toEqual({});
  });
});
