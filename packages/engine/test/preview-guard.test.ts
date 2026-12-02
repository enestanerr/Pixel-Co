// group: GUV-ONIZLEME
// The preview bench's guards (docs/14 §3, §6; decision 0030 items 9, 10, 16, 18): a request from the
// previewed app's origin to the engine's API is refused; the try-out takes a path only, so it never
// connects anywhere but the running server on the loopback address it answered on, 127.0.0.1 or ::1
// (every connection the process opens is recorded); a method other than GET never goes without
// `confirm`; an answer and a server's output are filtered whole before they are cut; a started server
// gets none of the engine's secrets; the file server needs its one-time key, refuses a foreign Host,
// another site's requests, dotfiles, private paths, `..` and links out, and only the Workshop frames it.
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { brand, SeqSource, TRY_RESPONSE_MAX, TryResponse } from '@seyir/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { FILE_KEY_PARAM, fileCookieName } from '../src/preview/file-server.ts';
import { OutputTail } from '../src/preview/output.ts';
import { LINE_MAX, LineSplitter } from '../src/preview/runner.ts';
import { createApp } from '../src/server/app.ts';
import { cleanup, ENGINE_PORT, fakeBin, folder, isWindows, listener, P, type Rig, rig } from './preview-rig.ts';

const PORT = 47_988;
const TOKEN = 'k'.repeat(43);

/** Every host a socket of this process was asked to connect to while the file ran. */
const connects: string[] = [];
beforeAll(() => {
  const connect = net.Socket.prototype.connect;
  vi.spyOn(net.Socket.prototype, 'connect').mockImplementation(function (this: net.Socket, ...args: unknown[]) {
    const list = Array.isArray(args[0]) ? (args[0] as unknown[]) : args;
    const first = list[0] as { host?: unknown; path?: unknown } | number | string | undefined;
    const host =
      typeof first === 'object' && first !== null
        ? typeof first.path === 'string'
          ? `pipe:${first.path}`
          : String(first.host ?? 'localhost')
        : typeof list[1] === 'string'
          ? list[1]
          : 'localhost';
    connects.push(host);
    return Reflect.apply(connect, this, args) as net.Socket;
  });
});
afterAll(async () => {
  vi.restoreAllMocks();
  await cleanup();
});

function appOf(r: Rig) {
  const pipeline = new Pipeline({ store: r.store, clock: r.clock, ids: new SeqSource('E'), schedule: () => {} });
  return createApp({ token: TOKEN, port: () => PORT, pipeline, preview: { preview: r.preview } });
}

const base = `http://127.0.0.1:${PORT}/api/v1/projects/${P}/preview`;

