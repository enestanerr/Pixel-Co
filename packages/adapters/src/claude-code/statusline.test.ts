// group: BRM-KANCA
// Status line payload -> usage snapshot (A1.5). Fixture built from statusline.md (2026-11-20).
import { readFileSync } from 'node:fs';
import { type Draft, SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { mapClaudeCodeStatusLine } from './statusline.ts';

const stamp = (d: Draft, i = 0): unknown => ({ ...d, id: `01TEST${i}`, ts: 1_795_176_000_000 + i });

describe('[BRM-KANCA] status line JSON -> usage snapshot', () => {
  const payload = JSON.parse(
    readFileSync(
      new URL('../../../../fixtures/claude-code/2.1.329/statusline/statusline.json', import.meta.url),
      'utf8',
    ),
  );

  it('reads context use, cost and both plan windows', () => {
    const [e] = mapClaudeCodeStatusLine(payload);
    expect(e).toMatchObject({
      kind: 'usage.snapshot',
      channel: 'statusline',
      contextPct: 8,
      contextWindow: 200000,
      contextTokens: 15500,
      costUsd: 0.01234,
    });
    expect(e && 'rateLimits' in e ? e.rateLimits : []).toEqual([
      { kind: 'five_hour', usedPct: 23.5, resetsAt: 1738425600000 },
      { kind: 'seven_day', usedPct: 41.2, resetsAt: 1738857600000 },
    ]);
    expect(() => SeyirEvent.parse(stamp(e!))).not.toThrow();
  });

  it('works without rate limits (API key users, or before the first response)', () => {
    const { rate_limits: _drop, ...rest } = payload;
    expect(
      mapClaudeCodeStatusLine({
        ...rest,
        context_window: { ...rest.context_window, current_usage: null, used_percentage: null },
      })[0],
    ).toMatchObject({ rateLimits: [] });
  });

  it('context tokens come from the last request, not from the session total', () => {
    // The fixture's total equals the last request's sum; a different total tells them apart.
    const cw = { ...payload.context_window, total_input_tokens: 99_999 };
    expect(mapClaudeCodeStatusLine({ ...payload, context_window: cw })[0]).toMatchObject({ contextTokens: 15_500 });
  });

  it('anything without a session id yields nothing', () => {
    const { session_id: _drop, ...rest } = payload;
    for (const bad of [{}, [], null, 'text', 42, rest]) expect(mapClaudeCodeStatusLine(bad)).toEqual([]);
  });
});
