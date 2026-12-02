// group: BRM-KAYIT
// Codex session files (decision 0032 items 1, 2). The fixture is hand-made (fixtures/codex/0.171.0/
// README.md); every count and token number below is worked out by hand from its lines, next to the case.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { recognitionRate } from '../claude-code/transcript.ts';
import { CodexLiveReader, CodexRolloutParser } from './rollout.ts';

const SID = '019ab3c4-0000-7000-8000-000000000001';
const FILE = new URL(
  `../../../../fixtures/codex/0.171.0/home/sessions/2026/11/22/rollout-2026-11-22T10-15-03-${SID}.jsonl`,
  import.meta.url,
);
const LINES = readFileSync(FILE, 'utf8').split('\n');
const at = (time: string) => Date.parse(`2026-11-22T${time}Z`);
const T = '/t/rollout.jsonl';
const tr = { sessionId: SID, agent: 'codex', channel: 'transcript' } as const;

function history(lines: readonly string[], continued = false) {
  const p = new CodexRolloutParser({ sessionId: SID, transcriptPath: T, continued });
  for (const line of lines) p.push(line);
  return p.finish();
}

function live(lines: readonly string[]) {
  const r = new CodexLiveReader(SID);
  const out = lines.flatMap((line) => r.push(line));
  return { out, stats: r.stats() };
}

// Line 9: the first record of the file takes `last_token_usage` (12020 in, 11520 of it cached, 410 out).
const A = {
  ts: at('10:15:31.500'),
  draft: {
    ...tr,
    kind: 'usage.request',
    requestId: `total-31000-${at('10:15:31.500')}`,
    model: 'gpt-5-codex',
    inputTokens: 12020 - 11520,
    outputTokens: 410,
    cacheReadTokens: 11520,
    cacheWriteTokens: 0,
  },
};
const A_SNAP = {
  ts: at('10:15:31.500'),
  draft: {
    ...tr,
    kind: 'usage.snapshot',
    contextWindow: 258400,
    rateLimits: [
      { kind: 'five_hour', usedPct: 12.5, resetsAt: 1_795_000_000_000 },
      { kind: 'seven_day', usedPct: 3.5, resetsAt: 1_795_400_000_000 },
    ],
  },
};
// Line 12 minus line 9: in 45000-30000 = 15000, cached 32000-20000 = 12000, cache writes 200-0 = 200,
// out 1600-1000 = 600. Not cached and not written to the cache: 15000-12000-200 = 2800.
const B = {
  ts: at('10:15:41.500'),
  draft: {
    ...tr,
    kind: 'usage.request',
    requestId: `total-46600-${at('10:15:41.500')}`,
    model: 'gpt-5-codex',
    inputTokens: 2800,
    outputTokens: 600,
    cacheReadTokens: 12000,
    cacheWriteTokens: 200,
  },
};
const B_SNAP = {
  ts: at('10:15:41.500'),
  draft: {
    ...tr,
    kind: 'usage.snapshot',
    contextWindow: 258400,
    rateLimits: [{ kind: 'five_hour', usedPct: 101.5, resetsAt: 1_795_000_000_000 }],
  },
};
// Line 13 repeats line 12's totals: no request, only the window.
const C_SNAP = {
  ts: at('10:15:42.000'),
  draft: { ...tr, kind: 'usage.snapshot', contextWindow: 258400, rateLimits: [] },
};
// Line 16: `info` is null, the limits only.
const D_SNAP = {
  ts: at('10:15:44.000'),
  draft: {
    ...tr,
    kind: 'usage.snapshot',
    rateLimits: [
      { kind: 'five_hour', usedPct: 13, resetsAt: 1_795_000_000_000 },
      { kind: 'seven_day', usedPct: 4, resetsAt: 1_795_400_000_000 },
    ],
  },
};
// Line 25 falls below line 13 (9000 < 45000): a new start, so `last_token_usage`: 4000 in, 3000 cached, 100 out.
// The model is line 21's.
const E = {
  ts: at('10:20:15.000'),
  draft: {
    ...tr,
    kind: 'usage.request',
    requestId: `total-9300-${at('10:20:15.000')}`,
    model: 'gpt-5.1-codex',
    inputTokens: 1000,
    outputTokens: 100,
    cacheReadTokens: 3000,
    cacheWriteTokens: 0,
  },
};
const E_SNAP = {
  ts: at('10:20:15.000'),
  draft: { ...tr, kind: 'usage.snapshot', contextWindow: 258400, rateLimits: [] },
};
// Line 26 minus line 25: in 4000, cached 3000, out 200; no window and no limits, so no snapshot.
const F = {
  ts: at('10:20:30.000'),
  draft: {
    ...tr,
    kind: 'usage.request',
    requestId: `total-13500-${at('10:20:30.000')}`,
    model: 'gpt-5.1-codex',
    inputTokens: 1000,
    outputTokens: 200,
    cacheReadTokens: 3000,
    cacheWriteTokens: 0,
  },
};

