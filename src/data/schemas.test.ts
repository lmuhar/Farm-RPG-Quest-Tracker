import { describe, expect, it } from 'vitest';
import { assertValidData, dataProblems, isPlaceholderName, itemList } from './schemas';

const quest = {
  id: '1', name: 'Fake Fishing I', npc: 'Thomas', requiredNpcLevel: 0,
  itemsRequired: '5x Drum; 5x Yellow Perch', rewardItems: 'None', questline: 'Fake Fishing',
  startDate: '', endDate: '9/30/2026', farmingLv: 3, fishingLv: 3, craftingLv: 0, exploringLv: 0,
  description: 'Fish.',
};

describe('isPlaceholderName', () => {
  it('spots buddy.farm placeholders, alone or in a list', () => {
    expect(isPlaceholderName('Unknown(1506)')).toBe(true);
    expect(isPlaceholderName('1x Unknown(1506); 50x Corn')).toBe(true);
    expect(isPlaceholderName('Valve')).toBe(false);
    expect(isPlaceholderName('Unknown Treasure')).toBe(false);
  });
});

describe('itemList', () => {
  const problems = (value: string) => itemList.safeParse(value).error?.issues.map((i) => i.message) ?? [];

  it('accepts "None" and well-formed lists', () => {
    expect(problems('None')).toEqual([]);
    expect(problems('5x Drum; 1x Valve')).toEqual([]);
  });

  it('rejects an empty list', () => {
    expect(problems('')).toEqual(['empty item list (use "None")']);
  });

  it('rejects entries that do not parse or have no quantity', () => {
    expect(problems('5 Drum; 0x Valve')).toEqual(['bad item entry "5 Drum"', 'bad item entry "0x Valve"']);
  });

  it('rejects placeholder item names', () => {
    expect(problems('1x Unknown(1506); 50x Corn')).toEqual(['placeholder item name "Unknown(1506)"']);
  });
});

describe('dataProblems', () => {
  it('passes valid data', () => {
    expect(dataProblems('quests.json', [quest])).toEqual([]);
    expect(dataProblems('quests.json', [{ ...quest, startDate: '10/22/2025', towerLv: 5, prereqId: '2' }])).toEqual([]);
  });

  it('reports each problem with its path', () => {
    expect(dataProblems('quests.json', [{ ...quest, id: 'x', itemsRequired: '', extra: 1 }])).toEqual([
      '0.id: id must be digits',
      '0.itemsRequired: empty item list (use "None")',
      '0: Unrecognized key: "extra"',
    ]);
  });

  it('accepts a hand-curated drop location only tagged manual: true', () => {
    const farm = { name: 'Farm', type: 'farming' };
    expect(dataProblems('item-locations.json', { 'Gold Peas': [{ ...farm, manual: true }] })).toEqual([]);
    expect(dataProblems('item-locations.json', { 'Gold Peas': [{ ...farm, manual: false }] })).toHaveLength(1);
  });

  it('accepts only M/D/YYYY quest dates without leading zeros', () => {
    const dateProblems = (startDate: string) => dataProblems('quests.json', [{ ...quest, startDate }]);
    for (const ok of ['', '1/2/2026', '12/31/2026', '10/20/2025']) expect(dateProblems(ok)).toEqual([]);
    for (const bad of ['2025-10-22', '09/30/2026', '9/03/2026', '13/1/2026', '1/32/2026', '0/1/2026', '1/1/26']) {
      expect(dateProblems(bad)).toEqual(['0.startDate: bad date: use M/D/YYYY']);
    }
  });

  it('reports a wrong top-level shape at the root', () => {
    expect(dataProblems('recipes.json', {})).toEqual(['(root): Invalid input: expected array, received object']);
  });

  it('rejects placeholder item names as keys and values', () => {
    expect(dataProblems('item-images.json', { 'Unknown(12)': '/img/items/1.png' })).toEqual([
      'Unknown(12): placeholder item name "Unknown(12)"',
    ]);
    expect(dataProblems('recipes.json', [{ id: 'etl_5', name: 'Valve', ingredients: [{ item: 'Unknown(3)', quantity: 1 }] }]))
      .toEqual(['0.ingredients.0.item: placeholder item name "Unknown(3)"']);
  });

  it('rejects an item with no entries', () => {
    expect(dataProblems('item-sources.json', { Drum: [] })).toEqual(['Drum: no entries']);
  });
});

describe('assertValidData', () => {
  it('returns quietly for valid data', () => {
    expect(() => assertValidData('quests.json', [quest])).not.toThrow();
  });

  it('throws for a file with no schema', () => {
    expect(() => assertValidData('nope.json', [])).toThrow('nope.json: no schema in src/data/schemas.ts');
  });

  it('lists the problems it found', () => {
    expect(() => assertValidData('quests.json', [{ ...quest, rewardItems: '' }])).toThrow(
      'quests.json failed validation (1 problems):\n  0.rewardItems: empty item list (use "None")',
    );
  });

  it('shows only the first few problems', () => {
    const bad = [1, 2, 3].map(() => ({ ...quest, rewardItems: '' }));
    expect(() => assertValidData('quests.json', bad, 2)).toThrow(/1\.rewardItems[^]*… and 1 more$/);
    expect(() => assertValidData('quests.json', bad, 2)).not.toThrow(/2\.rewardItems: empty/);
  });
});
