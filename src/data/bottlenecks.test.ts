import { describe, expect, it } from 'vitest';
import { findTowerLevel, isFarmableItem, PET_ONLY_ITEMS, RARE_ITEMS, WISHING_WELL_SOURCES } from './bottlenecks';
import towerLevels from './tower-levels.json';
import itemLocations from './item-locations.json';
import masteries from './masteries.json';
import wishingWell from './wishing-well.json';

const rows = towerLevels as { level: number; items: { item: string; quantity: number }[] }[];

describe('findTowerLevel', () => {
  const row = rows.find((r) => r.level > 1 && r.items.length > 0)!;
  const item = row.items[0].item;

  it('finds the next level that asks for an item and how far away it is', () => {
    const found = findTowerLevel(item, row.level - 1);
    expect(found).toBeDefined();
    expect(found!.levelsAway).toBe(found!.level - (row.level - 1));
    expect(found!.level).toBeGreaterThanOrEqual(row.level);
  });

  it('ignores the current level and anything already passed', () => {
    const later = rows.some((r) => r.level > row.level && r.level <= row.level + 10 && r.items.some((i) => i.item === item));
    const found = findTowerLevel(item, row.level);
    if (later) {
      expect(found).toBeDefined();
      expect(found!.level).toBeGreaterThan(row.level);
    } else {
      expect(found).toBeUndefined();
    }
  });

  it('respects the look-ahead window (inclusive)', () => {
    const first = rows.find((r) => r.level > 1 && r.items.some((i) => i.item === item))!;
    const current = first.level - 5;
    expect(findTowerLevel(item, current, 5)).toMatchObject({ level: first.level, levelsAway: 5 });
    const narrower = findTowerLevel(item, current, 4);
    const other = rows.find((r) => r.level > current && r.level <= current + 4 && r.items.some((i) => i.item === item));
    // Only a different, nearer row could be found inside the narrower window
    expect(narrower?.level).toBe(other?.level);
    expect(narrower?.level).not.toBe(first.level);
  });

  it('returns undefined for an unknown item or a zero window', () => {
    expect(findTowerLevel('No Such Item', 0, 1000)).toBeUndefined();
    expect(findTowerLevel(item, row.level - 1, 0)).toBeUndefined();
  });
});

describe('isFarmableItem', () => {
  const crop = (masteries as { name: string; method: string }[]).find((m) => m.method === 'farming')!.name;

  it('knows crops from masteries.json, case-insensitively', () => {
    expect(isFarmableItem(crop, [])).toBe(true);
    expect(isFarmableItem(crop.toUpperCase(), [])).toBe(true);
  });

  it('also counts any crop the player has a grow time for', () => {
    expect(isFarmableItem('Custom Weed', [{ item: 'custom weed' }])).toBe(true);
  });

  it('is false for anything else', () => {
    expect(isFarmableItem('Custom Weed', [{ item: 'Other' }])).toBe(false);
    expect(isFarmableItem('Custom Weed', [])).toBe(false);
  });
});

describe('PET_ONLY_ITEMS', () => {
  it('excludes anything that has a drop location', () => {
    const locKeys = new Set(Object.keys(itemLocations).map((k) => k.toLowerCase()));
    for (const item of PET_ONLY_ITEMS) expect(locKeys.has(item.toLowerCase())).toBe(false);
  });
});

describe('RARE_ITEMS / WISHING_WELL_SOURCES', () => {
  it('has a non-empty note for every rare item', () => {
    for (const [item, note] of RARE_ITEMS) {
      expect(item.length).toBeGreaterThan(0);
      expect(note.length).toBeGreaterThan(0);
    }
  });

  it('treats Buddystone as an Exchange Center-only rare item', () => {
    expect(RARE_ITEMS.get('Buddystone')).toMatch(/^Exchange Center only/);
  });

  it('lists Caterpillar, Ruby Scorpion, Crab Claw and Wooden Mask with where to find them', () => {
    expect(RARE_ITEMS.get('Caterpillar')).toBe('Highland Hills');
    expect(RARE_ITEMS.get('Ruby Scorpion')).toBe('Black Rock Canyon');
    expect(RARE_ITEMS.get('Crab Claw')).toBe('Emerald Beach (fishing)');
    expect(RARE_ITEMS.get('Wooden Mask')).toBe('Small Cave');
  });

  it('renames wishing-well chance to pct, one entry per item', () => {
    const src = wishingWell as Record<string, { item: string; chance: number }[]>;
    expect(WISHING_WELL_SOURCES.size).toBe(Object.keys(src).length);
    for (const [item, inputs] of Object.entries(src)) {
      expect(WISHING_WELL_SOURCES.get(item)).toEqual(inputs.map((i) => ({ item: i.item, pct: i.chance })));
    }
  });
});
