// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

// The real module only exists inside a Vite build (see vite.config.ts), so each
// test mocks it and re-imports the hook to get a fresh shared loader.
let importCount = 0;
async function setup(descriptions: () => Promise<Record<string, string>> = async () => ({ q1: 'First quest', q2: 'Second quest' })) {
  vi.resetModules();
  importCount = 0;
  vi.doMock('virtual:quest-descriptions', async () => {
    importCount++;
    return { default: await descriptions() };
  });
  ({ useQuestDescription } = await import('./useQuestDescription'));
}

type Hook = (id: string, enabled: boolean) => string | undefined;
let useQuestDescription: Hook;
let root: Root;
let container: HTMLElement;
const seen: Record<string, (string | undefined)[]> = {};

const record = (id: string, value: string | undefined) => (seen[id] ??= []).push(value);

function Probe({ id, enabled }: { id: string; enabled: boolean }) {
  record(id, useQuestDescription(id, enabled));
  return null;
}
const render = (props: { id: string; enabled: boolean }[]) =>
  act(async () => root.render(props.map((p) => createElement(Probe, { key: p.id, ...p }))));
const last = (id: string) => seen[id].at(-1);

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});

beforeEach(async () => {
  for (const k of Object.keys(seen)) delete seen[k];
  await setup();
  container = document.createElement('div');
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
});

describe('useQuestDescription', () => {
  it('loads nothing while the card is collapsed', async () => {
    await render([{ id: 'q1', enabled: false }]);
    expect(last('q1')).toBeUndefined();
    expect(importCount).toBe(0);
  });

  it('shows undefined while loading, then the description', async () => {
    let resolve!: (d: Record<string, string>) => void;
    await setup(() => new Promise((r) => { resolve = r; }));
    await render([{ id: 'q1', enabled: true }]);
    expect(last('q1')).toBeUndefined();
    await act(async () => resolve({ q1: 'First quest' }));
    expect(last('q1')).toBe('First quest');
  });

  it('gives an empty string for a quest with no description', async () => {
    await render([{ id: 'q9', enabled: true }]);
    expect(last('q9')).toBe('');
  });

  it('loads the descriptions once for every card', async () => {
    await render([{ id: 'q1', enabled: true }, { id: 'q2', enabled: true }]);
    expect([last('q1'), last('q2')]).toEqual(['First quest', 'Second quest']);
    await render([{ id: 'q1', enabled: false }, { id: 'q2', enabled: true }, { id: 'q3', enabled: true }]);
    expect(last('q3')).toBe('');
    expect(importCount).toBe(1);
  });

  it('shows an already-loaded description straight away in a newly mounted card', async () => {
    await render([{ id: 'q1', enabled: true }]);
    await render([{ id: 'q1', enabled: true }, { id: 'q2', enabled: false }]);
    expect(seen.q2).toEqual(['Second quest']);
  });

  it('serves the description with only simple formatting kept', async () => {
    await setup(async () => ({ q1: '<b onclick="x()">Hi</b><script>x()</script><br>' }));
    await render([{ id: 'q1', enabled: true }]);
    expect(last('q1')).toBe('<b>Hi</b><br>');
  });

  it('leaves the description out if the chunk fails to load', async () => {
    await setup(() => Promise.reject(new Error('blocked')));
    await render([{ id: 'q1', enabled: true }]);
    expect(last('q1')).toBe('');
  });

  it('ignores a load that finishes after the card is gone', async () => {
    let resolve!: (d: Record<string, string>) => void;
    await setup(() => new Promise((r) => { resolve = r; }));
    await render([{ id: 'q1', enabled: true }]);
    const before = seen.q1.length;
    await render([]);
    await act(async () => resolve({ q1: 'First quest' }));
    expect(seen.q1).toHaveLength(before);
  });
});
