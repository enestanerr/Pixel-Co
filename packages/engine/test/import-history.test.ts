// group: BRM-KAYIT
// History import across adapters (decision 0032 annex 10): a zstd file is read whole and once, and not
// when its uncompressed copy was read; a broken one is counted as unreadable; a file read whole waits
// until it has been quiet for 30 minutes and on a later change sends only the events past the ones it
// sent; a session the hooks watched is left out when the adapter asks. A stand-in adapter turns each
// line `{"n": k}` into one turn event (no id, so nothing would dedupe a second copy). Counts by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { zstdCompressSync } from 'node:zlib';
import {
  type AgentAdapter,
  claudeCodeAdapter,
  codexAdapter,
  geminiCliAdapter,
  type HistoryFile,
  type HistorySource,
  type LineParser,
} from '@seyir/adapters';
import { type Draft, FixedClock, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  discoverHistory,
  feedLines,
  type HistorySet,
  IMPORT_PROGRESS_KEY,
  importHistory,
} from '../src/import/transcripts.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { MemoryStore } from '../src/store/memory-store.ts';

const T0 = 1_795_176_000_000;
const MIN = 60_000;

let dir: string;
let store: MemoryStore;
let pipeline: Pipeline;

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'import-history-'));
  store = new MemoryStore();
  pipeline = new Pipeline({ store, clock: new FixedClock(T0), ids: new SeqSource('E') });
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function parser(file: HistoryFile): LineParser {
  const events: { draft: Draft; ts: number }[] = [];
  let lines = 0;
  let recognized = 0;
  return {
    push(line) {
      if (line.trim() === '') return;
      lines++;
      try {
        const n = (JSON.parse(line) as { n?: unknown }).n;
        if (typeof n !== 'number') return;
        recognized++;
        events.push({
          draft: {
            kind: 'turn.completed',
            sessionId: file.sessionId,
            agent: 'gemini-cli',
            channel: 'transcript',
            backgroundTasks: 0,
          },
          ts: T0 + n,
        });
      } catch {
        // not JSON: counted, not recognised
      }
    },
    finish: () => ({ events, stats: { lines, recognized, invalid: 0, incomplete: 0, unknownTypes: {} } }),
  };
}

const source = (skipWatched = false): HistorySource => ({
  discover: () => [],
  parser,
  ...(skipWatched ? { skipWatched: true as const } : {}),
});

const lines = (...ns: number[]) => ns.map((n) => `{"n":${n}}\n`).join('');

function file(name: string, body: string | Buffer, over: Partial<HistoryFile> = {}): HistoryFile {
  const p = path.join(dir, name);
  fs.writeFileSync(p, body);
  const stat = fs.statSync(p);
  return { path: p, sessionId: 's-1', size: stat.size, mtimeMs: T0 - 60 * MIN, ...over };
}

const run = (files: HistoryFile[], now = T0, history = source()) =>
  importHistory({ sets: [{ agent: 'gemini-cli', history, files } satisfies HistorySet], pipeline, store, now });
const stored = (sessionId = 's-1') => store.events({ sessionId }).filter((e) => e.kind === 'turn.completed').length;

describe('[BRM-KAYIT] history import: compressed files', () => {
  it('a zstd file is read whole once; the next import finds nothing new', async () => {
    const f = file('a.jsonl.zst', zstdCompressSync(Buffer.from(lines(1, 2, 3))), { compression: 'zstd' });
    expect(await run([f])).toMatchObject({ files: 1, unchanged: 0, lines: 3, recognized: 3, events: 3 });
    expect(await run([f])).toMatchObject({ files: 1, unchanged: 1, lines: 0, events: 0 });
    expect(stored()).toBe(3);
  });

  it('the compressed copy of a file read before, or found beside it, is left out', async () => {
    const plain = file('b.jsonl', lines(1, 2));
    const zst = file('b.jsonl.zst', zstdCompressSync(Buffer.from(lines(1, 2))), { compression: 'zstd' });
    expect(await run([plain, zst])).toMatchObject({ files: 2, skipped: 1, events: 2 });
    // The agent removed the plain file and kept the compressed one: still left out.
    expect(await run([zst])).toMatchObject({ unchanged: 1, skipped: 0, events: 0 });
    expect(stored()).toBe(2);
  });

  it('a compressed file that would hold more than the cap once open is unreadable and sends nothing', async () => {
    // 3 lines of 8 bytes = 24 bytes uncompressed; a cap of 23 refuses it, 24 takes it (A12 gate, test finding 10).
    const f = file('z.jsonl.zst', zstdCompressSync(Buffer.from(lines(1, 2, 3))), { compression: 'zstd' });
    const capped = (max: number) =>
      importHistory({
        sets: [{ agent: 'gemini-cli', history: source(), files: [f] }],
        pipeline,
        store,
        now: T0,
        zstdMaxBytes: max,
      });
    expect(await capped(23)).toMatchObject({ unreadable: 1, events: 0 });
    expect(stored()).toBe(0);
    expect(await capped(24)).toMatchObject({ unreadable: 0, events: 3 });
  });

  it('a broken compressed file is unreadable and sends nothing', async () => {
    const f = file('c.jsonl.zst', Buffer.from('not zstd at all'), { compression: 'zstd' });
    expect(await run([f])).toMatchObject({ unreadable: 1, events: 0 });
    expect(stored()).toBe(0);
  });
});

