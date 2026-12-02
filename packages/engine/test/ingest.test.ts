// group: ENT-ALICI, GUV-SIR
// Receivers over real HTTP on a random port, real SQLite in a temporary home (docs/18 §2,
// docs/06 §10): token, Host and Origin, body limit, broken bodies, latency under load.
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { FixedClock, redact, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { SeyirError } from '../src/errors.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import {
  bearerMatches,
  createApp,
  type Listening,
  listen,
  loadOrCreateToken,
  readBounded,
  scalarFields,
  summarizeHook,
} from '../src/server/index.ts';
import { SqliteStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const FIX = new URL('../../../fixtures/claude-code/2.1.329/', import.meta.url);
const fixture = (rel: string) => readFileSync(new URL(rel, FIX), 'utf8');

interface Reply {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  text: string;
}

let home: string;
let token: string;
let store: SqliteStore;
let pipeline: Pipeline;
let server: Listening;
let stats: ReturnType<typeof createApp>['stats'];
let port = 0;

beforeEach(async () => {
  home = mkdtempSync(path.join(tmpdir(), 'ingest-test-'));
  token = loadOrCreateToken(home);
  store = SqliteStore.open(path.join(home, 'data.db'), { clock: new FixedClock(T0) });
  pipeline = new Pipeline({ store, clock: new FixedClock(T0), ids: new SeqSource('E') });
  const app = createApp({ token, port: () => port, pipeline });
  stats = app.stats;
  server = await listen(app.fetch, 0);
  port = server.port;
});

afterEach(async () => {
  await server.close();
  await pipeline.idle();
  store.close();
  rmSync(home, { recursive: true, force: true });
});

function send(
  p: string,
  body: string | Buffer = '',
  headers: Record<string, string | undefined> = {},
  method = 'POST',
): Promise<Reply> {
  return sendTo(port, p, body, headers, method);
}

function sendTo(
  port: number,
  p: string,
  body: string | Buffer = '',
  headers: Record<string, string | undefined> = {},
  method = 'POST',
): Promise<Reply> {
  const all: Record<string, string> = {};
  const merged = {
    host: `127.0.0.1:${port}`,
    authorization: `Bearer ${token}`,
    'content-type': 'application/json',
    ...headers,
  };
  for (const [k, v] of Object.entries(merged)) if (v !== undefined) all[k] = v;
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: p, method, headers: all }, (res) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () =>
        resolve({ status: res.statusCode ?? 0, headers: res.headers, text: Buffer.concat(chunks).toString('utf8') }),
      );
    });
    req.on('error', reject);
    req.end(body);
  });
}

const HOOKS = '/ingest/claude-code/hooks';

