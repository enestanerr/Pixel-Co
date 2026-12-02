// group: ENT-ALICI
// Live session files (decision 0032 item 1): after a hook, the new complete lines of the file the hook
// names go to the adapter's reader once each. A stand-in adapter reads lines `{"n": <k>}` and gives one
// draft per line; the expected drafts are written out by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AgentAdapter, LiveReader } from '@seyir/adapters';
import { claudeCodeAdapter } from '@seyir/adapters';
import { type Draft, FixedClock } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FormatGuard } from '../src/health/guard.ts';
import { LiveFiles } from '../src/live/files.ts';
import type { Incoming } from '../src/pipeline/pipeline.ts';

let root: string;
let sessions: string;
let submitted: Incoming[];
let later: (() => void)[];

beforeEach(() => {
  // The real path: on Windows the temp folder may come as a short (8.3) name, which the live reader
  // refuses because its real path differs (a possible link).
  root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'live-files-')));
  sessions = path.join(root, 'sessions');
  fs.mkdirSync(sessions);
  submitted = [];
  later = [];
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

/** A reader that turns `{"n": k}` into a usage draft with k input tokens; anything else gives nothing. */
function reader(sessionId: string): LiveReader {
  let lines = 0;
  let recognized = 0;
  return {
    push(line) {
      lines++;
      try {
        const n = (JSON.parse(line) as { n?: unknown }).n;
        if (typeof n !== 'number') return [];
        recognized++;
        const draft: Draft = {
          kind: 'usage.request',
          sessionId,
          agent: 'codex',
          channel: 'transcript',
          model: 'm',
          inputTokens: n,
          outputTokens: 0,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        };
        return [{ draft, ts: n }];
      } catch {
        return [];
      }
    },
    stats: () => ({ lines, recognized, invalid: 0, incomplete: 0, unknownTypes: {} }),
  };
}

const adapter: AgentAdapter = {
  ...claudeCodeAdapter,
  kind: 'codex',
  live: {
    pathOf: (p) => (p as { transcript_path?: string }).transcript_path,
    allowed: (p) => path.resolve(p).startsWith(sessions + path.sep) && p.endsWith('.jsonl'),
    reader,
  },
};

let current: LiveFiles | undefined;

function make(over: Partial<ConstructorParameters<typeof LiveFiles>[0]> = {}) {
  current = new LiveFiles({
    submit: (items) => submitted.push(...items),
    env: { env: {}, home: root, platform: process.platform },
    settleMs: 2000,
    schedule: (fn) => {
      later.push(fn);
      return () => {};
    },
    ...over,
  });
  return current;
}

/** Lets the reads that `seen` started finish (A12 gate, test finding 11: no wall-clock wait). */
const settle = async () => {
  await current?.idle();
};
const tokens = () => submitted.map((s) => (s.draft as { inputTokens: number }).inputTokens);

describe('[ENT-ALICI] the live file gives each complete line once', () => {
  it('reads the lines written so far, then only the new ones', async () => {
    const file = path.join(sessions, 'a.jsonl');
    fs.writeFileSync(file, '{"n":1}\n{"n":2}\n');
    const live = make();
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual([1, 2]);
    expect(submitted[0]).toMatchObject({ ts: 1, draft: { sessionId: 's-1', agent: 'codex' } });

    fs.appendFileSync(file, '{"n":3}\n');
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual([1, 2, 3]);
  });

  it('a line without its end waits for it, and the delayed pass picks up what came after the last hook', async () => {
    const file = path.join(sessions, 'b.jsonl');
    fs.writeFileSync(file, '{"n":1}\n{"n":');
    const live = make();
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual([1]);
    fs.appendFileSync(file, '2}\r\n{"n":3}\n');
    expect(later).toHaveLength(1);
    later[0]?.();
    await settle();
    expect(tokens()).toEqual([1, 2, 3]);
  });

  it('a file cut shorter starts again from its beginning', async () => {
    const file = path.join(sessions, 'c.jsonl');
    fs.writeFileSync(file, '{"n":1}\n{"n":2}\n');
    const live = make();
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    fs.writeFileSync(file, '{"n":7}\n');
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual([1, 2, 7]);
  });

  it('reads a long file in chunks to its end, and skips a line longer than a chunk', async () => {
    const file = path.join(sessions, 'd.jsonl');
    const long = `{"n":5,"pad":"${'x'.repeat(100)}"}`;
    fs.writeFileSync(file, `{"n":1}\n{"n":2}\n${long}\n{"n":3}\n`);
    const live = make({ maxChunk: 32 });
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual([1, 2, 3]);
  });

  it('a body without a session id or a path, and an adapter without a live file, read nothing', async () => {
    const file = path.join(sessions, 'e.jsonl');
    fs.writeFileSync(file, '{"n":1}\n');
    const live = make();
    live.seen(adapter, { transcript_path: file });
    live.seen(adapter, { session_id: 's-1' });
    live.seen(adapter, null);
    live.seen(claudeCodeAdapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(submitted).toEqual([]);
    expect(live.stats.refused).toBe(0);
  });
});

describe('[ENT-ALICI] over a fifth of unknown lines, the usage stays unknown (decision 0032 item 1)', () => {
  const lines = (good: number, bad: number, from = 1) =>
    `${[
      ...Array.from({ length: good }, (_, i) => `{"n":${from + i}}`),
      ...Array.from({ length: bad }, () => '{"other":true}'),
    ].join('\n')}\n`;

  function guarded() {
    const guard = new FormatGuard({ clock: new FixedClock(1_000) });
    const live = make({
      onLines: (agent, n, recognized) => guard.noteLines('transcript', n, recognized, agent),
      usable: (agent) => !guard.isLow('transcript', agent),
    });
    return { guard, live };
  }

  it('16 known of 20 is a fifth unknown, not over it: the drafts go', async () => {
    const file = path.join(sessions, 'a.jsonl');
    fs.writeFileSync(file, lines(16, 4));
    const { guard, live } = guarded();
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual(Array.from({ length: 16 }, (_, i) => i + 1));
    expect(guard.report()).toMatchObject([
      { channel: 'transcript', agent: 'codex', received: 20, recognized: 16, window: 20, rate: 0.8, low: false },
    ]);
  });

  it('15 known of 20 is low: nothing goes; 80 known lines later bring it to 95 of 100 and they go', async () => {
    const file = path.join(sessions, 'a.jsonl');
    fs.writeFileSync(file, lines(15, 5));
    const { guard, live } = guarded();
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(submitted).toEqual([]);
    expect(guard.isLow('transcript', 'codex')).toBe(true);
    expect(guard.report()).toMatchObject([{ agent: 'codex', window: 20, rate: 0.75, low: true }]);

    fs.appendFileSync(file, lines(80, 0, 100));
    live.seen(adapter, { session_id: 's-1', transcript_path: file });
    await settle();
    expect(tokens()).toEqual(Array.from({ length: 80 }, (_, i) => 100 + i));
    expect(guard.report()).toMatchObject([{ agent: 'codex', received: 100, recognized: 95, rate: 0.95, low: false }]);
    // Claude Code's own transcript channel is a different record.
    expect(guard.isLow('transcript', 'claude-code')).toBe(false);
  });
});
