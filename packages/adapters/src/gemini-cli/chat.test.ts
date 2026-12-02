// group: BRM-KAYIT
// Gemini CLI chat files (decision 0032 item 14). The fixture lines are hand-built
// (fixtures/gemini-cli/0.70.0/README.md); what each line does to the session is worked out by hand
// in the comments below, then written as the expected events and counts.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { recognitionRate } from '../claude-code/transcript.ts';
import { type GeminiChatOptions, GeminiChatParser } from './chat.ts';

const CHATS = new URL('../../../../fixtures/gemini-cli/0.70.0/chats/', import.meta.url);
const read = (name: string) => readFileSync(new URL(name, CHATS), 'utf8');
const JSONL = 'session-2026-11-22T10-15-8f2c1a7e.jsonl';
const LEGACY = 'session-2026-11-20T09-00-1a2b3c4d.json';
const S = '8f2c1a7e-1111-4222-8333-944455556666';

function parse(text: string, opts: Partial<GeminiChatOptions> = {}) {
  const p = new GeminiChatParser({ sessionId: 'from-discovery', ...opts });
  for (const line of text.split('\n')) p.push(line);
  return p.finish();
}

const at = (iso: string) => Date.parse(iso);
const c = { sessionId: S, agent: 'gemini-cli', channel: 'transcript' } as const;

describe('[BRM-KAYIT] a Gemini CLI .jsonl chat file', () => {
  const { events, stats } = parse(read(JSONL), { cwd: '/home/demo/shop', transcriptPath: '/t/x.jsonl' });

  it('counts 16 lines and recognises 12: one broken, one unknown type, two it cannot apply', () => {
    // Recognised: metadata, m1, m2, m3, $set, m4, $patch, m5, m6, $rewindTo m4, m7, m8.
    // Incomplete: $rewindTo to an id that is not there, m9 without a time.
    expect(stats).toEqual({ lines: 16, recognized: 12, invalid: 1, incomplete: 2, unknownTypes: { compression: 1 } });
    expect(recognitionRate(stats)).toBeCloseTo(12 / 16, 10);
  });

  it('applies $patch and $rewindTo before it makes events: m4 has its patched tokens, m5 and m6 are gone', () => {
    expect(events).toEqual([
      {
        ts: at('2026-11-22T10:15:00.000Z'),
        draft: {
          ...c,
          kind: 'session.started',
          source: 'import',
          cwd: '/home/demo/shop',
          model: 'gemini-2.5-pro',
          transcriptPath: '/t/x.jsonl',
        },
      },
      {
        ts: at('2026-11-22T10:15:20.000Z'),
        draft: {
          ...c,
          kind: 'tool.started',
          toolUseId: 'run_shell_command-1795000520000-a1',
          tool: 'run_shell_command',
          category: 'test',
          target: 'npm test',
          paths: [],
          shell: true,
        },
      },
      {
        ts: at('2026-11-22T10:15:20.000Z'),
        draft: {
          ...c,
          kind: 'tool.finished',
          toolUseId: 'run_shell_command-1795000520000-a1',
          tool: 'run_shell_command',
          ok: true,
          interrupted: false,
        },
      },
      {
        // m2: total 15960 = 15230 + 420 + 310 + 0, so the cache is inside the input.
        ts: at('2026-11-22T10:15:25.000Z'),
        draft: {
          ...c,
          kind: 'usage.request',
          requestId: 'm2',
          model: 'gemini-2.5-pro',
          inputTokens: 3230,
          outputTokens: 730,
          cacheReadTokens: 12_000,
          cacheWriteTokens: 0,
          querySource: 'main',
        },
      },
      {
        ts: at('2026-11-22T10:15:31.000Z'),
        draft: {
          ...c,
          kind: 'tool.started',
          toolUseId: 'write_file-1795000531000-b2',
          tool: 'write_file',
          category: 'create',
          target: '/home/demo/shop/src/app.ts',
          paths: ['/home/demo/shop/src/app.ts'],
        },
      },
      {
        ts: at('2026-11-22T10:15:31.000Z'),
        draft: {
          ...c,
          kind: 'tool.finished',
          toolUseId: 'write_file-1795000531000-b2',
          tool: 'write_file',
          ok: false,
          interrupted: false,
        },
      },
      {
        ts: at('2026-11-22T10:15:35.000Z'),
        draft: {
          ...c,
          kind: 'tool.started',
          toolUseId: 'replace-1795000535000-c3',
          tool: 'replace',
          category: 'edit',
          target: '/home/demo/shop/src/b.ts',
          paths: ['/home/demo/shop/src/b.ts'],
        },
      },
      {
        ts: at('2026-11-22T10:15:35.000Z'),
        draft: {
          ...c,
          kind: 'tool.finished',
          toolUseId: 'replace-1795000535000-c3',
          tool: 'replace',
          ok: true,
          interrupted: false,
        },
      },
      {
        // m4 after $patch: total 16300 = 16000 + 260 + 40 + 0.
        ts: at('2026-11-22T10:15:40.000Z'),
        draft: {
          ...c,
          kind: 'usage.request',
          requestId: 'm4',
          model: 'gemini-2.5-pro',
          inputTokens: 1000,
          outputTokens: 300,
          cacheReadTokens: 15_000,
          cacheWriteTokens: 0,
          querySource: 'main',
        },
      },
      {
        // m8: total 18050 = 18000 + 50; no thoughts, no tool tokens.
        ts: at('2026-11-22T10:17:20.000Z'),
        draft: {
          ...c,
          kind: 'usage.request',
          requestId: 'm8',
          model: 'gemini-2.5-pro',
          inputTokens: 1000,
          outputTokens: 50,
          cacheReadTokens: 17_000,
          cacheWriteTokens: 0,
          querySource: 'main',
        },
      },
    ]);
    for (const e of events) expect(SeyirEvent.safeParse({ ...e.draft, id: 'e-1', ts: e.ts }).success).toBe(true);
  });

  it('no message text, thought, tool result, file content or edit enters an event', () => {
    expect(JSON.stringify(events)).not.toContain('never-stored');
  });

  it('a session read before does not start again', () => {
    const again = parse(read(JSONL), { continued: true });
    expect(again.events.map((e) => e.draft.kind)).not.toContain('session.started');
    expect(again.events).toHaveLength(9);
  });
});

