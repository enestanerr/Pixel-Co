// group: GUV-YEREL
// Server hardening (docs/18 §1 and §7, docs/20 §3–4): the one-time sign-in code, the workshop
// files and their content security policy, paths that try to leave the web root, the header
// limit and error bodies that carry no internals.
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { AuthCode, AuthToken, FixedClock, Problem, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { errorCode } from '../src/runtime/log.ts';
import { createApp, listen } from '../src/server/app.ts';
import { CodeBook } from '../src/server/codes.ts';
import { CSP } from '../src/server/static.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const PORT = 47318;
const TOKEN = 'c'.repeat(64);
const MIN = 60_000;

let dir: string;
let webRoot: string;
let clock: FixedClock;
let codes: CodeBook<'browser'>;
let store: MemoryStore;
let fetchApp: (r: Request) => Response | Promise<Response>;

function build(opts: { webRoot?: string; port?: () => number; onError?: (err: unknown) => void } = {}) {
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    timers: { set: () => 0, clear: () => {} },
  });
  return createApp({
    token: TOKEN,
    port: opts.port ?? (() => PORT),
    pipeline,
    api: { store, tracker },
    codes,
    ...(opts.webRoot ? { webRoot: opts.webRoot } : {}),
    ...(opts.onError ? { onError: opts.onError } : {}),
  });
}

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), 'hardening-test-'));
  webRoot = path.join(dir, 'web');
  mkdirSync(path.join(webRoot, 'assets', 'sub'), { recursive: true });
  writeFileSync(path.join(webRoot, 'index.html'), '<!doctype html><title>t</title>');
  writeFileSync(path.join(webRoot, 'favicon.svg'), '<svg xmlns="http://www.w3.org/2000/svg"/>');
  writeFileSync(path.join(webRoot, 'assets', 'app-1a2b.js'), 'export {};');
  writeFileSync(path.join(webRoot, 'assets', 'data.bin'), 'raw');
  writeFileSync(path.join(webRoot, 'assets', 'pixel-3c4d.ttf'), 'font');
  mkdirSync(path.join(dir, 'outside'));
  writeFileSync(path.join(dir, 'outside', 'secret.txt'), 'do not serve');
  writeFileSync(path.join(dir, 'secret.txt'), 'do not serve');
  clock = new FixedClock(T0);
  codes = new CodeBook({ clock, ttlMs: 5 * MIN });
  store = new MemoryStore();
  fetchApp = build({ webRoot }).fetch;
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

interface Reply {
  status: number;
  headers: Headers;
  text: string;
}

async function call(
  method: string,
  p: string,
  headers: Record<string, string | undefined> = {},
  body?: string,
  fetch = fetchApp,
): Promise<Reply> {
  const all: Record<string, string> = {};
  const merged = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}`, ...headers };
  for (const [k, v] of Object.entries(merged)) if (v !== undefined) all[k] = v;
  const res = await fetch(
    new Request(`http://127.0.0.1:${PORT}${p}`, { method, headers: all, ...(body === undefined ? {} : { body }) }),
  );
  return { status: res.status, headers: res.headers, text: await res.text() };
}

const exchange = (code: unknown, headers: Record<string, string | undefined> = {}) =>
  call(
    'POST',
    '/api/v1/auth/exchange',
    { authorization: undefined, 'content-type': 'application/json', ...headers },
    JSON.stringify({ code }),
  );

async function issue(): Promise<AuthCode> {
  const r = await call('POST', '/api/v1/auth/code');
  expect(r.status).toBe(200);
  return AuthCode.parse(JSON.parse(r.text));
}

const problemOf = (r: Reply) => ({ status: r.status, ...Problem.parse(JSON.parse(r.text)) });

