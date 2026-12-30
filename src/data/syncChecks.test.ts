import { describe, expect, it } from 'vitest';
import {
  assertFewMissing, assertNoShrink, assertPageShape, entryCount, isStaleItemList, pageList,
  parseItemNames, placeholderNames, refreshedItemList,
} from './syncChecks';

describe('parseItemNames', () => {
  it('returns the item names in a list', () => {
    expect(parseItemNames('5x Drum; 10x Yellow Perch', 'q')).toEqual(['Drum', 'Yellow Perch']);
  });

  it('returns nothing for "None" or an empty list', () => {
    expect(parseItemNames('None', 'q')).toEqual([]);
    expect(parseItemNames('', 'q')).toEqual([]);
  });

  it('throws on an entry it cannot parse instead of dropping it', () => {
    expect(() => parseItemNames('5x Drum; Perch', 'quest 1 "Fish"')).toThrow(
      'quest 1 "Fish": can\'t parse item entry "Perch" in "5x Drum; Perch"',
    );
  });
});

describe('isStaleItemList', () => {
  it('is true for empty lists and placeholders', () => {
    expect(isStaleItemList('')).toBe(true);
    expect(isStaleItemList('1x Unknown(1506); 50x Corn')).toBe(true);
  });

  it('is false for real lists', () => {
    expect(isStaleItemList('None')).toBe(false);
    expect(isStaleItemList('1x Valve')).toBe(false);
  });
});

describe('refreshedItemList', () => {
  it('replaces a stale list with buddy.farm\'s', () => {
    expect(refreshedItemList('1x Unknown(1506); 50x Corn', '1x Valve; 50x Corn')).toBe('1x Valve; 50x Corn');
    expect(refreshedItemList('', 'None')).toBe('None');
  });

  it('keeps a good list even when buddy.farm differs', () => {
    expect(refreshedItemList('1x Valve', '2x Valve')).toBe('1x Valve');
  });

  it('keeps the stale list when buddy.farm has no page or still has a placeholder', () => {
    expect(refreshedItemList('', undefined)).toBe('');
    expect(refreshedItemList('1x Unknown(1506)', '1x Unknown(1506)')).toBe('1x Unknown(1506)');
  });
});

describe('assertFewMissing', () => {
  it('allows a few missing pages', () => {
    expect(() => assertFewMissing('item', ['A', 'B'], 100)).not.toThrow();
    expect(() => assertFewMissing('item', Array(10).fill('A'), 20)).not.toThrow();
  });

  it('allows a share of a large total', () => {
    expect(() => assertFewMissing('quest', Array(50).fill('Q'), 2600)).not.toThrow();
  });

  it('throws when too many are missing, listing the first ones', () => {
    const missing = Array.from({ length: 20 }, (_, i) => `Item ${i}`);
    expect(() => assertFewMissing('item', missing, 100)).toThrow(
      /^20 of 100 item pages are missing on buddy.farm \(allowed 10\), .*Item 0, .*Item 14, …$/,
    );
    expect(() => assertFewMissing('item', missing.slice(0, 3), 100, { few: 2, share: 0 })).toThrow(/Item 2$/);
  });
});

describe('entryCount', () => {
  it('counts array items and object keys', () => {
    expect(entryCount([1, 2])).toBe(2);
    expect(entryCount({ a: 1 })).toBe(1);
    expect(entryCount(null)).toBe(0);
    expect(entryCount('x')).toBe(0);
  });
});

describe('assertNoShrink', () => {
  const obj = (n: number) => Object.fromEntries(Array.from({ length: n }, (_, i) => [`k${i}`, i]));

  it('allows growth and small losses', () => {
    expect(() => assertNoShrink('a.json', obj(100), obj(120))).not.toThrow();
    expect(() => assertNoShrink('a.json', obj(100), obj(95))).not.toThrow();
  });

  it('allows anything when there was nothing before', () => {
    expect(() => assertNoShrink('a.json', {}, {})).not.toThrow();
  });

  it('throws when more than the allowed share is lost', () => {
    expect(() => assertNoShrink('a.json', obj(100), obj(94))).toThrow(
      'a.json would shrink from 100 to 94 entries (more than 5%)',
    );
    expect(() => assertNoShrink('t.json', [1, 2], [1], 0)).toThrow('t.json would shrink from 2 to 1 entries (more than 0%)');
    expect(() => assertNoShrink('q.json', [1, 2], [], 0.05, 'quests with a towerLv')).toThrow(
      'q.json would shrink from 2 to 0 quests with a towerLv',
    );
  });
});

describe('pageList', () => {
  it('returns the list at the path', () => {
    expect(pageList({ data: { farmrpg: { quests: [1] } } }, ['data', 'farmrpg', 'quests'], 'quests')).toEqual([1]);
  });

  it('throws a clear error when the path is missing or not a list', () => {
    const msg = 'buddy.farm schema changed: q/x has no data.farmrpg.quests list';
    expect(() => pageList({ data: {} }, ['data', 'farmrpg', 'quests'], 'q/x')).toThrow(msg);
    expect(() => pageList(null, ['data', 'farmrpg', 'quests'], 'q/x')).toThrow(msg);
    expect(() => pageList({ data: { farmrpg: { quests: {} } } }, ['data', 'farmrpg', 'quests'], 'q/x')).toThrow(msg);
  });
});

describe('assertPageShape', () => {
  it('accepts an entry with a name and every list', () => {
    expect(() => assertPageShape({ name: 'Drum', a: [], b: [] }, ['a', 'b'], 'i/drum')).not.toThrow();
  });

  it('throws when the name is missing', () => {
    expect(() => assertPageShape({ a: [] }, ['a'], 'i/drum')).toThrow('buddy.farm schema changed: i/drum has no name');
    expect(() => assertPageShape(null, ['a'], 'i/drum')).toThrow('i/drum has no name');
    expect(() => assertPageShape('Drum', ['a'], 'i/drum')).toThrow('i/drum has no name');
  });

  it('names the fields that are missing, allowing null', () => {
    expect(() => assertPageShape({ name: 'Q', pred: null, requiredTowerLevel: 0 }, [], 'q/q', ['pred', 'requiredTowerLevel'])).not.toThrow();
    expect(() => assertPageShape({ name: 'Q', requiredTowerLevel: 0 }, [], 'q/q', ['pred', 'requiredTowerLevel'])).toThrow(
      'buddy.farm schema changed: q/q has no pred field',
    );
  });

  it('names the lists that are missing', () => {
    expect(() => assertPageShape({ name: 'Drum', a: null }, ['a', 'b'], 'i/drum')).toThrow(
      'buddy.farm schema changed: i/drum has no a, b list',
    );
  });
});

describe('placeholderNames', () => {
  it('returns each placeholder once, sorted', () => {
    expect(placeholderNames(['Valve', 'Unknown(9)', 'Unknown(1)', 'Unknown(9)'])).toEqual(['Unknown(1)', 'Unknown(9)']);
    expect(placeholderNames(['Valve'])).toEqual([]);
  });
});
