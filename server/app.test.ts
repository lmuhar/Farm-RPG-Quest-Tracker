// @vitest-environment node
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { Server } from 'http';
import type { AddressInfo } from 'net';
import { createApp, createRateLimiter, CONTENT_SECURITY_POLICY } from './app';
import { widgetSummary } from './widget';

const SUPABASE_URL = 'https://example.supabase.test';
const ANON = 'anon-key-123';
const KEY = 'k'.repeat(40);
const BIG_JS = 'console.log("quest");\n'.repeat(500);

let distDir: string;
beforeAll(() => {
  distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'app-test-'));
  fs.writeFileSync(path.join(distDir, 'index.html'), '<p>spa</p>');
  fs.writeFileSync(path.join(distDir, 'hello.txt'), 'static-ok');
  fs.mkdirSync(path.join(distDir, 'assets'));
  fs.writeFileSync(path.join(distDir, 'assets', 'index-abc123.js'), BIG_JS);
});
afterAll(() => {
  fs.rmSync(distDir, { recursive: true, force: true });
});

describe('createRateLimiter', () => {
  it('allows 30 calls, limits the 31st, and keeps IPs separate', () => {
    const rl = createRateLimiter(() => 1000);
    for (let i = 0; i < 30; i++) expect(rl.limited('a')).toBe(false);
    expect(rl.limited('a')).toBe(true);
    expect(rl.limited('a')).toBe(true);
    expect(rl.limited('b')).toBe(false);
  });

  it('resets the window only strictly after reset time', () => {
    let t = 0;
    const rl = createRateLimiter(() => t);
    for (let i = 0; i < 31; i++) rl.limited('a');
    t = 60_000;
    expect(rl.limited('a')).toBe(true);
    t = 60_001;
    expect(rl.limited('a')).toBe(false);
    expect(rl.hits.get('a')).toEqual({ n: 1, reset: 120_001 });
  });

  it('clears the map when more than 10,000 IPs are tracked', () => {
    const rl = createRateLimiter(() => 5);
    for (let i = 0; i < 31; i++) rl.limited('victim');
    expect(rl.limited('victim')).toBe(true);
    for (let i = 0; i < 10_000; i++) rl.limited(`ip-${i}`);
    expect(rl.hits.size).toBe(0);
    expect(rl.limited('victim')).toBe(false);
  });
});

