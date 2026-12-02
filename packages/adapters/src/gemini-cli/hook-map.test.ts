// group: BRM-KANCA
// Gemini CLI hook bodies (decision 0032 item 5) and the matcher that pairs BeforeTool with AfterTool.
// The fixture is hand-built (fixtures/gemini-cli/0.70.0/README.md); every expected event below is
// written out by hand from its lines, not copied from the mapper.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { checkGeminiHook, createGeminiHookMap, GEMINI_HOOK_EVENTS, geminiHookTime } from './hook-map.ts';
import { createGeminiToolMatcher, stableJson } from './tool-match.ts';
import { describeGeminiTool, geminiToolStartFields } from './tools.ts';

const FIX = new URL('../../../../fixtures/gemini-cli/0.70.0/', import.meta.url);
const bodies = JSON.parse(readFileSync(new URL('hooks.json', FIX), 'utf8')) as Record<string, unknown>[];
const S = '8f2c1a7e-1111-4222-8333-944455556666';
const c = { sessionId: S, agent: 'gemini-cli', channel: 'hook' } as const;

const body = (event: string, extra: Record<string, unknown> = {}) => ({
  session_id: 's-1',
  cwd: '/home/demo/shop',
  hook_event_name: event,
  ...extra,
});

describe('[BRM-KANCA] Gemini CLI hook bodies of one session', () => {
  const map = createGeminiHookMap({ nonce: 't' });
  const drafts = bodies.flatMap((b) => map(b));

  it('become the session, two paired tool calls, the permission wait, the turn, the compaction and the end', () => {
    expect(drafts).toEqual([
      {
        ...c,
        kind: 'session.started',
        source: 'startup',
        cwd: '/home/demo/shop',
        transcriptPath: '/home/demo/.gemini/tmp/shop/chats/session-2026-11-22T10-15-8f2c1a7e.jsonl',
      },
      {
        ...c,
        kind: 'tool.started',
        toolUseId: 't-1',
        tool: 'run_shell_command',
        category: 'test',
        target: 'npm test',
        paths: [],
        shell: true,
      },
      // 10:15:23.623 - 10:15:20.123; the input came with its keys in another order.
      {
        ...c,
        kind: 'tool.finished',
        toolUseId: 't-1',
        tool: 'run_shell_command',
        ok: true,
        interrupted: false,
        durationMs: 3500,
      },
      {
        ...c,
        kind: 'tool.started',
        toolUseId: 't-2',
        tool: 'write_file',
        category: 'create',
        target: '/home/demo/shop/src/app.ts',
        paths: ['/home/demo/shop/src/app.ts'],
      },
      {
        ...c,
        kind: 'tool.finished',
        toolUseId: 't-2',
        tool: 'write_file',
        ok: false,
        interrupted: false,
        durationMs: 250,
      },
      { ...c, kind: 'permission.requested', tool: 'unknown' },
      { ...c, kind: 'turn.completed', backgroundTasks: 0 },
      { ...c, kind: 'compact.started', trigger: 'manual' },
      { ...c, kind: 'session.ended', reason: 'exit' },
    ]);
  });

  it('every draft is a valid event once stamped', () => {
    for (const d of drafts) expect(SeyirEvent.safeParse({ ...d, id: 'e-1', ts: 1 }).success).toBe(true);
  });

  it('nothing the agent printed, answered, wrote or was asked enters an event', () => {
    const text = JSON.stringify(drafts);
    expect(text).not.toContain('never-stored');
    expect(text).not.toContain('rm -rf build');
  });

  it('the format guard knows every fixture body and finds nothing missing', () => {
    for (const b of bodies) expect(checkGeminiHook(b)).toEqual({ name: b.hook_event_name });
  });
});

