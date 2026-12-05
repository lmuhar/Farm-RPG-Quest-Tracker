import { describe, expect, it } from 'vitest';
import { addMasteryCount, parseMasteryText } from './masteryParse';

describe('addMasteryCount', () => {
  const run = (count: number) => {
    const levels: Record<string, number> = {};
    const progress: Record<string, number> = {};
    addMasteryCount(levels, progress, 'Apple', count);
    return { levels, progress };
  };

  it('keeps progress but no level below 10k', () => {
    expect(run(9_999)).toEqual({ levels: {}, progress: { Apple: 9_999 } });
  });

  it('is Mastered (1) at exactly 10k', () => {
    expect(run(10_000)).toEqual({ levels: { Apple: 1 }, progress: { Apple: 10_000 } });
  });

  it('is Grand (2) at 100k', () => {
    expect(run(100_000)).toEqual({ levels: { Apple: 2 }, progress: { Apple: 100_000 } });
  });

  it('is Mega (3) at 1M and stops tracking progress', () => {
    expect(run(1_000_000)).toEqual({ levels: { Apple: 3 }, progress: {} });
  });
});

describe('parseMasteryText', () => {
  it('pairs each item with the progress line directly after it', () => {
    const text = [
      'Mastery In-Progress',
      'Apple',
      '1,234 / 10,000 Progress',
      'Track',
      'Oak',
      '150,000 / 1,000,000 Progress',
      '45%',
      'Mega Thing',
      '1,000,000 / 1,000,000 Progress',
    ].join('\n');

    expect(parseMasteryText(text)).toEqual({
      levels: { Oak: 2, 'Mega Thing': 3 },
      progress: { Apple: 1_234, Oak: 150_000 },
    });
  });

  it('drops page chrome that is not followed by a progress line', () => {
    const text = ['Some Tier Header', 'Peach', '10,000 / 100,000 Progress'].join('\n');
    expect(parseMasteryText(text)).toEqual({ levels: { Peach: 1 }, progress: { Peach: 10_000 } });
  });

  it('strips the "* " bullets the clipboard adds', () => {
    const text = ['* Peach', '* 2,500 / 10,000 Progress'].join('\n');
    expect(parseMasteryText(text).progress).toEqual({ Peach: 2_500 });
  });

  it('returns empty maps for unrelated text', () => {
    expect(parseMasteryText('hello\nworld')).toEqual({ levels: {}, progress: {} });
  });
});
