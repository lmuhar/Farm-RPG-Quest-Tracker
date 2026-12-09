import { describe, expect, it } from 'vitest';
import { bestDrop, formatRate, itemLocations, itemSources, sourceHint } from './itemSources';
import { RARE_ITEMS } from './bottlenecks';

describe('formatRate', () => {
  it('keeps one decimal below 10', () => {
    expect(formatRate(2.14)).toBe('1 in 2.1');
    expect(formatRate(9.96)).toBe('1 in 10.0');
  });
  it('rounds to a whole, grouped number from 10 up', () => {
    expect(formatRate(10)).toBe('1 in 10');
    expect(formatRate(17.6)).toBe('1 in 18');
    expect(formatRate(1234.4)).toBe('1 in 1,234');
  });
});

describe('bestDrop', () => {
  // Real data: an item with at least two locations of one type that have different rates
  const multi = Object.entries(itemLocations).find(([, locs]) => {
    for (const type of new Set(locs.map((l) => l.type))) {
      const rates = new Set(locs.filter((l) => l.type === type && l.rate).map((l) => l.rate));
      if (rates.size >= 2) return true;
    }
    return false;
  });

  it('picks the location with the lowest rate and scales attempts by quantity', () => {
    expect(multi).toBeDefined();
    const [item, locs] = multi!;
    const type = [...new Set(locs.map((l) => l.type))].find(
      (t) => new Set(locs.filter((l) => l.type === t && l.rate).map((l) => l.rate)).size >= 2,
    )!;
    const best = locs.filter((l) => l.type === type && l.rate).sort((a, b) => a.rate! - b.rate!)[0];
    expect(bestDrop(item, type, 7)).toEqual({ location: best.name, attempts: Math.ceil(7 * best.rate!) });
    expect(bestDrop(item, type, 1)!.attempts).toBe(Math.ceil(best.rate!));
  });

  it('returns null for an unknown item or a type the item never drops from', () => {
    expect(bestDrop('No Such Item', 'explore', 1)).toBeNull();
    const [item] = multi!;
    expect(bestDrop(item, 'no-such-type', 1)).toBeNull();
  });

  it('needs zero attempts for zero quantity', () => {
    const [item, locs] = multi!;
    expect(bestDrop(item, locs[0].type, 0)?.attempts).toBe(0);
  });
});

describe('sourceHint', () => {
  it('returns null for an item nothing knows about', () => {
    expect(sourceHint('Definitely Not An Item')).toBeNull();
  });

  it('prefers production/farming sources, joined with a dot', () => {
    const entry = Object.entries(itemSources).find(([, s]) => s.some((x) => x.type === 'production' || x.type === 'farming'));
    expect(entry).toBeDefined();
    const [item, srcs] = entry!;
    const expected = srcs.filter((x) => x.type === 'production' || x.type === 'farming').map((x) => x.label).join(' · ');
    expect(sourceHint(item)).toBe(expected);
  });

  it('falls back to the hand-kept rare-item note when there is no steady source', () => {
    const entry = [...RARE_ITEMS].find(
      ([item, note]) => !note.startsWith('Unknown') && !(itemSources[item] ?? []).some((s) => s.type === 'production' || s.type === 'farming'),
    );
    expect(entry).toBeDefined();
    expect(sourceHint(entry![0])).toBe(entry![1]);
  });

  it('skips "Unknown" rare-item notes', () => {
    const unknown = [...RARE_ITEMS].find(([, note]) => note.startsWith('Unknown'));
    expect(unknown).toBeDefined();
    const hint = sourceHint(unknown![0]);
    expect(hint === null || !hint.startsWith('Unknown')).toBe(true);
  });

  it('uses another buddy.farm source as the last resort', () => {
    const entry = Object.entries(itemSources).find(
      ([item, s]) => s.length > 0 && !RARE_ITEMS.has(item) && !s.some((x) => x.type === 'production' || x.type === 'farming'),
    );
    expect(entry).toBeDefined();
    const hint = sourceHint(entry![0]);
    expect(typeof hint).toBe('string');
    expect(hint!.length).toBeGreaterThan(0);
  });
});
