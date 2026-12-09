import { describe, expect, it } from 'vitest';
import questsData from './data/quests.json';
import { buildGatherPlan, buildHoldPlan, currentIndex, HOLD_LINES, shortQuestName } from './holdQuests';
import { bestRunLocation, recipeFor } from './questNeeds';
import { isHoldQuest } from './questNeeds';
import { parseItems } from './utils';
import type { Quest, QuestStatus } from './types';

const [starmaps, pamrats] = HOLD_LINES;
const allQuests = questsData as Quest[];

// Mark the first `n` quests of a line as completed
function done(line: (typeof HOLD_LINES)[number], n: number): Record<string, QuestStatus> {
  return Object.fromEntries(line.quests.slice(0, n).map((q) => [q.id, 'completed' as QuestStatus]));
}
const doneAll = (line: (typeof HOLD_LINES)[number]) => done(line, line.quests.length);

describe('HOLD_LINES', () => {
  it('has both lines with quests in numeral order', () => {
    expect(HOLD_LINES.map((l) => l.key)).toEqual(['starmaps', 'pamrats']);
    for (const line of HOLD_LINES) {
      expect(line.quests.length).toBeGreaterThan(1);
      expect(line.quests.every(isHoldQuest)).toBe(true);
    }
  });
});

describe('shortQuestName', () => {
  it('uses the acronym and the trailing numeral', () => {
    const n = shortQuestName(starmaps, starmaps.quests[0]);
    expect(n).toMatch(/^STARMAPS [IVXLC]+$/);
    expect(n).toBe(`STARMAPS ${starmaps.quests[0].name.trim().split(/\s+/).pop()}`);
  });
  it('copes with a name that has surrounding whitespace', () => {
    expect(shortQuestName(pamrats, { ...pamrats.quests[0], name: '  Foo  III  ' })).toBe('PAMRATS III');
  });
});

describe('currentIndex', () => {
  it('is 0 when nothing is completed (active/available do not count as done)', () => {
    expect(currentIndex(starmaps, {})).toBe(0);
    expect(currentIndex(starmaps, { [starmaps.quests[0].id]: 'active' })).toBe(0);
  });
  it('is the first quest not completed', () => {
    expect(currentIndex(starmaps, done(starmaps, 3))).toBe(3);
  });
  it('stops at a gap rather than skipping ahead', () => {
    expect(currentIndex(starmaps, { [starmaps.quests[1].id]: 'completed' })).toBe(0);
  });
  it('is null once every quest is completed', () => {
    expect(currentIndex(starmaps, doneAll(starmaps))).toBeNull();
  });
  it('does not mix up the two lines', () => {
    expect(currentIndex(pamrats, doneAll(starmaps))).toBe(0);
  });
});

