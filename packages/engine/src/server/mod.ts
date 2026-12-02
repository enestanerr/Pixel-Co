// `POST /api/v1/mod/tick` (docs/18 §6, decision 0029 item 18): what the plugin's mod measured goes
// in as a `usage.snapshot` of the `mod` channel, and the band's summary (with the pane's rows when
// the pane is open) comes back. Behind the same token, Host and Origin checks as every route; no
// CORS header. The answer comes well inside the mod's two seconds: the route waits for the pipeline
// at most a moment, then answers with what the engine holds.
import { CommonQuery, type Lang, MOD_TICK_BODY_MAX, ModTickBody, type ModTickReply } from '@seyir/core';
import type { Hono } from 'hono';
import { type BandSources, bandReply } from '../mod/band.ts';
import type { ModBook } from '../mod/book.ts';
import { modUsageDraft } from '../mod/usage.ts';
import type { Pipeline } from '../pipeline/pipeline.ts';
import { body, langOf, query } from './http.ts';

export const MOD_TICK_PATH = '/api/v1/mod/tick';
/** How long the route waits for the measurement to be stored before it answers anyway. */
export const MOD_SETTLE_MS = 300;

export interface ModRouteDeps {
  pipeline: Pick<Pipeline, 'submit' | 'idle'>;
  book: ModBook;
  sources: BandSources;
  /** Writes the summaries the measurement changed now, so the answer already shows it. */
  flush?: () => void;
  /** The engine's language; a `?lang=` on the request wins, the request's `Accept-Language` comes last. */
  lang?: () => Lang | undefined;
  settleMs?: number;
}

/** Waits for `p`, or `ms`, whichever comes first. */
async function within(p: Promise<void>, ms: number): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      p,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, ms);
        timer.unref?.();
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export function mountMod(app: Hono, deps: ModRouteDeps): void {
  app.post(MOD_TICK_PATH, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const req = await body(c, ModTickBody, MOD_TICK_BODY_MAX);
    if (!req.ok) return req.response;
    const tick = req.data;
    deps.book.note(tick.sessionId, tick.version);
    if (tick.usage) {
      deps.pipeline.submit({ draft: modUsageDraft(tick.sessionId, tick.usage) });
      await within(deps.pipeline.idle(), deps.settleMs ?? MOD_SETTLE_MS);
      deps.flush?.();
    }
    const lang = q.data.lang ?? deps.lang?.() ?? langOf(c);
    const reply: ModTickReply = bandReply(deps.sources, tick, lang, q.data.voice ?? 'simple');
    c.header('cache-control', 'no-store');
    return c.json(reply);
  });
}
