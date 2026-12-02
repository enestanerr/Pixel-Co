// The preview bench's server routes (docs/18 §6, decision 0030 items 6, 16, 17): the status with its
// one-time code, starting with that code or joining a port that answers, stopping, the pages to shoot,
// and the API try-out. Every route needs the token and passes the Host and Origin check of the app, so
// a page of the previewed app (another origin) gets 403. Nothing here is cached by the browser.
import { CommonQuery, PreviewPagesBody, PreviewStartBody, TryRequest } from '@seyir/core';
import type { Context, Hono, MiddlewareHandler } from 'hono';
import type { PagesResult, PreviewManager, StartResult, TryResult } from '../preview/manager.ts';
import { body, langOf, problem, query } from './http.ts';

export interface PreviewRouteDeps {
  preview: Pick<PreviewManager, 'status' | 'start' | 'stop' | 'setPages' | 'tryRequest'>;
}

const BASE = '/api/v1/projects/:id/preview';
const SMALL_BODY = 16 * 1024;
/** A try-out body of 64 KiB, escaped as JSON, and its headers fit. */
const TRY_BODY = 768 * 1024;

const noStore: MiddlewareHandler = async (c, next) => {
  await next();
  c.header('cache-control', 'no-store');
};

function startAnswer(c: Context, r: StartResult): Response {
  if (r.ok) return c.json(r.status);
  switch (r.why) {
    case 'not-found':
      return problem(c, 'not-found');
    case 'unknown-candidate':
      return problem(c, 'invalid-request', 'candidateId');
    case 'closed':
    case 'failed':
      return problem(c, 'unavailable', 'preview');
    default:
      // `plan`, `running`, `port-busy`, `not-listening`, `blocked`.
      return problem(c, 'conflict', r.why);
  }
}

function pagesAnswer(c: Context, r: PagesResult): Response {
  if (r.ok) return c.json(r.status);
  return r.why === 'not-found' ? problem(c, 'not-found') : problem(c, 'invalid-request', 'paths');
}

function tryAnswer(c: Context, r: TryResult): Response {
  if (r.ok) return c.json(r.response);
  switch (r.why) {
    case 'not-found':
      return problem(c, 'not-found');
    case 'no-server':
      return problem(c, 'conflict', 'no-server');
    case 'timeout':
    case 'connect':
      return problem(c, 'unavailable', `try-${r.why}`);
    default:
      // `path`, `headers`, `confirm`.
      return problem(c, 'invalid-request', r.why);
  }
}

export function mountPreview(app: Hono, deps: PreviewRouteDeps): void {
  const { preview } = deps;
  app.use(`${BASE}`, noStore);
  app.use(`${BASE}/*`, noStore);

  app.get(BASE, async (c) => {
    const q = query(c, CommonQuery);
    if (!q.ok) return q.response;
    const status = await preview.status(c.req.param('id'), langOf(c));
    return status ? c.json(status) : problem(c, 'not-found');
  });

  app.post(`${BASE}/start`, async (c) => {
    const req = await body(c, PreviewStartBody, SMALL_BODY);
    if (!req.ok) return req.response;
    return startAnswer(c, await preview.start(c.req.param('id'), req.data, langOf(c)));
  });

  app.post(`${BASE}/stop`, async (c) => {
    const status = await preview.stop(c.req.param('id'), langOf(c));
    return status ? c.json(status) : problem(c, 'not-found');
  });

  app.put(`${BASE}/pages`, async (c) => {
    const req = await body(c, PreviewPagesBody, SMALL_BODY);
    if (!req.ok) return req.response;
    return pagesAnswer(c, await preview.setPages(c.req.param('id'), req.data.paths, langOf(c)));
  });

  app.post(`${BASE}/request`, async (c) => {
    const req = await body(c, TryRequest, TRY_BODY);
    if (!req.ok) return req.response;
    return tryAnswer(c, await preview.tryRequest(c.req.param('id'), req.data));
  });
}
