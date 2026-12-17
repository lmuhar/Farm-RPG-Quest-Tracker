import { describe, expect, it } from 'vitest';
import masteriesData from './data/masteries.json';
import itemLocations from './data/item-locations.json';
import { apWithin, buildFarmLadder, buildLocationGuide, buildMilestonePlan, PASSIVE_MATERIALS, summarizeCraftMilestones } from './milestonePlan';
import type { CraftPlan, GatherPlan, PlanInput } from './milestonePlan';
import { runLocations } from './runLocations';
import recipesData from './data/recipes.json';

interface Mastery { name: string; method: string; difficulty: number }
const masteries = masteriesData as Mastery[];
const recipes = recipesData as { name: string; ingredients: { item: string; quantity: number }[] }[];
const recipeOf = (name: string) => recipes.find((r) => r.name === name);
const locs = itemLocations as Record<string, { name: string; type: string; rate?: number }[]>;

// A location only counts as a source when its rate is within 2x of the item's best rate anywhere
const dropsHere = (item: string, loc: string) => {
  const all = (locs[item] ?? []).filter((l) => l.rate);
  const here = all.find((l) => l.name === loc);
  return !!here && here.rate! <= Math.min(...all.map((l) => l.rate!)) * 2;
};

const input = (over: Partial<PlanInput> = {}): PlanInput => ({
  masteryLevels: {}, masteryProgress: {}, inventory: {},
  cropTimes: [{ item: 'Wheat', growMinutes: 10 }], plotCount: 36, ...over,
});

const fresh = buildMilestonePlan(input());
const crop = masteries.find((m) => m.method === 'farming' && fresh.gathers.some((g) => g.item === m.name))!;
const fishing = masteries.find((m) => m.method === 'fishing' && fresh.gathers.some((g) => g.item === m.name))!;

