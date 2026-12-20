import { describe, expect, it } from 'vitest';
import { craftItemId, craftworksSuggestions, isWorkshopCraft } from './craftworksSuggest';
import type { ItemNeed } from './itemNeeds';

const need = (have: number, n: number): ItemNeed => ({ have, need: n, state: have >= n ? 'ok' : 'short', lines: [] });
const lots = { Wood: 10_000, Iron: 10_000, Stone: 10_000, Straw: 10_000, Nails: 10_000 };

describe('craftItemId', () => {
  it("gives a recipe's game item id, and undefined for anything not crafted", () => {
    expect(craftItemId('Board')).toBe('21');
    expect(craftItemId('Wood')).toBeUndefined();
  });
});

describe('isWorkshopCraft', () => {
  it('is true for Workshop recipes only', () => {
    expect(isWorkshopCraft('Board')).toBe(true);
    expect(isWorkshopCraft('Mushroom Stew')).toBe(false); // cooked
    expect(isWorkshopCraft('Wood')).toBe(false);          // not crafted
  });
});

describe('craftworksSuggestions', () => {
  it('suggests short Workshop quest items, furthest from done first', () => {
    const needs = new Map([['Board', need(90, 100)], ['Twine', need(0, 50)], ['Wood', need(0, 10)]]);
    const out = craftworksSuggestions(needs, { ...lots, Board: 90 }, new Set());
    expect(out.map((s) => s.item)).toEqual(['Twine', 'Board']);
    expect(out[0]).toMatchObject({ short: 50, need: 50, forItems: [] });
  });

  it('includes craftable parts of what the quests need', () => {
    const needs = new Map([['Fancy Pipe', need(0, 10)]]);
    const out = craftworksSuggestions(needs, lots, new Set());
    const ring = out.find((s) => s.item === 'Iron Ring');
    expect(ring).toMatchObject({ short: 30, forItems: ['Fancy Pipe'] });
  });

  it('counts spare parts you already hold', () => {
    const needs = new Map([['Fancy Pipe', need(0, 10)]]);
    const out = craftworksSuggestions(needs, { ...lots, 'Iron Ring': 30 }, new Set());
    expect(out.map((s) => s.item)).toEqual(['Fancy Pipe']);
  });

  it('skips items already on the list or done', () => {
    const needs = new Map([['Board', need(0, 10)], ['Twine', need(0, 10)], ['Iron Ring', need(20, 10)]]);
    expect(craftworksSuggestions(needs, { ...lots, 'Iron Ring': 20 }, new Set(['Board'])).map((s) => s.item)).toEqual(['Twine']);
  });

  it('suggests items even without the ingredients to craft them yet', () => {
    const needs = new Map([['Board', need(0, 10)], ['Twine', need(0, 20)]]);
    expect(craftworksSuggestions(needs, {}, new Set()).map((s) => s.item)).toEqual(['Twine', 'Board']);
  });

  it('returns at most the limit', () => {
    const needs = new Map([['Board', need(0, 10)], ['Twine', need(0, 10)], ['Iron Ring', need(0, 10)]]);
    expect(craftworksSuggestions(needs, lots, new Set(), 2)).toHaveLength(2);
  });
});