describe('[BRM-KAYIT] history import: files larger than a read window', () => {
  // A session file can pass the most a string may hold (about 512 MB); read as one it stopped the
  // whole first-run import (2026-11-24). Each file is turned into text a window at a time.
  const feed = async (body: string, start: number, window: number) => {
    const p = path.join(dir, 'w.jsonl');
    fs.writeFileSync(p, body);
    const got: string[] = [];
    const end = await feedLines(p, start, (l) => got.push(l), window);
    return { got, end };
  };

  it('hands over the lines split gives, a window at a time, and a line longer than the window whole', async () => {
    // "ab\n" 3 + "cdefghijklmn\n" 13 + "xy\n" 3 = 19 bytes; the window of 4 is shorter than the middle line.
    expect(await feed('ab\ncdefghijklmn\nxy\n', 0, 4)).toEqual({ got: ['ab', 'cdefghijklmn', 'xy', ''], end: 19 });
  });

  it('starts at the byte given and leaves an unfinished last line for the next import', async () => {
    // "a\n" 2 + "bb\n" 3 = 5; '{"x":' is still being written.
    expect(await feed('a\nbb\n{"x":', 2, 3)).toEqual({ got: ['bb', ''], end: 5 });
  });

  it('takes a last line without a newline when it is already complete JSON', async () => {
    // "a\n" 2 + '{"x":1}' 7 = 9.
    expect(await feed('a\n{"x":1}', 0, 4)).toEqual({ got: ['a', '{"x":1}'], end: 9 });
  });

  it('never cuts a letter of several bytes at a window edge', async () => {
    // "çay\n" 2+1+1+1 = 5, "şüğ\n" 2+2+2+1 = 7: 12 bytes, windows of 3 fall inside letters.
    expect(await feed('çay\nşüğ\n', 0, 3)).toEqual({ got: ['çay', 'şüğ', ''], end: 12 });
  });

  it('a file past the window imports every line and keeps its end for the next import', async () => {
    // 5 lines of 8 bytes = 40 bytes, read through windows of 10.
    const f = file('big.jsonl', lines(1, 2, 3, 4, 5));
    const report = await importHistory({
      sets: [{ agent: 'gemini-cli', history: source(), files: [f] }],
      pipeline,
      store,
      now: T0,
      readWindowBytes: 10,
    });
    expect(report).toMatchObject({ lines: 5, recognized: 5, events: 5, unreadable: 0 });
    expect(store.getSetting(IMPORT_PROGRESS_KEY)).toMatchObject({ [f.path]: { bytes: 40 } });
    expect(stored()).toBe(5);
  });

  it('a file gone since it was found is unreadable; the other files are still imported', async () => {
    const gone = file('gone.jsonl', lines(1));
    fs.rmSync(gone.path);
    const kept = file('kept.jsonl', lines(1, 2), { sessionId: 's-2' });
    expect(await run([gone, kept])).toMatchObject({ files: 2, unreadable: 1, events: 2 });
    expect(stored('s-2')).toBe(2);
  });
});