describe('buildMilestonePlan', () => {
  it('plans both crafts and gathers for a fresh save', () => {
    expect(fresh.crafts.length).toBeGreaterThan(0);
    expect(fresh.gathers.length).toBeGreaterThan(0);
    for (const c of fresh.crafts) {
      expect(c.kind).toBe('craft');
      expect(c.target).toBe(10_000);
      expect(c.pts).toBe(10);
    }
  });

  it('has nothing to do when every mastery is already at level 2', () => {
    const levels = Object.fromEntries(masteries.map((m) => [m.name, 2]));
    expect(buildMilestonePlan(input({ masteryLevels: levels }))).toEqual({ crafts: [], gathers: [] });
  });

  it('drops only the masteries that are complete', () => {
    const done = fresh.gathers[0].item;
    const p = buildMilestonePlan(input({ masteryLevels: { [done]: 2 } }));
    expect(p.gathers.some((g) => g.item === done)).toBe(false);
    expect(p.gathers).toHaveLength(fresh.gathers.length - 1);
    expect(p.crafts).toHaveLength(fresh.crafts.length);
  });

  it('aims for 100k / 100 AP at level 1, and a level-0 count past 10k has nothing remaining', () => {
    const item = fishing.name;
    const l1 = buildMilestonePlan(input({ masteryLevels: { [item]: 1 }, masteryProgress: { [item]: 20_000 } })).gathers.find((g) => g.item === item)!;
    expect(l1).toMatchObject({ target: 100_000, pts: 100, remaining: 80_000, progress: { level: 1, count: 20_000 } });
    const l0 = buildMilestonePlan(input({ masteryProgress: { [item]: 15_000 } })).gathers.find((g) => g.item === item)!;
    expect(l0.remaining).toBe(0);
    expect(l0.effort).toBe(0);
  });

  describe('gathers', () => {
    it('plans a crop as grows on the farm, with total grow time', () => {
      const p = buildMilestonePlan(input({ cropTimes: [{ item: crop.name, growMinutes: 5 }], plotCount: 36, masteryProgress: { [crop.name]: 10_000 - 100 } }));
      const g = p.gathers.find((x) => x.item === crop.name)!;
      expect(g.location).toBe('Farm');
      expect(g.remaining).toBe(100);
      expect(g.effort).toBe(Math.ceil(100 / 36));
      expect(g.minutes).toBe(g.effort * 5);
      expect(g.effortLabel).toBe(`${g.effort} grows`);
    });

    it('skips a crop with no known grow time, and every crop when you have no plots', () => {
      expect(buildMilestonePlan(input({ cropTimes: [] })).gathers.some((g) => g.method === 'farming')).toBe(false);
      const none = buildMilestonePlan(input({ cropTimes: [{ item: crop.name, growMinutes: 5 }], plotCount: 0 }));
      expect(none.gathers.some((g) => g.item === crop.name)).toBe(false);
    });

    it('plans fishing as attempts at the location with the best (lowest) rate', () => {
      const g = fresh.gathers.find((x) => x.item === fishing.name) as GatherPlan;
      const best = locs[fishing.name].filter((l) => l.type === 'fishing' && l.rate).sort((a, b) => a.rate! - b.rate!)[0];
      expect(g.location).toBe(best.name);
      expect(g.effort).toBe(Math.ceil(10_000 * best.rate!));
      expect(g.effortLabel).toBe(`${g.effort.toLocaleString()} casts`);
      expect(g.minutes).toBeUndefined();
    });

    it('never plans a gather with no location', () => {
      for (const g of fresh.gathers) expect(g.location).not.toBeNull();
    });
  });

  describe('crafts', () => {
    const withFarm = fresh.crafts.find((c) => c.farm.length > 0 && c.materials.some((m) => m.short > 0 && !m.passive))!;

    it('needs materials, split into have and short', () => {
      expect(withFarm).toBeDefined();
      for (const m of withFarm.materials) {
        expect(m.have + m.short).toBe(m.need);
        expect(m.have).toBe(0);
      }
    });

    it('sorts materials by how much of the need is short', () => {
      for (const c of fresh.crafts) {
        const r = c.materials.map((m) => m.short / m.need);
        expect(r).toEqual([...r].sort((a, b) => b - a));
      }
    });

    it('prices farming as attempts at each stop plus one per crop unit', () => {
      for (const c of fresh.crafts) {
        const stops = c.farm.reduce((s, f) => s + f.attempts, 0);
        const cropUnits = c.materials.filter((m) => c.crops.includes(m.item)).reduce((s, m) => s + m.short, 0);
        expect(c.attempts).toBe(stops + cropUnits);
        expect(c.grows).toBe(Math.ceil(cropUnits / 36));
        const sorted = c.farm.map((f) => f.attempts);
        expect(sorted).toEqual([...sorted].sort((a, b) => b - a));
        expect(c.apPerThousand).toBe(c.attempts > 0 ? (c.totalPts * 1000) / c.attempts : Infinity);
      }
    });

    it('never farms passive materials', () => {
      for (const c of fresh.crafts) {
        for (const f of c.farm) for (const item of f.items) expect(PASSIVE_MATERIALS.has(item)).toBe(false);
      }
    });

    it('totalPts is the root milestone plus what the chain crosses', () => {
      for (const c of fresh.crafts) {
        expect(c.totalPts).toBe(c.pts + c.chain.reduce((s, x) => s + x.pts, 0));
        const chainPts = c.chain.map((x) => x.pts);
        expect(chainPts).toEqual([...chainPts].sort((a, b) => b - a));
        expect(c.ease).toBeGreaterThanOrEqual(c.difficulty);
      }
    });

    it('credits a chain step only for the milestone its added units reach', () => {
      const c = fresh.crafts.find((x) => x.chain.some((s) => s.pts > 0 && s.how === 'craft'))!;
      const step = c.chain.find((s) => s.pts > 0 && s.how === 'craft')!;
      expect(step.added + step.progress.count).toBeGreaterThanOrEqual(10_000);
    });

    it('gives no AP to a chain step whose added units stay short of the milestone', () => {
      const root = fresh.crafts.find((x) => x.chain.some((s) => s.how === 'craft'))!;
      // Nearly done with the root, so the chain only needs to craft a few units of each ingredient
      const near = buildMilestonePlan(input({ masteryProgress: { [root.item]: 9_950 } })).crafts.find((x) => x.item === root.item)!;
      const idleSteps = near.chain.filter((s) => s.how === 'craft' && s.added + s.progress.count < 10_000);
      expect(idleSteps.length).toBeGreaterThan(0);
      for (const s of idleSteps) expect(s.pts).toBe(0);
      expect(near.totalPts).toBe(near.pts + near.chain.reduce((n, s) => n + s.pts, 0));
    });

    it('turns stock into have, and needs no attempts when stock covers every material', () => {
      const stocked = Object.fromEntries(withFarm.materials.map((m) => [m.item, m.need]));
      const plan = buildMilestonePlan(input({ inventory: stocked })).crafts.find((c) => c.item === withFarm.item) as CraftPlan;
      // Chains may shift what is needed, but materials already in stock are never short
      for (const m of plan.materials.filter((x) => stocked[x.item] !== undefined)) expect(m.have).toBeGreaterThan(0);
      expect(plan.attempts).toBeLessThan(withFarm.attempts);
    });

    it('has no grows when you have no plots', () => {
      const p = buildMilestonePlan(input({ plotCount: 0 })).crafts;
      expect(p.every((c) => c.grows === 0)).toBe(true);
    });

    it('a craft whose mastery is already past the milestone needs nothing more', () => {
      const root = fresh.crafts[0];
      const p = buildMilestonePlan(input({ masteryProgress: { [root.item]: 10_000 } })).crafts.find((c) => c.item === root.item);
      // Still listed, but with nothing remaining it needs no material and no farming
      expect(p).toBeDefined();
      expect(p!.remaining).toBe(0);
      expect(p!.materials.every((m) => m.need === 0 && m.short === 0)).toBe(true);
      expect(p!.attempts).toBe(0);
      expect(p!.farm).toEqual([]);
    });
  });
});

