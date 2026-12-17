import { describe, expect, it } from 'vitest';
import type { Plugin } from 'vite';
import quests from './data/quests.json';
import { questDescriptions } from '../vite.config';

// The quest-descriptions plugin in vite.config.ts, run by hand: the app's
// quests.json must lose every description, and the virtual module must serve
// them all, so the main chunk carries none of the text.
type Hook = (this: unknown, ...args: unknown[]) => unknown;
const plugin = questDescriptions() as Plugin & Record<'resolveId' | 'load' | 'transform', Hook>;
const ctx = { addWatchFile: () => {} };
const QUESTS_ID = '/repo/src/data/quests.json';
const raw = JSON.stringify(quests);
const withDescription = quests.filter((q) => q.description);

describe('quest-descriptions Vite plugin', () => {
  it('strips every description from the app’s quests.json', () => {
    const out = plugin.transform.call(ctx, raw, QUESTS_ID) as { code: string };
    const stripped = JSON.parse(out.code) as Record<string, unknown>[];
    expect(stripped).toHaveLength(quests.length);
    expect(stripped.some((q) => 'description' in q)).toBe(false);
    const { description: _dropped, ...firstWithout } = quests[0];
    expect(stripped[0]).toEqual(firstWithout);
    // No description text survives anywhere in the module
    for (const q of withDescription.slice(0, 50)) expect(out.code).not.toContain(q.description);
  });

  it('matches quests.json imported with a query or Windows separators', () => {
    expect(plugin.transform.call(ctx, raw, QUESTS_ID + '?import')).not.toBeNull();
    expect(plugin.transform.call(ctx, raw, 'C:\\repo\\src\\data\\quests.json')).not.toBeNull();
  });

  it('leaves every other module alone', () => {
    expect(plugin.transform.call(ctx, raw, '/repo/src/data/recipes.json')).toBeNull();
    expect(plugin.transform.call(ctx, 'x', '/repo/other/quests.json.ts')).toBeNull();
  });

  it('serves every description from virtual:quest-descriptions', async () => {
    const resolved = plugin.resolveId.call(ctx, 'virtual:quest-descriptions') as string;
    expect(resolved).toBe('\0virtual:quest-descriptions');
    expect(plugin.resolveId.call(ctx, './something')).toBeNull();
    let watched = '';
    const code = plugin.load.call({ addWatchFile: (f: string) => (watched = f) }, resolved) as string;
    expect(watched.replace(/\\/g, '/')).toMatch(/\/src\/data\/quests\.json$/);
    const map = new Function(code.replace('export default', 'return'))() as Record<string, string>;
    expect(Object.keys(map)).toHaveLength(withDescription.length);
    for (const q of withDescription) expect(map[q.id]).toBe(q.description);
    expect(plugin.load.call(ctx, 'other')).toBeNull();
  });
});
