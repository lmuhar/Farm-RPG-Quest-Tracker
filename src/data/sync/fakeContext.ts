// An in-memory SyncContext for the sync tests: pages and data files come from
// plain objects, and writes are checked against their schemas (as the script
// does) and kept in `written`.
import { assertValidData } from '../schemas.ts';
import type { SyncContext } from './pages.ts';

export interface FakeContextOptions {
  /** src/data files by name. */
  files?: Record<string, unknown>;
  /** Page results by path ("q/some-quest"); a missing path is a 404. */
  pages?: Record<string, unknown>;
  now?: Date;
}

export function fakeContext({ files = {}, pages = {}, now }: FakeContextOptions = {}) {
  const written: Record<string, unknown> = {};
  const logs: string[] = [];
  const warnings: string[] = [];
  const fetched: string[] = [];
  const ctx: SyncContext = {
    fetchPage: async (path) => {
      fetched.push(path);
      return path in pages ? structuredClone(pages[path]) : null;
    },
    readJson: <T>(file: string) => structuredClone(files[file]) as T,
    writeJson: (file, data) => {
      assertValidData(file, data);
      written[file] = data;
    },
    log: (message) => void logs.push(message),
    warn: (message) => void warnings.push(message),
    now,
  };
  return { ctx, written, logs, warnings, fetched };
}
