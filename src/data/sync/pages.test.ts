import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE, createFetchPage, listingOf, mapPool, pageEntry, slugify } from './pages.ts';
import { fakeContext } from './fakeContext.ts';
import questPage from './fixtures/quest-page.json';

describe('slugify', () => {
  it('lowercases and turns every run of other characters into a dash', () => {
    expect(slugify('The Rocket’s Red Glare XI')).toBe('the-rocket-s-red-glare-xi');
    expect(slugify('Wooden Box')).toBe('wooden-box');
  });

  it('keeps trailing dashes', () => {
    expect(slugify('What is Halloween?')).toBe('what-is-halloween-');
  });

  it('treats <br/> in a quest name as a space', () => {
    expect(slugify('Ribbet<br>Croak')).toBe('ribbet-croak');
    expect(slugify('Ribbet<br/>Croak')).toBe('ribbet-croak');
    expect(slugify('Ribbet<BR />Croak')).toBe('ribbet-croak');
  });
});

const response = (status: number, body: unknown = {}) =>
  ({ status, ok: status >= 200 && status < 300, json: async () => body }) as Response;

describe('createFetchPage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("fetches a page's page-data.json and returns its result", async () => {
    const fetchFn = vi.fn(async () => response(200, { result: questPage }));
    const fetchPage = createFetchPage({ fetch: fetchFn as unknown as typeof fetch });
    expect(await fetchPage('q/the-rocket-s-red-glare-xi')).toEqual(questPage);
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/q/the-rocket-s-red-glare-xi/page-data.json`);
  });

  it('returns null for a page buddy.farm does not have', async () => {
    const fetchPage = createFetchPage({ fetch: (async () => response(404)) as unknown as typeof fetch });
    expect(await fetchPage('i/nothing')).toBeNull();
  });

  it('retries failures with backoff', async () => {
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(response(503))
      .mockRejectedValueOnce(new Error('socket hang up'))
      .mockResolvedValueOnce(response(200, { result: { ok: 1 } }));
    const sleep = vi.fn(async () => {});
    const fetchPage = createFetchPage({ fetch: fetchFn, sleep, base: 'https://example.test' });
    expect(await fetchPage('tower')).toEqual({ ok: 1 });
    expect(sleep.mock.calls).toEqual([[2000], [4000]]);
    expect(fetchFn).toHaveBeenCalledWith('https://example.test/tower/page-data.json');
  });

  it('gives up after the last attempt, naming the page', async () => {
    const sleep = vi.fn(async () => {});
    const fetchPage = createFetchPage({ fetch: (async () => response(500)) as unknown as typeof fetch, sleep, attempts: 3 });
    await expect(fetchPage('quests')).rejects.toThrow('quests: HTTP 500');
    expect(sleep).toHaveBeenCalledTimes(2);
  });

  it('reports a thrown non-Error as text', async () => {
    const fetchPage = createFetchPage({ fetch: (() => Promise.reject('offline')) as unknown as typeof fetch, attempts: 1 });
    await expect(fetchPage('quests')).rejects.toThrow('quests: offline');
  });

  it('uses the global fetch and a real timer by default', async () => {
    vi.useFakeTimers();
    const fetchFn = vi.fn()
      .mockResolvedValueOnce(response(502))
      .mockResolvedValueOnce(response(200, { result: 'page' }));
    vi.stubGlobal('fetch', fetchFn);
    const result = createFetchPage()('tower');
    await vi.advanceTimersByTimeAsync(2000);
    expect(await result).toBe('page');
    expect(fetchFn).toHaveBeenCalledWith(`${BASE}/tower/page-data.json`);
  });
});

describe('mapPool', () => {
  it('keeps the order of the list', async () => {
    const out = await mapPool([30, 10, 20], async (ms) => {
      await new Promise((r) => setTimeout(r, ms));
      return ms * 2;
    });
    expect(out).toEqual([60, 20, 40]);
  });

  it('runs at most `concurrency` calls at once', async () => {
    let running = 0, peak = 0;
    await mapPool(Array.from({ length: 10 }, (_, i) => i), async () => {
      peak = Math.max(peak, ++running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
    }, 3);
    expect(peak).toBe(3);
  });

  it('returns an empty list for an empty input', async () => {
    expect(await mapPool([], async () => 1)).toEqual([]);
  });
});

describe('pageEntry', () => {
  it('returns the first entry of the list, checked for the fields read', () => {
    const entry = pageEntry<{ name: string }>(questPage, 'quests', 'q/x', ['requiredItems'], ['pred']);
    expect(entry?.name).toBe('The Rocket’s Red Glare XI');
  });

  it('returns null when the list is empty', () => {
    expect(pageEntry({ data: { farmrpg: { quests: [] } } }, 'quests', 'q/x', [])).toBeNull();
  });

  it('throws when the entry lacks a field the sync reads', () => {
    expect(() => pageEntry(questPage, 'quests', 'q/x', ['requiredItems'], ['renamedField']))
      .toThrow('buddy.farm schema changed: q/x has no renamedField field');
  });

  it('throws when the page has no such list', () => {
    expect(() => pageEntry({ data: {} }, 'items', 'i/x', [])).toThrow('i/x has no data.farmrpg.items list');
  });
});

describe('listingOf', () => {
  it('returns the data.farmrpg list of a listing page', () => {
    expect(listingOf({ data: { farmrpg: { towerRewards: [1, 2] } } }, 'towerRewards', 'tower')).toEqual([1, 2]);
  });

  it('throws when the listing moved', () => {
    expect(() => listingOf({ data: { farmrpg: {} } }, 'quests', 'quests')).toThrow('quests has no data.farmrpg.quests list');
  });
});

describe('fakeContext', () => {
  it('serves copies of pages and files, 404s unknown pages and checks writes', async () => {
    const files = { 'tower-levels.json': [] };
    const { ctx, written, fetched, logs, warnings } = fakeContext({ files, pages: { tower: { a: 1 } } });
    const page = await ctx.fetchPage('tower') as { a: number };
    page.a = 2;
    expect(await ctx.fetchPage('tower')).toEqual({ a: 1 });
    expect(await ctx.fetchPage('quests')).toBeNull();
    expect(fetched).toEqual(['tower', 'tower', 'quests']);
    ctx.readJson<unknown[]>('tower-levels.json').push(1);
    expect(files['tower-levels.json']).toEqual([]);
    ctx.log('hi');
    ctx.warn('careful');
    expect([logs, warnings]).toEqual([['hi'], ['careful']]);
    ctx.writeJson('tower-levels.json', []);
    expect(written).toEqual({ 'tower-levels.json': [] });
    expect(() => ctx.writeJson('tower-levels.json', [{ level: 0 }])).toThrow('tower-levels.json failed validation');
  });
});
