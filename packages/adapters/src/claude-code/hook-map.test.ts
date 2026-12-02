// group: BRM-KANCA
// Moved from reference/test/hook-map.test.ts. Fixtures were built by hand from the hooks
// documentation (2026-11-20); A1.10 adds scrubbed real payloads once Enes records them.
// Expected events are written by hand from each payload, never copied from the mapper.
import { readdirSync, readFileSync } from 'node:fs';
import { type Draft, dedupeKey, SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { describeTool, mapClaudeCodeHook } from './hook-map.ts';

const dir = new URL('../../../../fixtures/claude-code/2.1.329/hooks/', import.meta.url);
const load = (name: string): unknown => JSON.parse(readFileSync(new URL(`${name}.json`, dir), 'utf8'));
const stamp = (d: Draft, i = 0): unknown => ({ ...d, id: `01TEST${i}`, ts: 1_795_176_000_000 + i });

describe('[BRM-KANCA] Claude Code hook payloads -> events', () => {
  it('every fixture of a known event maps to at least one event that satisfies the schema', () => {
    for (const file of readdirSync(dir)) {
      const drafts = mapClaudeCodeHook(JSON.parse(readFileSync(new URL(file, dir), 'utf8')));
      if (file === 'unknown-future-event.json') expect(drafts).toEqual([]);
      else expect(drafts.length, file).toBeGreaterThan(0);
      for (const [i, d] of drafts.entries()) expect(() => SeyirEvent.parse(stamp(d, i)), file).not.toThrow();
    }
  });

  it('an event from a future Claude Code version is ignored, not an error', () => {
    expect(mapClaudeCodeHook(load('unknown-future-event'))).toEqual([]);
    expect(mapClaudeCodeHook(null)).toEqual([]);
    expect(mapClaudeCodeHook({ hook_event_name: 'PreToolUse' })).toEqual([]);
  });

  it('a test command is categorized as a test run', () => {
    const [e] = mapClaudeCodeHook(load('pre-tool-use-bash'));
    expect(e).toMatchObject({
      kind: 'tool.started',
      tool: 'Bash',
      category: 'test',
      target: 'npm test',
      toolUseId: 'toolu_01ABC123',
      promptId: '550e8400-e29b-41d4-a716-446655440000',
      shell: true,
    });
  });

  it('an edit keeps its path so the map can light up the right node', () => {
    const [e] = mapClaudeCodeHook(load('pre-tool-use-edit'));
    expect(e).toMatchObject({
      kind: 'tool.started',
      category: 'edit',
      paths: ['/Users/demo/shop/src/api/routes/orders.py'],
    });
    expect(e).not.toHaveProperty('shell');
    expect(JSON.stringify(e)).not.toContain('old_string');
  });

  it('secrets in a command never reach the event', () => {
    const text = JSON.stringify(mapClaudeCodeHook(load('pre-tool-use-bash-secret')));
    expect(text).not.toContain('sk_live_abcdefghijklmnop1234');
    expect(text).not.toContain('hunter2');
    expect(text).toContain('«gizli»');
  });

  it('a failed command carries its exit code', () => {
    const [e] = mapClaudeCodeHook(load('post-tool-use-failure-bash'));
    expect(e).toMatchObject({ kind: 'tool.finished', ok: false, exitCode: 1, durationMs: 4187, interrupted: false });
  });

  it('start and finish of one tool call share a tool id but not a dedupe key', () => {
    const start = SeyirEvent.parse(stamp(mapClaudeCodeHook(load('pre-tool-use-bash'))[0]!));
    const end = SeyirEvent.parse(stamp(mapClaudeCodeHook(load('post-tool-use-write'))[0]!));
    expect(dedupeKey(start)).toBe('abc123|tool.started|toolu_01ABC123');
    expect(dedupeKey(end)).toBe('abc123|tool.finished|toolu_01ABC123');
  });

  it('Stop reports background work, so "done" and "waiting" can be told apart', () => {
    expect(mapClaudeCodeHook(load('stop'))[0]).toMatchObject({ kind: 'turn.completed', backgroundTasks: 1 });
  });

  it('a rate-limit stop is a failed turn with its error type', () => {
    expect(mapClaudeCodeHook(load('stop-failure'))[0]).toMatchObject({ kind: 'turn.failed', error: 'rate_limit' });
  });
});

// The 18 events docs/06 §2.3 listens to; each has a fixture.
const LISTENED = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'StopFailure',
  'PreCompact',
  'PostCompact',
  'PostModelSwitch',
];