describe('[BRM-KANCA] the matcher pairs a BeforeTool with its AfterTool', () => {
  it('two calls with the same input get two ids and close oldest first', () => {
    const map = createGeminiHookMap({ nonce: 'n' });
    const call = { tool_name: 'read_file', tool_input: { file_path: 'a.ts' } };
    const ids = [
      map(body('BeforeTool', call)),
      map(body('BeforeTool', call)),
      map(body('AfterTool', { ...call, tool_response: {} })),
      map(body('AfterTool', { ...call, tool_response: {} })),
    ].map((d) => (d[0] as { toolUseId: string }).toolUseId);
    expect(ids).toEqual(['n-1', 'n-2', 'n-1', 'n-2']);
  });

  it('calls running side by side close by their own input, whatever the order', () => {
    const map = createGeminiHookMap({ nonce: 'n' });
    const a = { tool_name: 'read_file', tool_input: { file_path: 'a.ts' } };
    const b = { tool_name: 'read_file', tool_input: { file_path: 'b.ts' } };
    map(body('BeforeTool', a));
    map(body('BeforeTool', b));
    expect(map(body('AfterTool', { ...b, tool_response: {} }))[0]).toMatchObject({ toolUseId: 'n-2' });
    expect(map(body('AfterTool', { ...a, tool_response: {} }))[0]).toMatchObject({ toolUseId: 'n-1' });
  });

  it('the same input in another session is another call', () => {
    const map = createGeminiHookMap({ nonce: 'n' });
    const call = { tool_name: 'glob', tool_input: { pattern: '*.ts' } };
    map(body('BeforeTool', call));
    const other = map({ ...body('AfterTool', { ...call, tool_response: {} }), session_id: 's-2' });
    expect(other[0]).toMatchObject({ kind: 'tool.finished', sessionId: 's-2', toolUseId: 'n-2' });
  });

  it('an AfterTool whose BeforeTool was not seen still gives its event, under an id of its own', () => {
    const map = createGeminiHookMap({ nonce: 'n' });
    const drafts = map(
      body('AfterTool', {
        timestamp: '2026-11-22T10:00:01.000Z',
        tool_name: 'replace',
        tool_input: { file_path: 'a.ts' },
        tool_response: { error: { message: 'x' } },
      }),
    );
    expect(drafts).toEqual([
      {
        sessionId: 's-1',
        agent: 'gemini-cli',
        channel: 'hook',
        kind: 'tool.finished',
        toolUseId: 'n-1',
        tool: 'replace',
        ok: false,
        interrupted: false,
      },
    ]);
  });

  it('a session keeps at most maxOpen open calls and lets the oldest go', () => {
    const m = createGeminiToolMatcher({ nonce: 'n', maxOpen: 2 });
    expect(m.open('s', 'read_file', { p: 'x' })).toBe('n-1');
    expect(m.open('s', 'read_file', { p: 'y' })).toBe('n-2');
    expect(m.open('s', 'read_file', { p: 'z' })).toBe('n-3');
    expect(m.openCount('s')).toBe(2);
    expect(m.close('s', 'read_file', { p: 'x' })).toEqual({ id: 'n-4', matched: false });
    expect(m.close('s', 'read_file', { p: 'y' })).toEqual({ id: 'n-2', matched: true });
    expect(m.openCount('s')).toBe(1);
  });

  it('past maxSessions the session heard from longest ago goes', () => {
    const m = createGeminiToolMatcher({ nonce: 'n', maxSessions: 2 });
    m.open('s1', 'glob', {});
    m.open('s2', 'glob', {});
    m.open('s1', 'glob', { again: true }); // s1 is now the most recent
    m.open('s3', 'glob', {});
    expect([m.openCount('s1'), m.openCount('s2'), m.openCount('s3')]).toEqual([2, 0, 1]);
  });

  it('SessionEnd drops the session’s open calls', () => {
    const map = createGeminiHookMap({ nonce: 'n' });
    const call = { tool_name: 'glob', tool_input: { pattern: '*' } };
    map(body('BeforeTool', call));
    map(body('SessionEnd', { reason: 'exit' }));
    expect(map(body('AfterTool', { ...call, tool_response: {} }))[0]).toMatchObject({ toolUseId: 'n-2' });
  });

  it('a matcher made after a restart never gives an id an earlier one gave', () => {
    const before = createGeminiToolMatcher().open('s', 'glob', {});
    const after = createGeminiToolMatcher().open('s', 'glob', {});
    expect(after).not.toBe(before);
    expect(createGeminiToolMatcher({ nonce: 'a' }).open('s', 'glob', {})).toBe('a-1');
  });

  it('the input key sorts object keys and keeps array order', () => {
    expect(stableJson({ b: 1, a: [{ d: 2, c: 'x' }, null] })).toBe('{"a":[{"c":"x","d":2},null],"b":1}');
    expect(stableJson([2, 1])).not.toBe(stableJson([1, 2]));
  });
});

