// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import path from 'path';
import { fileURLToPath } from 'url';

// The entry point only wires things together: it reads the bundler-injected Supabase
// settings, builds the app and listens. createApp is faked so nothing really listens.
const h = vi.hoisted(() => ({
  createApp: vi.fn(),
  listen: vi.fn(),
}));
vi.mock('./app', () => ({ createApp: h.createApp }));

const here = path.dirname(fileURLToPath(import.meta.url));

const load = async () => {
  vi.resetModules();
  await import('./index');
};

let logSpy: ReturnType<typeof vi.spyOn>;
const savedPort = process.env.PORT;

beforeEach(() => {
  h.createApp.mockReset();
  h.listen.mockReset();
  h.createApp.mockReturnValue({ listen: h.listen });
  vi.stubGlobal('__SUPABASE_URL__', 'https://example.supabase.test');
  vi.stubGlobal('__SUPABASE_ANON_KEY__', 'anon-key-123');
  delete process.env.PORT;
  logSpy = vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  logSpy.mockRestore();
  if (savedPort === undefined) delete process.env.PORT;
  else process.env.PORT = savedPort;
});

describe('server entry point', () => {
  it('builds the app from the injected Supabase settings and the dist folder next to the server', async () => {
    await load();
    expect(h.createApp).toHaveBeenCalledTimes(1);
    expect(h.createApp).toHaveBeenCalledWith({
      supabaseUrl: 'https://example.supabase.test',
      supabaseAnonKey: 'anon-key-123',
      distDir: path.join(here, '../dist'),
    });
  });

  it('listens on port 8080 when PORT is not set, and logs it once listening', async () => {
    await load();
    expect(h.listen).toHaveBeenCalledTimes(1);
    expect(h.listen.mock.calls[0][0]).toBe(8080);
    expect(logSpy).not.toHaveBeenCalled();
    h.listen.mock.calls[0][1]();
    expect(logSpy).toHaveBeenCalledWith('Farm RPG Tracker running on port 8080');
  });

  it('uses the PORT environment variable as a number', async () => {
    process.env.PORT = '3456';
    await load();
    expect(h.listen.mock.calls[0][0]).toBe(3456);
    h.listen.mock.calls[0][1]();
    expect(logSpy).toHaveBeenCalledWith('Farm RPG Tracker running on port 3456');
  });
});
