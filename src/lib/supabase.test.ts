import { afterEach, describe, expect, it, vi } from 'vitest';

const createClient = vi.hoisted(() => vi.fn(() => ({ marker: 'client' })));
vi.mock('@supabase/supabase-js', () => ({ createClient }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  createClient.mockClear();
});

describe('supabase client module', () => {
  it('creates the client once from the Vite env vars and exports it', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'http://x');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'k');
    vi.resetModules();

    const mod = await import('./supabase');

    expect(createClient).toHaveBeenCalledTimes(1);
    expect(createClient).toHaveBeenCalledWith('http://x', 'k');
    expect(mod.supabase).toEqual({ marker: 'client' });
  });

  // This only documents that the module has no validation of its own. The real createClient
  // throws on an empty URL, so adding a guard later is not a regression.
  it('passes the values through untouched when the env vars are missing (no validation of its own)', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    vi.resetModules();

    await import('./supabase');

    expect(createClient).toHaveBeenCalledWith('', '');
  });
});
