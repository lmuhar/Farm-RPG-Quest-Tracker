import { describe, expect, it } from 'vitest';
import { bestDrop, formatRate, itemLocations, itemSources, sourceHint } from './itemSources';
import { RARE_ITEMS } from './bottlenecks';
import petsData from './pets.json';
import locksmithData from './locksmith-items.json';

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

  it('shows Buddystone as Exchange Center only', () => {
    expect(sourceHint('Buddystone')).toBe(RARE_ITEMS.get('Buddystone'));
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

// Items whose hint comes from pet loot or locksmith containers: nothing earlier in the
// chain (production/farming, the rare-item note) applies to them
describe('sourceHint: pet loot and locksmith', () => {
  const pets = petsData as { name: string; loot: Record<string, string[]> }[];
  const boxes = locksmithData as Record<string, { name: string }[]>;
  const steady = (item: string) => (itemSources[item] ?? []).some((x) => x.type === 'production' || x.type === 'farming');
  const hasRareNote = (item: string) => {
    const note = RARE_ITEMS.get(item);
    return !!note && !note.startsWith('Unknown');
  };
  const petsFor = (item: string) =>
    pets.filter((p) => new Set(Object.values(p.loot).flat()).has(item)).map((p) => p.name);
  const reachesPets = (item: string) => !steady(item) && !hasRareNote(item) && petsFor(item).length > 0;
  const reachesBoxes = (item: string) =>
    !steady(item) && !hasRareNote(item) && petsFor(item).length === 0 && (boxes[item]?.length ?? 0) > 0;
  const petItems = [...new Set(pets.flatMap((p) => Object.values(p.loot).flat()))].filter(reachesPets);
  const boxItems = Object.keys(boxes).filter(reachesBoxes);

  it('names the pet when only one pet drops the item', () => {
    const item = petItems.find((i) => petsFor(i).length === 1);
    expect(item, 'no pet-loot item with exactly one pet in pets.json').toBeDefined();
    expect(sourceHint(item!)).toBe(`Pet loot: ${petsFor(item!)[0]}`);
  });

  it('names both pets when exactly two drop it, with no ellipsis', () => {
    const item = petItems.find((i) => petsFor(i).length === 2);
    expect(item, 'no pet-loot item with exactly two pets in pets.json').toBeDefined();
    expect(sourceHint(item!)).toBe(`Pet loot: ${petsFor(item!).join(', ')}`);
  });

  it('lists the first two pets and an ellipsis when more than two drop it', () => {
    const item = petItems.find((i) => petsFor(i).length > 2);
    expect(item, 'no pet-loot item with three or more pets in pets.json').toBeDefined();
    expect(sourceHint(item!)).toBe(`Pet loot: ${petsFor(item!).slice(0, 2).join(', ')}…`);
  });

  it('names the container when one holds the item', () => {
    const item = boxItems.find((i) => boxes[i].length === 1);
    expect(item, 'no locksmith-only item in exactly one container').toBeDefined();
    expect(sourceHint(item!)).toBe(`Locksmith: ${boxes[item!][0].name}`);
  });

  it('names both containers when exactly two hold it, with no ellipsis', () => {
    const item = boxItems.find((i) => boxes[i].length === 2);
    expect(item, 'no locksmith-only item in exactly two containers').toBeDefined();
    expect(sourceHint(item!)).toBe(`Locksmith: ${boxes[item!].map((b) => b.name).join(', ')}`);
  });

  it('lists the first two containers and an ellipsis when more than two hold it', () => {
    const item = boxItems.find((i) => boxes[i].length > 2);
    expect(item, 'no locksmith-only item in three or more containers').toBeDefined();
    expect(sourceHint(item!)).toBe(`Locksmith: ${boxes[item!].slice(0, 2).map((b) => b.name).join(', ')}…`);
  });

  it('prefers pet loot over a locksmith container', () => {
    const item = petItems.find((i) => (boxes[i]?.length ?? 0) > 0);
    expect(item, 'no item that is both pet loot and in a locksmith container').toBeDefined();
    const names = petsFor(item!);
    expect(sourceHint(item!)).toBe(`Pet loot: ${names.slice(0, 2).join(', ')}${names.length > 2 ? '…' : ''}`);
  });

  it('prefers a steady source over pet loot', () => {
    const item = pets.flatMap((p) => Object.values(p.loot).flat()).find(steady);
    expect(item).toBeDefined();
    const expected = itemSources[item!]
      .filter((x) => x.type === 'production' || x.type === 'farming')
      .map((x) => x.label)
      .join(' · ');
    expect(sourceHint(item!)).toBe(expected);
  });
});

// Sources the sync adds from buddy.farm's Tower, Community Center and locksmith
// lists, ended event quests and seed pages (#399).
describe('sync-added sources', () => {
  it('finds sources from Tower rewards, ended event quests, seed pages, Community Center and locksmiths', () => {
    expect(sourceHint('Feed')).toMatch(/^Tower Lv \d+ reward/);
    expect(sourceHint('Pineapple')).toMatch(/^Event quest reward: .+, ended /);
    expect(sourceHint('Sugar Cane')).toBe('Grow from Sugar Cane Seeds (1.5h)');
    expect(sourceHint('Gloorp')).toMatch(/^Community Center: /);
    expect(sourceHint('Detonator')).toBe("Locksmith: open Cid's Minecart 01");
  });
});