describe('buildFarmLadder', () => {
  const base = input();
  const { crafts, gathers } = fresh;
  const busy = runLocations
    .map((l) => buildFarmLadder(l.name, l.type, base, crafts, gathers))
    .sort((a, b) => b.steps.length - a.steps.length)[0];

  it('is empty for an unknown location', () => {
    expect(buildFarmLadder('Nowhere', 'fishing', base, crafts, gathers)).toEqual({ location: 'Nowhere', type: 'fishing', steps: [] });
  });

  it('is empty when there is nothing to plan', () => {
    const l = runLocations[0];
    expect(buildFarmLadder(l.name, l.type, base, [], []).steps).toEqual([]);
  });

  it('is empty when every mastery is complete', () => {
    const levels = Object.fromEntries(masteries.map((m) => [m.name, 2]));
    const done = buildMilestonePlan(input({ masteryLevels: levels }));
    expect(buildFarmLadder(busy.location, busy.type, input({ masteryLevels: levels }), done.crafts, done.gathers).steps).toEqual([]);
  });

  it('finds steps at a busy location, never repeats an item, and stays within its caps', () => {
    expect(busy.steps.length).toBeGreaterThan(2);
    expect(busy.steps.length).toBeLessThanOrEqual(25);
    const items = busy.steps.map((s) => s.item);
    expect(new Set(items).size).toBe(items.length);
    for (const s of busy.steps) {
      expect(s.pts).toBeGreaterThan(0);
      expect(s.attempts).toBeLessThanOrEqual(2_000_000);
      expect(s.kind).toBe(s.plan.kind);
    }
  });

  it('only ever adds attempts and crops as steps accumulate', () => {
    for (let i = 1; i < busy.steps.length; i++) {
      expect(busy.steps[i].attempts).toBeGreaterThanOrEqual(busy.steps[i - 1].attempts);
      expect(busy.steps[i].crops).toBeGreaterThanOrEqual(busy.steps[i - 1].crops);
    }
  });

  it('does not count a milestone twice: "also" items are not repeated as later steps\' root gains', () => {
    const seenRoots = new Set<string>();
    for (const s of busy.steps) {
      expect(seenRoots.has(s.item)).toBe(false);
      seenRoots.add(s.item);
    }
  });

  it('only includes gathers of the ladder\'s own type', () => {
    for (const l of runLocations) {
      const ladder = buildFarmLadder(l.name, l.type, base, crafts, gathers);
      for (const s of ladder.steps) {
        // The plan's own location is the item's best one; the ladder only needs this one to be within 2x of it
        if (s.plan.kind === 'gather') {
          const here = locs[s.item].find((x) => x.name === l.name && x.rate)!;
          const best = Math.min(...locs[s.item].filter((x) => x.rate).map((x) => x.rate!));
          expect(here.rate!).toBeLessThanOrEqual(best * 2);
          expect(s.plan.method).toBe(l.type === 'explore' ? 'exploring' : l.type);
        }
      }
    }
    const other = runLocations.find((l) => l.type !== busy.type)!;
    const mismatched = buildFarmLadder(busy.location, other.type, base, [], gathers);
    expect(mismatched.steps).toEqual([]);
  });

  it('is greedy: the first step has the best AP per extra attempt among what fits', () => {
    const first = busy.steps[0];
    const cost = Math.max(1, first.attempts + first.crops);
    let compared = 0;
    for (const s of busy.steps.slice(1)) {
      // Later steps were affordable earlier too, so none can beat the first on its own cost
      if (s.plan.kind === 'gather' && first.plan.kind === 'gather') {
        expect(first.pts / cost).toBeGreaterThanOrEqual(s.pts / Math.max(1, s.attempts) - 1e-9);
        compared++;
      }
    }
    expect(compared, 'busiest ladder should have a gather first step and later gather steps').toBeGreaterThan(0);
  });

  it('treats stock as a head start: stocking every short drop never needs more attempts', () => {
    let checked = 0;
    for (const l of runLocations) {
      const lad = buildFarmLadder(l.name, l.type, base, crafts, gathers);
      const craftStep = lad.steps.find((st) => st.plan.kind === 'craft');
      if (!craftStep) continue;
      const inv: Record<string, number> = {};
      for (const m of (craftStep.plan as CraftPlan).materials) inv[m.item] = m.need;
      const inp = input({ inventory: inv });
      const next = buildMilestonePlan(inp);
      const lad2 = buildFarmLadder(l.name, l.type, inp, next.crafts, next.gathers);
      const before = apWithin(lad, 500);
      const after = apWithin(lad2, 500);
      expect(after).toBeGreaterThanOrEqual(before);
      checked++;
    }
    expect(checked).toBeGreaterThan(0);
  });
});

