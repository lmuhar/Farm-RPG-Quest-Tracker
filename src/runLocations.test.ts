import { describe, expect, it } from 'vitest';
import { runLocations, RUN_VERB } from './runLocations';
import { itemLocations } from './data/itemSources';
import { bestRunLocation } from './questNeeds';

describe('runLocations', () => {
  const runLocationByName = new Map(runLocations.map((l) => [l.name, l]));

  it('only contains explore/fishing/mining locations, each with a verb', () => {
    expect(runLocations.length).toBeGreaterThan(0);
    for (const l of runLocations) {
      expect(['explore', 'fishing', 'mining']).toContain(l.type);
      expect(RUN_VERB[l.type]).toBeTruthy();
      expect(l.drops.length).toBeGreaterThan(0);
    }
  });

  it('is sorted by name and each location has drops sorted most-common first', () => {
    const names = runLocations.map((l) => l.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
    for (const l of runLocations) {
      const rates = l.drops.map((d) => d.rate);
      expect(rates).toEqual([...rates].sort((a, b) => a - b));
    }
  });

  it('has unique names', () => {
    expect(runLocationByName.size).toBe(runLocations.length);
    for (const l of runLocations) expect(runLocationByName.get(l.name)).toBe(l);
    expect(runLocationByName.get('Nowhere At All')).toBeUndefined();
  });

  it('includes every rated run drop from the data', () => {
    let count = 0;
    for (const [item, locs] of Object.entries(itemLocations)) {
      for (const l of locs) {
        if (!['explore', 'fishing', 'mining'].includes(l.type) || !l.rate) continue;
        count++;
        expect(runLocationByName.get(l.name)!.drops).toContainEqual({ item, rate: l.rate });
      }
    }
    expect(count).toBe(runLocations.reduce((n, l) => n + l.drops.length, 0));
  });
});

describe('bestRunLocation', () => {
  it('returns null for an item that does not drop anywhere you run', () => {
    expect(bestRunLocation('No Such Item')).toBeNull();
  });

  it('returns the location with the lowest rate across all locations', () => {
    const item = runLocations.find((l) => l.drops.length)!.drops[0].item;
    const all = runLocations.flatMap((l) => l.drops.filter((d) => d.item === item).map((d) => ({ name: l.name, type: l.type, rate: d.rate })));
    const min = Math.min(...all.map((a) => a.rate));
    const best = bestRunLocation(item)!;
    expect(best.rate).toBe(min);
    expect(all).toContainEqual(best);
  });
});
