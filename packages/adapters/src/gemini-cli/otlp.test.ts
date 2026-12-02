// group: BRM-OTEL
// Gemini CLI telemetry logs (decision 0032 items 3, 4) and the token arithmetic behind them. The
// fixture is hand-built (fixtures/gemini-cli/0.70.0/README.md); the counts below are worked out by
// hand from its attributes.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { checkGeminiLogs, mapGeminiLogs } from './otlp.ts';
import { geminiUsage } from './tokens.ts';

const FIX = new URL('../../../../fixtures/gemini-cli/0.70.0/', import.meta.url);
const logs = JSON.parse(readFileSync(new URL('otlp-logs.json', FIX), 'utf8')) as unknown;

const record = (attributes: { key: string; value: unknown }[], extra: Record<string, unknown> = {}) => ({
  resourceLogs: [{ scopeLogs: [{ logRecords: [{ attributes, ...extra }] }] }],
});
const str = (key: string, v: string) => ({ key, value: { stringValue: v } });
const int = (key: string, v: string | number) => ({ key, value: { intValue: v } });

describe('[BRM-OTEL] Gemini CLI telemetry becomes one usage event per API response', () => {
  const events = mapGeminiLogs(logs);

  it('reads only the two API responses, with int64 values as text or as numbers', () => {
    expect(events).toEqual([
      {
        // 1795000523500000000 ns
        ts: 1_795_000_523_500,
        draft: {
          sessionId: '8f2c1a7e-1111-4222-8333-944455556666',
          agent: 'gemini-cli',
          channel: 'otel',
          promptId: '8f2c1a7e########0',
          kind: 'usage.request',
          model: 'gemini-2.5-pro',
          // total 15960 = 15230 + 420 + 310 + 0: the cache is inside the input, thoughts apart.
          inputTokens: 15_230 - 12_000,
          outputTokens: 420 + 310,
          cacheReadTokens: 12_000,
          cacheWriteTokens: 0,
          durationMs: 2500,
        },
      },
      {
        // No record time: the event's own timestamp attribute; the record's session wins.
        ts: Date.UTC(2026, 10, 22, 10, 20, 0),
        draft: {
          sessionId: '1a2b3c4d-2222-4333-8444-955566667777',
          agent: 'gemini-cli',
          channel: 'otel',
          kind: 'usage.request',
          model: 'gemini-2.5-flash',
          // No total: the cache fits in the input and is taken out; thoughts are left out.
          inputTokens: 1000 - 200,
          outputTokens: 50,
          cacheReadTokens: 200,
          cacheWriteTokens: 0,
        },
      },
    ]);
    for (const e of events) expect(SeyirEvent.safeParse({ ...e.draft, id: 'e-1', ts: e.ts }).success).toBe(true);
  });

  it('no prompt, answer or GenAI message text enters an event', () => {
    const text = JSON.stringify(events);
    expect(text).not.toContain('never-stored');
    expect(text).not.toContain('User prompt');
  });

  it('the format guard sees every record by name, an unknown one and one without a name', () => {
    expect(checkGeminiLogs(logs)).toEqual({
      checks: [
        { name: 'gemini_cli.user_prompt' },
        { name: 'gemini_cli.api_request' },
        { name: 'gemini_cli.api_response' },
        { name: 'gemini_cli.api_response' },
        { name: 'gemini_cli.slash_command', unknown: true },
        { name: 'gen_ai.client.inference.operation.details' },
        { missing: 'event.name' },
      ],
    });
  });

  it('an API response without its counts is named as missing them', () => {
    const body = record([str('event.name', 'gemini_cli.api_response'), str('session.id', 's'), str('model', 'm')]);
    expect(checkGeminiLogs(body).checks).toEqual([{ name: 'gemini_cli.api_response', missing: 'input_token_count' }]);
    expect(mapGeminiLogs(body)).toEqual([]);
  });
});

describe('[BRM-OTEL] what the telemetry mapper refuses', () => {
  it('a user prompt record gives nothing, even with counts on it', () => {
    const body = record([
      str('event.name', 'gemini_cli.user_prompt'),
      str('session.id', 's'),
      str('prompt', 'a prompt'),
      int('input_token_count', '10'),
      int('output_token_count', '1'),
    ]);
    expect(mapGeminiLogs(body)).toEqual([]);
  });

  it('an API response without a session gives nothing', () => {
    const body = record([
      str('event.name', 'gemini_cli.api_response'),
      int('input_token_count', 1),
      int('output_token_count', 1),
    ]);
    expect(mapGeminiLogs(body)).toEqual([]);
  });

  it('a body that names the event is read, a sentence is not', () => {
    const counts = [str('session.id', 's'), int('input_token_count', 5), int('output_token_count', 2)];
    expect(mapGeminiLogs(record(counts, { body: { stringValue: 'gemini_cli.api_response' } }))).toHaveLength(1);
    expect(mapGeminiLogs(record(counts, { eventName: 'gemini_cli.api_response' }))).toHaveLength(1);
    expect(mapGeminiLogs(record(counts, { body: { stringValue: 'API response from x.' } }))).toEqual([]);
  });

  it('a model name that is not an identifier is not kept', () => {
    const body = record([
      str('event.name', 'gemini_cli.api_response'),
      str('session.id', 's'),
      str('model', 'a model with spaces'),
      int('input_token_count', 5),
      int('output_token_count', 2),
    ]);
    expect(mapGeminiLogs(body)[0]?.draft).toMatchObject({ model: 'unknown', inputTokens: 5, outputTokens: 2 });
  });

  it('bodies that are not logs give nothing and never throw', () => {
    for (const body of [null, 42, 'x', [], {}, { resourceLogs: 'x' }, { resourceLogs: [{ scopeLogs: [{}] }] }]) {
      expect(mapGeminiLogs(body)).toEqual([]);
      expect(checkGeminiLogs(body)).toEqual({ checks: [] });
    }
  });
});

describe('[BRM-OTEL] Gemini token counts are counted once', () => {
  it('a total that leaves the cache out of the sum puts the cache inside the input', () => {
    expect(geminiUsage({ input: 100, output: 10, cached: 40, thoughts: 5, tool: 3, total: 118 })).toEqual({
      inputTokens: 100 - 40 + 3,
      outputTokens: 10 + 5,
      cacheReadTokens: 40,
    });
  });

  it('a total that adds the cache counts it apart from the input', () => {
    expect(geminiUsage({ input: 60, output: 10, cached: 40, thoughts: 5, tool: 3, total: 118 })).toEqual({
      inputTokens: 60 + 3,
      outputTokens: 10 + 5,
      cacheReadTokens: 40,
    });
  });

  it('a total that fits neither sum leaves thoughts and tool tokens out', () => {
    expect(geminiUsage({ input: 100, output: 10, cached: 40, thoughts: 5, tool: 3, total: 110 })).toEqual({
      inputTokens: 60,
      outputTokens: 10,
      cacheReadTokens: 40,
    });
  });

  it('a cache larger than the input is not taken out of it', () => {
    expect(geminiUsage({ input: 10, output: 1, cached: 50 })).toEqual({
      inputTokens: 10,
      outputTokens: 1,
      cacheReadTokens: 50,
    });
  });

  it('numeric text is a count, anything else is not', () => {
    expect(geminiUsage({ input: '1200', output: ' 7 ', cached: 'many' })).toEqual({
      inputTokens: 1200,
      outputTokens: 7,
      cacheReadTokens: 0,
    });
    expect(geminiUsage({ input: -3, output: 'x' })).toBeUndefined();
    expect(geminiUsage({})).toBeUndefined();
  });
});
