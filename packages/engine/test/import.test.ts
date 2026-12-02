// group: BRM-KAYIT
// History import (docs/06 §5): discovery under a temporary config folder, the report a user
// compares with /usage, and incremental reading of append-only files. Numbers are counted by
// hand from fixtures/claude-code/2.1.329/transcripts (17 + 3 lines).
import { appendFileSync, cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { FixedClock, SeqSource } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { discoverTranscripts, importTranscripts } from '../src/import/transcripts.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { SqliteStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const SID = '5d1a0c2e-7b3f-4c1d-9a2e-000000000001';
const SOURCE = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/transcripts/', import.meta.url));

let root: string;
let config: string;
let store: SqliteStore;
let pipeline: Pipeline;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'import-test-'));
  config = path.join(root, 'config');
  cpSync(SOURCE, config, { recursive: true });
  store = SqliteStore.open(path.join(root, 'home', 'data.db'), { clock: new FixedClock(T0) });
  pipeline = new Pipeline({ store, clock: new FixedClock(T0), ids: new SeqSource('E') });
});

afterEach(() => {
  store.close();
  rmSync(root, { recursive: true, force: true });
});

const mainFile = () => path.join(config, 'projects', '-Users-demo-shop', `${SID}.jsonl`);
const run = () => importTranscripts({ files: discoverTranscripts(config), pipeline, store });

describe('[BRM-KAYIT] transcript import', () => {
  it('finds session files and subagent files under projects/', () => {
    const files = discoverTranscripts(config);
    expect(files.map((f) => [path.relative(config, f.path).replaceAll('\\', '/'), f.sessionId, f.agentId])).toEqual([
      [`projects/-Users-demo-shop/${SID}.jsonl`, SID, undefined],
      [`projects/-Users-demo-shop/${SID}/subagents/agent-a1b2.jsonl`, SID, 'a1b2'],
    ]);
    expect(discoverTranscripts(path.join(root, 'missing'))).toEqual([]);
  });

  it('reports lines, the recognition rate, sessions and token totals per model', async () => {
    const report = await run();
    expect(report).toEqual({
      files: 2,
      unchanged: 0,
      // A12 (decision 0032 annex 10): append-only files never wait, are never left out or unreadable here.
      waiting: 0,
      skipped: 0,
      unreadable: 0,
      agents: [{ agent: 'claude-code', files: 2, lines: 20, recognized: 17 }],
      lines: 20,
      recognized: 17,
      rate: 17 / 20,
      events: 17,
      sessions: [SID],
      unknownTypes: { 'queue-operation': 1 },
      usage: [
        {
          model: 'claude-haiku-5-5',
          requests: 1,
          inputTokens: 5,
          outputTokens: 40,
          cacheReadTokens: 3000,
          cacheWriteTokens: 1200,
        },
        {
          model: 'claude-opus-5-5',
          requests: 4,
          inputTokens: 18,
          outputTokens: 308,
          cacheReadTokens: 67100,
          cacheWriteTokens: 2350,
        },
      ],
    });
  });

  it('stores every event on the transcript channel with source times, and no secret', async () => {
    await run();
    const events = store.events();
    expect(events).toHaveLength(17);
    expect(new Set(events.map((e) => e.channel))).toEqual(new Set(['transcript']));
    expect(events[0]).toMatchObject({
      kind: 'session.started',
      source: 'import',
      ts: Date.parse('2026-11-20T10:00:01Z'),
    });
    expect(JSON.stringify(events)).not.toMatch(/abcdefghijklmnop|secret-output/);
  });

  it('a second import reads nothing new and stores nothing twice', async () => {
    await run();
    const again = await run();
    expect(again).toMatchObject({ files: 2, unchanged: 2, lines: 0, events: 0, rate: undefined });
    expect(store.countEvents()).toBe(17);
  });

  it('continues an appended file from where it stopped and waits for a half-written line', async () => {
    await run();
    const prompt = {
      type: 'user',
      sessionId: SID,
      cwd: '/Users/demo/shop',
      timestamp: '2026-11-20T10:05:00.000Z',
      message: { role: 'user', content: 'Bir şey daha' },
    };
    const half = JSON.stringify({
      type: 'assistant',
      sessionId: SID,
      timestamp: '2026-11-20T10:05:02.000Z',
      requestId: 'req_01E',
      message: { id: 'msg_01E', model: 'claude-opus-5-5', content: [], usage: { input_tokens: 4, output_tokens: 9 } },
    });
    appendFileSync(mainFile(), `${JSON.stringify(prompt)}\n${half.slice(0, 40)}`);

    const second = await run();
    expect(second).toMatchObject({ unchanged: 1, lines: 1, recognized: 1, events: 1 });
    expect(store.events({ kinds: ['session.started'] })).toHaveLength(1);
    expect(store.events({ kinds: ['prompt.submitted'] }).at(-1)).toMatchObject({ length: 12 });

    appendFileSync(mainFile(), `${half.slice(40)}\n`);
    const third = await run();
    expect(third).toMatchObject({
      lines: 1,
      events: 1,
      usage: [expect.objectContaining({ requests: 1, outputTokens: 9 })],
    });
    expect(store.countEvents({ kinds: ['usage.request'] })).toBe(6);
  });

  it('a file that got shorter is read again from the start', async () => {
    await run();
    writeFileSync(mainFile(), `${JSON.stringify({ type: 'system', timestamp: '2026-11-20T11:00:00Z' })}\n`);
    const report = await run();
    expect(report).toMatchObject({ unchanged: 1, lines: 1, recognized: 1, events: 0 });
  });
});