const common = { sessionId: 'abc123', agent: 'claude-code', channel: 'hook' } as const;
const tool = (file: string, input: Record<string, unknown>, id = 'toolu_X') =>
  mapClaudeCodeHook({
    session_id: 'abc123',
    cwd: '/Users/demo/shop',
    hook_event_name: 'PreToolUse',
    tool_name: file,
    tool_input: input,
    tool_use_id: id,
  });

describe('[BRM-KANCA] every listened event, field by field', () => {
  it('each of the 18 listened events has a fixture', () => {
    const names = new Set(
      readdirSync(dir).map(
        (f) => (JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { hook_event_name: string }).hook_event_name,
      ),
    );
    for (const name of LISTENED) expect(names.has(name), name).toBe(true);
  });

  it.each([
    [
      'session-start-resume',
      {
        ...common,
        kind: 'session.started',
        source: 'resume',
        cwd: '/Users/demo/shop',
        model: 'claude-opus-5-5',
        transcriptPath: '/Users/demo/.claude/projects/-Users-demo-shop/00893aaf-19fa-41d2-8238-13269b9b3ca0.jsonl',
      },
    ],
    [
      'user-prompt-submit',
      {
        ...common,
        kind: 'prompt.submitted',
        length: 55,
        preview: 'Write a function to calculate the factorial of a number',
      },
    ],
    ['permission-request', { ...common, kind: 'permission.requested', tool: 'Bash', target: 'rm -rf node_modules' }],
    [
      'permission-denied',
      {
        ...common,
        kind: 'permission.denied',
        tool: 'Bash',
        reason: 'Force pushing to a shared branch is not allowed in auto mode',
      },
    ],
    [
      'notification-permission',
      { ...common, kind: 'notification', type: 'permission_prompt', message: 'Claude needs your permission' },
    ],
    [
      'subagent-start',
      { ...common, agentId: 'def456', kind: 'subagent.started', subagentId: 'def456', subagentType: 'Explore' },
    ],
    [
      'subagent-stop',
      {
        ...common,
        agentId: 'def456',
        kind: 'subagent.stopped',
        subagentId: 'def456',
        subagentType: 'Explore',
        lastMessagePreview: 'Analysis complete. Found 3 potential issues...',
      },
    ],
    ['task-created', { ...common, kind: 'task.created', taskId: 'task-001', subject: 'Implement user authentication' }],
    [
      'task-completed',
      { ...common, kind: 'task.completed', taskId: 'task-001', subject: 'Implement user authentication' },
    ],
    ['pre-compact', { ...common, kind: 'compact.started', trigger: 'manual' }],
    ['post-compact', { ...common, kind: 'compact.finished', trigger: 'manual' }],
    ['session-end', { ...common, kind: 'session.ended', reason: 'other' }],
    ['post-model-switch', { ...common, kind: 'model.switched', to: 'claude-sonnet-5-5', from: 'claude-opus-5-5' }],
  ])('%s maps to exactly the expected event', (name, expected) => {
    expect(mapClaudeCodeHook(load(name))).toEqual([expected]);
  });

  it('a compaction not marked manual counts as automatic', () => {
    expect(mapClaudeCodeHook({ ...(load('pre-compact') as object), trigger: 'auto' })).toEqual([
      { ...common, kind: 'compact.started', trigger: 'auto' },
    ]);
  });

  it('reading a sensitive file keeps its path and nothing else', () => {
    expect(tool('Read', { file_path: '/Users/demo/shop/.env' }, 'toolu_ENV')).toEqual([
      {
        ...common,
        kind: 'tool.started',
        toolUseId: 'toolu_ENV',
        tool: 'Read',
        category: 'read',
        paths: ['/Users/demo/shop/.env'],
        target: '/Users/demo/shop/.env',
      },
    ]);
  });

  it('a very long path to a sensitive file is shortened, not dropped (G3, A3 audit)', () => {
    // 15 + 2 × 195 + 4 = 409 characters: past the 300 a target may carry.
    const long = `/Users/demo/sh/${'./'.repeat(195)}.env`;
    expect(long.length).toBe(409);
    const [draft] = tool('Read', { file_path: long }, 'toolu_LONG');
    const event = SeyirEvent.safeParse(stamp(draft as Draft));
    expect(event.success).toBe(true);
    const target = (draft as { target: string }).target;
    // The front goes, the file name stays: "…" and the last 299 characters.
    expect(target).toBe(`…${long.slice(409 - 299)}`);
    expect(target.endsWith('/.env')).toBe(true);
    expect((draft as { paths: string[] }).paths).toEqual([long]);
  });

  it('a path past 1,024 characters keeps its end in the event', () => {
    const long = `/Users/demo/shop/${'a/'.repeat(600)}secrets.env`;
    const [draft] = tool('Read', { file_path: long }, 'toolu_HUGE');
    const paths = (draft as { paths: string[] }).paths;
    expect(paths[0]).toBe(`…${long.slice(long.length - 1023)}`);
    expect(SeyirEvent.safeParse(stamp(draft as Draft)).success).toBe(true);
  });

  it('written and edited text never reaches the event, only the path', () => {
    const write = tool(
      'Write',
      { file_path: '/Users/demo/shop/.env', content: 'STRIPE=sk_DISTINCT_WRITE_VALUE' },
      'toolu_W',
    );
    expect(write).toEqual([
      {
        ...common,
        kind: 'tool.started',
        toolUseId: 'toolu_W',
        tool: 'Write',
        category: 'create',
        paths: ['/Users/demo/shop/.env'],
        target: '/Users/demo/shop/.env',
      },
    ]);
    const edit = tool(
      'Edit',
      { file_path: '/Users/demo/shop/app.py', old_string: 'DISTINCT_OLD_TEXT', new_string: 'DISTINCT_NEW_TEXT' },
      'toolu_E',
    );
    expect(edit).toEqual([
      {
        ...common,
        kind: 'tool.started',
        toolUseId: 'toolu_E',
        tool: 'Edit',
        category: 'edit',
        paths: ['/Users/demo/shop/app.py'],
        target: '/Users/demo/shop/app.py',
      },
    ]);
    expect(JSON.stringify([write, edit])).not.toMatch(/DISTINCT_(WRITE|OLD|NEW)/);
  });

  it('a prompt keeps its length; its preview is filtered first and clipped to 200', () => {
    const prompt = `Deploy with API_KEY=sk_live_abcdefghijklmnop1234 ${'x'.repeat(300)}`;
    const [e] = mapClaudeCodeHook({ session_id: 'abc123', hook_event_name: 'UserPromptSubmit', prompt });
    // 'Deploy with API_KEY=«gizli» ' is 28 characters; 171 more fit before the ellipsis.
    expect(e).toEqual({
      ...common,
      kind: 'prompt.submitted',
      length: prompt.length,
      preview: `Deploy with API_KEY=«gizli» ${'x'.repeat(171)}…`,
    });
  });
});

