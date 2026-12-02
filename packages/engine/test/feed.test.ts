// group: ENT-API, BRM-KOMUT
// Feed and summary routes (docs/18 §3) over the pipeline, the tracker and the narrator, and the
// project task lookup (docs/08 §3). Every expected sentence is copied from the catalogs by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type Draft, FeedPage, FixedClock, Problem, SeqSource, SessionReport } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { FeedService } from '../src/sessions/feed.ts';
import { resolveProject } from '../src/sessions/project.ts';
import { makeRecipe, packageScript, TaskBook } from '../src/sessions/tasks.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);

let tmp: string;
let clock: FixedClock;
let send: (draft: Record<string, unknown>, at: number) => void;
let get: (url: string, lang?: string) => Promise<{ status: number; body: unknown }>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'akis-'));
  clock = new FixedClock(T0);
  const store = new MemoryStore();
  const tasks: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => tasks.push(run) });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve: (cwd) => resolveProject(cwd, { exists: () => false, platform: 'linux' }),
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.attach(pipeline);
  const book = new TaskBook();
  const feed = new FeedService({ tracker, clock, tasks: (cwd) => book.lookup(cwd) });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store, tracker, feed } });
  send = (draft, at) => {
    clock.set(at);
    pipeline.submit({ draft: { sessionId: 's1', agent: 'claude-code', channel: 'hook', ...draft } as Draft, ts: at });
    while (tasks.length > 0) tasks.shift()?.();
    tracker.flush();
  };
  get = async (url, lang) => {
    const res = await app.fetch(
      new Request(`http://127.0.0.1:${PORT}${url}`, {
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          ...(lang ? { 'accept-language': lang } : {}),
        },
      }),
    );
    return { status: res.status, body: await res.json() };
  };
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** A short session: start, one prompt, a read, an edit, a test run, the end of the turn. */
function play(cwd: string, command = 'npm test'): void {
  send({ kind: 'session.started', source: 'startup', cwd }, T0);
  send({ kind: 'prompt.submitted', length: 21, preview: 'Add a refund endpoint' }, T0 + S);
  const tool = (id: string, tool: string, category: string, target: string, at: number, shell = false) => {
    send(
      {
        kind: 'tool.started',
        toolUseId: id,
        tool,
        category,
        target,
        paths: shell ? [] : [target],
        ...(shell ? { shell } : {}),
      },
      at,
    );
    send({ kind: 'tool.finished', toolUseId: id, tool, ok: true, interrupted: false }, at + S);
  };
  tool('t1', 'Read', 'read', '/Users/demo/shop/src/lib/money.ts', T0 + 2 * S);
  tool('t2', 'Edit', 'edit', '/Users/demo/shop/app/routes/orders.py', T0 + 4 * S);
  tool('t3', 'Bash', 'test', command, T0 + 6 * S, true);
  send({ kind: 'turn.completed', backgroundTasks: 0 }, T0 + 10 * S);
}

const texts = (page: FeedPage) => page.items.map((t) => [t.prompt ?? null, t.lines.map((l) => l.text)]);

describe('[ENT-API] GET /api/v1/sessions/:id/feed', () => {
  it('gives the turns in the asked language, oldest first, with the "now" card', async () => {
    play('/Users/demo/shop');
    const tr = await get('/api/v1/sessions/s1/feed?lang=tr');
    expect(tr.status).toBe(200);
    const page = FeedPage.parse(tr.body);
    expect(texts(page)).toEqual([
      [null, ['Oturum başladı']],
      [
        'Add a refund endpoint',
        [
          'Kodu okuyor',
          'Sunucu tarafındaki bir işlevi düzenliyor',
          'Testleri çalıştırıyor',
          'Bu turu bitirdi, sıra sende',
        ],
      ],
    ]);
    expect(page.next).toBeUndefined();
    expect([page.now?.key, page.now?.text]).toEqual(['narrator.state.waiting-user', 'Sıra sende']);

    // Accept-Language picks English when the query does not say.
    const en = FeedPage.parse((await get('/api/v1/sessions/s1/feed', 'en-US,en;q=0.8')).body);
    expect(en.items[1]?.lines.map((l) => l.text)).toEqual([
      'Reading the code',
      'Changing code on the server side',
      'Running the tests',
      'Finished this turn; it is your move',
    ]);
  });

  it('the expert voice shows the path or command; the simple voice keeps it as a detail', async () => {
    play('/Users/demo/shop');
    const simple = FeedPage.parse((await get('/api/v1/sessions/s1/feed?lang=en')).body);
    const expert = FeedPage.parse((await get('/api/v1/sessions/s1/feed?lang=en&voice=expert')).body);
    expect(simple.items[1]?.lines[2]).toMatchObject({ text: 'Running the tests', detail: 'npm test' });
    expect(expert.items[1]?.lines[2]?.text).toBe('Running the tests · npm test');
  });

  it('pages by turn: the newest page first, then the turns before it; "now" only with the newest', async () => {
    play('/Users/demo/shop');
    const first = FeedPage.parse((await get('/api/v1/sessions/s1/feed?lang=en&limit=1')).body);
    expect(texts(first).map(([p]) => p)).toEqual(['Add a refund endpoint']);
    expect(first.next).toBe(first.items[0]?.id);
    expect(first.now).toBeDefined();
    const second = FeedPage.parse((await get(`/api/v1/sessions/s1/feed?lang=en&limit=1&before=${first.next}`)).body);
    expect(texts(second)).toEqual([[null, ['The session started']]]);
    expect([second.next, second.now]).toEqual([undefined, undefined]);
  });

  it('an unknown session is 404; an unknown turn or a bad limit is 422', async () => {
    play('/Users/demo/shop');
    const missing = await get('/api/v1/sessions/nope/feed');
    expect([missing.status, Problem.parse(missing.body).code]).toEqual([404, 'not-found']);
    for (const q of ['before=E9999', 'limit=0', 'limit=201', 'voice=loud']) {
      const r = await get(`/api/v1/sessions/s1/feed?${q}`);
      expect([q, r.status, Problem.parse(r.body).code]).toEqual([q, 422, 'invalid-request']);
    }
  });
});

