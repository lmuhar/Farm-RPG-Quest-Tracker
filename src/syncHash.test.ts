import { describe, it, expect } from 'vitest';
import { parseSyncHash } from './syncHash';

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
    const capture = { shop: 'camp', items: [{ name: 'Magic Bean', price: 25 }] };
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

  it('does nothing when there is no sync hash', () => {
    expect(parseSyncHash('')).toBeNull();
    expect(parseSyncHash('#settings')).toBeNull();
    expect(parseSyncHash('#sync-unknown=%7B%7D')).toBeNull();
  });
});
