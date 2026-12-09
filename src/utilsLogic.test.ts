import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  calcCutlassRuns,
  calcGrowsNeeded,
  calcHoneyRuns,
  CUTLASS_PER_RUN,
  CUTLASS_TRIBAL_STAFF_PER_RUN,
  formatDoneBy,
  formatDuration,
  getQuestStatus,
  HONEY_PER_RUN,
  HONEY_RADISHES_PER_RUN,
  isCompletable,
  isLimitedTime,
  npcColor,
  resolveRawIngredients,
  statusColor,
} from './utils';
import type { PlayerProfile, Quest, QuestStatus } from './types';

function quest(over: Partial<Quest> = {}): Quest {
  return {
    id: 'q1', name: 'Q', npc: 'Thomas', requiredNpcLevel: 0, itemsRequired: '', rewardItems: '',
    questline: '', startDate: '', endDate: '', farmingLv: 0, fishingLv: 0, craftingLv: 0,
    exploringLv: 0, miningLv: 0, description: '', ...over,
  };
}

function player(over: Partial<PlayerProfile> = {}): PlayerProfile {
  return {
    farmingLv: 10, fishingLv: 10, craftingLv: 10, exploringLv: 10, cookingLv: 10, miningLv: 10,
    npcLevels: { Thomas: 5 }, ...over,
  };
}

describe('getQuestStatus', () => {
  it('is available when every requirement is met (boundaries are inclusive)', () => {
    const q = quest({ farmingLv: 10, fishingLv: 10, craftingLv: 10, exploringLv: 10, miningLv: 10, requiredNpcLevel: 5, towerLv: 3 });
    expect(getQuestStatus(q, player(), {}, 3)).toBe('available');
  });

  it.each([
    ['farming', { farmingLv: 11 }],
    ['fishing', { fishingLv: 11 }],
    ['crafting', { craftingLv: 11 }],
    ['exploring', { exploringLv: 11 }],
    ['mining', { miningLv: 11 }],
  ])('is locked when %s level is one too low', (_n, over) => {
    expect(getQuestStatus(quest(over), player(), {}, 0)).toBe('locked');
  });

  it('is locked when the NPC level is too low, or the NPC is unknown (level 0)', () => {
    expect(getQuestStatus(quest({ requiredNpcLevel: 6 }), player(), {}, 0)).toBe('locked');
    expect(getQuestStatus(quest({ npc: 'Nobody', requiredNpcLevel: 1 }), player(), {}, 0)).toBe('locked');
    expect(getQuestStatus(quest({ npc: 'Nobody', requiredNpcLevel: 0 }), player(), {}, 0)).toBe('available');
  });

  it('is locked when the tower level is too low, and ignores a missing towerLv', () => {
    expect(getQuestStatus(quest({ towerLv: 4 }), player(), {}, 3)).toBe('locked');
    expect(getQuestStatus(quest({ towerLv: undefined }), player(), {}, 0)).toBe('available');
  });

  it('treats a missing miningLv on an older saved profile as 0', () => {
    const old = player();
    delete (old as Partial<PlayerProfile>).miningLv;
    expect(getQuestStatus(quest({ miningLv: 0 }), old, {}, 0)).toBe('available');
    expect(getQuestStatus(quest({ miningLv: 1 }), old, {}, 0)).toBe('locked');
  });

  it('lets a saved active/completed status override locked requirements', () => {
    const hard = quest({ farmingLv: 99 });
    expect(getQuestStatus(hard, player(), { q1: 'completed' }, 0)).toBe('completed');
    expect(getQuestStatus(hard, player(), { q1: 'active' }, 0)).toBe('active');
  });

  it('ignores a saved "locked"/"available" status and recomputes', () => {
    const hard = quest({ farmingLv: 99 });
    expect(getQuestStatus(hard, player(), { q1: 'available' }, 0)).toBe('locked');
    expect(getQuestStatus(quest(), player(), { q1: 'locked' }, 0)).toBe('available');
  });
});