describe('[ENT-API] GET /api/v1/sessions/:id/summary', () => {
  it('gives the summary text in the asked language; an unknown session is 404', async () => {
    play('/Users/demo/shop');
    const tr = SessionReport.parse((await get('/api/v1/sessions/s1/summary?lang=tr')).body);
    expect(tr.header.startsWith('Bu oturumda (')).toBe(true);
    expect(tr.header.endsWith(', 1 tur):')).toBe(true);
    expect(tr.lines.length).toBeGreaterThan(0);
    const en = SessionReport.parse((await get('/api/v1/sessions/s1/summary', 'en')).body);
    expect(en.header.endsWith(', 1 turn):')).toBe(true);
    expect((await get('/api/v1/sessions/nope/summary')).status).toBe(404);
  });
});

describe('[BRM-KOMUT] project tasks are looked into from the session folder', () => {
  it('a package.json script: found by name; missing, not text or broken JSON gives nothing', () => {
    const pkg = JSON.stringify({ scripts: { release: 'vitest run', n: 3 } });
    expect(packageScript(pkg, 'release')).toBe('vitest run');
    expect(packageScript(pkg, 'deploy')).toBeUndefined();
    expect(packageScript(pkg, 'n')).toBeUndefined();
    expect(packageScript('{"scripts": [1]}', 'release')).toBeUndefined();
    expect(packageScript('{ not json', 'release')).toBeUndefined();
  });

  it('a Makefile target: its commands joined, echo marks dropped; assignments are not targets', () => {
    const make = [
      'DIST := dist',
      'build deploy: lint',
      '\t@rm -rf $(DIST)',
      '\t-vercel --prod',
      '',
      'lint:',
      '\truff check .',
      'empty:',
      'other: ; true',
    ].join('\n');
    expect(makeRecipe(make, 'deploy')).toBe('rm -rf $(DIST) && vercel --prod');
    expect(makeRecipe(make, 'lint')).toBe('ruff check .');
    expect(makeRecipe(make, 'DIST')).toBeUndefined();
    expect(makeRecipe(make, 'empty')).toBeUndefined();
    expect(makeRecipe(make, 'missing')).toBeUndefined();
    expect(makeRecipe('a:\r\n\techo hi\r\n', 'a')).toBe('echo hi');
  });

  it('files are read on demand and again when they change; network, relative and large files are skipped', () => {
    const book = new TaskBook();
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ scripts: { release: 'vitest run' } }));
    const lookup = book.lookup(tmp);
    expect(lookup?.('npm', 'release')).toBe('vitest run');
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ scripts: { release: 'git push --force' } }));
    expect(lookup?.('npm', 'release')).toBe('git push --force');
    expect(lookup?.('make', 'release')).toBeUndefined();
    expect(book.lookup('\\\\server\\share\\shop')).toBeUndefined();
    expect(book.lookup('//server/share/shop')).toBeUndefined();
    // The NT and long forms of a network path, in either slash and any case.
    expect(book.lookup('\\??\\UNC\\server\\share\\shop')).toBeUndefined();
    expect(book.lookup('/??/unc/server/share/shop')).toBeUndefined();
    expect(book.lookup('//?/UNC/server/share/shop')).toBeUndefined();
    expect(book.lookup('shop')).toBeUndefined();
    expect(book.lookup('')).toBeUndefined();
    fs.writeFileSync(path.join(tmp, 'Makefile'), `release:\n\t${'x'.repeat(300 * 1024)}\n`);
    expect(lookup?.('make', 'release')).toBeUndefined();
  });

  it('the feed tells `npm run release` by what the script runs', async () => {
    fs.writeFileSync(path.join(tmp, 'package.json'), JSON.stringify({ scripts: { release: 'vitest run' } }));
    play(tmp, 'npm run release');
    const page = FeedPage.parse((await get('/api/v1/sessions/s1/feed?lang=en')).body);
    expect(page.items[1]?.lines[2]?.text).toBe('Running the tests');
  });
});
