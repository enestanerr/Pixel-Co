// group: TKR-OYNAT
// Reading a replay file, pacing it and moving its times (docs/19 §6). Values are written out by
// hand: a nanosecond time moved by 1 500 ms grows by 1 500 000 000.
import { describe, expect, it } from 'vitest';
import { parseReplay, type ReplayLine, replayDelays, retime, retimeLine, withoutAgentVersion } from './replay.ts';

const T0 = 1_795_176_000_000;
const line = (ts: number, endpoint = '/ingest/test/hooks', body: unknown = { a: 1 }): ReplayLine => ({
  ts,
  endpoint,
  body,
});

describe('[TKR-OYNAT] a replay does not pose as the installed agent', () => {
  it('the status line version and the OTLP service version are taken out; nothing else changes', () => {
    const status: ReplayLine = {
      ts: 1,
      endpoint: '/ingest/demo-agent/statusline',
      body: { session_id: 's', version: '2.1.90', model: { id: 'm' } },
    };
    expect(withoutAgentVersion(status).body).toEqual({ session_id: 's', model: { id: 'm' } });
    const otlp: ReplayLine = {
      ts: 1,
      endpoint: '/ingest/otlp/v1/logs',
      body: {
        resourceLogs: [
          {
            resource: {
              attributes: [
                { key: 'service.name', value: { stringValue: 'claude-code' } },
                { key: 'service.version', value: { stringValue: '2.1.329' } },
              ],
            },
            scopeLogs: [],
          },
        ],
      },
    };
    expect(withoutAgentVersion(otlp).body).toEqual({
      resourceLogs: [
        { resource: { attributes: [{ key: 'service.name', value: { stringValue: 'claude-code' } }] }, scopeLogs: [] },
      ],
    });
    const hook: ReplayLine = { ts: 1, endpoint: '/ingest/demo-agent/hooks', body: { version: 'x' } };
    expect(withoutAgentVersion(hook)).toBe(hook);
  });
});

describe('[TKR-OYNAT] replay file', () => {
  it('reads one line per body and reports the numbers of the lines it cannot use', () => {
    const text = [
      JSON.stringify(line(T0)),
      '',
      'not json',
      JSON.stringify({ ts: T0, endpoint: '/api/v1/setup/apply', body: { planId: 'x' } }),
      JSON.stringify({ ts: -1, endpoint: '/ingest/test/hooks', body: {} }),
      JSON.stringify({ ts: T0, endpoint: '/ingest/test/hooks' }),
      `${JSON.stringify(line(T0 + 5, '/ingest/otlp/v1/logs', { resourceLogs: [] }))}\r`,
    ].join('\n');
    const r = parseReplay(text);
    expect(r.lines).toEqual([line(T0), line(T0 + 5, '/ingest/otlp/v1/logs', { resourceLogs: [] })]);
    // An API path, a negative time and a line without a body are refused like broken JSON.
    expect(r.invalid).toEqual([3, 4, 5, 6]);
    expect(parseReplay('')).toEqual({ lines: [], invalid: [] });
  });

  it('waits the recorded gaps divided by the speed; out of order lines do not wait', () => {
    const lines = [line(T0), line(T0 + 2000), line(T0 + 2000), line(T0 + 1000), line(T0 + 6000)];
    expect(replayDelays(lines, 1)).toEqual([0, 2000, 0, 0, 5000]);
    expect(replayDelays(lines, 10)).toEqual([0, 200, 0, 0, 500]);
    // A speed that is not a positive number plays at recorded speed.
    expect(replayDelays(lines, 0)).toEqual([0, 2000, 0, 0, 5000]);
    expect(replayDelays(lines, Number.NaN)).toEqual([0, 2000, 0, 0, 5000]);
  });

  it('a recorded time lands at the new start plus its gap divided by the speed', () => {
    const r = { from: T0, to: T0 + 3_600_000, speed: 10 };
    expect(retime(T0, r)).toBe(T0 + 3_600_000);
    expect(retime(T0 + 6000, r)).toBe(T0 + 3_600_600);
    expect(retime(T0 + 6005, r)).toBe(T0 + 3_600_601);
    // Before the first line stays before the start.
    expect(retime(T0 - 1000, r)).toBe(T0 + 3_599_900);
    expect(retime(T0 + 6000, { ...r, speed: 0 })).toBe(T0 + 3_606_000);
  });

  it('moving a line moves its own time and the event times in its body, nothing else', () => {
    const r = { from: T0, to: T0 + 3_600_000, speed: 2 };
    const otlp = line(T0 + 2000, '/ingest/otlp/v1/logs', {
      resourceLogs: [
        {
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: '1795176002000000123',
                  observedTimeUnixNano: 1_795_176_002_000_000_000,
                  attributes: [{ key: 'input_tokens', value: { intValue: '1500' } }],
                },
              ],
            },
          ],
        },
      ],
    });
    // 2 s after the first line at speed 2 is 1 s after the new start; the nanoseconds stay.
    const moved = retimeLine(otlp, r);
    expect(moved.ts).toBe(T0 + 3_601_000);
    expect(moved.body).toEqual({
      resourceLogs: [
        {
          scopeLogs: [
            {
              logRecords: [
                {
                  timeUnixNano: '1795179601000000123',
                  observedTimeUnixNano: 1_795_179_601_000_000_000,
                  attributes: [{ key: 'input_tokens', value: { intValue: '1500' } }],
                },
              ],
            },
          ],
        },
      ],
    });
    // The original is left as it was.
    const records = (otlp.body as { resourceLogs: { scopeLogs: { logRecords: { timeUnixNano: string }[] }[] }[] })
      .resourceLogs[0]?.scopeLogs[0]?.logRecords;
    expect(records?.[0]?.timeUnixNano).toBe('1795176002000000123');

    // A reset time belongs to the account: it moves by the offset (3600 s) and does not shrink.
    const status = line(T0, '/ingest/test/statusline', {
      session_id: 's',
      cost: { total_duration_ms: 25000 },
      rate_limits: { five_hour: { used_percentage: 18, resets_at: 1_795_190_400 } },
    });
    expect(retimeLine(status, r).body).toEqual({
      session_id: 's',
      cost: { total_duration_ms: 25000 },
      rate_limits: { five_hour: { used_percentage: 18, resets_at: 1_795_194_000 } },
    });
    expect(retimeLine(status, { from: T0, to: T0, speed: 1 })).toBe(status);
    expect(retimeLine(status, { from: T0, to: Number.NaN, speed: 1 })).toBe(status);
  });

  it('a __proto__ key in a body stays a plain key', () => {
    const [parsed] = parseReplay(
      '{"ts":1,"endpoint":"/ingest/test/hooks","body":{"__proto__":{"polluted":true}}}',
    ).lines;
    expect(parsed).toBeDefined();
    if (!parsed) return;
    const moved = retimeLine(parsed, { from: 1, to: 1001, speed: 1 }).body as Record<string, unknown>;
    expect(Object.getPrototypeOf(moved)).toBe(Object.prototype);
    expect(Object.keys(moved)).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});