describe('buildHoldPlan', () => {
  it('on a fresh save is on quest 1 of both lines and needs the first quest items', () => {
    const plan = buildHoldPlan({}, {});
    expect(plan.current).toEqual({ starmaps: 0, pamrats: 0 });
    expect(plan.rows.length).toBeGreaterThan(0);
    for (const { item, quantity } of parseItems(starmaps.quests[0].itemsRequired)) {
      const r = plan.rows.find((x) => x.item === item)!;
      expect(r.lines.starmaps!.now).toBe(quantity);
      expect(r.holdNow).toBeGreaterThanOrEqual(quantity);
      expect(r.have).toBe(0);
      expect(r.short).toBe(r.target);
    }
  });

  it('is empty when both lines are finished', () => {
    const plan = buildHoldPlan({ ...doneAll(starmaps), ...doneAll(pamrats) }, { Anything: 5 });
    expect(plan.current).toEqual({ starmaps: null, pamrats: null });
    expect(plan.rows).toEqual([]);
    expect(plan.clashes).toEqual([]);
    expect(plan.feeds).toEqual([]);
    expect(plan.maxHold).toBe(0);
  });

  it('only plans the unfinished line when the other is done', () => {
    const plan = buildHoldPlan(doneAll(starmaps), {});
    expect(plan.current).toEqual({ starmaps: null, pamrats: 0 });
    expect(plan.rows.length).toBeGreaterThan(0);
    for (const r of plan.rows) {
      expect(r.lines.starmaps).toBeUndefined();
      expect(r.lines.pamrats).toBeDefined();
      expect(r.shared).toBe(false);
    }
    for (const f of plan.feeds) expect(f.from).toMatch(/^PAMRATS /);
  });

  it('plans from the current quest onward only (earlier quests are ignored)', () => {
    const idx = 4;
    const plan = buildHoldPlan(done(starmaps, idx), {});
    const remaining = starmaps.quests.slice(idx);
    let compared = 0;
    for (const r of plan.rows) {
      const l = r.lines.starmaps;
      if (!l) continue;
      compared++;
      const peak = Math.max(...remaining.map((q) => parseItems(q.itemsRequired).find((i) => i.item === r.item)?.quantity ?? 0));
      expect(l.peak).toBe(peak);
      expect(l.next).toBeGreaterThanOrEqual(l.now);
      expect(l.peak).toBeGreaterThanOrEqual(l.next);
    }
    expect(compared).toBeGreaterThan(0);
  });

  it('counts held stock, never negative shortage, and flags nothing short when stocked', () => {
    const fresh = buildHoldPlan({}, {});
    const stocked = Object.fromEntries(fresh.rows.map((r) => [r.item, r.target + 1000]));
    const plan = buildHoldPlan({}, stocked);
    expect(plan.rows.every((r) => r.short === 0)).toBe(true);
    expect(plan.clashes).toEqual([]);
    const partial = buildHoldPlan({}, { [fresh.rows[0].item]: 1 });
    expect(partial.rows.find((r) => r.item === fresh.rows[0].item)!.have).toBe(1);
  });

  it('sorts rows by what you must hold now (largest first), then name, and maxHold is the largest holdNext', () => {
    const plan = buildHoldPlan({}, {});
    for (let i = 1; i < plan.rows.length; i++) {
      const a = plan.rows[i - 1], b = plan.rows[i];
      expect(a.holdNow > b.holdNow || (a.holdNow === b.holdNow && a.item.localeCompare(b.item) <= 0)).toBe(true);
    }
    expect(plan.maxHold).toBe(Math.max(...plan.rows.map((r) => r.holdNext)));
  });

  it('takes the larger of the two lines for an item both ask for, and marks it shared', () => {
    // Search quest positions for a state where one item is wanted right now by both lines
    let found: ReturnType<typeof buildHoldPlan> | undefined;
    for (let i = 0; i < starmaps.quests.length && !found; i++) {
      for (let j = 0; j < pamrats.quests.length && !found; j++) {
        const p = buildHoldPlan({ ...done(starmaps, i), ...done(pamrats, j) }, {});
        if (p.rows.some((r) => r.shared)) found = p;
      }
    }
    expect(found, 'expected some position where both lines want the same item').toBeDefined();
    const r = found!.rows.find((x) => x.shared)!;
    expect(r.lines.starmaps!.now).toBeGreaterThan(0);
    expect(r.lines.pamrats!.now).toBeGreaterThan(0);
    expect(r.holdNow).toBe(Math.max(r.lines.starmaps!.now, r.lines.pamrats!.now));
    for (const other of found!.rows.filter((x) => !x.shared)) {
      const both = [other.lines.starmaps, other.lines.pamrats].filter((l) => l && l.now > 0);
      expect(both.length).toBeLessThanOrEqual(1);
    }
  });

  it('puts another active quest\'s items on top of the held amount (only when the item is held now)', () => {
    const base = buildHoldPlan({}, {});
    const heldItems = new Set(base.rows.filter((r) => r.holdNow > 0).map((r) => r.item));
    const other = allQuests.find((q) => !isHoldQuest(q) && parseItems(q.itemsRequired).some((i) => heldItems.has(i.item)))!;
    expect(other).toBeDefined();
    const { item, quantity } = parseItems(other.itemsRequired).find((i) => heldItems.has(i.item))!;
    const plan = buildHoldPlan({ [other.id]: 'active' }, {});
    const r = plan.rows.find((x) => x.item === item)!;
    expect(r.otherUses.some((u) => u.qty === quantity)).toBe(true);
    const before = base.rows.find((x) => x.item === item)!;
    expect(r.target).toBeGreaterThanOrEqual(before.target + quantity);
    // The same quest merely available (not active) changes nothing
    expect(buildHoldPlan({ [other.id]: 'available' }, {}).rows.find((x) => x.item === item)!.otherUses).toEqual([]);
  });

  it('does not count a hold quest marked active as an "other use"', () => {
    const plan = buildHoldPlan({ [starmaps.quests[0].id]: 'active' }, {});
    for (const r of plan.rows) expect(r.otherUses).toEqual([]);
  });

  it('records craft clashes when making a short item would eat into a held ingredient', () => {
    const plan = buildHoldPlan({}, {});
    expect(plan.clashes.length).toBeGreaterThan(0);
    for (const c of plan.clashes) {
      const product = plan.rows.find((r) => r.item === c.product)!;
      const ing = plan.rows.find((r) => r.item === c.ingredient)!;
      expect(c.productShort).toBeGreaterThan(0);
      expect(c.draw).toBe(c.productShort * c.perCraft);
      expect(ing.holdNow).toBeGreaterThan(0);
      expect(recipeFor(c.product)!.find((i) => i.item === c.ingredient)!.quantity).toBe(c.perCraft);
      expect(ing.craftDraws).toContainEqual({ product: c.product, qty: c.draw });
      expect(product.short).toBeGreaterThan(0);
    }
    // Ingredient target = what it is held for + everything crafting draws from it
    for (const r of plan.rows) {
      const drawn = r.craftDraws.reduce((s, d) => s + d.qty, 0);
      expect(r.target).toBeGreaterThanOrEqual(r.holdNow + drawn);
    }
  });

  it('has no clash once the product itself is in stock', () => {
    const plan = buildHoldPlan({}, {});
    const product = plan.clashes[0].product;
    const target = plan.rows.find((r) => r.item === product)!.target;
    const after = buildHoldPlan({}, { [product]: target });
    expect(after.clashes.some((c) => c.product === product)).toBe(false);
  });

  it('lists upcoming quest rewards that feed later quests asking for more than 1', () => {
    const plan = buildHoldPlan({}, {});
    expect(plan.feeds.length).toBeGreaterThan(0);
    for (const f of plan.feeds) {
      expect(f.qty).toBeGreaterThan(0);
      expect(f.helps.length).toBeGreaterThan(0);
      expect(f.helps).not.toContain(f.from);
      expect(plan.rows.some((r) => r.item === f.item)).toBe(true);
    }
  });

  it('drops feeds from quests that are already completed', () => {
    const fresh = buildHoldPlan({}, {});
    const first = fresh.feeds.find((f) => f.from.startsWith('STARMAPS'))!;
    const later = buildHoldPlan(done(starmaps, starmaps.quests.length - 1), {});
    expect(later.feeds.some((f) => f.from === first.from && f.item === first.item)).toBe(false);
  });
});