describe('[BRM-KANCA] what the hook mapper refuses or reads poorer', () => {
  const map = () => createGeminiHookMap({ nonce: 'n' });

  it('the prompt and model events are not installed and give nothing', () => {
    for (const event of ['BeforeAgent', 'BeforeModel', 'AfterModel', 'BeforeToolSelection']) {
      expect(GEMINI_HOOK_EVENTS).not.toContain(event);
      expect(map()(body(event, { prompt: 'p', llm_request: { contents: [] } }))).toEqual([]);
    }
  });

  it('a body without a session or an event name gives nothing', () => {
    expect(map()({ hook_event_name: 'SessionStart', source: 'startup' })).toEqual([]);
    expect(map()({ session_id: 's-1', source: 'startup' })).toEqual([]);
  });

  it('an unknown start source reads as startup and an unknown end reason as other', () => {
    expect(map()(body('SessionStart', { source: 'teleport' }))[0]).toMatchObject({
      source: 'startup',
      cwd: '/home/demo/shop',
    });
    expect(map()(body('SessionEnd', { reason: 'free text from somewhere' }))[0]).toMatchObject({ reason: 'other' });
    expect(map()(body('PreCompress', { trigger: 'other' }))[0]).toMatchObject({ trigger: 'auto' });
  });

  it('a notification of another type keeps only its type, never its message', () => {
    expect(map()(body('Notification', { notification_type: 'Idle', message: 'secret text' }))).toEqual([
      { sessionId: 's-1', agent: 'gemini-cli', channel: 'hook', kind: 'notification', type: 'Idle', message: '' },
    ]);
    expect(map()(body('Notification', { notification_type: 'two words' }))[0]).toMatchObject({ type: '<?>' });
  });

  it('a tool body without a name or input is still a call, named unknown', () => {
    expect(map()(body('BeforeTool'))[0]).toMatchObject({ kind: 'tool.started', tool: 'unknown', category: 'other' });
  });

  it('the format guard names the first missing field and an unknown event', () => {
    expect(checkGeminiHook(body('BeforeTool', { tool_name: 'glob' }))).toEqual({
      name: 'BeforeTool',
      missing: 'tool_input',
    });
    expect(checkGeminiHook(body('AfterTool', { tool_name: 'glob', tool_input: {} }))).toEqual({
      name: 'AfterTool',
      missing: 'tool_response',
    });
    expect(checkGeminiHook({ hook_event_name: 'SessionEnd', reason: 'exit' })).toEqual({
      name: 'SessionEnd',
      missing: 'session_id',
    });
    expect(checkGeminiHook(body('BeforeAgent'))).toEqual({ name: 'BeforeAgent', unknown: true });
    expect(checkGeminiHook({ session_id: 's' })).toEqual({ missing: 'hook_event_name' });
    expect(checkGeminiHook(body('AfterAgent'))).toEqual({ name: 'AfterAgent' });
  });

  it('the body’s own time is read when it is a valid ISO time', () => {
    expect(geminiHookTime({ timestamp: '2026-11-22T10:15:20.123Z' })).toBe(Date.UTC(2026, 10, 22, 10, 15, 20, 123));
    expect(geminiHookTime({ timestamp: 'yesterday' })).toBeUndefined();
    expect(geminiHookTime({})).toBeUndefined();
  });
});