describe('[BRM-KAYIT] Codex session file, read for history', () => {
  const { events, stats } = history(LINES);

  it('counts 28 lines and recognises 22: one broken, three of unknown types, two incomplete', () => {
    expect(stats).toEqual({
      lines: 28,
      recognized: 22,
      invalid: 1,
      incomplete: 2,
      unknownTypes: { brand_new_type: 1, 'event_msg:something_new': 1, 'response_item:hologram': 1 },
    });
    expect(recognitionRate(stats)).toBeCloseTo(22 / 28, 10);
  });

  it('gives the session, its tool calls, the turn and the usage in file order', () => {
    expect(events).toEqual([
      {
        ts: at('10:15:03.120'),
        draft: { ...tr, kind: 'session.started', source: 'import', cwd: '/home/demo/shop', transcriptPath: T },
      },
      {
        ts: at('10:15:20.000'),
        draft: {
          ...tr,
          kind: 'tool.started',
          toolUseId: 'call_exec01',
          tool: 'exec_command',
          category: 'test',
          target: 'npm test',
          paths: [],
          shell: true,
        },
      },
      {
        ts: at('10:15:31.000'),
        draft: {
          ...tr,
          kind: 'tool.finished',
          toolUseId: 'call_exec01',
          tool: 'exec_command',
          ok: true,
          interrupted: false,
          durationMs: 11_000,
        },
      },
      A,
      A_SNAP,
      {
        ts: at('10:15:40.000'),
        draft: {
          ...tr,
          kind: 'tool.started',
          toolUseId: 'call_patch01',
          tool: 'apply_patch',
          category: 'edit',
          target: 'src/lib.ts',
          paths: ['src/lib.ts'],
        },
      },
      {
        ts: at('10:15:41.000'),
        draft: {
          ...tr,
          kind: 'tool.finished',
          toolUseId: 'call_patch01',
          tool: 'apply_patch',
          ok: true,
          interrupted: false,
          durationMs: 1000,
        },
      },
      B,
      B_SNAP,
      C_SNAP,
      { ts: at('10:15:43.200'), draft: { ...tr, kind: 'turn.completed', backgroundTasks: 0 } },
      D_SNAP,
      {
        ts: at('10:20:10.000'),
        draft: {
          ...tr,
          kind: 'tool.started',
          toolUseId: 'call_mcp01',
          tool: 'mcp__docs__search',
          category: 'mcp',
          target: 'docs · search',
          paths: [],
        },
      },
      // An output whose call the file never showed: the tool is unknown and there is no duration.
      {
        ts: at('10:20:12.000'),
        draft: {
          ...tr,
          kind: 'tool.finished',
          toolUseId: 'call_lost01',
          tool: 'unknown',
          ok: true,
          interrupted: false,
        },
      },
      E,
      E_SNAP,
      F,
    ]);
  });

  it('keeps no prompt, answer, reasoning, edit or output text, and every draft is a valid event', () => {
    expect(JSON.stringify(events)).not.toMatch(/secret/i);
    expect(events.every((e) => SeyirEvent.safeParse({ ...e.draft, id: 'e', ts: e.ts }).success)).toBe(true);
  });

  it('a reading that resumes inside the file does not start the session again', () => {
    const resumed = history(LINES.slice(6), true).events;
    expect(resumed[0]?.draft.kind).toBe('tool.started');
    expect(resumed.some((e) => e.draft.kind === 'session.started')).toBe(false);
  });
});

describe('[BRM-KAYIT] Codex session file, read live', () => {
  it('gives only the usage, with the request ids the history reading gives, and counts lines alike', () => {
    const { out, stats } = live(LINES);
    expect(out).toEqual([A, A_SNAP, B, B_SNAP, C_SNAP, D_SNAP, E, E_SNAP, F]);
    expect(stats).toEqual(history(LINES).stats);
  });

  it('started inside the file, it names the request alike; the model is unknown until a turn names it', () => {
    // From line 10 on: line 12 is this reading's first record, so `last_token_usage`
    // (14000 in, 11000 cached, 500 out); line 25 is a new start, line 26 a difference, as before.
    const { out, stats } = live(LINES.slice(9));
    const requests = out.filter((e) => e.draft.kind === 'usage.request');
    expect(requests).toEqual([
      {
        ts: at('10:15:41.500'),
        draft: {
          ...tr,
          kind: 'usage.request',
          requestId: B.draft.requestId,
          model: 'unknown',
          inputTokens: 3000,
          outputTokens: 500,
          cacheReadTokens: 11000,
          cacheWriteTokens: 0,
        },
      },
      E,
      F,
    ]);
    expect(stats).toMatchObject({ lines: 19, recognized: 13, invalid: 1, incomplete: 2 });
  });
});

