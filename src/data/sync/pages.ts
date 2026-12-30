// Fetching buddy.farm pages for the sync (`scripts/sync-buddyfarm.mjs`), and
// the context each sync step runs in. Like the rest of src/data/sync, this is
// loaded by the script with Node's type stripping: import other .ts files with
// their extension, types with `import type`, and no JSON imports or DOM/React.
import { assertPageShape, pageList } from '../syncChecks.ts';

export const BASE = 'https://buddy.farm/page-data';
export const CONCURRENCY = 6;

// What a sync step can do. The script wires this to fetch and src/data/*.json;
// tests use an in-memory one (fakeContext.ts).
export interface SyncContext {
  /** A page's `result`, or null when buddy.farm has no such page (404). */
  fetchPage(path: string): Promise<unknown>;
  /** A file in src/data, parsed. */
  readJson<T>(file: string): T;
  /** Checks `data` against its schema and writes it if it changed. */
  writeJson(file: string, data: unknown): void;
  log(message: string): void;
  warn(message: string): void;
  /** "Now", for dropping ended quests from item sources. Defaults to the real time. */
  now?: Date;
}

// buddy.farm page slugs: lowercase, every run of non-alphanumerics becomes "-"
// (trailing dashes are kept, e.g. "What is Halloween?" → "what-is-halloween-").
// A <br/> in a quest name counts as a space.
export const slugify = (name: string): string =>
  name.replace(/<br\s*\/?>/gi, ' ').toLowerCase().replace(/[^a-z0-9]+/g, '-');

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err));

export interface FetchPageOptions {
  fetch?: typeof fetch;
  base?: string;
  /** Tries per page before giving up. */
  attempts?: number;
  sleep?: (ms: number) => Promise<void>;
}

// A fetchPage for SyncContext: returns the page's `result`, null on a 404, and
// retries anything else with backoff (2s, 4s, 8s) before throwing.
export function createFetchPage({
  fetch: fetchFn = fetch,
  base = BASE,
  attempts = 4,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}: FetchPageOptions = {}): (path: string) => Promise<unknown> {
  return async (path) => {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetchFn(`${base}/${path}/page-data.json`);
        if (res.status === 404) return null;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return ((await res.json()) as { result?: unknown }).result;
      } catch (err) {
        if (attempt >= attempts) throw new Error(`${path}: ${errorMessage(err)}`);
        await sleep(1000 * 2 ** attempt);
      }
    }
  };
}

// Runs `fn` over `list` with at most `concurrency` calls in flight, keeping order.
export async function mapPool<T, R>(list: readonly T[], fn: (item: T) => Promise<R>, concurrency = CONCURRENCY): Promise<R[]> {
  const out = new Array<R>(list.length);
  let next = 0;
  await Promise.all(Array.from({ length: concurrency }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await fn(list[i]);
    }
  }));
  return out;
}

// The first entry of a page's `data.farmrpg.<key>` list, checked for the fields
// we read, or null when the list is empty.
export function pageEntry<T>(result: unknown, key: string, page: string, lists: readonly string[], fields?: readonly string[]): T | null {
  const entry = pageList(result, ['data', 'farmrpg', key], page)[0] ?? null;
  if (entry) assertPageShape(entry, lists, page, fields);
  return entry as T | null;
}

// buddy.farm's `data.farmrpg.<key>` list on a listing page (quests, tower).
export const listingOf = <T>(result: unknown, key: string, page: string): T[] =>
  pageList(result, ['data', 'farmrpg', key], page) as T[];