describe('apWithin', () => {
  const l = runLocations.find((x) => buildFarmLadder(x.name, x.type, input(), fresh.crafts, fresh.gathers).steps.length > 2)!;
  const ladder = buildFarmLadder(l.name, l.type, input(), fresh.crafts, fresh.gathers);

  it('is 0 for an empty ladder or a negative budget', () => {
    expect(apWithin({ location: 'x', type: 'fishing', steps: [] }, 1_000_000)).toBe(0);
    expect(apWithin(ladder, -1)).toBe(0);
  });

  it('adds the pts of every step whose attempts fit the budget (inclusive)', () => {
    const mid = ladder.steps[1];
    const expected = ladder.steps.filter((s) => s.attempts <= mid.attempts).reduce((n, s) => n + s.pts, 0);
    expect(apWithin(ladder, mid.attempts)).toBe(expected);
    expect(apWithin(ladder, mid.attempts - 1)).toBeLessThanOrEqual(expected);
  });

  it('is the whole ladder at an unlimited budget and never decreases as the budget grows', () => {
    const total = ladder.steps.reduce((n, s) => n + s.pts, 0);
    expect(apWithin(ladder, Infinity)).toBe(total);
    let prev = 0;
    for (const b of [0, 10, 100, 1000, 10_000, 100_000, 1_000_000]) {
      const v = apWithin(ladder, b);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});

describe('buildLocationGuide', () => {
  const guideLoc = runLocations.find((l) => buildLocationGuide(l.name, input(), fresh.crafts, 5).slots.length > 1)!;

  it('is empty for an unknown location', () => {
    const g = buildLocationGuide('Nowhere', input(), fresh.crafts, 5);
    expect(g.gathers).toEqual([]);
    // Nothing drops there, so any slots are passive-only chains that need nothing from it
    for (const s of g.slots) expect(s.fromHere).toEqual([]);
  });

  it('has no slots with zero Craftworks slots, or with no crafts', () => {
    expect(buildLocationGuide(guideLoc.name, input(), fresh.crafts, 0).slots).toEqual([]);
    expect(buildLocationGuide(guideLoc.name, input(), [], 5).slots).toEqual([]);
  });

  it('never fills more slots than you have, with no item twice', () => {
    for (const n of [1, 2, 3, 5, 8]) {
      const g = buildLocationGuide(guideLoc.name, input(), fresh.crafts, n);
      expect(g.slots.length).toBeLessThanOrEqual(n);
      const items = g.slots.map((s) => s.item);
      expect(new Set(items).size).toBe(items.length);
    }
  });

  it('puts each line\'s inputs ahead of the root line that uses them', () => {
    const g = buildLocationGuide(guideLoc.name, input(), fresh.crafts, 8);
    const roots = g.slots.filter((s) => s.plan);
    expect(roots.length).toBeGreaterThan(0);
    g.slots.forEach((s, i) => {
      if (s.feeds) {
        expect(['drops', 'mastery', 'passive']).toContain(s.source);
        expect(s.plan).toBeUndefined();
        expect(g.slots.slice(i + 1).some((later) => later.item === s.feeds || later.feeds !== undefined)).toBe(true);
      } else {
        expect(s.plan!.method).toMatch(/^(crafting|steelworks)$/);
        expect(s.plan!.remaining).toBeGreaterThan(0);
      }
    });
  });

  it('offers gathers sorted by attempts, all at this location and under a million attempts', () => {
    const g = buildLocationGuide(guideLoc.name, input(), fresh.crafts, 5);
    expect(g.gathers.length).toBeGreaterThan(0);
    const attempts = g.gathers.map((x) => x.attempts);
    expect(attempts).toEqual([...attempts].sort((a, b) => a - b));
    for (const x of g.gathers) {
      expect(x.attempts).toBeLessThanOrEqual(1_000_000);
      expect(locs[x.item].some((l) => l.name === guideLoc.name && l.rate === x.rate)).toBe(true);
    }
  });

  it('leaves out gathers whose mastery is complete', () => {
    const g = buildLocationGuide(guideLoc.name, input(), fresh.crafts, 5);
    const gone = g.gathers[0].item;
    const g2 = buildLocationGuide(guideLoc.name, input({ masteryLevels: { [gone]: 2 } }), fresh.crafts, 5);
    expect(g2.gathers.some((x) => x.item === gone)).toBe(false);
  });

  it('reports no remaining attempts for a gather that is already past its milestone', () => {
    const g = buildLocationGuide(guideLoc.name, input(), fresh.crafts, 5);
    const item = g.gathers[0].item;
    const g2 = buildLocationGuide(guideLoc.name, input({ masteryProgress: { [item]: 10_000 } }), fresh.crafts, 5);
    expect(g2.gathers.find((x) => x.item === item)!.attempts).toBe(0);
  });
});

describe('buildMilestonePlan: ingredient chains and stock', () => {
  // Butter Churn = Board + Wooden Barrel, and a Wooden Barrel is itself made of Boards.
  // With both at level 2 they earn no AP, so they are not chain links: stock is used first.
  const root = 'Butter Churn';
  const inputsAtLevel2 = { Board: 2, 'Wooden Barrel': 2 };
  const churn = recipeOf(root);
  const barrel = recipeOf('Wooden Barrel');
  const board = recipeOf('Board');
  const woodPerBoard = board?.ingredients.find((i) => i.item === 'Wood')?.quantity;
  const boardsPerBarrel = barrel?.ingredients.find((i) => i.item === 'Board')?.quantity;
  const planFor = (inventory: Record<string, number>) =>
    buildMilestonePlan(input({ masteryLevels: inputsAtLevel2, inventory })).crafts.find((c) => c.item === root);

  it('has the recipe shape these cases rely on', () => {
    expect(churn, `recipes.json has no ${root} recipe: pick another root with a nested shared ingredient`).toBeDefined();
    expect(churn!.ingredients.map((i) => i.item), 'Butter Churn should still use Board and Wooden Barrel').toEqual(expect.arrayContaining(['Board', 'Wooden Barrel']));
    expect(woodPerBoard, 'Board should still be made from Wood').toBeDefined();
    expect(boardsPerBarrel, 'Wooden Barrel should still use Board').toBeDefined();
    expect(masteries.find((m) => m.name === root), `${root} should still be a mastery`).toBeDefined();
  });

  it('spends a shared intermediate\'s stock once, even when it shows up under two ingredients', () => {
    const stock = 6_000;
    const none = planFor({})!;
    const some = planFor({ Board: stock })!;
    expect(none, 'Butter Churn plan without stock').toBeDefined();
    expect(some, 'Butter Churn plan with stock').toBeDefined();
    const wood = (p: CraftPlan) => p.materials.find((m) => m.item === 'Wood')!.need;
    // Stock covers Boards once (the direct one); the Boards inside the Wooden Barrel are not covered again
    expect(wood(none) - wood(some)).toBe(stock * woodPerBoard!);
    // No inventory is credited to the Wood itself
    expect(some.materials.find((m) => m.item === 'Wood')!.have).toBe(0);
  });

  it('does not expand an intermediate that stock already covers', () => {
    const barrelStock = 10_000;
    const p = planFor({ 'Wooden Barrel': barrelStock })!;
    expect(p, 'Butter Churn plan').toBeDefined();
    expect(p.remaining).toBe(10_000);
    // The barrels in stock replace their Nails and Iron; only the Boards (and their Wood) remain
    expect(p.materials.some((m) => m.item === 'Nails')).toBe(false);
    expect(p.materials.some((m) => m.item === 'Iron')).toBe(false);
    expect(p.materials.find((m) => m.item === 'Wood')!.need).toBe(10_000 * woodPerBoard!);
  });

  it('only partly covered stock of an intermediate expands just the shortfall', () => {
    const p = planFor({ 'Wooden Barrel': 4_000 })!;
    const nails = barrel!.ingredients.find((i) => i.item === 'Nails')!.quantity;
    expect(p.materials.find((m) => m.item === 'Nails')!.need).toBe((10_000 - 4_000) * nails);
  });

  it('drops a craft whose every ingredient is a stocked intermediate that earns no AP', () => {
    const p = buildMilestonePlan(input({ masteryLevels: inputsAtLevel2, inventory: { Board: 10_000, 'Wooden Barrel': 10_000 } }));
    // Nothing left to farm or craft, so there is no plan at all (rather than an empty one)
    expect(p.crafts.some((c) => c.item === root), 'a fully stocked, no-AP-ingredient craft should be dropped').toBe(false);
    // ...whereas without the stock it is planned
    expect(planFor({})).toBeDefined();
  });

  it('still plans that craft when the stock is short by even one unit', () => {
    const p = planFor({ Board: 10_000, 'Wooden Barrel': 9_999 })!;
    expect(p, 'one barrel short should still need a plan').toBeDefined();
    expect(p.materials.find((m) => m.item === 'Nails')!.need).toBe(barrel!.ingredients.find((i) => i.item === 'Nails')!.quantity);
  });

  it('keeps a finished-milestone craft listed (remaining 0) even though nothing is needed', () => {
    const p = buildMilestonePlan(input({ masteryProgress: { [root]: 10_000 } })).crafts.find((c) => c.item === root);
    expect(p, 'remaining 0 should not be treated as "nothing to craft"').toBeDefined();
    expect(p!.remaining).toBe(0);
  });
});

describe('buildLocationGuide at locations with drops', () => {
  const big = 100;
  const crafted = fresh.crafts;
  const guides = runLocations.map((l) => ({ loc: l, guide: buildLocationGuide(l.name, input(), crafted, big) }));
  // Every ingredient anywhere in an item's recipe tree (intermediates too: some craftable items also drop)
  const rawOf = (item: string, into = new Set<string>(), seen = new Set<string>()): Set<string> => {
    const r = recipeOf(item);
    if (!r || seen.has(item)) return into;
    for (const i of r.ingredients) { into.add(i.item); rawOf(i.item, into, new Set(seen).add(item)); }
    return into;
  };
  const feedable = guides.filter(({ guide }) => guide.slots.some((s) => s.plan && s.fromHere.length > 0));

  it('finds locations whose drops feed Craftworks lines', () => {
    expect(feedable.length, 'no location has a root line fed by its own drops: the data or the guide changed').toBeGreaterThan(3);
  });

  it('reports fromHere as non-passive drops at that location and elsewhere as short materials from other places', () => {
    for (const { loc, guide } of feedable) {
      for (const s of guide.slots.filter((x) => x.plan)) {
        const materials = new Map(s.plan!.materials.map((m) => [m.item, m]));
        for (const item of s.fromHere) {
          expect(dropsHere(item, loc.name), `${item} should be a good source at ${loc.name}`).toBe(true);
          expect(PASSIVE_MATERIALS.has(item), `${item} is passive so should not be a drop to farm`).toBe(false);
          expect(materials.has(item), `${item} should be a raw material of ${s.item}`).toBe(true);
        }
        for (const item of s.elsewhere) {
          expect(PASSIVE_MATERIALS.has(item)).toBe(false);
          expect(dropsHere(item, loc.name), `${item} is a good source at ${loc.name} so should not be "elsewhere"`).toBe(false);
          expect(s.fromHere).not.toContain(item);
        }
      }
    }
  });

  it('never lists a passive material as farmed here, even where one drops', () => {
    // Stone, Iron, Wood and the like drop at some locations but refill by themselves
    const passiveDropsHere = runLocations.filter((l) => l.drops.some((d) => PASSIVE_MATERIALS.has(d.item)));
    expect(passiveDropsHere.length, 'expected at least one location where a passive material drops').toBeGreaterThan(0);
    for (const l of passiveDropsHere) {
      const g = buildLocationGuide(l.name, input(), crafted, big);
      for (const s of g.slots) for (const item of [...s.fromHere, ...s.elsewhere]) expect(PASSIVE_MATERIALS.has(item)).toBe(false);
    }
  });

  it('prices perThousand by the slowest drop the line needs per craft', () => {
    let checked = 0;
    for (const { loc, guide } of feedable) {
      for (const s of guide.slots.filter((x) => x.plan && x.fromHere.length > 0)) {
        const perCraft = Math.max(...s.fromHere.map((item) => {
          const need = s.plan!.materials.find((m) => m.item === item)!.need;
          const rate = locs[item].find((l) => l.name === loc.name && l.rate)!.rate!;
          return (need / s.plan!.remaining) * rate;
        }));
        expect(s.perThousand).toBeCloseTo(1000 / perCraft, 6);
        expect(Number.isFinite(s.perThousand)).toBe(true);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(0);
  });

  it('is Infinity per thousand for a root line that takes nothing from here, and for sub-lines', () => {
    for (const { guide } of guides) {
      for (const s of guide.slots) {
        if (s.feeds || s.fromHere.length === 0) expect(s.perThousand).toBe(Infinity);
      }
    }
  });

  it('orders root lines fully-fed first, then easiest, then most AP, then most crafts per attempt', () => {
    let pairs = 0;
    for (const { guide } of feedable) {
      const roots = guide.slots.filter((s) => s.plan && s.fromHere.length > 0);
      for (let i = 1; i < roots.length; i++) {
        const a = roots[i - 1];
        const b = roots[i];
        const ka = [Number(a.elsewhere.length > 0), a.plan!.ease, -a.plan!.totalPts, -a.perThousand];
        const kb = [Number(b.elsewhere.length > 0), b.plan!.ease, -b.plan!.totalPts, -b.perThousand];
        let order = 0;
        for (let k = 0; k < ka.length && order === 0; k++) order = Math.sign(ka[k] - kb[k]);
        expect(order, `${a.item} should not come after ${b.item}`).toBeLessThanOrEqual(0);
        pairs++;
      }
    }
    expect(pairs, 'need locations with several candidate lines to check order').toBeGreaterThan(3);
  });

  it('puts every line fed by drops here ahead of the passive-only lines', () => {
    for (const { guide } of guides) {
      const roots = guide.slots.filter((s) => s.plan);
      const firstPassive = roots.findIndex((s) => s.fromHere.length === 0);
      if (firstPassive === -1) continue;
      for (const s of roots.slice(firstPassive)) expect(s.fromHere).toEqual([]);
    }
  });

  it('marks sub-lines made from drops here as "drops", with a recipe tree that uses a drop from here', () => {
    let seen = 0;
    for (const { loc, guide } of guides) {
      for (const s of guide.slots.filter((x) => x.source === 'drops')) {
        const raw = rawOf(s.item);
        expect([...raw].some((i) => dropsHere(i, loc.name) && !PASSIVE_MATERIALS.has(i)), `${s.item} at ${loc.name} is "drops" but uses nothing from here`).toBe(true);
        seen++;
      }
    }
    expect(seen, 'expected at least one sub-line made from local drops').toBeGreaterThan(0);
  });

  it('marks sub-lines that use nothing from here as "mastery" only while they still earn AP', () => {
    let mastery = 0;
    for (const { loc, guide } of guides) {
      for (const s of guide.slots.filter((x) => x.source === 'mastery')) {
        expect(s.progress, `${s.item} is a mastery sub-line so should have progress`).not.toBeNull();
        expect(s.difficulty).not.toBeNull();
        expect([...rawOf(s.item)].some((i) => dropsHere(i, loc.name) && !PASSIVE_MATERIALS.has(i))).toBe(false);
        mastery++;
      }
      for (const s of guide.slots.filter((x) => x.source === 'passive')) {
        expect(s.progress, `${s.item} has no AP left so should have no progress`).toBeNull();
      }
    }
    expect(mastery).toBeGreaterThan(0);
  });

  it('gives a sub-line with no AP left no progress and a zero target, but keeps its difficulty', () => {
    const { loc, guide } = feedable.find(({ guide }) => guide.slots.some((s) => s.feeds && s.progress))!;
    const sub = guide.slots.find((s) => s.feeds && s.progress)!;
    expect(sub.target, 'sub-line with progress should have a target').toBeGreaterThan(0);
    const done = input({ masteryLevels: { [sub.item]: 2 } });
    const g2 = buildLocationGuide(loc.name, done, buildMilestonePlan(done).crafts, big);
    const again = g2.slots.find((s) => s.item === sub.item);
    expect(again, `${sub.item} should still be a sub-line once mastered`).toBeDefined();
    expect(again!.progress).toBeNull();
    expect(again!.target).toBe(0);
    expect(again!.difficulty).toBe(sub.difficulty);
    expect(again!.source).not.toBe('mastery');
  });

  it('never repeats an item, and puts a sub-line ahead of the line it feeds when that line has a slot', () => {
    for (const { guide } of feedable) {
      const items = guide.slots.map((s) => s.item);
      expect(new Set(items).size).toBe(items.length);
      guide.slots.forEach((s, i) => {
        // "feeds" can also name an item with no slot of its own (e.g. a cooked intermediate), so only check when it has one
        if (s.feeds && items.includes(s.feeds)) expect(items.indexOf(s.feeds), `${s.item} feeds ${s.feeds}`).toBeGreaterThan(i);
      });
    }
  });

  it('keeps a chain together or leaves it out when the slots cannot hold root plus sub-lines', () => {
    for (const { loc, guide } of feedable) {
      for (let n = 1; n <= 4; n++) {
        const g = buildLocationGuide(loc.name, input(), crafted, n);
        expect(g.slots.length).toBeLessThanOrEqual(n);
        // A sub-line is never left without a root after it
        const lastRootAt = g.slots.map((s) => !!s.plan).lastIndexOf(true);
        g.slots.forEach((s, i) => { if (s.feeds) expect(lastRootAt, `${s.item} has no root line after it`).toBeGreaterThan(i); });
      }
      expect(guide.slots.length).toBeGreaterThan(0);
    }
  });

  it('skips lines that need no more crafting', () => {
    const { loc, guide } = feedable[0];
    const root = guide.slots.find((s) => s.plan && s.fromHere.length > 0)!;
    const done = input({ masteryProgress: { [root.item]: 10_000 } });
    const g2 = buildLocationGuide(loc.name, done, buildMilestonePlan(done).crafts, big);
    expect(g2.slots.some((s) => s.item === root.item && s.plan), 'a finished root should not get a slot').toBe(false);
  });
});

describe('buildLocationGuide: stocked intermediates Craftworks cannot make', () => {
  const cwCan = (item: string) => {
    const m = masteries.find((x) => x.name === item);
    if (m) return m.method === 'crafting' || m.method === 'steelworks';
    const r = recipeOf(item);
    return !!r && !r.ingredients.some((i) => i.item.toLowerCase() === 'cooking pot');
  };
  const treeOf = (item: string, into = new Set<string>()): Set<string> => {
    for (const i of recipeOf(item)?.ingredients ?? []) { into.add(i.item); treeOf(i.item, into); }
    return into;
  };

  it('does not draw on a local drop for an intermediate that stock already covers', () => {
    let proven = 0;
    for (const l of runLocations) {
      const base = buildLocationGuide(l.name, input(), fresh.crafts, 100);
      for (const s of base.slots.filter((x) => x.plan && x.fromHere.length > 0)) {
        for (const ing of recipeOf(s.item)!.ingredients) {
          if (!recipeOf(ing.item) || cwCan(ing.item)) continue;
          const others = recipeOf(s.item)!.ingredients.filter((o) => o !== ing);
          // A drop reachable only through this intermediate
          const only = s.fromHere.filter((d) => treeOf(ing.item).has(d) && !others.some((o) => o.item === d || treeOf(o.item).has(d)));
          if (only.length === 0) continue;
          const stocked = input({ inventory: { [ing.item]: s.plan!.remaining * ing.quantity } });
          const again = buildLocationGuide(l.name, stocked, buildMilestonePlan(stocked).crafts, 100).slots.find((x) => x.item === s.item && x.plan);
          if (!again) continue; // lost its drops entirely, so it is no longer a candidate here
          for (const d of only) expect(again.fromHere, `${d} only comes via stocked ${ing.item}`).not.toContain(d);
          proven++;
        }
      }
    }
    expect(proven, 'expected a root whose local drop only reaches it through a non-Craftworks intermediate').toBeGreaterThan(0);
  });
});

describe('buildLocationGuide: passive-only lines', () => {
  // A line whose raw materials aren't passive can still run without farming when stock covers them
  const c = fresh.crafts.find((p) => p.method === 'crafting' && p.remaining > 0 && p.farm.length > 0 && p.materials.some((m) => !m.passive && m.short > 0));

  it('only fills slots from stocked lines at a place with no drops', () => {
    expect(c, 'need a crafting root with a non-passive short material').toBeDefined();
    const stocked = Object.fromEntries(c!.materials.map((m) => [m.item, m.need]));
    const stockedInput = input({ inventory: stocked });
    const plan = buildMilestonePlan(stockedInput).crafts.find((p) => p.item === c!.item)!;
    expect(plan.materials.every((m) => m.short === 0), 'stock should cover every material').toBe(true);

    const withStock = buildLocationGuide('Nowhere', stockedInput, [plan], 20);
    const root = withStock.slots.find((s) => s.item === c!.item);
    expect(root, `${c!.item} should run on stock alone`).toBeDefined();
    expect(root!.fromHere).toEqual([]);
    expect(root!.elsewhere).toEqual([]);
    expect(root!.perThousand).toBe(Infinity);

    // The same line with an empty bag is short of non-passive materials and gets no slot
    const without = buildLocationGuide('Nowhere', input(), [c!], 20);
    expect(without.slots.some((s) => s.item === c!.item)).toBe(false);
  });

  it('ranks passive-only lines by total AP, then easiest', () => {
    const stockedAll: Record<string, number> = {};
    for (const p of fresh.crafts) for (const m of p.materials) stockedAll[m.item] = Math.max(stockedAll[m.item] ?? 0, m.need);
    const inp = input({ inventory: stockedAll });
    const plans = buildMilestonePlan(inp).crafts;
    const g = buildLocationGuide('Nowhere', inp, plans, 200);
    const roots = g.slots.filter((s) => s.plan);
    expect(roots.length, 'stock for everything should fill slots at a place with no drops').toBeGreaterThan(1);
    for (let i = 1; i < roots.length; i++) {
      const a = roots[i - 1].plan!;
      const b = roots[i].plan!;
      expect(a.totalPts > b.totalPts || (a.totalPts === b.totalPts && a.ease <= b.ease), `${a.item} before ${b.item}`).toBe(true);
    }
  });
});

describe('buildFarmLadder: stocked materials from elsewhere', () => {
  const isCrop = (item: string) => masteries.find((m) => m.name === item)?.method === 'farming';

  it('only plans a craft at a location once stock covers the materials that drop elsewhere', () => {
    let proven = 0;
    outer: for (const l of runLocations) {
      for (const p of fresh.crafts) {
        if (p.remaining === 0) continue;
        const live = p.materials.filter((m) => !m.passive && m.short > 0);
        const off = live.filter((m) => !dropsHere(m.item, l.name) && !isCrop(m.item));
        if (off.length === 0 || !live.some((m) => dropsHere(m.item, l.name))) continue;
        // Short of something that only drops elsewhere: it can't be planned from this location
        const before = buildFarmLadder(l.name, l.type, input(), [p], []);
        if (before.steps.some((s) => s.item === p.item)) continue;
        const stocked = input({ inventory: Object.fromEntries(off.map((m) => [m.item, m.need])) });
        const plan = buildMilestonePlan(stocked).crafts.find((c) => c.item === p.item)!;
        const after = buildFarmLadder(l.name, l.type, stocked, [plan], []);
        const step = after.steps.find((s) => s.item === p.item);
        if (!step) continue; // too many attempts for the ladder cap
        expect(step.kind).toBe('craft');
        expect(step.pts).toBeGreaterThan(0);
        proven++;
        if (proven >= 3) break outer;
      }
    }
    expect(proven, 'expected stock for off-location materials to unlock at least one craft step').toBeGreaterThan(0);
  });
});

describe('buildFarmLadder: finished crafts', () => {
  it('ignores a craft with nothing remaining, even at a location its materials drop at', () => {
    const l = runLocations.find((x) => buildFarmLadder(x.name, x.type, input(), fresh.crafts, []).steps.some((s) => s.kind === 'craft'))!;
    expect(l, 'need a location whose ladder has a craft step').toBeDefined();
    const step = buildFarmLadder(l.name, l.type, input(), fresh.crafts, []).steps.find((s) => s.kind === 'craft')!;
    const done = input({ masteryProgress: { [step.item]: 10_000 } });
    const plan = buildMilestonePlan(done).crafts.find((c) => c.item === step.item)!;
    expect(plan.remaining).toBe(0);
    const ladder = buildFarmLadder(l.name, l.type, done, [plan], []);
    expect(ladder.steps).toEqual([]);
  });
});

describe('summarizeCraftMilestones', () => {
  const base = fresh.crafts[0];
  const craft = (over: Partial<CraftPlan>): CraftPlan => ({ ...base, attempts: 5, other: [], remaining: 10, ...over });

  it('has a fresh craft to build fixtures from', () => {
    expect(base).toBeDefined();
  });

  it('is all zeros with no crafts', () => {
    expect(summarizeCraftMilestones([])).toEqual({ tenK: 0, hundredK: 0, apOnOffer: 0, noFarming: 0 });
  });

  it('counts each tier and adds up the AP', () => {
    const s = summarizeCraftMilestones([craft({ pts: 10 }), craft({ pts: 10 }), craft({ pts: 100 })]);
    expect(s).toMatchObject({ tenK: 2, hundredK: 1, apOnOffer: 120 });
  });

  it('counts a chain as no farming only with no attempts, no other materials and something remaining', () => {
    const s = summarizeCraftMilestones([
      craft({ attempts: 0 }),
      craft({ attempts: 3 }),
      craft({ attempts: 0, other: ['Gold Feather'] }),
      craft({ attempts: 0, remaining: 0 }),
    ]);
    expect(s.noFarming).toBe(1);
  });

  it('matches a fresh save counted from its crafts alone', () => {
    const s = summarizeCraftMilestones(fresh.crafts);
    expect(s.tenK).toBe(fresh.crafts.filter((p) => p.pts === 10).length);
    expect(s.apOnOffer).toBe(fresh.crafts.reduce((n, p) => n + p.pts, 0));
    expect(s.apOnOffer).toBeLessThan([...fresh.crafts, ...fresh.gathers].reduce((n, p) => n + p.pts, 0));
  });
});