describe('server', () => {
  let server: Server;
  let base: string;
  const fetchMock = vi.fn<typeof fetch>();

  async function start() {
    const app = createApp({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: ANON, distDir, fetch: fetchMock });
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  const widget = (headers: Record<string, string> = {}) => fetch(`${base}/api/widget`, { headers });
  const okRow = (row: unknown) => new Response(JSON.stringify(row), { status: 200 });

  afterEach(async () => {
    server.closeAllConnections();
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fetchMock.mockReset();
  });

  describe('GET /api/widget', () => {
    it('returns 429 on the 31st request per fly-client-ip, other IPs unaffected', async () => {
      await start();
      fetchMock.mockImplementation(async () => okRow({ state: {}, updated_at: 'x' }));
      for (let i = 0; i < 30; i++) {
        expect((await widget({ 'fly-client-ip': '1.1.1.1', 'x-widget-key': KEY })).status).toBe(200);
      }
      const res = await widget({ 'fly-client-ip': '1.1.1.1', 'x-widget-key': KEY });
      expect(res.status).toBe(429);
      expect(await res.json()).toEqual({ error: 'Too many requests' });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(fetchMock).toHaveBeenCalledTimes(30);
      expect((await widget({ 'fly-client-ip': '2.2.2.2', 'x-widget-key': KEY })).status).toBe(200);
    });

    it('falls back to req.ip when fly-client-ip is absent', async () => {
      await start();
      for (let i = 0; i < 30; i++) expect((await widget({ 'x-widget-key': 'short' })).status).toBe(401);
      const res = await widget({ 'x-widget-key': 'short' });
      expect(res.status).toBe(429);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['missing', undefined],
      ['31 chars', 'a'.repeat(31)],
      ['129 chars', 'a'.repeat(129)],
    ])('returns 401 for a %s key without calling Supabase', async (_n, key) => {
      await start();
      const res = await widget(key === undefined ? {} : { 'x-widget-key': key });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Missing or invalid widget key' });
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([32, 128])('lets a %i-char key reach Supabase', async (len) => {
      await start();
      fetchMock.mockResolvedValue(okRow(null));
      const res = await widget({ 'x-widget-key': 'a'.repeat(len) });
      expect(res.status).toBe(401);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('calls the widget_state RPC with the right request', async () => {
      await start();
      fetchMock.mockResolvedValue(okRow(null));
      await widget({ 'x-widget-key': KEY });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe(`${SUPABASE_URL}/rest/v1/rpc/widget_state`);
      expect(init?.method).toBe('POST');
      expect(init?.headers).toEqual({
        apikey: ANON,
        Authorization: `Bearer ${ANON}`,
        'Content-Type': 'application/json',
      });
      expect(JSON.parse(init?.body as string)).toEqual({ p_key: KEY });
    });

    it('returns 502 when Supabase answers non-ok', async () => {
      await start();
      fetchMock.mockResolvedValue(new Response('boom', { status: 500 }));
      const res = await widget({ 'x-widget-key': KEY });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'Could not reach saved data' });
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('returns 502 when the Supabase fetch rejects', async () => {
      await start();
      fetchMock.mockRejectedValue(new Error('network down'));
      const res = await widget({ 'x-widget-key': KEY });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'Could not reach saved data' });
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('returns 502 when Supabase returns invalid JSON', async () => {
      await start();
      fetchMock.mockResolvedValue(new Response('not json{', { status: 200 }));
      const res = await widget({ 'x-widget-key': KEY });
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: 'Could not reach saved data' });
    });

    it('returns 401 Unknown widget key when the row is null', async () => {
      await start();
      fetchMock.mockResolvedValue(okRow(null));
      const res = await widget({ 'x-widget-key': KEY });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Unknown widget key' });
      expect(res.headers.get('cache-control')).toBe('no-store');
    });

    it('returns the widget summary for a valid row', async () => {
      await start();
      const state = { questStatuses: {}, inventory: { Apple: 3 }, masteryProgress: { Apple: 9000, Pear: 500 } };
      const updated = '2025-01-02T03:04:05Z';
      fetchMock.mockResolvedValue(okRow({ state, updated_at: updated }));
      const res = await widget({ 'x-widget-key': KEY });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      const body = await res.json();
      expect(body).toEqual(JSON.parse(JSON.stringify(widgetSummary(state, updated))));
      expect(body.updatedAt).toBe(updated);
      expect(body.mastery.map((m: { item: string }) => m.item)).toEqual(['Apple', 'Pear']);
    });
  });

  describe('static files and SPA fallback', () => {
    it('serves static files without no-store', async () => {
      await start();
      const res = await fetch(`${base}/hello.txt`);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('static-ok');
      expect(res.headers.get('cache-control')).not.toBe('no-store');
    });

    it('gzips the main JS file when the client accepts gzip', async () => {
      await start();
      const res = await fetch(`${base}/assets/index-abc123.js`, { headers: { 'Accept-Encoding': 'gzip' } });
      expect(res.status).toBe(200);
      expect(res.headers.get('content-encoding')).toBe('gzip');
      expect(await res.text()).toBe(BIG_JS);
    });

    it('sends the JS file uncompressed when the client does not accept gzip', async () => {
      await start();
      const res = await fetch(`${base}/assets/index-abc123.js`, { headers: { 'Accept-Encoding': 'identity' } });
      expect(res.headers.get('content-encoding')).toBeNull();
      expect(await res.text()).toBe(BIG_JS);
    });

    it.each(['/', '/some/deep/unknown/route'])('serves index.html for %s', async (route) => {
      await start();
      const res = await fetch(`${base}${route}`);
      expect(res.status).toBe(200);
      expect(await res.text()).toBe('<p>spa</p>');
      expect(res.headers.get('cache-control')).not.toBe('no-store');
    });

    it.each(['/', '/hello.txt', '/api/widget'])('sends the content security headers for %s', async (route) => {
      await start();
      const res = await fetch(`${base}${route}`);
      expect(res.headers.get('content-security-policy')).toBe(CONTENT_SECURITY_POLICY);
      expect(res.headers.get('content-security-policy')).toContain("script-src 'self'");
      expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    });
  });
});

describe('createApp defaults', () => {
  const servers: Server[] = [];
  const realFetch = globalThis.fetch;

  async function listen(opts: Partial<Parameters<typeof createApp>[0]> = {}) {
    const app = createApp({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: ANON, distDir, ...opts });
    const server = await new Promise<Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    servers.push(server);
    return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  }

  afterEach(async () => {
    vi.unstubAllGlobals();
    for (const s of servers.splice(0)) {
      s.closeAllConnections();
      await new Promise<void>((resolve) => s.close(() => resolve()));
    }
  });

  it('uses the global fetch, looked up when the request arrives', async () => {
    const base = await listen(); // no fetch option
    const supabase = vi.fn(async () => new Response(JSON.stringify({ state: {}, updated_at: 'now' }), { status: 200 }));
    // Installed after createApp, so it only works if the lookup happens per call.
    // Requests to the test server itself still go to the real fetch.
    vi.stubGlobal('fetch', (input: Parameters<typeof fetch>[0], init?: RequestInit) =>
      String(input).startsWith(SUPABASE_URL) ? supabase() : realFetch(input, init),
    );
    const res = await fetch(`${base}/api/widget`, { headers: { 'x-widget-key': KEY } });
    expect(res.status).toBe(200);
    expect(supabase).toHaveBeenCalledTimes(1);
  });

  it('gives each app its own rate limiter when none is passed in', async () => {
    const a = await listen();
    const b = await listen();
    for (let i = 0; i < 30; i++) expect((await fetch(`${a}/api/widget`)).status).toBe(401);
    expect((await fetch(`${a}/api/widget`)).status).toBe(429);
    expect((await fetch(`${b}/api/widget`)).status).toBe(401);
  });

  it('uses a limiter passed in, so two apps can share one', async () => {
    const limiter = createRateLimiter();
    const a = await listen({ rateLimiter: limiter });
    const b = await listen({ rateLimiter: limiter });
    for (let i = 0; i < 30; i++) expect((await fetch(`${a}/api/widget`)).status).toBe(401);
    expect((await fetch(`${b}/api/widget`)).status).toBe(429);
  });
});
