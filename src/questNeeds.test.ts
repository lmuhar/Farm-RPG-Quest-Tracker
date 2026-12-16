import { describe, expect, it } from 'vitest';
import { breakDown, combineQuestNeeds, isHoldQuest, questLabel, questShortfalls, splitQuestNumber } from './questNeeds';
import type { Quest } from './types';

const STARMAPS = "Starting To Actually Realize <br/>Magic Ain't Pretty";
const PAMRATS = 'Pleasantly Arbitrating Misconstrued <br/>Rhetoric And Truths Skirted';

function quest(name: string, itemsRequired: string, questline = 'Some Line'): Quest {
  return { id: name, name, questline, itemsRequired } as Quest;
}

describe('isHoldQuest / questLabel', () => {
  it('recognises the STARMAPS and PAMRATS lines', () => {
    expect(isHoldQuest(quest('x', '', STARMAPS))).toBe(true);
    expect(isHoldQuest(quest('x', '', PAMRATS))).toBe(true);
    expect(isHoldQuest(quest('x', '', 'Some Line'))).toBe(false);
  });

  it('shortens hold quests to their acronym and number', () => {
    expect(questLabel(quest("Starting To Actually Realize <br/>Magic Ain't Pretty IV", '', STARMAPS))).toBe('STARMAPS IV');
    expect(questLabel(quest('Pleasantly Arbitrating Misconstrued <br/>Rhetoric And Truths Skirted III', '', PAMRATS))).toBe(
      'PAMRATS III',
    );
  });

  it('removes line breaks from other quest names', () => {
    expect(questLabel(quest('Big<br/>Boom   II', ''))).toBe('Big Boom II');
  });
});

describe('splitQuestNumber', () => {
  it('splits off a trailing Roman or Arabic part number', () => {
    expect(splitQuestNumber('Pleasantly Arbitrating Misconstrued<br/>Relational Affronts, Troubles Skirted VIII')).toEqual({
      title: 'Pleasantly Arbitrating Misconstrued Relational Affronts, Troubles Skirted',
      number: 'VIII',
    });
    expect(splitQuestNumber('Fishy Business 12')).toEqual({ title: 'Fishy Business', number: '12' });
  });

  it('leaves names without a part number alone', () => {
    expect(splitQuestNumber('The Baker<br/>Dozen')).toEqual({ title: 'The Baker Dozen', number: null });
    expect(splitQuestNumber('IV')).toEqual({ title: 'IV', number: null });
  });
});

describe('combineQuestNeeds', () => {
  it('sums items that quests take on turn-in', () => {
    const needs = combineQuestNeeds([quest('A', '5x Apple'), quest('B', '3x Apple')]);
    expect(needs.get('Apple')).toEqual({ need: 8, quests: ['A', 'B'] });
  });

  it('uses the largest amount across hold quests, not the sum', () => {
    const needs = combineQuestNeeds([
      quest('S I', '10x Apple', STARMAPS),
      quest('S II', '15x Apple', STARMAPS),
    ]);
    expect(needs.get('Apple')?.need).toBe(15);
  });

  it('adds the held amount on top of what normal quests take', () => {
    const needs = combineQuestNeeds([quest('A', '5x Apple'), quest('S I', '15x Apple', STARMAPS)]);
    expect(needs.get('Apple')?.need).toBe(20);
  });
});

// These use real recipes from src/data/recipes.json:
//   Shimmer Stone = 2x Unpolished Shimmer Stone
//   Unpolished Shimmer Stone = 1x Emberstone + 1x Sandstone
//   Mushroom Paste is cooked (3x Mushroom)
describe('breakDown', () => {
  it('breaks a crafted item down to the raw materials you gather', () => {
    const { raw, cook } = breakDown(new Map([['Shimmer Stone', 3]]), {}, new Map());
    expect(raw.get('Emberstone')).toEqual({ qty: 6, forItems: ['Shimmer Stone'], madeInto: ['Unpolished Shimmer Stone'] });
    expect(raw.get('Sandstone')?.qty).toBe(6);
    expect(cook.size).toBe(0);
  });

  it('uses spare intermediates from the inventory first', () => {
    const { raw } = breakDown(new Map([['Shimmer Stone', 3]]), { 'Unpolished Shimmer Stone': 4 }, new Map());
    expect(raw.get('Emberstone')?.qty).toBe(2);
  });

  it('never uses stock that is reserved for other quests', () => {
    const { raw } = breakDown(
      new Map([['Shimmer Stone', 3]]),
      { 'Unpolished Shimmer Stone': 4 },
      new Map([['Unpolished Shimmer Stone', 4]]),
    );
    expect(raw.get('Emberstone')?.qty).toBe(6);
  });

  it('stops cooked items at the Kitchen', () => {
    const { raw, cook } = breakDown(new Map([['Mushroom Paste', 2]]), {}, new Map());
    expect(cook.get('Mushroom Paste')?.qty).toBe(2);
    expect(raw.has('Mushroom')).toBe(false);
  });

  it('leaves out passive materials such as Wood', () => {
    const { raw } = breakDown(new Map([['Wood', 50]]), {}, new Map());
    expect(raw.size).toBe(0);
  });
});

describe('questShortfalls', () => {
  it('only breaks down what the inventory does not already cover', () => {
    const { needs, raw } = questShortfalls([quest('A', '3x Shimmer Stone')], { 'Shimmer Stone': 1 });
    expect(needs.get('Shimmer Stone')?.need).toBe(3);
    expect(raw.get('Emberstone')?.qty).toBe(4); // 2 short × 2 Unpolished × 1 Emberstone
  });

  it('is empty when everything is in stock', () => {
    const { raw, cook } = questShortfalls([quest('A', '3x Shimmer Stone')], { 'Shimmer Stone': 3 });
    expect(raw.size + cook.size).toBe(0);
  });
});