describe('[BRM-KANCA] Gemini CLI tool names become the common tool classes', () => {
  it('each built-in tool has its class and only the fields that are there', () => {
    expect(describeGeminiTool('run_shell_command', { command: 'git status' })).toEqual({
      category: 'vcs',
      target: 'git status',
      paths: [],
      shell: true,
    });
    expect(describeGeminiTool('write_file', { file_path: 'a.ts', content: 'x' })).toEqual({
      category: 'create',
      target: 'a.ts',
      paths: ['a.ts'],
    });
    expect(describeGeminiTool('replace', { file_path: 'a.ts', old_string: 'x', new_string: 'y' })).toEqual({
      category: 'edit',
      target: 'a.ts',
      paths: ['a.ts'],
    });
    expect(describeGeminiTool('read_file', { absolute_path: '/w/a.ts' })).toEqual({
      category: 'read',
      target: '/w/a.ts',
      paths: ['/w/a.ts'],
    });
    expect(describeGeminiTool('list_directory', { dir_path: 'src' })).toEqual({
      category: 'read',
      target: 'src',
      paths: ['src'],
    });
    expect(describeGeminiTool('read_many_files', { include: ['src/**/*.ts', 'x'] })).toEqual({
      category: 'read',
      target: 'src/**/*.ts',
      paths: [],
    });
    expect(describeGeminiTool('glob', { pattern: '**/*.md' })).toEqual({
      category: 'search',
      target: '**/*.md',
      paths: [],
    });
    expect(describeGeminiTool('grep_search', { pattern: 'TODO', dir_path: 'src' })).toEqual({
      category: 'search',
      target: 'src',
      paths: ['src'],
    });
    expect(describeGeminiTool('search_file_content', { pattern: 'TODO' })).toEqual({
      category: 'search',
      target: 'TODO',
      paths: [],
    });
    expect(describeGeminiTool('web_fetch', { url: 'https://docs.example/a?b=1' })).toEqual({
      category: 'web',
      target: 'docs.example',
      paths: [],
    });
    expect(describeGeminiTool('google_web_search', { query: 'vitest coverage' })).toEqual({
      category: 'web',
      target: 'vitest coverage',
      paths: [],
    });
    for (const plan of ['write_todos', 'enter_plan_mode', 'exit_plan_mode']) {
      expect(describeGeminiTool(plan, { todos: [{ description: 'x' }] })).toEqual({ category: 'plan', paths: [] });
    }
    expect(describeGeminiTool('ask_user', { question: 'q' })).toEqual({ category: 'ask', paths: [] });
    expect(describeGeminiTool('invoke_agent', { description: 'look around' })).toEqual({
      category: 'delegate',
      target: 'look around',
      paths: [],
    });
    expect(describeGeminiTool('mcp_github_list_issues', {})).toEqual({
      category: 'mcp',
      target: 'github · list_issues',
      paths: [],
    });
  });

  it('a field that is not there gives no target and no path, and a prompt is never read', () => {
    expect(describeGeminiTool('write_file', { content: 'x' })).toEqual({ category: 'create', paths: [] });
    expect(describeGeminiTool('web_fetch', { prompt: 'summarize https://docs.example/a' })).toEqual({
      category: 'web',
      paths: [],
    });
    expect(describeGeminiTool('invoke_agent', { prompt: 'do everything' })).toEqual({
      category: 'delegate',
      paths: [],
    });
    // No command: the classifier's class of a command it does not know.
    expect(describeGeminiTool('run_shell_command', {})).toEqual({ category: 'run', paths: [], shell: true });
  });

  it('an unknown name, a bare mcp_ prefix and a Claude Code name are other', () => {
    for (const tool of ['save_memory', 'mcp_', 'Read', 'Bash', 'activate_skill']) {
      expect(describeGeminiTool(tool, { file_path: 'a.ts', command: 'ls' })).toEqual({ category: 'other', paths: [] });
    }
    expect(describeGeminiTool('glob', 42 as never)).toEqual({ category: 'search', paths: [] });
  });

  it('a command is filtered for secrets, a sensitive path is kept as it is for the alert', () => {
    const token = `ghp_${'a'.repeat(36)}`;
    const started = geminiToolStartFields('run_shell_command', { command: `GITHUB_TOKEN=${token} gh pr list` });
    // The token rule hides the value, the assignment rule keeps the name (A12 gate, test finding 15).
    expect(started.target).toBe('GITHUB_TOKEN=«gizli» gh pr list');
    expect(geminiToolStartFields('read_file', { file_path: '/home/demo/shop/.env' })).toEqual({
      category: 'read',
      target: '/home/demo/shop/.env',
      paths: ['/home/demo/shop/.env'],
    });
  });
});