describe('[BRM-KAYIT] history import: files read whole', () => {
  it('waits until the file has been quiet for 30 minutes', async () => {
    const f = file('d.jsonl', lines(1, 2, 3), { whole: true, mtimeMs: T0 - 10 * MIN });
    expect(await run([f])).toMatchObject({ waiting: 1, events: 0 });
    expect(await run([f], T0 + 20 * MIN - 1)).toMatchObject({ waiting: 1, events: 0 });
    // Quiet for 30 minutes, written out by hand (A12 gate, test finding 12).
    expect(await run([f], T0 - 10 * MIN + 30 * MIN - 1)).toMatchObject({ waiting: 1, events: 0 });
    expect(await run([f], T0 - 10 * MIN + 30 * MIN)).toMatchObject({ waiting: 0, events: 3 });
    expect(await run([f], T0 + 60 * MIN)).toMatchObject({ unchanged: 1, events: 0 });
  });

  it('after a change, only the events past the ones already sent go in', async () => {
    const f = file('e.jsonl', lines(1, 2, 3), { whole: true });
    await run([f]);
    fs.appendFileSync(f.path, lines(4, 5));
    const grown = { ...f, size: fs.statSync(f.path).size, mtimeMs: T0 - 40 * MIN };
    expect(await run([grown])).toMatchObject({ lines: 5, events: 2 });
    expect(stored()).toBe(5);
  });
});

describe('[BRM-KAYIT] history import: a Gemini chat rewound after it was imported (A12 gate)', () => {
  const at = (s: number) => `2026-11-22T10:00:${String(s).padStart(2, '0')}.000Z`;
  const user = (id: string, s: number) => JSON.stringify({ id, timestamp: at(s), type: 'user', content: 'x' });
  const reply = (id: string, s: number, input: number, output: number) =>
    JSON.stringify({ id, timestamp: at(s), type: 'gemini', model: 'gemini-2.5-pro', tokens: { input, output } });
  const body = (...rows: string[]) => `${rows.join('\n')}\n`;
  const meta = JSON.stringify({ sessionId: 'g-1', projectHash: 'p', startTime: at(0), kind: 'main' });
  const requests = () =>
    store
      .events({ sessionId: 'g-1' })
      .flatMap((e) => (e.kind === 'usage.request' ? [[e.requestId, e.inputTokens, e.outputTokens]] : []));
  const gemini = geminiCliAdapter.history as HistorySource;

  it('the message written after a rewind goes in; the rewound ones stay, nothing twice', async () => {
    const f = file(
      'session-g.jsonl',
      body(
        meta,
        user('u1', 1),
        reply('m1', 2, 100, 10),
        user('u2', 3),
        reply('m2', 4, 200, 20),
        user('u3', 5),
        reply('m3', 6, 300, 30),
      ),
      { whole: true, sessionId: 'g-1' },
    );
    expect(await run([f], T0, gemini)).toMatchObject({ events: 4 });
    // The person rewinds to the first answer and asks again: the list is now shorter than what was sent.
    fs.appendFileSync(f.path, body(JSON.stringify({ $rewindTo: 'm1' }), user('u4', 7), reply('m4', 8, 400, 40)));
    const rewound = { ...f, size: fs.statSync(f.path).size, mtimeMs: T0 - 40 * MIN };
    expect(await run([rewound], T0, gemini)).toMatchObject({ events: 1 });
    // One more answer: only it goes in.
    fs.appendFileSync(f.path, body(user('u5', 9), reply('m5', 10, 500, 50)));
    const grown = { ...f, size: fs.statSync(f.path).size, mtimeMs: T0 - 35 * MIN };
    expect(await run([grown], T0, gemini)).toMatchObject({ events: 1 });
    // No total: input as given (nothing cached), output as given.
    expect(requests()).toEqual([
      ['m1', 100, 10],
      ['m2', 200, 20],
      ['m3', 300, 30],
      ['m4', 400, 40],
      ['m5', 500, 50],
    ]);
    expect(store.events({ sessionId: 'g-1', kinds: ['session.started'] })).toHaveLength(1);
  });

  it('the Gemini adapter itself leaves out a session its hooks watched: the usage is not counted twice', async () => {
    pipeline.submit({
      draft: {
        sessionId: 'g-1',
        agent: 'gemini-cli',
        channel: 'hook',
        kind: 'session.started',
        source: 'startup',
        cwd: '/w',
      },
      ts: T0,
    });
    await pipeline.idle();
    const f = file('session-w.jsonl', body(meta, user('u1', 1), reply('m1', 2, 100, 10)), {
      whole: true,
      sessionId: 'g-1',
    });
    expect(await run([f], T0, gemini)).toMatchObject({ skipped: 1, events: 0 });
    expect(requests()).toEqual([]);
  });

  it('a progress kept before keys (a count only) still sends only what is past it, then keeps keys', async () => {
    const f = file('session-h.jsonl', body(meta, user('u1', 1), reply('m1', 2, 100, 10)), {
      whole: true,
      sessionId: 'g-1',
    });
    store.setSetting(IMPORT_PROGRESS_KEY, { [f.path]: { bytes: 1, mtimeMs: 1, events: 2 } });
    fs.appendFileSync(f.path, body(user('u2', 3), reply('m2', 4, 200, 20)));
    const grown = { ...f, size: fs.statSync(f.path).size, mtimeMs: T0 - 40 * MIN };
    expect(await run([grown], T0, gemini)).toMatchObject({ events: 1 });
    expect(requests()).toEqual([['m2', 200, 20]]);
    const kept = (store.getSetting(IMPORT_PROGRESS_KEY) as Record<string, { keys?: string[] }>)[f.path];
    expect(kept?.keys).toHaveLength(3);
  });
});