describe('buildGatherPlan', () => {
  const noSource = () => null;
  // An item with no recipe that drops somewhere you can run
  const gatherable = (() => {
    for (const q of allQuests) {
      for (const { item } of parseItems(q.itemsRequired)) {
        if (!recipeFor(item) && bestRunLocation(item)) return item;
      }
    }
  })()!;

  it('is empty when nothing is short', () => {
    expect(buildGatherPlan(new Map(), {}, new Map(), noSource)).toEqual({ stops: [], cook: [], other: [] });
  });

  it('sends a gatherable item to its best location with attempts = qty x rate rounded up', () => {
    expect(gatherable).toBeDefined();
    const best = bestRunLocation(gatherable)!;
    const plan = buildGatherPlan(new Map([[gatherable, 7]]), {}, new Map(), noSource);
    expect(plan.other).toEqual([]);
    expect(plan.stops).toHaveLength(1);
    const stop = plan.stops[0];
    expect(stop.location).toBe(best.name);
    expect(stop.type).toBe(best.type);
    expect(stop.attempts).toBe(Math.ceil(7 * best.rate));
    expect(stop.items).toEqual([{ item: gatherable, qty: 7, rate: best.rate, forItems: [], madeInto: [] }]);
  });

  it('puts items with no run location under other, using the supplied source or "Unknown source"', () => {
    const short = new Map([['Zzz Mystery', 2], ['Aaa Mystery', 1]]);
    const plan = buildGatherPlan(short, {}, new Map(), (i) => (i === 'Aaa Mystery' ? 'Shop' : null));
    expect(plan.stops).toEqual([]);
    expect(plan.other).toEqual([
      { item: 'Zzz Mystery', qty: 2, source: 'Unknown source', forItems: [] },
      { item: 'Aaa Mystery', qty: 1, source: 'Shop', forItems: [] },
    ].sort((a, b) => a.source.localeCompare(b.source) || a.item.localeCompare(b.item)));
  });

  it('uses up spare stock of crafted intermediates before gathering, but not reserved stock', () => {
    const total = (p: ReturnType<typeof buildGatherPlan>, item: string) =>
      p.stops.flatMap((s) => s.items).filter((i) => i.item === item).reduce((n, i) => n + i.qty, 0) +
      p.other.filter((o) => o.item === item).reduce((n, o) => n + o.qty, 0);
    // A crafted item with an ingredient that ends up on the gather list
    let pick: { product: string; ing: string; baseQty: number } | undefined;
    for (const q of allQuests) {
      for (const { item } of parseItems(q.itemsRequired)) {
        for (const ing of recipeFor(item) ?? []) {
          const baseQty = total(buildGatherPlan(new Map([[item, 1]]), {}, new Map(), noSource), ing.item);
          if (baseQty > 0 && !pick) pick = { product: item, ing: ing.item, baseQty };
        }
      }
    }
    expect(pick, 'expected a crafted quest item with a gatherable ingredient').toBeDefined();
    const short = new Map([[pick!.product, 1]]);
    const withStock = buildGatherPlan(short, { [pick!.ing]: 100000 }, new Map(), noSource);
    expect(total(withStock, pick!.ing)).toBe(0);
    const reserved = buildGatherPlan(short, { [pick!.ing]: 100000 }, new Map([[pick!.ing, 100000]]), noSource);
    expect(total(reserved, pick!.ing)).toBe(pick!.baseQty);
  });

  it('sorts stops with more items first, then fewer attempts', () => {
    const short = new Map<string, number>();
    for (const q of allQuests.slice(0, 200)) for (const { item, quantity } of parseItems(q.itemsRequired)) short.set(item, quantity);
    const plan = buildGatherPlan(short, {}, new Map(), noSource);
    expect(plan.stops.length).toBeGreaterThan(1);
    for (let i = 1; i < plan.stops.length; i++) {
      const a = plan.stops[i - 1], b = plan.stops[i];
      expect(a.items.length > b.items.length || (a.items.length === b.items.length && a.attempts <= b.attempts)).toBe(true);
    }
    for (const s of plan.stops) {
      expect(s.attempts).toBe(Math.max(...s.items.map((i) => Math.ceil(i.qty * i.rate))));
      const w = s.items.map((i) => i.qty * i.rate);
      expect(w).toEqual([...w].sort((x, y) => y - x));
    }
    const sources = plan.other.map((o) => `${o.source}|${o.item}`);
    expect(plan.other.map((o) => o.source)).toEqual(plan.other.map((o) => o.source).sort((a, b) => a.localeCompare(b)));
    expect(sources.length).toBe(plan.other.length);
  });

  it('lists cooked items under "Kitchen"', () => {
    const short = new Map<string, number>();
    for (const q of allQuests) for (const { item, quantity } of parseItems(q.itemsRequired)) short.set(item, quantity);
    const plan = buildGatherPlan(short, {}, new Map(), noSource);
    expect(plan.cook.length).toBeGreaterThan(0);
    expect(plan.cook.every((c) => c.source === 'Kitchen')).toBe(true);
    const names = plan.cook.map((c) => c.item);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b)));
  });
});
