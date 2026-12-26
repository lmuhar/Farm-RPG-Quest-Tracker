import { describe, expect, it } from 'vitest';
import { compareQuests, formatCompact, parseItems, parseRoman, questSortKey } from './utils';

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

describe('formatCompact', () => {
  it('rounds up small counts and keeps thousands separators off below 1K', () => {
    expect(formatCompact(0)).toBe('0');
    expect(formatCompact(12.2)).toBe('13');
    expect(formatCompact(999)).toBe('999');
  });

  it('uses one decimal for 1K to 10K and whole K from 10K', () => {
    expect(formatCompact(1_000)).toBe('1.0K');
    expect(formatCompact(3_450)).toBe('3.5K');
    expect(formatCompact(9_999)).toBe('10.0K');
    expect(formatCompact(10_000)).toBe('10K');
    expect(formatCompact(45_600)).toBe('46K');
  });

  it('switches to M with one decimal from a million', () => {
    expect(formatCompact(1_000_000)).toBe('1.0M');
    expect(formatCompact(2_345_678)).toBe('2.3M');
  });
});