describe('[BRM-KAYIT] history import: sessions the hooks watched', () => {
  const hook = (sessionId: string) => {
    pipeline.submit({
      draft: { sessionId, agent: 'gemini-cli', channel: 'hook', kind: 'session.started', source: 'startup', cwd: '/w' },
      ts: T0,
    });
    return pipeline.idle();
  };

  it('is left out when the adapter asks, and stays out at the next import', async () => {
    await hook('s-1');
    const watched = file('f.jsonl', lines(1, 2));
    const other = file('g.jsonl', lines(7), { sessionId: 's-2' });
    expect(await run([watched, other], T0, source(true))).toMatchObject({ skipped: 1, events: 1 });
    expect(await run([watched, other], T0, source(true))).toMatchObject({ unchanged: 2, events: 0 });
    expect(stored('s-1')).toBe(0);
    expect(stored('s-2')).toBe(1);
  });

  it('is read when the adapter does not ask (its ids dedupe)', async () => {
    await hook('s-1');
    expect(await run([file('h.jsonl', lines(1, 2))])).toMatchObject({ skipped: 0, events: 2 });
  });
});

describe('[BRM-KAYIT] history import: per agent', () => {
  it('reports each agent that had files, in the order of the sets', async () => {
    const a = file('i.jsonl', `${lines(1, 2)}junk\n`);
    const b = file('j.jsonl', lines(3), { sessionId: 's-2' });
    const report = await importHistory({
      sets: [
        { agent: 'codex', history: source(), files: [a] },
        { agent: 'claude-code', history: source(), files: [] },
        { agent: 'gemini-cli', history: source(), files: [b] },
      ],
      pipeline,
      store,
      now: T0,
    });
    expect(report.agents).toEqual([
      { agent: 'codex', files: 1, lines: 3, recognized: 2 },
      { agent: 'gemini-cli', files: 1, lines: 1, recognized: 1 },
    ]);
    expect(report).toMatchObject({ files: 2, lines: 4, recognized: 3, rate: 0.75 });
  });
});

describe('[BRM-KAYIT] history import: which agents are read (A12 gate, test finding 16)', () => {
  const env = { env: {}, home: '/nowhere', platform: 'linux' };
  const listing = (kind: AgentAdapter['kind'], files: HistoryFile[] | 'throws'): AgentAdapter => {
    const base = kind === 'codex' ? codexAdapter : kind === 'gemini-cli' ? geminiCliAdapter : claudeCodeAdapter;
    return {
      ...base,
      history: {
        ...source(),
        discover: () => {
          if (files === 'throws') throw new Error('unreadable folder');
          return files;
        },
      },
    };
  };
  const one = (name: string): HistoryFile => ({ path: `/x/${name}`, sessionId: name, size: 1, mtimeMs: 0 });

  it('an adapter whose folders cannot be read imports nothing; the others still do', () => {
    const sets = discoverHistory(
      [listing('claude-code', 'throws'), listing('codex', [one('c1')]), listing('gemini-cli', [])],
      env,
    );
    expect(sets.map((s) => [s.agent, s.files.map((f) => f.sessionId)])).toEqual([
      ['codex', ['c1']],
      ['gemini-cli', []],
    ]);
  });

  it('with a folder of its own (`import --dir`) only Claude Code is read, from that folder', () => {
    const dir2 = fs.mkdtempSync(path.join(os.tmpdir(), 'import-dir-'));
    try {
      const sets = discoverHistory([listing('claude-code', [one('never')]), listing('codex', [one('c1')])], env, dir2);
      expect(sets.map((s) => [s.agent, s.files])).toEqual([['claude-code', []]]);
    } finally {
      fs.rmSync(dir2, { recursive: true, force: true });
    }
  });
});