describe('[BRM-KAYIT] the lines that change earlier ones', () => {
  const meta = '{"sessionId":"s-7","startTime":"2026-11-22T09:00:00.000Z"}';
  const msg = (id: string, sec: number, input: number) =>
    JSON.stringify({
      id,
      timestamp: `2026-11-22T09:00:${String(sec).padStart(2, '0')}.000Z`,
      type: 'gemini',
      model: 'gemini-2.5-pro',
      tokens: { input, output: 1, cached: 0, total: input + 1 },
    });
  const requests = (lines: string[]) =>
    parse(lines.join('\n'))
      .events.filter((e) => e.draft.kind === 'usage.request')
      .map((e) => {
        const d = e.draft as { requestId?: string; inputTokens: number };
        return [d.requestId, d.inputTokens];
      });

  it('$rewindTo keeps the message it names and drops the ones after it', () => {
    expect(requests([meta, msg('a', 1, 10), msg('b', 2, 20), msg('c', 3, 30), '{"$rewindTo":"a"}'])).toEqual([
      ['a', 10],
    ]);
  });

  it('a message written again under the same id replaces the first one', () => {
    expect(requests([meta, msg('a', 1, 10), msg('a', 1, 11)])).toEqual([['a', 11]]);
  });

  it('$patch keyed by message ids merges each one and removes the one set to null', () => {
    const patch = JSON.stringify({ $patch: { a: { tokens: { input: 15, output: 1, total: 16 } }, b: null, zz: {} } });
    expect(requests([meta, msg('a', 1, 10), msg('b', 2, 20), patch])).toEqual([['a', 15]]);
  });

  it('$patch with a message list sets the order, ids keeping their message', () => {
    const patch = JSON.stringify({ $patch: { messages: ['b', 'a'] } });
    expect(requests([meta, msg('a', 1, 10), msg('b', 2, 20), patch])).toEqual([
      ['b', 20],
      ['a', 10],
    ]);
  });

  it('$set changes the start the session is told with', () => {
    const { events } = parse([meta, '{"$set":{"startTime":"2026-11-22T08:00:00.000Z"}}', msg('a', 1, 10)].join('\n'));
    expect(events[0]).toMatchObject({
      ts: at('2026-11-22T08:00:00.000Z'),
      draft: { kind: 'session.started', sessionId: 's-7' },
    });
  });

  it('a $patch or $set it cannot apply is counted as incomplete and changes nothing', () => {
    const { stats, events } = parse(
      [meta, msg('a', 1, 10), '{"$patch":{"id":"nope","tokens":{}}}', '{"$patch":7}', '{"$set":[1]}'].join('\n'),
    );
    expect(stats).toMatchObject({ lines: 5, recognized: 2, incomplete: 3 });
    expect(events.filter((e) => e.draft.kind === 'usage.request')).toHaveLength(1);
  });

  it('without metadata the session id comes from discovery and the start from the first message', () => {
    const { events } = parse(msg('a', 4, 10));
    expect(events[0]).toMatchObject({
      ts: at('2026-11-22T09:00:04.000Z'),
      draft: { kind: 'session.started', sessionId: 'from-discovery', cwd: '' },
    });
  });

  it('a call still running gives its start only', () => {
    const running = JSON.stringify({
      id: 'a',
      timestamp: '2026-11-22T09:00:01.000Z',
      type: 'gemini',
      toolCalls: [
        { id: 't1', name: 'glob', args: { pattern: '*' }, status: 'executing' },
        { name: 'glob', args: { pattern: '*' }, status: 'cancelled' },
      ],
    });
    const kinds = parse([meta, running].join('\n')).events.map((e) => [
      e.draft.kind,
      (e.draft as { toolUseId?: string }).toolUseId,
    ]);
    expect(kinds).toEqual([
      ['session.started', undefined],
      ['tool.started', 't1'],
      ['tool.started', 'a:1'],
      ['tool.finished', 'a:1'],
    ]);
  });
});

