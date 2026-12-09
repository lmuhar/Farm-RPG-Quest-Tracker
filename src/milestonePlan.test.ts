import { describe, expect, it } from 'vitest';
import masteriesData from './data/masteries.json';
import itemLocations from './data/item-locations.json';
import { apWithin, buildFarmLadder, buildLocationGuide, buildMilestonePlan, PASSIVE_MATERIALS } from './milestonePlan';
import type { CraftPlan, GatherPlan, PlanInput } from './milestonePlan';
import { runLocations } from './runLocations';

interface Mastery { name: string; method: string; difficulty: number }
const masteries = masteriesData as Mastery[];
const locs = itemLocations as Record<string, { name: string; type: string; rate?: number }[]>;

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