function call(
  app: ReturnType<typeof appOf>,
  method: string,
  url: string,
  body?: unknown,
  headers: Record<string, string> = {},
): Promise<Response> {
  return Promise.resolve(
    app.fetch(
      new Request(url, {
        method,
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    ),
  );
}

/** A rig joined to a local listener: the running server the try-out may reach. */
async function joined(answer?: Parameters<typeof listener>[0], host: '127.0.0.1' | '::1' = '127.0.0.1') {
  const target = await listener(answer, host);
  const r = rig({ root: folder({}), ports: [target.port] });
  const st = await r.preview.status(P, 'en');
  const res = await r.preview.start(P, { planId: st?.planId ?? '', join: target.port }, 'en');
  expect(res.ok).toBe(true);
  target.seen.length = 0;
  return { r, app: appOf(r), target };
}

describe('[GUV-ONIZLEME] the engine API and the previewed app', () => {
  it("refuses a request from the preview's origin on every preview route", async () => {
    const { app, target } = await joined();
    const origin = { origin: `http://127.0.0.1:${target.port}` };
    for (const [method, url, body] of [
      ['GET', base, undefined],
      ['POST', `${base}/start`, { planId: 'x', join: target.port }],
      ['POST', `${base}/stop`, undefined],
      ['PUT', `${base}/pages`, { paths: ['/a'] }],
      ['POST', `${base}/request`, { method: 'GET', path: '/' }],
    ] as const) {
      const res = await call(app, method, url, body, origin);
      expect([url, res.status]).toEqual([url, 403]);
      expect(res.headers.get('access-control-allow-origin')).toBeNull();
    }
    expect(target.seen).toEqual([]);
    // Without the token, or from another host name, it is refused too; the Workshop's own call goes through.
    expect((await call(app, 'GET', base, undefined, { authorization: 'Bearer nope' })).status).toBe(401);
    expect((await call(app, 'GET', base, undefined, { host: `127.0.0.1:${target.port}` })).status).toBe(403);
    const ok = await call(app, 'GET', base);
    expect(ok.status).toBe(200);
    expect(ok.headers.get('cache-control')).toBe('no-store');
  });
});

describe('[GUV-ONIZLEME] the try-out goes to the running server only', () => {
  it('refuses anything that is not a plain path, before any connection', async () => {
    const { app, target } = await joined();
    const elsewhere = await listener();
    connects.length = 0;
    for (const bad of [
      `http://127.0.0.1:${elsewhere.port}/`,
      `//127.0.0.1:${elsewhere.port}/x`,
      'example.org/x',
      '/\\\\127.0.0.1\\x',
      '/a\\b',
      '/a//b',
      '/a\u0000b',
      '/a\r\nHost: example.org',
      '/a\u202eb',
      '/x\u0085',
    ]) {
      const res = await call(app, 'POST', `${base}/request`, { method: 'GET', path: bad });
      expect([bad, res.status, (await res.json()) as unknown]).toMatchObject([bad, 422, { detail: 'path' }]);
    }
    expect(target.seen).toEqual([]);
    expect(elsewhere.seen).toEqual([]);
    expect(connects).toEqual([]);
  });

  it('sends a good path to 127.0.0.1 and the server port, with its own Host and none of the hop headers', async () => {
    const { app, target } = await joined((_q, s) => {
      s.writeHead(200, { 'content-type': 'application/json', 'x-echo': 'password=hunter2' });
      s.end(JSON.stringify({ api_key: 'abc123456789', ok: true }));
    });
    connects.length = 0;
    const res = await call(app, 'POST', `${base}/request`, {
      method: 'GET',
      path: '/items?q=ş#part',
      headers: {
        Host: 'example.org',
        Origin: 'http://example.org',
        Connection: 'keep-alive, X-Hop',
        'X-Hop': '1',
        'Transfer-Encoding': 'chunked',
        'X-Ok': 'yes',
      },
    });
    expect(res.status).toBe(200);
    const answer = TryResponse.parse(await res.json());
    expect(target.seen.length).toBe(1);
    const seen = target.seen[0];
    expect(seen?.url).toBe('/items?q=%C5%9F');
    expect(seen?.headers.host).toBe(`127.0.0.1:${target.port}`);
    expect(seen?.headers.origin).toBeUndefined();
    expect(seen?.headers['x-hop']).toBeUndefined();
    expect(seen?.headers['transfer-encoding']).toBeUndefined();
    expect(seen?.headers['x-ok']).toBe('yes');
    expect(connects).toEqual(['127.0.0.1']);
    expect(answer.status).toBe(200);
    expect(answer.truncated).toBe(false);
    expect(answer.contentType).toBe('application/json');
    expect(answer.body).toBe('{"api_key":"«gizli»","ok":true}');
    expect(answer.headers).toContainEqual(['x-echo', 'password=«gizli»']);
  });

  it('never sends a method other than GET without confirm, every time', async () => {
    const { app, target } = await joined((q, s, body) => {
      s.writeHead(201);
      s.end(`${q.method} ${body}`);
    });
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS']) {
      const res = await call(app, 'POST', `${base}/request`, { method, path: '/items', body: '{"a":1}' });
      expect([method, res.status, (await res.json()) as unknown]).toMatchObject([method, 422, { detail: 'confirm' }]);
    }
    expect(target.seen).toEqual([]);
    const res = await call(app, 'POST', `${base}/request`, {
      method: 'POST',
      path: '/items',
      body: '{"a":1}',
      confirm: true,
    });
    expect(TryResponse.parse(await res.json())).toMatchObject({ status: 201, body: 'POST {"a":1}' });
    // The confirmation was for that one request.
    const again = await call(app, 'POST', `${base}/request`, { method: 'POST', path: '/items', body: '{"a":2}' });
    expect(again.status).toBe(422);
    expect(target.seen.map((s) => [s.method, s.body])).toEqual([['POST', '{"a":1}']]);
  });

  it('follows no redirect and cuts a large answer at 100 KB', async () => {
    const elsewhere = await listener();
    const { app } = await joined((q, s) => {
      if (q.url === '/go') {
        s.writeHead(302, { location: `http://127.0.0.1:${elsewhere.port}/landed` });
        s.end();
        return;
      }
      s.end('x'.repeat(150 * 1024));
    });
    const go = TryResponse.parse(
      await (await call(app, 'POST', `${base}/request`, { method: 'GET', path: '/go' })).json(),
    );
    expect(go.status).toBe(302);
    expect(elsewhere.seen).toEqual([]);
    const big = TryResponse.parse(
      await (await call(app, 'POST', `${base}/request`, { method: 'GET', path: '/big' })).json(),
    );
    expect(big.truncated).toBe(true);
    expect(big.body.length).toBe(100 * 1024);
  });

  it('goes to ::1 when the running server answered there, and still nowhere else', async () => {
    const { r, app, target } = await joined((_q, s) => {
      s.writeHead(200, { 'content-type': 'text/plain' });
      s.end('password=hunter2 v6');
    }, '::1');
    expect(r.preview.target(P)?.origin).toBe(`http://[::1]:${target.port}`);
    connects.length = 0;
    for (const bad of [`http://127.0.0.1:${target.port}/`, `//[::1]:${target.port}/`, '/a\\b', '/a\u0000b']) {
      expect((await call(app, 'POST', `${base}/request`, { method: 'GET', path: bad })).status).toBe(422);
    }
    expect(connects).toEqual([]);
    const res = await call(app, 'POST', `${base}/request`, {
      method: 'GET',
      path: '/v6',
      headers: { Host: 'example.org', Origin: 'http://example.org' },
    });
    const answer = TryResponse.parse(await res.json());
    expect(connects).toEqual(['::1']);
    expect(target.seen.map((s) => [s.url, s.headers.host, s.headers.origin])).toEqual([
      ['/v6', `[::1]:${target.port}`, undefined],
    ]);
    expect([answer.status, answer.body]).toEqual([200, 'password=«gizli» v6']);
  });

  it('filters the whole answer before cutting it: a key across the cut or the read is never shown in part', async () => {
    const max = TRY_RESPONSE_MAX;
    // What is read: the cap and 4 KiB more.
    const read = max + 4096;
    const key = `ghp_${'A'.repeat(36)}`;
    const across = `${'x'.repeat(max - 11)} ${key} ${'y'.repeat(49)}`;
    // Secrets the filter shortens (1010 bytes become 19 each), then a key cut by the end of the read.
    const shrunk = `${`password=${'h'.repeat(1000)} `.repeat(100)}${'x'.repeat(read - 101_000 - 10)}${key}${'z'.repeat(5000)}`;
    const { app } = await joined((q, s) => {
      const body = q.url === '/across' ? across : shrunk;
      // Two chunks, the key split between them.
      s.write(body.slice(0, max));
      s.end(body.slice(max));
    });
    const ask = async (p: string) =>
      TryResponse.parse(await (await call(app, 'POST', `${base}/request`, { method: 'GET', path: p })).json());
    const one = await ask('/across');
    // The key is hidden first; the cut at 100 KiB then falls after it (max - 11 + 1 + 9 + 1 bytes).
    expect([one.body, one.truncated]).toEqual([`${'x'.repeat(max - 11)} «gizli» `, true]);
    const two = await ask('/shrunk');
    // 1900 bytes of hidden values, then the text up to 4 KiB before the end of what was read.
    expect([two.body, two.truncated]).toEqual([`${'password=«gizli» '.repeat(100)}${'x'.repeat(1400)}`, true]);
    for (const b of [one.body, two.body]) expect(b).not.toMatch(/ghp_|A{8}/);
  });

  it('answers 409 no-server when nothing runs, and 404 for an unknown project', async () => {
    const r = rig({ root: folder({}) });
    const app = appOf(r);
    const res = await call(app, 'POST', `${base}/request`, { method: 'GET', path: '/' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ code: 'conflict', detail: 'no-server' });
    const unknown = await call(app, 'POST', `http://127.0.0.1:${PORT}/api/v1/projects/nope/preview/request`, {
      method: 'GET',
      path: '/',
    });
    expect(unknown.status).toBe(404);
  });
});

/** One raw request to the file server: the path and the Host as given, nothing normalised on the way. */
function raw(
  port: number,
  pathname: string,
  opts: { host?: string; cookie?: string; method?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port,
        path: pathname,
        method: opts.method ?? 'GET',
        agent: false,
        headers: {
          host: opts.host ?? `127.0.0.1:${port}`,
          ...(opts.cookie ? { cookie: opts.cookie } : {}),
          ...opts.headers,
        },
      },
      (res) => {
        const parts: Buffer[] = [];
        res.on('data', (c: Buffer) => parts.push(c));
        res.on('end', () =>
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: Buffer.concat(parts).toString('utf8') }),
        );
      },
    );
    req.on('error', reject);
    req.end();
  });
}