describe('[BRM-KAYIT] an old .json chat file', () => {
  const { events, stats } = parse(read(LEGACY), { document: true, cwd: '/home/demo/shop' });

  it('is read whole: the metadata and four messages, one of them without a time', () => {
    expect(stats).toEqual({ lines: 5, recognized: 4, invalid: 0, incomplete: 1, unknownTypes: {} });
  });

  it('gives the session, the listing call and the usage of its one answer', () => {
    const l = {
      sessionId: '1a2b3c4d-2222-4333-8444-955566667777',
      agent: 'gemini-cli',
      channel: 'transcript',
    } as const;
    expect(events).toEqual([
      {
        ts: at('2026-11-20T09:00:00.000Z'),
        draft: { ...l, kind: 'session.started', source: 'import', cwd: '/home/demo/shop', model: 'gemini-2.5-flash' },
      },
      {
        ts: at('2026-11-20T09:00:07.000Z'),
        draft: {
          ...l,
          kind: 'tool.started',
          toolUseId: 'list_directory-1794992407000-e5',
          tool: 'list_directory',
          category: 'read',
          target: 'src',
          paths: ['src'],
        },
      },
      {
        ts: at('2026-11-20T09:00:07.000Z'),
        draft: {
          ...l,
          kind: 'tool.finished',
          toolUseId: 'list_directory-1794992407000-e5',
          tool: 'list_directory',
          ok: true,
          interrupted: false,
        },
      },
      {
        // total 980 = 900 + 60 + 20: thoughts are output.
        ts: at('2026-11-20T09:00:09.000Z'),
        draft: {
          ...l,
          kind: 'usage.request',
          requestId: 'a2',
          model: 'gemini-2.5-flash',
          inputTokens: 900,
          outputTokens: 80,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
          querySource: 'main',
        },
      },
    ]);
    expect(JSON.stringify(events)).not.toContain('never-stored');
  });

  it('a document that is not JSON is one invalid line and no event', () => {
    expect(parse('{\n  "sessionId": "x",\n', { document: true })).toEqual({
      events: [],
      stats: { lines: 1, recognized: 0, invalid: 1, incomplete: 0, unknownTypes: {} },
    });
  });
});
