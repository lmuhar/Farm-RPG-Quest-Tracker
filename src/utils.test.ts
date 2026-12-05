import { describe, expect, it } from 'vitest';
import { compareQuests, parseItems, parseRoman, questSortKey } from './utils';

describe('parseRoman', () => {
  it('reads numerals used in quest names', () => {
    expect(parseRoman('I')).toBe(1);
    expect(parseRoman('IV')).toBe(4);
    expect(parseRoman('IX')).toBe(9);
    expect(parseRoman('XIV')).toBe(14);
    expect(parseRoman('XIX')).toBe(19);
  });

  it('is case-insensitive', () => {
    expect(parseRoman('iii')).toBe(3);
  });
});

describe('questSortKey', () => {
  it('splits a trailing numeral off the name', () => {
    expect(questSortKey('Big Boom III')).toEqual(['Big Boom', 3]);
  });

  it('leaves names without a numeral alone', () => {
    expect(questSortKey('Plain Quest')).toEqual(['Plain Quest', 0]);
  });
});

describe('compareQuests', () => {
  it('orders by name, then numerically by numeral (so II comes before X)', () => {
    const sorted = ['A X', 'B I', 'A II', 'A I'].sort(compareQuests);
    expect(sorted).toEqual(['A I', 'A II', 'A X', 'B I']);
  });
});

describe('parseItems', () => {
  it('parses "Nx Item" lists separated by semicolons', () => {
    expect(parseItems('5x Wood; 12x Iron')).toEqual([
      { quantity: 5, item: 'Wood' },
      { quantity: 12, item: 'Iron' },
    ]);
  });

  it('treats an item without a count as one', () => {
    expect(parseItems('Apple')).toEqual([{ quantity: 1, item: 'Apple' }]);
  });

  it('returns nothing for empty or "None"', () => {
    expect(parseItems('')).toEqual([]);
    expect(parseItems('None')).toEqual([]);
    expect(parseItems('  ')).toEqual([]);
  });
});