describe('resolveRawIngredients', () => {
  const recipes = new Map([
    ['plank', { ingredients: [{ item: 'Wood', quantity: 2 }] }],
    ['table', { ingredients: [{ item: 'Plank', quantity: 3 }, { item: 'Nail', quantity: 4 }] }],
    ['shelf', { ingredients: [{ item: 'Plank', quantity: 1 }, { item: 'Wood', quantity: 1 }] }],
  ]);

  it('returns the item itself when it has no recipe', () => {
    expect(resolveRawIngredients('Wood', 5, recipes)).toEqual(new Map([['Wood', 5]]));
  });

  it('expands nested recipes and scales by quantity', () => {
    const raw = resolveRawIngredients('Table', 2, recipes);
    expect(raw.get('Wood')).toBe(2 * 3 * 2);
    expect(raw.get('Nail')).toBe(8);
    expect(raw.size).toBe(2);
  });

  it('adds up a raw item reached by two different routes', () => {
    expect(resolveRawIngredients('Shelf', 1, recipes).get('Wood')).toBe(3);
  });

  it('looks recipes up case-insensitively but keeps the ingredient names as written', () => {
    expect(resolveRawIngredients('tAbLe', 1, recipes).has('Nail')).toBe(true);
  });

  it('stops on a cycle instead of recursing forever', () => {
    const cyc = new Map([
      ['a', { ingredients: [{ item: 'B', quantity: 1 }] }],
      ['b', { ingredients: [{ item: 'A', quantity: 2 }] }],
    ]);
    const raw = resolveRawIngredients('A', 1, cyc);
    expect(raw).toEqual(new Map([['A', 2]]));
  });

  it('treats a recipe with no ingredients as producing nothing', () => {
    const empty = new Map([['ghost', { ingredients: [] }]]);
    expect(resolveRawIngredients('Ghost', 3, empty).size).toBe(0);
  });
});

describe('isLimitedTime', () => {
  it('is true when either date is set', () => {
    expect(isLimitedTime(quest({ startDate: '2025-12-01' }))).toBe(true);
    expect(isLimitedTime(quest({ endDate: '2025-12-31' }))).toBe(true);
  });
  it('is false when both are empty', () => {
    expect(isLimitedTime(quest())).toBe(false);
  });
});

describe('formatDuration', () => {
  it('shows seconds under a minute', () => {
    expect(formatDuration(0.5)).toBe('30s');
    expect(formatDuration(0)).toBe('0s');
  });
  it('switches to minutes at exactly 1', () => {
    expect(formatDuration(1)).toBe('1m');
    expect(formatDuration(1.5)).toBe('1m 30s');
    expect(formatDuration(59)).toBe('59m');
  });
  it('switches to hours at exactly 60', () => {
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(61)).toBe('1h 1m');
    expect(formatDuration(120)).toBe('2h');
    expect(formatDuration(150)).toBe('2h 30m');
  });
  it('carries rounded seconds into the next minute and hour', () => {
    expect(formatDuration(0.9999)).toBe('1m');     // 59.994s rounds to 60s
    expect(formatDuration(1.9999)).toBe('2m');
    expect(formatDuration(59.999)).toBe('1h');     // not "59m 60s"
    expect(formatDuration(59.99)).toBe('59m 59s');
  });
  it('carries rounded minutes into the next hour', () => {
    expect(formatDuration(119.6)).toBe('2h');      // not "1h 60m"
    expect(formatDuration(119.4)).toBe('1h 59m');
    expect(formatDuration(89.5)).toBe('1h 30m');
  });
  it('rounds the hours branch from the original minutes, not twice', () => {
    expect(formatDuration(60)).toBe('1h');
    expect(formatDuration(60.4917)).toBe('1h');    // double rounding would give "1h 1m"
    expect(formatDuration(60.5)).toBe('1h 1m');
    expect(formatDuration(89.4917)).toBe('1h 29m');
  });
  it('rounds just under a minute to whole seconds', () => {
    expect(formatDuration(0.99)).toBe('59s');
  });
  it('never shows 60 of a smaller unit', () => {
    for (let m = 0; m < 5000; m += 0.0937) {
      expect(formatDuration(m)).not.toMatch(/\b60[sm]\b/);
    }
  });
});

