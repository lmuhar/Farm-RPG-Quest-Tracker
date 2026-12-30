import express from 'express';
import compression from 'compression';
import path from 'path';
import { widgetSummary } from './widget';

export interface RateLimiter {
  limited(ip: string): boolean;
  hits: Map<string, { n: number; reset: number }>;
}

// 30 requests per IP per minute
export function createRateLimiter(now: () => number = () => Date.now()): RateLimiter {
  const hits = new Map<string, { n: number; reset: number }>();
  return {
    hits,
    limited(ip) {
      const t = now();
      const h = hits.get(ip);
      if (!h || t > h.reset) {
        hits.set(ip, { n: 1, reset: t + 60_000 });
        if (hits.size > 10_000) hits.clear();
        return false;
      }
      return ++h.n > 30;
    },
  };
}

// Scripts load only from this site. If Supabase realtime's worker mode is ever
// turned on, add worker-src 'self' blob:.
export const CONTENT_SECURITY_POLICY =
  "script-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

export interface AppOptions {
  supabaseUrl: string;
  supabaseAnonKey: string;
  distDir: string;
  fetch?: typeof fetch;          // default: the global fetch, looked up at call time
  rateLimiter?: RateLimiter;     // default: a fresh limiter per app
}

// ── iOS widget ───────────────────────────────────────────────────────────────
// The widget sends its key in the X-Widget-Key header. The key goes to the
// Supabase function widget_state, which only returns the data saved by the
// user that key belongs to. This server holds no secret of its own.
export function createApp(opts: AppOptions) {
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const limiter = opts.rateLimiter ?? createRateLimiter();

  const app = express();
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.set('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    res.set('X-Content-Type-Options', 'nosniff');
    next();
  });
  // gzip JS, CSS, HTML and JSON (including /api/widget) for clients that accept it
  app.use(compression());

  app.get('/api/widget', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (limiter.limited(req.get('fly-client-ip') ?? req.ip ?? '')) return res.status(429).json({ error: 'Too many requests' });
    const key = req.get('x-widget-key') ?? '';
    if (key.length < 32 || key.length > 128) return res.status(401).json({ error: 'Missing or invalid widget key' });
    try {
      const r = await doFetch(`${opts.supabaseUrl}/rest/v1/rpc/widget_state`, {
        method: 'POST',
        headers: {
          apikey: opts.supabaseAnonKey,
          Authorization: `Bearer ${opts.supabaseAnonKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_key: key }),
      });
      if (!r.ok) return res.status(502).json({ error: 'Could not reach saved data' });
      const row = (await r.json()) as { state: object; updated_at: string } | null;
      if (!row) return res.status(401).json({ error: 'Unknown widget key' });
      res.json(widgetSummary(row.state, row.updated_at));
    } catch {
      res.status(502).json({ error: 'Could not reach saved data' });
    }
  });

  app.use(express.static(opts.distDir));

  // A regex catch-all: express 5 no longer accepts '*' as a path
  app.get(/.*/, (_req, res) => {
    res.sendFile(path.join(opts.distDir, 'index.html'));
  });

  return app;
}
