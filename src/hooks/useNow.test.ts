// @vitest-environment happy-dom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { useNow } from './useNow';

let seen: number[] = [];
function Harness({ intervalMs }: { intervalMs?: number }) {
  seen.push(useNow(intervalMs));
  return null;
}

let root: Root | null = null;
const mount = async (intervalMs?: number) => {
  root = createRoot(document.createElement('div'));
  await act(async () => root!.render(createElement(Harness, { intervalMs })));
};

beforeAll(() => {
  Reflect.set(globalThis, 'IS_REACT_ACT_ENVIRONMENT', true);
});

beforeEach(() => {
  seen = [];
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(new Date('2026-12-17T03:00:00Z'));
});

afterEach(async () => {
  if (root) await act(async () => root!.unmount());
  root = null;
  vi.useRealTimers();
});

describe('useNow', () => {
  it('returns the current time on mount', async () => {
    await mount();
    expect(seen.at(-1)).toBe(Date.parse('2026-12-17T03:00:00Z'));
  });

  it('moves forward every minute', async () => {
    await mount();
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(seen.at(-1)).toBe(Date.parse('2026-12-17T03:01:00Z'));
    await act(async () => { vi.advanceTimersByTime(60_000); });
    expect(seen.at(-1)).toBe(Date.parse('2026-12-17T03:02:00Z'));
  });

  it('does not change between ticks', async () => {
    await mount();
    const renders = seen.length;
    await act(async () => { vi.advanceTimersByTime(59_999); });
    expect(seen.length).toBe(renders);
  });

  it('takes a custom interval', async () => {
    await mount(1_000);
    await act(async () => { vi.advanceTimersByTime(1_000); });
    expect(seen.at(-1)).toBe(Date.parse('2026-12-17T03:00:01Z'));
  });

  it('stops ticking after unmount', async () => {
    await mount();
    await act(async () => root!.unmount());
    root = null;
    expect(vi.getTimerCount()).toBe(0);
  });
});