describe('calcGrowsNeeded', () => {
  it('rounds up to whole grows', () => {
    expect(calcGrowsNeeded(36, 36)).toBe(1);
    expect(calcGrowsNeeded(37, 36)).toBe(2);
    expect(calcGrowsNeeded(0, 36)).toBe(0);
  });
  it('returns Infinity for zero plots (division by zero is not guarded)', () => {
    expect(calcGrowsNeeded(5, 0)).toBe(Infinity);
  });
});

describe('calcHoneyRuns / calcCutlassRuns', () => {
  it('needs whole daily runs, rounding the deficit up', () => {
    expect(calcHoneyRuns(HONEY_PER_RUN)).toEqual({ runs: 1, radishes: HONEY_RADISHES_PER_RUN });
    expect(calcHoneyRuns(HONEY_PER_RUN + 1)).toEqual({ runs: 2, radishes: 2 * HONEY_RADISHES_PER_RUN });
    expect(calcCutlassRuns(CUTLASS_PER_RUN)).toEqual({ runs: 1, tribalStaff: CUTLASS_TRIBAL_STAFF_PER_RUN });
    expect(calcCutlassRuns(CUTLASS_PER_RUN + 1)).toEqual({ runs: 2, tribalStaff: 2 * CUTLASS_TRIBAL_STAFF_PER_RUN });
  });
  it('needs no runs for no deficit', () => {
    expect(calcHoneyRuns(0)).toEqual({ runs: 0, radishes: 0 });
    expect(calcCutlassRuns(0)).toEqual({ runs: 0, tribalStaff: 0 });
  });
});

describe('isCompletable', () => {
  it('is true for a quest that needs nothing', () => {
    expect(isCompletable(quest({ itemsRequired: 'None' }), {})).toBe(true);
  });
  it('requires every item at its full quantity', () => {
    const q = quest({ itemsRequired: '2x Apple; 3x Pear' });
    expect(isCompletable(q, { Apple: 2, Pear: 3 })).toBe(true);
    expect(isCompletable(q, { Apple: 2, Pear: 2 })).toBe(false);
    expect(isCompletable(q, { Apple: 2 })).toBe(false);
  });
});

describe('npcColor / statusColor', () => {
  it('gives known NPCs their own colour and unknown NPCs the slate fallback', () => {
    expect(npcColor('Thomas')).toContain('blue');
    expect(npcColor('Jill')).toContain('green');
    expect(npcColor('Star Meerif')).toContain('slate');
    expect(npcColor('')).toBe(npcColor('Someone Else'));
  });

  it('gives each status a distinct style', () => {
    const statuses: QuestStatus[] = ['completed', 'active', 'available', 'locked'];
    const styles = statuses.map(statusColor);
    expect(new Set(styles).size).toBe(4);
    expect(statusColor('locked')).toContain('opacity-60');
  });
});

describe('formatDoneBy', () => {
  afterEach(() => vi.useRealTimers());

  const at = (h: number, m = 0) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2030, 5, 15, h, m, 0));
  };

  it('says "today" when it finishes later the same day', () => {
    at(10, 0);
    expect(formatDoneBy(30)).toMatch(/^today 10:30\s?AM$/);
  });

  it('says "tomorrow" when it crosses midnight', () => {
    at(23, 30);
    expect(formatDoneBy(60)).toMatch(/^tomorrow 12:30\s?AM$/);
  });

  it('gives a weekday and date for anything later', () => {
    at(10, 0);
    const out = formatDoneBy(3 * 24 * 60);
    expect(out).not.toMatch(/^(today|tomorrow)/);
    expect(out).toMatch(/^Tue, Jun 18 10:00\s?AM$/);
  });

  it('treats zero minutes as today', () => {
    at(9, 15);
    expect(formatDoneBy(0)).toMatch(/^today 9:15\s?AM$/);
  });
});