describe('[ENT-ALICI] hook receiver', () => {
  it('a hook with the right token gets 204 with an empty body and becomes an event', async () => {
    const r = await send(HOOKS, fixture('hooks/pre-tool-use-bash.json'));
    expect(r.status).toBe(204);
    expect(r.text).toBe('');
    await pipeline.idle();
    expect(store.events()).toEqual([
      expect.objectContaining({ kind: 'tool.started', sessionId: 'abc123', channel: 'hook', ts: T0 }),
    ]);
  });

  it.each([
    ['no header', undefined],
    ['another token', `Bearer ${'0'.repeat(64)}`],
    ['a shorter token', 'Bearer abc'],
    ['another scheme', `Basic ${token}`],
  ])('%s gets 401 and nothing is stored', async (_name, authorization) => {
    const r = await send(HOOKS, fixture('hooks/pre-tool-use-bash.json'), { authorization });
    expect(r.status).toBe(401);
    expect(r.headers['content-type']).toContain('application/problem+json');
    expect(JSON.parse(r.text)).toMatchObject({ code: 'unauthorized' });
    await pipeline.idle();
    expect(store.countEvents()).toBe(0);
  });

  it.each([
    ['a foreign host', { host: 'evil.example' }],
    ['the right host on another port', { host: '127.0.0.1:1' }],
    ['a foreign origin', { origin: 'http://evil.example' }],
    ['a null origin', { origin: 'null' }],
    ['an https origin on the right port', { origin: 'https://127.0.0.1:PORT' }],
  ])('%s gets 403 even with the right token', async (_name, headers) => {
    // The port is known only once the server listens; PORT stands in for it in the table.
    const real = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k, v.replace('PORT', String(port))]));
    const r = await send(HOOKS, fixture('hooks/pre-tool-use-bash.json'), real);
    expect(r.status).toBe(403);
    expect(JSON.parse(r.text)).toMatchObject({ code: 'forbidden-origin' });
    await pipeline.idle();
    expect(store.countEvents()).toBe(0);
  });

  it('the local names and the same origin are accepted', async () => {
    const a = await send(HOOKS, fixture('hooks/stop.json'), { host: `localhost:${port}` });
    const b = await send(HOOKS, fixture('hooks/stop.json'), { origin: `http://127.0.0.1:${port}` });
    expect([a.status, b.status]).toEqual([204, 204]);
  });

  it('a broken body still gets 204 and is counted', async () => {
    const r = await send(HOOKS, '{"hook_event_name": "PreToolUse", ');
    expect(r.status).toBe(204);
    await pipeline.idle();
    expect(store.countEvents()).toBe(0);
    expect(stats.badJson).toBe(1);
  });

  it('a body sent as another content type is ignored with 204', async () => {
    const r = await send(HOOKS, fixture('hooks/pre-tool-use-bash.json'), { 'content-type': 'text/plain' });
    expect(r.status).toBe(204);
    await pipeline.idle();
    expect(store.countEvents()).toBe(0);
    expect(stats.wrongType).toBe(1);
  });

  it('an unknown hook event gets 204 and produces nothing', async () => {
    const r = await send(HOOKS, fixture('hooks/unknown-future-event.json'));
    expect(r.status).toBe(204);
    expect(stats.unmapped).toBe(1);
  });

  it('an oversized hook is summarised from its head and tail', async () => {
    const big = JSON.stringify({
      session_id: 'abc123',
      cwd: '/w/shop',
      hook_event_name: 'PostToolUse',
      tool_name: 'Read',
      tool_input: { file_path: '/w/shop/big.log' },
      tool_response: { content: 'x'.repeat(3 * 1024 * 1024) },
      tool_use_id: 'toolu_BIG',
      duration_ms: 812,
    });
    const r = await send(HOOKS, big);
    expect(r.status).toBe(204);
    await pipeline.idle();
    expect(stats.tooLarge).toBe(1);
    expect(store.events()).toEqual([
      expect.objectContaining({
        kind: 'tool.finished',
        toolUseId: 'toolu_BIG',
        tool: 'Read',
        ok: true,
        durationMs: 812,
      }),
    ]);
  });

  it('a secret in a hook never reaches the database', async () => {
    await send(HOOKS, fixture('hooks/pre-tool-use-bash-secret.json'));
    await pipeline.idle();
    const raw = readFileSync(path.join(home, 'data.db')).toString('latin1');
    const walFile = path.join(home, 'data.db-wal');
    const wal = (() => {
      try {
        return readFileSync(walFile).toString('latin1');
      } catch {
        return '';
      }
    })();
    expect(store.countEvents()).toBe(1);
    for (const text of [raw, wal, JSON.stringify(store.events())]) expect(text).not.toMatch(/sk_live_abcdef|hunter2/);
  });

  it('a plan mode plan built to make the parser backtrack still gets 204 within a second', async () => {
    // The plan of an accepted plan is read inside the receiver (docs/09 §3.1). Headings of 4,000
    // characters made the old expression run for minutes on the only thread (A4 audit, G1).
    const plan = `# a${' '.repeat(4000)}x\n`.repeat(128);
    const hook = {
      session_id: '7d1e2f30-0101-4a5b-8c6d-000000000101',
      hook_event_name: 'PostToolUse',
      tool_name: 'ExitPlanMode',
      tool_use_id: 'toolu_plan',
      tool_input: { plan },
      tool_response: {},
    };
    const t = performance.now();
    const reply = await send(HOOKS, JSON.stringify(hook));
    expect(reply.status).toBe(204);
    expect(performance.now() - t).toBeLessThan(1000);
  });

  it('answers never wait for processing: 300 hooks get 204 while nothing is stored yet', async () => {
    // Processing is held until the end, so every answer provably came before it (İ-06).
    const held: Array<() => void> = [];
    const slow = new Pipeline({
      store,
      clock: new FixedClock(T0),
      ids: new SeqSource('H'),
      schedule: (run) => held.push(run),
    });
    let heldPort = 0;
    const own = await listen(createApp({ token, port: () => heldPort, pipeline: slow }).fetch, 0);
    heldPort = own.port;
    try {
      // 25 callers at once (many sessions and subagents), 300 hooks in all.
      const replies: Array<{ status: number; ms: number }> = [];
      let next = 0;
      const worker = async () => {
        while (next < 300) {
          const i = next++;
          const body = JSON.stringify({
            session_id: 'load',
            hook_event_name: 'PreToolUse',
            tool_name: 'Read',
            tool_input: { file_path: `/w/f${i}.ts` },
            tool_use_id: `toolu_${i}`,
          });
          const t = performance.now();
          const r = await sendTo(heldPort, HOOKS, body);
          replies.push({ status: r.status, ms: performance.now() - t });
        }
      };
      await Promise.all(Array.from({ length: 25 }, worker));
      expect(replies).toHaveLength(300);
      expect(replies.every((r) => r.status === 204)).toBe(true);
      expect(store.countEvents()).toBe(0);
      // The hook timeout is 2 s (docs/06 §2.1); a loose bound that only a stall would break.
      expect(Math.max(...replies.map((r) => r.ms))).toBeLessThan(1500);
      while (held.length > 0) held.shift()?.();
      await slow.idle();
      expect(store.countEvents({ sessionId: 'load' })).toBe(300);
    } finally {
      await own.close();
    }
  });
});

