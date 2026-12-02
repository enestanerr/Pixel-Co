// group: BRM-KAYIT
// Transcript parser (docs/06 §5). Expected values are counted by hand from the fixture lines
// (see fixtures/claude-code/2.1.329/transcripts/README.md), not copied from the parser.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { claudeCodeConfigDir, recognitionRate, type TranscriptEvent, TranscriptParser } from './transcript.ts';

const SID = '5d1a0c2e-7b3f-4c1d-9a2e-000000000001';
const DIR = new URL('../../../../fixtures/claude-code/2.1.329/transcripts/projects/-Users-demo-shop/', import.meta.url);
const read = (rel: string) => readFileSync(new URL(rel, DIR), 'utf8');

function parse(text: string, opts: ConstructorParameters<typeof TranscriptParser>[0] = {}) {
  const p = new TranscriptParser(opts);
  for (const line of text.split('\n')) p.push(line);
  return p.finish();
}

const at = (iso: string) => Date.parse(iso);
const kinds = (events: TranscriptEvent[]) => events.map((e) => e.draft.kind);

describe('[BRM-KAYIT] main session file', () => {
  const { events, stats } = parse(read(`${SID}.jsonl`), { sessionId: SID, transcriptPath: '/t/x.jsonl' });

  it('counts every non-empty line and recognises 14 of 17', () => {
    expect(stats).toEqual({
      lines: 17,
      recognized: 14,
      invalid: 1,
      incomplete: 1,
      unknownTypes: { 'queue-operation': 1 },
    });
    expect(recognitionRate(stats)).toBeCloseTo(14 / 17, 10);
  });

  it('produces the session, prompts and tool calls in file order, then usage per message', () => {
    expect(kinds(events)).toEqual([
      'session.started',
      'prompt.submitted',
      'tool.started',
      'tool.finished',
      'tool.started',
      'tool.finished',
      'prompt.submitted',
      'tool.started',
      'tool.finished',
      'usage.request',
      'usage.request',
      'usage.request',
      'usage.request',
    ]);
  });

  it('starts the session as an import at its first line with its folder', () => {
    expect(events[0]).toEqual({
      ts: at('2026-11-20T10:00:01.000Z'),
      draft: {
        sessionId: SID,
        agent: 'claude-code',
        channel: 'transcript',
        kind: 'session.started',
        source: 'import',
        cwd: '/Users/demo/shop',
        transcriptPath: '/t/x.jsonl',
      },
    });
  });

  it('keeps only the length of what the user typed', () => {
    const prompts = events.filter((e) => e.draft.kind === 'prompt.submitted').map((e) => e.draft);
    expect(prompts).toEqual([
      expect.objectContaining({ length: 34, preview: '' }),
      expect.objectContaining({ length: 11, preview: '' }),
    ]);
  });

  it('pairs tool calls with their results and measures the time between them', () => {
    const tools = events.filter((e) => e.draft.kind.startsWith('tool.'));
    expect(tools.map((e) => e.draft)).toEqual([
      expect.objectContaining({
        kind: 'tool.started',
        toolUseId: 'toolu_01',
        tool: 'Bash',
        category: 'test',
        target: 'npm test',
      }),
      expect.objectContaining({
        kind: 'tool.finished',
        toolUseId: 'toolu_01',
        tool: 'Bash',
        ok: false,
        durationMs: 6000,
      }),
      expect.objectContaining({
        kind: 'tool.started',
        toolUseId: 'toolu_02',
        tool: 'Edit',
        category: 'edit',
        paths: ['/Users/demo/shop/src/cart.ts'],
      }),
      expect.objectContaining({ kind: 'tool.finished', toolUseId: 'toolu_02', ok: true, durationMs: 800 }),
      expect.objectContaining({ kind: 'tool.started', toolUseId: 'toolu_03', tool: 'Bash' }),
      expect.objectContaining({ kind: 'tool.finished', toolUseId: 'toolu_03', ok: true, durationMs: 1000 }),
    ]);
  });

  it('counts a response split over two lines once, with its final numbers', () => {
    const usage = events.filter((e) => e.draft.kind === 'usage.request');
    expect(usage.map((e) => [e.ts, e.draft])).toEqual([
      [
        at('2026-11-20T10:00:03.000Z'),
        expect.objectContaining({
          requestId: 'req_01A',
          model: 'claude-opus-5-5',
          inputTokens: 12,
          outputTokens: 48,
          cacheReadTokens: 15000,
          cacheWriteTokens: 2000,
          querySource: 'main',
        }),
      ],
      [
        at('2026-11-20T10:00:12.000Z'),
        expect.objectContaining({ requestId: 'req_01B', inputTokens: 3, outputTokens: 210 }),
      ],
      [
        at('2026-11-20T10:01:07.000Z'),
        expect.objectContaining({ inputTokens: 2, outputTokens: 30, cacheReadTokens: 17500 }),
      ],
      [at('2026-11-20T10:01:10.000Z'), expect.objectContaining({ requestId: 'req_01D', cacheWriteTokens: 50 })],
    ]);
    expect(usage[2]?.draft).not.toHaveProperty('requestId');
    const sum = (k: 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens') =>
      usage.reduce((n, e) => n + (e.draft.kind === 'usage.request' ? e.draft[k] : 0), 0);
    expect([sum('inputTokens'), sum('outputTokens'), sum('cacheReadTokens'), sum('cacheWriteTokens')]).toEqual([
      18, 308, 67100, 2350,
    ]);
  });

  it('never carries tool output, message text or a secret', () => {
    const text = JSON.stringify(events);
    for (const s of ['secret-output', '1 failing', 'Testleri', 'Rica ederim', 'abcdefghijklmnop', 'total + tax']) {
      expect(text).not.toContain(s);
    }
  });

  it('every event is valid once the pipeline stamps it', () => {
    for (const e of events) expect(SeyirEvent.safeParse({ ...e.draft, id: 'x', ts: e.ts }).success).toBe(true);
  });
});

describe('[BRM-KAYIT] subagent file', () => {
  const { events, stats } = parse(read(`${SID}/subagents/agent-a1b2.jsonl`), { sessionId: SID, agentId: 'a1b2' });

  it('starts the subagent instead of a session and counts no human prompt', () => {
    expect(stats.recognized).toBe(3);
    expect(kinds(events)).toEqual(['subagent.started', 'tool.started', 'tool.finished', 'usage.request']);
    expect(events[0]?.draft).toMatchObject({ kind: 'subagent.started', subagentId: 'a1b2', agentId: 'a1b2' });
  });

  it('marks every event and the usage as the subagent', () => {
    for (const e of events) expect(e.draft.agentId).toBe('a1b2');
    expect(events[3]?.draft).toMatchObject({
      model: 'claude-haiku-5-5',
      querySource: 'subagent',
      inputTokens: 5,
      outputTokens: 40,
      cacheReadTokens: 3000,
      cacheWriteTokens: 1200,
    });
    expect(events[1]?.draft).toMatchObject({ tool: 'Grep', category: 'search', paths: ['/Users/demo/shop/src'] });
  });
});

describe('[BRM-KAYIT] tolerance', () => {
  it('tells the cache writes kept for an hour apart, never more than the writes', () => {
    const line = (id: string, usage: object) =>
      JSON.stringify({
        type: 'assistant',
        timestamp: '2026-11-20T10:00:00Z',
        sessionId: 's1',
        message: { id, model: 'claude-opus-5-5', content: [], usage },
      });
    const { events } = parse(
      [
        line('m1', {
          input_tokens: 1,
          cache_creation_input_tokens: 50,
          cache_creation: { ephemeral_5m_input_tokens: 30, ephemeral_1h_input_tokens: 20 },
        }),
        line('m2', { input_tokens: 1, cache_creation_input_tokens: 40 }),
        line('m3', {
          input_tokens: 1,
          cache_creation_input_tokens: 10,
          cache_creation: { ephemeral_1h_input_tokens: 99 },
        }),
      ].join('\n'),
    );
    const usage = events.filter((e) => e.draft.kind === 'usage.request').map((e) => e.draft);
    expect(usage).toHaveLength(3);
    expect(usage[0]).toMatchObject({ cacheWriteTokens: 50, cacheWrite1hTokens: 20 });
    // No split in the log: the field stays out and the 5-minute price applies.
    expect(usage[1]).toMatchObject({ cacheWriteTokens: 40 });
    expect(usage[1]).not.toHaveProperty('cacheWrite1hTokens');
    // More hour-long writes than writes: capped at the writes.
    expect(usage[2]).toMatchObject({ cacheWriteTokens: 10, cacheWrite1hTokens: 10 });
  });

  it('empty input gives nothing and no rate', () => {
    const r = parse('\n\n');
    expect(r.events).toEqual([]);
    expect(recognitionRate(r.stats)).toBeUndefined();
  });

  it('a line without a session id uses the one from the file name; without either it is incomplete', () => {
    const line = JSON.stringify({ type: 'user', timestamp: '2026-11-20T10:00:00Z', message: { content: 'hi' } });
    expect(kinds(parse(line, { sessionId: 'from-name' }).events)).toEqual(['session.started', 'prompt.submitted']);
    expect(parse(line).stats).toMatchObject({ recognized: 0, incomplete: 1 });
  });

  it('JSON that is not an object or has no type is an unknown line', () => {
    const r = parse('[1,2]\n"text"\n{"no":"type"}');
    expect(r.stats).toMatchObject({ lines: 3, recognized: 0, unknownTypes: { '(none)': 3 } });
  });

  it('a result whose call was not seen still finishes the tool, with an unknown name', () => {
    const line = JSON.stringify({
      type: 'user',
      sessionId: 's',
      timestamp: '2026-11-20T10:00:00Z',
      message: { content: [{ type: 'tool_result', tool_use_id: 'toolu_x', is_error: false }] },
    });
    expect(parse(line).events[1]?.draft).toMatchObject({ kind: 'tool.finished', tool: 'unknown', ok: true });
  });
});

describe('[BRM-KAYIT] config folder', () => {
  it('uses CLAUDE_CONFIG_DIR when set, else the home folder', () => {
    expect(claudeCodeConfigDir({ CLAUDE_CONFIG_DIR: '/cfg' }, '/home/u')).toBe('/cfg');
    expect(claudeCodeConfigDir({ CLAUDE_CONFIG_DIR: ' ' }, '/home/u/')).toBe('/home/u/.claude');
    expect(claudeCodeConfigDir({}, 'C:\\Users\\demo')).toBe('C:\\Users\\demo/.claude');
  });
});
