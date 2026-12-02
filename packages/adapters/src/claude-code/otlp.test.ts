// group: BRM-OTEL
// Moved from reference/test/otlp.test.ts. The body was built by hand from the OTLP JSON rules.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { anyValue, mapOtlpLogs } from './otlp.ts';

const body = JSON.parse(
  readFileSync(new URL('../../../../fixtures/claude-code/2.1.329/otlp/logs.json', import.meta.url), 'utf8'),
);

describe('[BRM-OTEL] OTLP logs -> events', () => {
  const events = mapOtlpLogs(body);

  it('keeps requests and errors, skips what hooks already deliver', () => {
    expect(events.map((e) => e.draft.kind)).toEqual(['usage.request', 'usage.request', 'turn.failed']);
  });
  it('reads token counts and prefers the exact micro-dollar cost', () => {
    expect(events[0]).toMatchObject({
      ts: 1795176004000,
      draft: {
        kind: 'usage.request',
        sessionId: 'abc123',
        channel: 'otel',
        model: 'claude-opus-5-5',
        inputTokens: 1200,
        outputTokens: 640,
        cacheReadTokens: 48000,
        cacheWriteTokens: 2100,
        costUsd: 0.0421,
        requestId: 'req_011CTest0001',
        querySource: 'main',
        promptId: '550e8400-e29b-41d4-a716-446655440000',
      },
    });
  });
  it('copes with numbers sent as strings', () => {
    expect(events[1]!.draft).toMatchObject({
      model: 'claude-haiku-5-5',
      inputTokens: 310,
      outputTokens: 28,
      costUsd: 0.000045,
      querySource: 'auxiliary',
    });
  });
  it('produces schema-valid events', () => {
    for (const [i, e] of events.entries())
      expect(() => SeyirEvent.parse({ ...e.draft, id: `O${i}`, ts: e.ts ?? 0 })).not.toThrow();
  });
  it('ignores malformed input', () => {
    expect(mapOtlpLogs(null)).toEqual([]);
    expect(mapOtlpLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes: 'x' }] }] }] })).toEqual([]);
    expect(anyValue({ intValue: '42' })).toBe(42);
    expect(anyValue({})).toBeUndefined();
  });

  it('a record without a timestamp leaves ts to the pipeline clock', () => {
    const attrs = [
      { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
      { key: 'session.id', value: { stringValue: 's9' } },
      { key: 'model', value: { stringValue: 'm' } },
      { key: 'input_tokens', value: { intValue: '7' } },
    ];
    const [e] = mapOtlpLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes: attrs }] }] }] });
    expect(e?.ts).toBeUndefined();
    expect(e?.draft).toMatchObject({ kind: 'usage.request', sessionId: 's9', inputTokens: 7, outputTokens: 0 });
  });

  it('a nested subagent keeps the id of the subagent that started it', () => {
    const attrs = (extra: Array<[string, string]>) => [
      { key: 'event.name', value: { stringValue: 'claude_code.api_request' } },
      { key: 'session.id', value: { stringValue: 's9' } },
      { key: 'model', value: { stringValue: 'm' } },
      ...extra.map(([key, v]) => ({ key, value: { stringValue: v } })),
    ];
    const map = (extra: Array<[string, string]>) =>
      mapOtlpLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes: attrs(extra) }] }] }] })[0]?.draft;
    expect(
      map([
        ['agent_id', 'a2'],
        ['parent_agent_id', 'a1'],
      ]),
    ).toMatchObject({ agentId: 'a2', parentAgentId: 'a1' });
    // a parent without the subagent itself says nothing about a node
    expect(map([['parent_agent_id', 'a1']])).not.toHaveProperty('parentAgentId');
  });

  it('a record without a session id is skipped', () => {
    const attrs = [{ key: 'event.name', value: { stringValue: 'claude_code.api_request' } }];
    expect(mapOtlpLogs({ resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes: attrs }] }] }] })).toEqual([]);
  });

  it('an API error keeps its status code and its message', () => {
    expect(events[2]).toEqual({
      ts: 1_795_176_010_000,
      draft: {
        sessionId: 'abc123',
        agent: 'claude-code',
        channel: 'otel',
        promptId: '550e8400-e29b-41d4-a716-446655440000',
        kind: 'turn.failed',
        error: '529',
        details: 'Overloaded',
      },
    });
  });

  const record = (attributes: Array<[string, Record<string, unknown>]>) =>
    mapOtlpLogs({
      resourceLogs: [
        { scopeLogs: [{ logRecords: [{ attributes: attributes.map(([key, value]) => ({ key, value })) }] }] },
      ],
    });

  it('the micro-dollar cost wins over the rounded one; numbers come as int, double or JSON number', () => {
    const base: Array<[string, Record<string, unknown>]> = [
      ['event.name', { stringValue: 'claude_code.api_request' }],
      ['session.id', { stringValue: 's1' }],
      ['model', { stringValue: 'm' }],
      ['input_tokens', { intValue: 12 }],
      ['output_tokens', { doubleValue: 3 }],
    ];
    expect(
      record([...base, ['cost_usd', { doubleValue: 0.05 }], ['cost_usd_micros', { intValue: '42137' }]])[0]?.draft,
    ).toMatchObject({ inputTokens: 12, outputTokens: 3, costUsd: 0.042137 });
    expect(record([...base, ['cost_usd', { doubleValue: 0.05 }]])[0]?.draft).toMatchObject({ costUsd: 0.05 });
    expect(record(base)[0]?.draft).not.toHaveProperty('costUsd');
  });

  it('error details are filtered before they are clipped to 400', () => {
    const message = `Overloaded: request API_KEY=sk_live_abcdefghijklmnop1234 ${'x'.repeat(500)}`;
    const [e] = record([
      ['event.name', { stringValue: 'claude_code.api_error' }],
      ['session.id', { stringValue: 's1' }],
      ['status_code', { intValue: 529 }],
      ['error', { stringValue: message }],
    ]);
    // 'Overloaded: request API_KEY=«gizli» ' is 36 characters; 363 more fit before the ellipsis.
    expect(e?.draft).toEqual({
      sessionId: 's1',
      agent: 'claude-code',
      channel: 'otel',
      kind: 'turn.failed',
      error: '529',
      details: `Overloaded: request API_KEY=«gizli» ${'x'.repeat(363)}…`,
    });
  });
});