describe('[BRM-KANCA] the subagent tool under its earlier name', () => {
  it('Task with a subagent type is a delegation; the to-do tools stay planning', () => {
    expect(describeTool('Task', { description: 'Find the config', subagent_type: 'Explore', prompt: 'look' })).toEqual({
      category: 'delegate',
      target: 'Find the config',
      paths: [],
    });
    expect(describeTool('Task', { prompt: 'look around' }).category).toBe('delegate');
    expect(describeTool('TaskCreate', { subject: 'Write tests' }).category).toBe('plan');
    expect(describeTool('TaskUpdate', { taskId: '3', status: 'completed' }).category).toBe('plan');
    expect(describeTool('Task', {}).category).toBe('plan');
  });
});

describe('[BRM-KANCA] the plan accepted in plan mode lists its steps (docs/09 §3.1)', () => {
  const base = {
    session_id: 's1',
    cwd: '/Users/demo/shop',
    tool_name: 'ExitPlanMode',
    tool_use_id: 'toolu_p1',
  };
  const plan = [
    '## Plan',
    'First the table, then the endpoint.',
    '',
    '1. Add the refunds table',
    '2. Add the endpoint: POST /refunds answers 201.',
    '   - write its test',
  ].join('\n');

  it('the finished call is followed by the plan, its steps not yet started', () => {
    const drafts = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { plan, planFilePath: '/Users/demo/.claude/plans/refunds.md' },
      tool_response: { plan, filePath: '/Users/demo/.claude/plans/refunds.md' },
    });
    expect(drafts.map((d) => d.kind)).toEqual(['tool.finished', 'plan.reported']);
    const reported = drafts[1];
    if (reported?.kind !== 'plan.reported') throw new Error('no plan');
    expect(reported.source).toBe('plan-mode');
    expect(reported.steps.map((s) => [s.title, s.status, s.weight])).toEqual([
      ['Add the refunds table', 'pending', 1],
      ['Add the endpoint', 'pending', 1],
      ['write its test', 'pending', 1],
    ]);
    expect(reported.steps[2]?.parentId).toBe(reported.steps[1]?.id);
    for (const [i, d] of drafts.entries()) expect(() => SeyirEvent.parse(stamp(d, i))).not.toThrow();
    // only the step titles travel, not the plan's other words
    expect(JSON.stringify(reported)).not.toContain('First the table');
  });

  it('a refused plan, a plan with no list and another tool report no plan', () => {
    const refused = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUseFailure',
      tool_input: { plan },
      error: 'The user does not want to proceed with this plan.',
    });
    expect(refused.map((d) => d.kind)).toEqual(['tool.finished']);
    const words = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { plan: 'I will look at the code first.' },
    });
    expect(words.map((d) => d.kind)).toEqual(['tool.finished']);
    const other = mapClaudeCodeHook({
      ...base,
      tool_name: 'Read',
      hook_event_name: 'PostToolUse',
      tool_input: { plan },
    });
    expect(other.map((d) => d.kind)).toEqual(['tool.finished']);
  });
});