describe('[GUV-ONIZLEME] the file server of a static site', () => {
  it('needs its one-time key and serves nothing private, hidden or outside the root', async () => {
    const outside = folder({ 'outside.txt': 'OUTSIDE' }, 'pvout-');
    const root = folder({
      'index.html': '<h1>home</h1>',
      'about.html': '<h1>about</h1>',
      'app.js': 'console.log(1)',
      '.env': 'SECRET=never',
      '.git/config': '[core]',
      'secrets.json': '{"k":"v"}',
      'private/notes.txt': 'private',
      'assets/logo.svg': '<svg/>',
    });
    fs.symlinkSync(outside, path.join(root, 'linked'), isWindows ? 'junction' : 'dir');
    const r = rig({ root, excluded: ['private'] });
    const st = await r.preview.status(P, 'en');
    expect(st?.kind).toBe('static');
    const started = await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'static' }, 'en');
    expect(started.ok).toBe(true);
    const server = started.ok ? started.status.server : undefined;
    const port = server?.port ?? 0;
    expect(server).toMatchObject({
      state: 'running',
      by: 'engine',
      origin: `http://127.0.0.1:${port}`,
      health: 'green',
    });
    const src = new URL(server?.src ?? '');
    expect(src.origin).toBe(`http://127.0.0.1:${port}`);
    const key = src.searchParams.get(FILE_KEY_PARAM) ?? '';
    expect(key).toMatch(/^[A-Za-z0-9_-]{32}$/);
    // A second look gives the same frame address until its key is used.
    expect((await r.preview.status(P, 'en'))?.server.src).toBe(server?.src);

    expect((await raw(port, '/')).status).toBe(401);
    expect((await raw(port, `/?${FILE_KEY_PARAM}=${'x'.repeat(32)}`)).status).toBe(401);
    expect((await raw(port, `/?${FILE_KEY_PARAM}=${key}`, { host: 'example.org' })).status).toBe(403);
    const entry = await raw(port, `/?${FILE_KEY_PARAM}=${key}`);
    expect(entry.status).toBe(302);
    expect(entry.headers.location).toBe('/');
    const setCookie = entry.headers['set-cookie']?.[0] ?? '';
    expect(setCookie).toMatch(
      new RegExp(`^${fileCookieName(port)}=[A-Za-z0-9_-]{43}; HttpOnly; SameSite=Strict; Path=/$`),
    );
    // The key works once.
    expect((await raw(port, `/?${FILE_KEY_PARAM}=${key}`)).status).toBe(401);
    expect((await r.preview.status(P, 'en'))?.server.src).not.toBe(server?.src);
    const cookie = setCookie.split(';')[0] ?? '';

    const home = await raw(port, '/', { cookie });
    expect([home.status, home.body, home.headers['content-type']]).toEqual([
      200,
      '<h1>home</h1>',
      'text/html; charset=utf-8',
    ]);
    expect(home.headers['access-control-allow-origin']).toBeUndefined();
    expect((await raw(port, '/app.js', { cookie })).headers['content-type']).toBe('text/javascript; charset=utf-8');
    expect((await raw(port, '/assets/logo.svg', { cookie })).headers['content-type']).toBe('image/svg+xml');
    expect((await raw(port, '/about.html', { cookie, method: 'HEAD' })).status).toBe(200);
    for (const refused of [
      '/.env',
      '/.git/config',
      '/%2eenv',
      '/%2Eenv',
      '/secrets.json',
      '/private/notes.txt',
      '/PRIVATE/notes.txt',
      '/../outside.txt',
      `/../${path.basename(outside)}/outside.txt`,
      '/%2e%2e/outside.txt',
      '/%2e%2e%2foutside.txt',
      '/assets/..%2f..%2foutside.txt',
      '/..%5coutside.txt',
      '/linked/outside.txt',
      '/assets/',
      '/index.html.',
      '/index.html%00',
      '/C:/Windows/win.ini',
    ]) {
      const res = await raw(port, refused, { cookie });
      expect([refused, res.status]).toEqual([refused, 404]);
      expect(res.body).not.toContain('OUTSIDE');
    }
    expect((await raw(port, '/', { cookie, host: `127.0.0.1:${port + 1}` })).status).toBe(403);
    expect((await raw(port, '/', { cookie, method: 'POST' })).status).toBe(405);
    expect((await raw(port, '/', { cookie: `${fileCookieName(port)}=forged` })).status).toBe(401);

    // The shots side gets a key of its own each time.
    const a = r.preview.target(P);
    const b = r.preview.target(P);
    expect(a?.origin).toBe(`http://127.0.0.1:${port}`);
    expect(a?.src).not.toBe(b?.src);
    expect((await raw(port, new URL(a?.src ?? '').pathname + new URL(a?.src ?? '').search)).status).toBe(302);

    // Stopped, the listener is gone.
    await r.preview.stop(P, 'en');
    await expect(raw(port, '/', { cookie })).rejects.toThrow();
  });

  it("lets only the Workshop frame it, and refuses what another site's page asks for", async () => {
    const r = rig({ root: folder({ 'index.html': '<h1>home</h1>' }) });
    const st = await r.preview.status(P, 'en');
    const started = await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'static' }, 'en');
    const server = started.ok ? started.status.server : undefined;
    const port = server?.port ?? 0;
    const key = new URL(server?.src ?? '').searchParams.get(FILE_KEY_PARAM) ?? '';
    const fetchOf = (site: string, mode: string, dest: string) => ({
      'sec-fetch-site': site,
      'sec-fetch-mode': mode,
      'sec-fetch-dest': dest,
    });
    // The Workshop opens it in its frame: another port of 127.0.0.1 is the same site.
    const entry = await raw(port, `/?${FILE_KEY_PARAM}=${key}`, {
      headers: fetchOf('same-site', 'navigate', 'iframe'),
    });
    expect(entry.status).toBe(302);
    const cookie = (entry.headers['set-cookie']?.[0] ?? '').split(';')[0] ?? '';
    for (const res of [entry, await raw(port, '/'), await raw(port, '/', { cookie })]) {
      expect(res.headers['content-security-policy']).toBe(
        `frame-ancestors http://127.0.0.1:${ENGINE_PORT} http://localhost:${ENGINE_PORT}`,
      );
      expect(res.headers['cross-origin-resource-policy']).toBe('same-origin');
      expect(res.headers['x-frame-options']).toBeUndefined();
    }
    for (const allowed of [
      fetchOf('same-origin', 'no-cors', 'image'),
      fetchOf('none', 'navigate', 'document'),
      fetchOf('cross-site', 'navigate', 'iframe'),
      {},
    ]) {
      expect([allowed, (await raw(port, '/', { cookie, headers: allowed })).status]).toEqual([allowed, 200]);
    }
    for (const refused of [
      fetchOf('same-site', 'cors', 'empty'),
      fetchOf('same-site', 'navigate', 'document'),
      fetchOf('same-site', 'no-cors', 'iframe'),
      fetchOf('cross-site', 'no-cors', 'script'),
      { 'sec-fetch-site': 'cross-site' },
    ]) {
      expect([refused, (await raw(port, '/', { cookie, headers: refused })).status]).toEqual([refused, 403]);
    }
    await r.preview.stop(P, 'en');
  });

  it('keeps every page path plain', async () => {
    const r = rig({ root: folder({}) });
    for (const bad of [['http://example.org/'], ['//x'], ['/a\\b'], ['/a b'], ['/a\u0000']]) {
      expect(await r.preview.setPages(P, bad, 'en')).toEqual({ ok: false, why: 'invalid' });
    }
    const ok = await r.preview.setPages(P, ['/about', '/', '/about', '/blog?x=1'], 'en');
    expect(ok.ok && ok.status.pages).toEqual([
      { path: '/about', from: 'person' },
      { path: '/blog?x=1', from: 'person' },
    ]);
  });
});