/** A `token_count` line of the given cumulative and last usage. */
function tokenLine(time: string, total: object | null, last?: object, limits: object | null = null): string {
  const info = total === null ? null : { total_token_usage: total, ...(last ? { last_token_usage: last } : {}) };
  return JSON.stringify({
    timestamp: `2026-11-22T${time}Z`,
    type: 'event_msg',
    payload: { type: 'token_count', info, rate_limits: limits },
  });
}
const usage = (input: number, cached: number, output: number) => ({
  input_tokens: input,
  cached_input_tokens: cached,
  output_tokens: output,
  total_tokens: input + output,
});
const MODEL = JSON.stringify({
  timestamp: '2026-11-22T09:00:00.000Z',
  type: 'turn_context',
  payload: { model: 'm-1' },
});
const requestsOf = (lines: string[]) =>
  history([MODEL, ...lines]).events.flatMap((e) =>
    e.draft.kind === 'usage.request' ? [[e.draft.inputTokens, e.draft.cacheReadTokens, e.draft.outputTokens]] : [],
  );

describe('[BRM-KAYIT] Codex usage difference rule', () => {
  it('a first record without `last_token_usage` counts nothing, but the next one is its difference', () => {
    // 1000/800/50, then 1600/1200/90: difference 600 in, 400 cached, 40 out; 600-400 = 200 not cached.
    expect(
      requestsOf([tokenLine('09:00:01.000', usage(1000, 800, 50)), tokenLine('09:00:02.000', usage(1600, 1200, 90))]),
    ).toEqual([[200, 400, 40]]);
  });

  it('a record written again with the same totals is not a second request', () => {
    const line = tokenLine('09:00:01.000', usage(1000, 800, 50), usage(1000, 800, 50));
    expect(requestsOf([line, tokenLine('09:00:02.000', usage(1000, 800, 50), usage(1000, 800, 50))])).toEqual([
      [200, 800, 50],
    ]);
  });

  it('one field below the last record is a new start: the record’s own last usage counts', () => {
    // The cached part falls (800 -> 700) though the input grows: last_token_usage 300/100/20 counts, 300-100 = 200.
    const first = tokenLine('09:00:01.000', usage(1000, 800, 50), usage(1000, 800, 50));
    const second = tokenLine('09:00:02.000', usage(1300, 700, 70), usage(300, 100, 20));
    expect(requestsOf([first, second])).toEqual([
      [200, 800, 50],
      [200, 100, 20],
    ]);
  });

  it('cached and cache-write tokens are taken out of the input, never below zero', () => {
    const odd = {
      input_tokens: 100,
      cached_input_tokens: 90,
      cache_write_input_tokens: 30,
      output_tokens: 5,
      total_tokens: 105,
    };
    const [e] = history([MODEL, tokenLine('09:00:01.000', odd, odd)]).events.filter(
      (x) => x.draft.kind === 'usage.request',
    );
    expect(e?.draft).toMatchObject({ inputTokens: 0, cacheReadTokens: 90, cacheWriteTokens: 30, outputTokens: 5 });
  });

  it('a limit window of another length keeps its slot name; a negative percentage or a missing reset is not made up', () => {
    const limits = {
      primary: { used_percent: 40, window_minutes: 60 },
      secondary: { used_percent: -1, window_minutes: 10080, resets_at: 1_795_400_000 },
    };
    const { events } = history([MODEL, tokenLine('09:00:01.000', null, undefined, limits)]);
    expect(events.map((e) => e.draft)).toEqual([
      { ...tr, kind: 'session.started', source: 'import', cwd: '', transcriptPath: T },
      { ...tr, kind: 'usage.snapshot', rateLimits: [{ kind: 'primary', usedPct: 40 }] },
    ]);
  });

  it('an empty `info` and empty limits give nothing at all', () => {
    expect(history([MODEL, tokenLine('09:00:01.000', null)]).events).toEqual([]);
  });

  it('an `info` without its cumulative record is a shape it does not know: counted incomplete', () => {
    const line = JSON.stringify({
      timestamp: '2026-11-22T09:00:01.000Z',
      type: 'event_msg',
      payload: { type: 'token_count', info: { last_token_usage: usage(10, 0, 1) }, rate_limits: null },
    });
    const { events, stats } = history([line]);
    expect(events).toEqual([]);
    expect(stats).toMatchObject({ lines: 1, recognized: 0, incomplete: 1 });
  });
});