describe('[BRM-KANCA] a test command carries its counts, never its output', () => {
  const base = {
    session_id: 's1',
    cwd: '/Users/demo/shop',
    tool_name: 'Bash',
    tool_use_id: 'toolu_t1',
  };
  it('reads the summary from stdout after a passing run', () => {
    const [e] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { command: 'npm test' },
      tool_response: { stdout: 'PASS src/cart.test.js\nTests:       4 passed, 4 total\nTime: 1.2 s', stderr: '' },
    });
    expect(e).toMatchObject({ kind: 'tool.finished', ok: true, testSummary: { passed: 4, failed: 0, total: 4 } });
    expect(JSON.stringify(e)).not.toContain('PASS src/cart');
  });
  it('reads the summary from the error text after a failing run', () => {
    const [e] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUseFailure',
      tool_input: { command: 'pytest -q' },
      error: 'Exit code 1\nF..\n=== 1 failed, 2 passed in 0.31s ===',
    });
    expect(e).toMatchObject({
      kind: 'tool.finished',
      ok: false,
      exitCode: 1,
      testSummary: { passed: 2, failed: 1, total: 3 },
    });
  });
  it('other commands and other tools get no counts', () => {
    const [ls] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { command: 'cat results.txt' },
      tool_response: { stdout: 'Tests:       4 passed, 4 total', stderr: '' },
    });
    expect(ls).not.toHaveProperty('testSummary');
    const [write] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_name: 'Write',
      tool_input: { file_path: '/Users/demo/shop/a.txt', content: 'x' },
      tool_response: 'Tests:       4 passed, 4 total',
    });
    expect(write).not.toHaveProperty('testSummary');
  });
});