describe('[ENT-ALICI] OTLP and status line receivers', () => {
  it('an OTLP log export gets 200 {} and its requests become usage events with source times', async () => {
    const r = await send('/ingest/otlp/v1/logs', fixture('otlp/logs.json'));
    expect(r.status).toBe(200);
    expect(r.headers['content-type']).toContain('application/json');
    expect(JSON.parse(r.text)).toEqual({});
    await pipeline.idle();
    expect(store.events({ kinds: ['usage.request'] })).toEqual([
      expect.objectContaining({ requestId: 'req_011CTest0001', ts: 1795176004000, channel: 'otel' }),
      expect.anything(),
    ]);
  });

  it('a broken OTLP body still gets 200 {}', async () => {
    const r = await send('/ingest/otlp/v1/logs', 'resourceLogs');
    expect(r.status).toBe(200);
    expect(JSON.parse(r.text)).toEqual({});
    expect(stats.badJson).toBe(1);
  });

  it('OTLP metrics get 200 {} and are not processed', async () => {
    const r = await send('/ingest/otlp/v1/metrics', '{"resourceMetrics":[]}');
    expect([r.status, r.text]).toEqual([200, '{}']);
    await pipeline.idle();
    expect(store.countEvents()).toBe(0);
  });

  it('the status line becomes a usage snapshot', async () => {
    const r = await send('/ingest/claude-code/statusline', fixture('statusline/statusline.json'));
    expect(r.status).toBe(204);
    await pipeline.idle();
    expect(store.events()).toEqual([expect.objectContaining({ kind: 'usage.snapshot', channel: 'statusline' })]);
  });
});

describe('[ENT-ALICI] server rules', () => {
  it('unknown paths answer 404 after the token check; without a token 401', async () => {
    const a = await send('/ingest/nope', '{}');
    expect([a.status, JSON.parse(a.text).code]).toEqual([404, 'not-found']);
    const b = await send(HOOKS, '', {}, 'GET');
    expect(b.status).toBe(404);
    const c = await send('/ingest/nope', '{}', { authorization: undefined });
    expect(c.status).toBe(401);
  });

  it('the error title follows the caller language', async () => {
    const tr = await send(HOOKS, '{}', { authorization: undefined, 'accept-language': 'tr-TR,tr;q=0.9' });
    const en = await send(HOOKS, '{}', { authorization: undefined, 'accept-language': 'en-US' });
    expect(JSON.parse(tr.text).title).toBe('Bağlantı anahtarı yok ya da yanlış.');
    expect(JSON.parse(en.text).title).toBe('The connection key is missing or wrong.');
  });

  it('no answer carries a CORS header', async () => {
    const replies = [
      await send(HOOKS, fixture('hooks/stop.json')),
      await send(HOOKS, '{}', { authorization: undefined }),
      await send(HOOKS, '', { origin: `http://127.0.0.1:${port}`, 'access-control-request-method': 'POST' }, 'OPTIONS'),
    ];
    for (const r of replies) {
      expect(Object.keys(r.headers).filter((h) => h.startsWith('access-control-'))).toEqual([]);
    }
  });

  it('listens on the loopback address only', () => {
    const address = server.server.address();
    expect(typeof address === 'object' && address?.address).toBe('127.0.0.1');
  });

  it('a busy port is reported, never swapped for another', async () => {
    const app = createApp({ token, port: () => port, pipeline });
    let error: unknown;
    try {
      await listen(app.fetch, port);
    } catch (err) {
      error = err;
    }
    expect(error).toBeInstanceOf(SeyirError);
    expect((error as SeyirError).code).toBe('port-in-use');
  });
});