describe("[GUV-ONIZLEME] a started server's output", () => {
  it('filters a line before cutting it, and never shows the rest of a cut line on its own', () => {
    const key = `ghp_${'A'.repeat(36)}`;
    const lines: string[] = [];
    const split = new LineSplitter((l) => lines.push(l));
    // A key two chunks split, near the shown length.
    split.push(`${'a'.repeat(1989)} ${key.slice(0, 14)}`);
    split.push(`${key.slice(14)} end\n`);
    // A line longer than the runner keeps: the key crosses its cut and its rest comes in the next chunk.
    split.push(`${'b'.repeat(LINE_MAX - 11)} ${key.slice(0, 14)}`);
    split.push(`${key.slice(14)} tail\nnext\r`);
    // The `\n` of a `\r\n` split between chunks ends no other line.
    split.push('\nlast');
    split.end();
    expect(LINE_MAX).toBe(2000 + 4096);
    expect(lines.map((l) => l.length)).toEqual([1989 + 1 + 40 + 4, LINE_MAX, 4, 4]);
    expect(lines.slice(2)).toEqual(['next', 'last']);
    const tail = new OutputTail();
    const shown = lines.map((l) => tail.push(l));
    // 1989 + 1 + 7 + 4 characters after the filter: cut to 2000 with the ellipsis.
    expect(shown[0]).toBe(`${'a'.repeat(1989)} «gizli» e…`);
    expect(shown[1]).toBe(`${'b'.repeat(1999)}…`);
    for (const s of shown) expect(s).not.toMatch(/ghp_|A{8}/);
  });
});

