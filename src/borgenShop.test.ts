import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { borgenOffers, lastCampRestock, parseBorgenShop, shortDate, toStock } from './borgenShop';

describe('parseBorgenShop', () => {
  it('reads Mercantile items, prices and the Bucks balance', () => {
    const text = [
      'Borgen Mercantile',
      'Take a look',
      'Magic Bean',
      'A bean of some description.',
      '− + +MAX',
      '25 Bucks',
      'Shiny Rock',
      '− +',
      '1,200 Borgen Bucks',
      'You currently have 3,400 Borgen Bucks',
    ].join('\n');

    expect(parseBorgenShop(text)).toEqual({
      shop: 'mercantile',
      currency: 'Borgen Bucks',
      items: [
        { item: 'Magic Bean', price: 25 },
        { item: 'Shiny Rock', price: 1_200 },
      ],
      balance: 3_400,
    });
  });

  it("recognises Borgen's Camp by its Ancient Coins prices", () => {
    const capture = parseBorgenShop(['Take a look', 'Old Relic', '500 Ancient Coins'].join('\n'));
    expect(capture?.shop).toBe('camp');
    expect(capture?.currency).toBe('Ancient Coins');
    expect(capture?.items).toEqual([{ item: 'Old Relic', price: 500 }]);
  });

  it('uses the last "Take a look" when older pages are still in the text', () => {
    const text = ['Take a look', 'Stale Item', '10 Bucks', 'Take a look', 'Fresh Item', '20 Bucks'].join('\n');
    expect(parseBorgenShop(text)?.items).toEqual([{ item: 'Fresh Item', price: 20 }]);
  });

  it('strips bullet prefixes, blank lines and stray whitespace', () => {
    const text = '  Take a look  \n\n* Magic Bean\n  \n* 5 Bucks\n';
    expect(parseBorgenShop(text)?.items).toEqual([{ item: 'Magic Bean', price: 5 }]);
  });

  it('accepts a singular "Borgen Buck" price and leaves the balance undefined when absent', () => {
    const capture = parseBorgenShop('Take a look\nOne Thing\n1 Borgen Buck');
    expect(capture).toEqual({
      shop: 'mercantile',
      currency: 'Borgen Bucks',
      items: [{ item: 'One Thing', price: 1 }],
      balance: undefined,
    });
  });

  it('takes the first line of a block as the name and ignores description and control lines', () => {
    const text = ['Take a look', 'Fancy Hat', 'Looks very fancy.', 'Worn by nobles.', '− + +MAX', '+MAX', '40 Bucks'].join('\n');
    expect(parseBorgenShop(text)?.items).toEqual([{ item: 'Fancy Hat', price: 40 }]);
  });

  it('skips a price line that has no item name before it', () => {
    const text = ['Take a look', '− + +MAX', '10 Bucks', 'Real Item', '20 Bucks'].join('\n');
    expect(parseBorgenShop(text)?.items).toEqual([{ item: 'Real Item', price: 20 }]);
  });

  it('decides the currency from the first price line', () => {
    const text = ['Take a look', 'A', '5 Ancient Coins', 'B', '6 Bucks'].join('\n');
    const capture = parseBorgenShop(text);
    expect(capture?.currency).toBe('Ancient Coins');
    expect(capture?.shop).toBe('camp');
    expect(capture?.items).toEqual([{ item: 'A', price: 5 }, { item: 'B', price: 6 }]);
  });

  it('returns null when it is not a shop page', () => {
    expect(parseBorgenShop('Some other page\n25 Bucks')).toBeNull();
    expect(parseBorgenShop('Take a look\nnothing priced here')).toBeNull();
  });
});

describe('lastCampRestock', () => {
  // 2026-12-02 and 2026-12-09 are Wednesdays
  it('is the same Wednesday once 05:00 UTC has passed', () => {
    expect(lastCampRestock(new Date('2026-12-09T10:00:00Z')).toISOString()).toBe('2026-12-09T05:00:00.000Z');
  });

  it('is the previous Wednesday before 05:00 UTC', () => {
    expect(lastCampRestock(new Date('2026-12-09T04:59:00Z')).toISOString()).toBe('2026-12-02T05:00:00.000Z');
  });

  it('looks back from later in the week', () => {
    expect(lastCampRestock(new Date('2026-12-05T12:00:00Z')).toISOString()).toBe('2026-12-02T05:00:00.000Z');
  });
});

describe('borgenOffers', () => {
  const old = '2020-01-01T00:00:00.000Z';

  it('lists every shop that sells the item', () => {
    const offers = borgenOffers('Bean', {
      mercantile: { items: [{ item: 'Bean', price: 25 }], currency: 'Borgen Bucks', capturedAt: old },
      camp: { items: [{ item: 'Bean', price: 3 }], currency: 'Ancient Coins', capturedAt: old },
    });
    expect(offers.map((o) => [o.shop, o.price])).toEqual([
      ['Borgen Mercantile', 25],
      ["Borgen's Camp", 3],
    ]);
  });

  it('marks only Camp stock captured before the last restock as outdated', () => {
    const offers = borgenOffers('Bean', {
      mercantile: { items: [{ item: 'Bean', price: 25 }], currency: 'Borgen Bucks', capturedAt: old },
      camp: { items: [{ item: 'Bean', price: 3 }], currency: 'Ancient Coins', capturedAt: old },
    });
    expect(offers.map((o) => o.outdated)).toEqual([false, true]);
  });

  it('does not mark a fresh Camp capture as outdated', () => {
    const [offer] = borgenOffers('Bean', {
      camp: { items: [{ item: 'Bean', price: 3 }], currency: 'Ancient Coins', capturedAt: new Date().toISOString() },
    });
    expect(offer.outdated).toBe(false);
  });

  it('returns nothing for an item no shop sells', () => {
    expect(borgenOffers('Bean', {})).toEqual([]);
  });
});

describe('shortDate', () => {
  it('formats an ISO timestamp as day and short month, without the year', () => {
    // Built from local noon so the day is the same in any timezone
    const date = new Date(2026, 2, 15, 12);
    const out = shortDate(date.toISOString());
    expect(out).toContain('15');
    expect(out).toContain(date.toLocaleDateString(undefined, { month: 'short' }));
    expect(out).not.toContain('2026');
  });
});

describe('toStock', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-09T05:30:00Z'));
  });
  afterEach(() => vi.useRealTimers());

  it('keeps the capture and stamps it with the current time', () => {
    const capture = { shop: 'camp' as const, currency: 'Ancient Coins', items: [{ item: 'Relic', price: 9 }], balance: 7 };
    expect(toStock(capture)).toEqual({
      items: [{ item: 'Relic', price: 9 }],
      currency: 'Ancient Coins',
      balance: 7,
      capturedAt: '2026-12-09T05:30:00.000Z',
    });
  });

  it('drops the shop key and passes through a missing balance', () => {
    const stock = toStock({ shop: 'mercantile', currency: 'Borgen Bucks', items: [] });
    expect(stock).not.toHaveProperty('shop');
    expect(stock.balance).toBeUndefined();
  });
});