describe('[ENT-ALICI] token and body helpers', () => {
  it('the token file is made once with 64 hex characters, owner-only on POSIX', () => {
    expect(token).toMatch(/^[0-9a-f]{64}$/);
    expect(loadOrCreateToken(home)).toBe(token);
    const mode = statSync(path.join(home, 'token')).mode & 0o777;
    if (process.platform === 'win32') expect(mode & 0o200).toBe(0o200);
    else expect(mode).toBe(0o600);
  });

  it('a missing or damaged token file is replaced by a new token', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'token-test-'));
    try {
      const file = path.join(dir, 'token');
      const first = loadOrCreateToken(dir);
      rmSync(file);
      const second = loadOrCreateToken(dir);
      expect(second).toMatch(/^[0-9a-f]{64}$/);
      expect(second).not.toBe(first);
      writeFileSync(file, 'abc');
      const third = loadOrCreateToken(dir);
      expect(third).toMatch(/^[0-9a-f]{64}$/);
      expect(readFileSync(file, 'utf8')).toBe(third);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a token file left readable by others is narrowed to the owner when loaded (POSIX)', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'token-test-'));
    try {
      const file = path.join(dir, 'token');
      const token = loadOrCreateToken(dir);
      chmodSync(file, 0o644);
      expect(loadOrCreateToken(dir)).toBe(token);
      const mode = statSync(file).mode & 0o777;
      // Windows keeps only the read-only bit; the user profile's access list guards the file.
      if (process.platform === 'win32') expect(mode & 0o200).toBe(0o200);
      else expect(mode).toBe(0o600);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('the bearer check accepts only the exact token', () => {
    expect(bearerMatches(`Bearer ${token}`, token)).toBe(true);
    expect(bearerMatches(`bearer ${token}`, token)).toBe(true);
    expect(bearerMatches(`Bearer ${token}x`, token)).toBe(false);
    expect(bearerMatches('Bearer ', token)).toBe(false);
    expect(bearerMatches(undefined, token)).toBe(false);
    expect(bearerMatches(token, token)).toBe(false);
  });

  it('bounded reading keeps a head and a tail and stops at the hard limit', async () => {
    const stream = (parts: string[]) =>
      new ReadableStream<Uint8Array>({
        start(c) {
          for (const p of parts) c.enqueue(new TextEncoder().encode(p));
          c.close();
        },
      });
    const small = await readBounded(stream(['ab', 'cd']), { limit: 10, tailBytes: 3, hardLimit: 100 });
    expect(small).toEqual({ head: 'abcd', tail: '', size: 4, truncated: false, abandoned: false });
    const big = await readBounded(stream(['abcdef', 'ghijkl', 'mnop']), { limit: 5, tailBytes: 3, hardLimit: 100 });
    expect(big).toMatchObject({ head: 'abcde', tail: 'nop', size: 16, truncated: true, abandoned: false });
    const huge = await readBounded(stream(['abcdef', 'ghijkl', 'mnop']), { limit: 5, tailBytes: 3, hardLimit: 10 });
    expect(huge).toMatchObject({ truncated: true, abandoned: true, size: 12 });
  });

  it('the summary keeps scalar fields only and never the command or content', () => {
    const fields = scalarFields(['{"a":"x\\"y","n":12,"cut":"abc'], new Set(['a', 'n', 'cut']));
    expect(fields).toEqual({ a: 'x"y', n: 12 });
    const summary = summarizeHook({
      head: '{"session_id":"s","hook_event_name":"PreToolUse","tool_name":"Bash","tool_input":{"command":"rm -rf x","file_path":"/a"',
      tail: '","tool_use_id":"t9"}',
      size: 10,
      truncated: true,
      abandoned: false,
    });
    expect(summary).toEqual({
      session_id: 's',
      hook_event_name: 'PreToolUse',
      tool_name: 'Bash',
      tool_use_id: 't9',
      tool_input: { file_path: '/a' },
    });
  });
});

/** Every byte the store keeps: the database file, its WAL and the rows as read back. */
function storedText(): string[] {
  const read = (file: string) => {
    try {
      return readFileSync(path.join(home, file)).toString('latin1');
    } catch {
      return '';
    }
  };
  return [read('data.db'), read('data.db-wal'), JSON.stringify(store.events())];
}

const bashHook = (command: string, id: string) =>
  JSON.stringify({
    session_id: 'sec',
    cwd: '/Users/demo/shop',
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command },
    tool_use_id: id,
  });

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