describe("[GUV-ONIZLEME] a started server's environment", () => {
  const token = 't'.repeat(43);

  async function envOf(env: Record<string, string>): Promise<Record<string, string | undefined>> {
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const r = rig({ root, env, extra: { token } });
    const st = await r.preview.status(P, 'en');
    expect((await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'script:dev' }, 'en')).ok).toBe(true);
    const spec = r.runner.started[0]?.spec;
    await r.preview.close();
    return { ...spec?.env };
  }

  it("holds none of the engine's variables, its token or the telemetry pointed at it", async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const env = await envOf({
      ...bin.env,
      [`${brand.envPrefix}HOME`]: '/x',
      MY_AUTH: `Bearer ${token}`,
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_LOGS_EXPORTER: 'otlp',
      OTEL_METRICS_EXPORTER: 'otlp',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${ENGINE_PORT}/ingest/otlp`,
      OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: `http://LOCALHOST:${ENGINE_PORT}/ingest/otlp/v1/logs`,
      OTEL_SERVICE_NAME: 'shop',
      KEEP: 'yes',
    });
    const windows = isWindows ? ['NoDefaultCurrentDirectoryInExePath'] : [];
    expect(Object.keys(env).sort()).toEqual(
      [...Object.keys(bin.env), 'BROWSER', 'KEEP', 'OTEL_SERVICE_NAME', ...windows].sort(),
    );
    expect([env.BROWSER, env.NoDefaultCurrentDirectoryInExePath]).toEqual(['none', isWindows ? '1' : undefined]);
    // Telemetry that goes elsewhere is the app's own: only the agent's switch is dropped.
    const own = await envOf({
      ...bin.env,
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_LOGS_EXPORTER: 'otlp',
      OTEL_EXPORTER_OTLP_ENDPOINT: 'http://collector:4318',
    });
    expect(Object.keys(own).sort()).toEqual(
      [...Object.keys(bin.env), 'BROWSER', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_LOGS_EXPORTER', ...windows].sort(),
    );
  });
});