describe('[GUV-YEREL] one-time sign-in code', () => {
  it('is issued only with the token and trades for the token exactly once', async () => {
    expect(problemOf(await call('POST', '/api/v1/auth/code', { authorization: undefined }))).toMatchObject({
      status: 401,
      code: 'unauthorized',
    });
    const issued = await issue();
    expect(issued.code).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(issued.expiresAt).toBe(T0 + 5 * MIN);
    const first = await exchange(issued.code);
    expect(first.status).toBe(200);
    expect(first.headers.get('cache-control')).toBe('no-store');
    expect(AuthToken.parse(JSON.parse(first.text))).toEqual({ token: TOKEN });
    expect(problemOf(await exchange(issued.code))).toMatchObject({ status: 401, code: 'unauthorized' });
  });

  it('works until five minutes have passed, not after', async () => {
    const early = await issue();
    const late = await issue();
    clock.set(T0 + 5 * MIN - 1);
    expect((await exchange(early.code)).status).toBe(200);
    clock.set(T0 + 5 * MIN);
    expect((await exchange(late.code)).status).toBe(401);
  });

  it('a guessed, empty, over-long or non-text code is refused', async () => {
    await issue();
    expect((await exchange('A'.repeat(32))).status).toBe(401);
    for (const bad of ['', 'x'.repeat(129), 42, null]) {
      expect(problemOf(await exchange(bad))).toMatchObject({ status: 422, code: 'invalid-request', detail: 'code' });
    }
  });

  it('the exchange checks Host and Origin, the body type and its size', async () => {
    const { code } = await issue();
    expect((await exchange(code, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await exchange(code, { host: `evil.example:${PORT}` })).status).toBe(403);
    expect(problemOf(await exchange(code, { 'content-type': 'text/plain' }))).toMatchObject({
      status: 422,
      detail: 'content-type',
    });
    const big = await call(
      'POST',
      '/api/v1/auth/exchange',
      { authorization: undefined, 'content-type': 'application/json' },
      JSON.stringify({ code, pad: 'x'.repeat(2048) }),
    );
    expect(problemOf(big)).toMatchObject({ status: 413, code: 'too-large' });
    const broken = await call(
      'POST',
      '/api/v1/auth/exchange',
      { authorization: undefined, 'content-type': 'application/json' },
      '{"code":',
    );
    expect(problemOf(broken)).toMatchObject({ status: 422, detail: 'body' });
    // None of the refused attempts used the code up.
    expect((await exchange(code, { origin: `http://127.0.0.1:${PORT}` })).status).toBe(200);
  });

  it('keeps at most a set number of codes, dropping the oldest', () => {
    const book = new CodeBook<number>({ clock, ttlMs: MIN, max: 2 });
    const a = book.issue(1);
    const b = book.issue(2);
    const c = book.issue(3);
    expect(book.take(a.code)).toBeUndefined();
    expect([book.take(b.code), book.take(c.code)]).toEqual([2, 3]);
    book.issue(4);
    clock.advance(MIN);
    expect(book.size()).toBe(0);
  });
});

describe('[GUV-YEREL] workshop files', () => {
  it('the page and its files need no token; they carry the content security policy', async () => {
    const page = await call('GET', '/', { authorization: undefined });
    expect(page.status).toBe(200);
    expect(page.text).toBe('<!doctype html><title>t</title>');
    expect(page.headers.get('content-type')).toBe('text/html; charset=utf-8');
    expect(page.headers.get('content-security-policy')).toBe(CSP);
    // A popup the framed app opens to the workshop's origin does not share the signed-in page's window group.
    expect(page.headers.get('cross-origin-opener-policy')).toBe('same-origin');
    expect(page.headers.get('cache-control')).toBe('no-cache');
    expect(page.headers.get('x-content-type-options')).toBe('nosniff');
    expect(page.headers.get('referrer-policy')).toBe('no-referrer');
    const js = await call('GET', '/assets/app-1a2b.js', { authorization: undefined });
    expect([js.status, js.headers.get('content-type'), js.headers.get('cache-control')]).toEqual([
      200,
      'text/javascript; charset=utf-8',
      'public, max-age=31536000, immutable',
    ]);
    expect(js.headers.get('cross-origin-opener-policy')).toBeNull();
    // The workshop's own display font (decision 0035) comes from its files, never from outside.
    const font = await call('GET', '/assets/pixel-3c4d.ttf', { authorization: undefined });
    expect([font.status, font.headers.get('content-type')]).toEqual([200, 'font/ttf']);
    expect((await call('GET', '/favicon.svg', { authorization: undefined })).headers.get('content-type')).toBe(
      'image/svg+xml',
    );
    const head = await call('HEAD', '/index.html', { authorization: undefined });
    expect([head.status, head.text]).toEqual([200, '']);
  });

  it('the policy is the one in docs/18 §7, and no page may frame the workshop', () => {
    for (const part of [
      "default-src 'self'",
      'frame-src http://127.0.0.1:* http://localhost:*',
      "connect-src 'self' ws://127.0.0.1:*",
      "img-src 'self' data: blob:",
      "object-src 'none'",
      "base-uri 'none'",
      "frame-ancestors 'none'",
    ]) {
      expect(CSP.split('; ')).toContain(part);
    }
    expect(CSP).not.toMatch(/unsafe-inline|unsafe-eval/);
  });

  it.each([
    '/assets/..%2Fsecret.txt',
    '/assets/..%2F..%2Fsecret.txt',
    '/assets/..%5Csecret.txt',
    '/assets/%2e%2e%2fsecret.txt',
    '/assets/C:%5Csecret.txt',
    '/assets/sub',
    '/assets/sub/',
    '/assets/',
    '/assets//app-1a2b.js',
    '/assets/data.bin',
    '/assets/missing.js',
    '/assets/app-1a2b.js%00.html',
  ])('%s is not served', async (p) => {
    const r = await call('GET', p, { authorization: undefined });
    expect(r.status).toBe(404);
    expect(r.text).not.toContain('do not serve');
  });

  it('a link inside the assets that points outside the root is not followed', async () => {
    symlinkSync(path.join(dir, 'outside'), path.join(webRoot, 'assets', 'link'), 'junction');
    const r = await call('GET', '/assets/link/secret.txt', { authorization: undefined });
    expect(r.status).toBe(404);
    expect(r.text).not.toContain('do not serve');
  });

  it('a path the URL parser folds out of /assets/ needs the token like any route', async () => {
    const r = await call('GET', '/assets/../secret.txt', { authorization: undefined });
    expect(problemOf(r)).toMatchObject({ status: 401 });
    expect((await call('GET', '/assets/../secret.txt')).status).toBe(404);
  });

  it('the files still need a local Host; without a built workshop the page answers 503', async () => {
    expect((await call('GET', '/', { authorization: undefined, host: `evil.example:${PORT}` })).status).toBe(403);
    const bare = build().fetch;
    expect(problemOf(await call('GET', '/', { authorization: undefined }, undefined, bare))).toMatchObject({
      status: 503,
      code: 'unavailable',
    });
  });
});

describe('[GUV-YEREL] limits and error bodies', () => {
  it('more than 16 KiB of headers is refused with 431; the server keeps answering', async () => {
    let realPort = 0;
    const server = await listen(build({ webRoot, port: () => realPort }).fetch, 0);
    realPort = server.port;
    const send = (headers: Record<string, string>) =>
      new Promise<number>((resolve, reject) => {
        const req = request({ host: '127.0.0.1', port: server.port, path: '/api/v1/projects', headers }, (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        });
        req.on('error', reject);
        req.end();
      });
    try {
      const base = { host: `127.0.0.1:${server.port}`, authorization: `Bearer ${TOKEN}` };
      expect(await send({ ...base, 'x-big': 'x'.repeat(17 * 1024) })).toBe(431);
      expect(await send(base)).toBe(200);
    } finally {
      await server.close();
    }
  });

  it('an internal failure answers 503 with no message, stack or path', async () => {
    store.projects = () => {
      throw new Error('cannot read C:\\Users\\demo\\.home\\data.db at line 3');
    };
    const r = await call('GET', '/api/v1/projects');
    expect(problemOf(r)).toEqual({ status: 503, code: 'unavailable', title: expect.any(String) });
    expect(r.text).not.toMatch(/data\.db|Users|line 3|at |Error/);
  });

  it('an internal failure is told to the engine, whose log keeps its code alone; a refusal is not', async () => {
    // The first-run import failed with nothing in the log (2026-11-24): the cause stayed unknown.
    const told: unknown[] = [];
    const fetch = build({ onError: (e) => told.push(e) }).fetch;
    expect((await call('GET', '/api/v1/no-such-route', {}, undefined, fetch)).status).toBe(404);
    expect((await call('GET', '/api/v1/projects', { authorization: undefined }, undefined, fetch)).status).toBe(401);
    expect(told).toEqual([]);
    store.projects = () => {
      throw Object.assign(new Error('cannot read C:\\Users\\demo\\big.jsonl'), { code: 'ERR_STRING_TOO_LONG' });
    };
    const r = await call('GET', '/api/v1/projects', {}, undefined, fetch);
    expect(problemOf(r)).toEqual({ status: 503, code: 'unavailable', title: expect.any(String) });
    expect(told).toHaveLength(1);
    expect(errorCode(told[0])).toBe('ERR_STRING_TOO_LONG');
  });

  it('no answer carries a CORS header', async () => {
    for (const r of [
      await call('GET', '/api/v1/projects', { origin: `http://127.0.0.1:${PORT}` }),
      await call('GET', '/api/v1/projects', { authorization: undefined }),
      await call('GET', '/', { authorization: undefined }),
      await call('OPTIONS', '/api/v1/projects', { origin: 'http://evil.example' }),
    ]) {
      expect(r.headers.get('access-control-allow-origin')).toBeNull();
      expect(r.headers.get('x-content-type-options')).toBe('nosniff');
    }
  });
});