describe('[GUV-SIR] secrets on the way in', () => {
  it.each([
    [`curl -X POST -d '{"password":"S3cretPass1"}' https://shop.example/login`, 'S3cretPass1'],
    ['curl -u admin:S3cretPass2 https://shop.example/api', 'S3cretPass2'],
    ['aws configure set aws_secret_access_key wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY', 'wJalrXUtnFEMI'],
    ['mysql -u root -pS3cretPass3 shop', 'S3cretPass3'],
    ['sshpass -p S3cretPass4 ssh deploy@shop.example', 'S3cretPass4'],
    ['docker login -u kerem -p S3cretPass5 registry.example.com', 'S3cretPass5'],
  ])('a hand-typed login never reaches the database: %s', async (command, secret) => {
    expect(await send(HOOKS, bashHook(command, 'toolu_SEC'))).toMatchObject({ status: 204 });
    await pipeline.idle();
    expect(store.countEvents({ sessionId: 'sec' })).toBe(1);
    for (const text of storedText()) expect(text).not.toContain(secret);
  });

  it('a secret in the tail of an oversized hook never reaches the database', async () => {
    // 3 MiB: only the head and the tail are read; the reason sits in the tail.
    const big = JSON.stringify({
      session_id: 'sec',
      hook_event_name: 'PermissionDenied',
      tool_name: 'Bash',
      tool_input: { command: `echo ${'x'.repeat(3 * 1024 * 1024)} API_KEY=sk_live_abcdefghijklmnop1234` },
      tool_use_id: 'toolu_BIG',
      reason: 'blocked: DB_PASSWORD=hunter2 in the command',
    });
    expect((await send(HOOKS, big)).status).toBe(204);
    await pipeline.idle();
    expect(stats.tooLarge).toBe(1);
    expect(store.events()).toEqual([
      expect.objectContaining({
        kind: 'permission.denied',
        tool: 'Bash',
        reason: 'blocked: DB_PASSWORD=«gizli» in the command',
      }),
    ]);
    for (const text of storedText()) expect(text).not.toMatch(/hunter2|sk_live_abcdef/);
  });

  it.each([
    ['base64url', Array.from({ length: 1_500_000 }, (_, i) => B64URL.charAt((i * 7919 + 13) % 64)).join('')],
    ['dashes', 'a-'.repeat(750_000)],
    ['curl words', 'curl '.repeat(300_000)],
  ])('a 1.5 MB command of %s gets 204 fast and is stored filtered and clipped', async (_name, filler) => {
    const command = `DB_PASSWORD=hunter2 cat <<END\n${filler}\nEND`;
    const t = performance.now();
    const r = await send(HOOKS, bashHook(command, 'toolu_LONG'));
    const ms = performance.now() - t;
    expect(r.status).toBe(204);
    // Measured at a few milliseconds; before the bounded patterns a fifth of this took 15 s.
    expect(ms).toBeLessThan(1000);
    await pipeline.idle();
    const [e] = store.events();
    const target = e?.kind === 'tool.started' ? e.target : undefined;
    expect(e).toMatchObject({ kind: 'tool.started', tool: 'Bash' });
    expect(target).toMatch(/^DB_PASSWORD=«gizli» cat <<END\n/);
    expect(target?.length).toBe(300);
    for (const text of storedText()) expect(text).not.toContain('hunter2');
  });

  it('the filter stays linear on hostile text: 256 KiB costs milliseconds, not minutes', () => {
    const n = 256 * 1024;
    for (const text of [
      'a-'.repeat(n / 2),
      'TOKEN'.repeat(n / 5),
      'curl '.repeat(n / 5),
      'mysql '.repeat(n / 6),
      'sshpass '.repeat(n / 8),
      'eyJ'.repeat(n / 3),
      '"password":"x'.repeat(n / 13),
      'config set '.repeat(n / 11),
      '("TOKEN", '.repeat(n / 10),
      `TOKEN")${' '.repeat(60)}?? `.repeat(n / 70),
    ]) {
      const t = performance.now();
      redact(text);
      // About 30 ms at most here; a quadratic pattern needs many seconds for this size.
      expect(performance.now() - t, text.slice(0, 12)).toBeLessThan(1000);
    }
  });
});
