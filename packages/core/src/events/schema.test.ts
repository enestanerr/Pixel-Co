// group: BRM-OLAY
// Event schema (docs/05 §2): one valid and one invalid example per kind; dedupe keys;
// merging the same fact seen on two channels (docs/05 §4).
import { describe, expect, it } from 'vitest';
import { channelRank, dedupeKey, mergeDuplicate, SCHEMA_VERSION, SeyirEvent } from './schema.ts';

const base = { id: '01J0000000000000000000000A', ts: 1_795_176_000_000, sessionId: 's1', agent: 'claude-code' };

// Hand-written from docs/05 §2: kind -> [valid fields, invalid fields].
const samples: Record<string, [Record<string, unknown>, Record<string, unknown>]> = {
  'session.started': [
    { channel: 'hook', source: 'startup', cwd: '/p' },
    { channel: 'hook', source: 'boot', cwd: '/p' },
  ],
  'session.ended': [{ channel: 'hook', reason: 'clear' }, { channel: 'hook' }],
  'prompt.submitted': [
    { channel: 'hook', length: 12, preview: 'add a button' },
    { channel: 'hook', length: 1, preview: 'x'.repeat(201) },
  ],
  'turn.completed': [
    { channel: 'hook', backgroundTasks: 0 },
    { channel: 'hook', backgroundTasks: -1 },
  ],
  'turn.failed': [{ channel: 'otel', error: 'rate_limit' }, { channel: 'otel' }],
  'tool.started': [
    { channel: 'hook', toolUseId: 't1', tool: 'Bash', category: 'test', paths: [] },
    { channel: 'hook', toolUseId: 't1', tool: 'Bash', category: 'compile', paths: [] },
  ],
  'tool.finished': [
    { channel: 'hook', toolUseId: 't1', tool: 'Bash', ok: false, exitCode: 1, interrupted: false },
    { channel: 'hook', toolUseId: '', tool: 'Bash', ok: true },
  ],
  'permission.requested': [{ channel: 'hook', tool: 'Bash' }, { channel: 'hook' }],
  'permission.denied': [
    { channel: 'hook', tool: 'Bash', reason: 'auto' },
    { channel: 'hook', reason: 'auto' },
  ],
  notification: [
    { channel: 'hook', type: 'idle_prompt', message: 'waiting' },
    { channel: 'hook', type: 'idle_prompt', message: 'x'.repeat(401) },
  ],
  'subagent.started': [{ channel: 'hook', subagentId: 'a1' }, { channel: 'hook' }],
  'subagent.stopped': [{ channel: 'hook', subagentId: 'a1', subagentType: 'Explore' }, { channel: 'hook' }],
  'task.created': [
    { channel: 'hook', taskId: '1', subject: 'Write tests' },
    { channel: 'hook', taskId: '1' },
  ],
  'task.completed': [
    { channel: 'hook', taskId: '1', subject: 'Write tests' },
    { channel: 'hook', subject: 'x' },
  ],
  'compact.started': [
    { channel: 'hook', trigger: 'auto' },
    { channel: 'hook', trigger: 'sometimes' },
  ],
  'compact.finished': [{ channel: 'hook', trigger: 'manual' }, { channel: 'hook' }],
  'model.switched': [
    { channel: 'hook', to: 'm2' },
    { channel: 'hook', from: 'm1' },
  ],
  'usage.request': [
    { channel: 'otel', model: 'm', inputTokens: 10, outputTokens: 5 },
    { channel: 'otel', model: 'm', inputTokens: 1.5, outputTokens: 5 },
  ],
  'usage.snapshot': [
    { channel: 'statusline', contextPct: 8, rateLimits: [{ kind: 'five_hour', usedPct: 23.5 }] },
    { channel: 'statusline', rateLimits: [{ kind: 'five_hour', usedPct: -1 }] },
  ],
  'plan.reported': [
    { channel: 'mcp', source: 'mcp', steps: [{ id: '1', title: 'Login', status: 'active', weight: 2 }] },
    { channel: 'mcp', source: 'chat', steps: [] },
  ],
  'plan.step': [
    { channel: 'mcp', stepId: '1', status: 'done' },
    { channel: 'mcp', stepId: '1', status: 'finished' },
  ],
  'file.changed': [
    { channel: 'fs', path: 'src/a.ts', change: 'modify' },
    { channel: 'fs', path: 'src/a.ts', change: 'rename' },
  ],
  'git.commit': [
    { channel: 'git', sha: 'abc1234', subject: 'fix', files: 2 },
    { channel: 'git', sha: 'abc1234', subject: 'fix', files: -2 },
  ],
  'note.logged': [
    { channel: 'mcp', level: 'risk', text: 'auth is missing' },
    { channel: 'mcp', level: 'warning', text: 'x' },
  ],
  'guard.blocked': [
    { channel: 'engine', rule: 'E-01', tool: 'Bash' },
    { channel: 'engine', tool: 'Bash' },
  ],
};

describe('[BRM-OLAY] event schema', () => {
  it('knows exactly the kinds listed in docs/05 §2', () => {
    const kinds = SeyirEvent.options.map((o) => o.shape.kind.value).sort();
    expect(kinds).toEqual(Object.keys(samples).sort());
  });

  it.each(Object.entries(samples))('%s accepts its valid example and rejects the invalid one', (kind, [good, bad]) => {
    expect(SeyirEvent.safeParse({ ...base, kind, ...good }).success).toBe(true);
    expect(SeyirEvent.safeParse({ ...base, kind, ...bad }).success).toBe(false);
  });

  it('rejects an unknown agent, channel or kind', () => {
    const ok = { ...base, kind: 'session.ended', channel: 'hook', reason: 'x' };
    expect(SeyirEvent.safeParse(ok).success).toBe(true);
    expect(SeyirEvent.safeParse({ ...ok, agent: 'copilot' }).success).toBe(false);
    expect(SeyirEvent.safeParse({ ...ok, channel: 'email' }).success).toBe(false);
    expect(SeyirEvent.safeParse({ ...ok, kind: 'session.exploded' }).success).toBe(false);
  });

  it('fills defaults: weight 1, interrupted false, empty paths and rate limits', () => {
    const plan = SeyirEvent.parse({
      ...base,
      kind: 'plan.reported',
      channel: 'mcp',
      source: 'mcp',
      steps: [{ id: '1', title: 'a', status: 'pending' }],
    });
    expect(plan.kind === 'plan.reported' && plan.steps[0]?.weight).toBe(1);
    const fin = SeyirEvent.parse({
      ...base,
      kind: 'tool.finished',
      channel: 'hook',
      toolUseId: 't',
      tool: 'X',
      ok: true,
    });
    expect(fin.kind === 'tool.finished' && fin.interrupted).toBe(false);
    const snap = SeyirEvent.parse({ ...base, kind: 'usage.snapshot', channel: 'mod' });
    expect(snap.kind === 'usage.snapshot' && snap.rateLimits).toEqual([]);
  });

  it('starts at schema version 1', () => {
    expect(SCHEMA_VERSION).toBe(1);
  });
});

describe('[BRM-OLAY] dedupe key', () => {
  const parse = (fields: Record<string, unknown>) => SeyirEvent.parse({ ...base, ...fields });

  it('tool events are keyed by session, kind and tool use id', () => {
    expect(
      dedupeKey(parse({ kind: 'tool.started', channel: 'hook', toolUseId: 'tu', tool: 'Read', category: 'read' })),
    ).toBe('s1|tool.started|tu');
    expect(dedupeKey(parse({ kind: 'tool.finished', channel: 'mod', toolUseId: 'tu', tool: 'Read', ok: true }))).toBe(
      's1|tool.finished|tu',
    );
  });

  it('usage is keyed by request id and not keyed without one', () => {
    const u = { kind: 'usage.request', channel: 'otel', model: 'm', inputTokens: 1, outputTokens: 1 };
    expect(dedupeKey(parse({ ...u, requestId: 'r1' }))).toBe('s1|usage|r1');
    expect(dedupeKey(parse(u))).toBeUndefined();
  });

  it('subagents, tasks and commits use their own ids; other kinds have no key', () => {
    expect(dedupeKey(parse({ kind: 'subagent.started', channel: 'hook', subagentId: 'a9' }))).toBe(
      's1|subagent.started|a9',
    );
    expect(dedupeKey(parse({ kind: 'task.completed', channel: 'hook', taskId: '7', subject: 's' }))).toBe(
      's1|task.completed|7',
    );
    expect(dedupeKey(parse({ kind: 'git.commit', channel: 'git', sha: 'abc', subject: 's', files: 1 }))).toBe(
      'git|abc',
    );
    expect(dedupeKey(parse({ kind: 'session.ended', channel: 'hook', reason: 'x' }))).toBeUndefined();
  });
});

describe('[BRM-OLAY] channel priority and merging', () => {
  it('ranks hook before mod before otel before statusline before transcript', () => {
    const order = ['hook', 'mod', 'otel', 'statusline', 'transcript'] as const;
    for (let i = 1; i < order.length; i++) {
      expect(channelRank(order[i - 1] ?? 'hook')).toBeLessThan(channelRank(order[i] ?? 'hook'));
    }
  });

  const finished = (channel: string, extra: Record<string, unknown>) =>
    SeyirEvent.parse({ ...base, kind: 'tool.finished', channel, toolUseId: 'tu', tool: 'Bash', ok: true, ...extra });

  it('a lower-priority duplicate adds only the fields the stored event lacks', () => {
    const stored = finished('hook', { exitCode: 0 });
    const late = { ...finished('transcript', { durationMs: 900, exitCode: 3 }), id: 'other' };
    const merged = mergeDuplicate(stored, late);
    expect(merged).toMatchObject({ id: stored.id, channel: 'hook', exitCode: 0, durationMs: 900 });
  });

  it('a higher-priority duplicate replaces values but keeps the stored id', () => {
    const stored = finished('transcript', { durationMs: 900, exitCode: 3 });
    const better = { ...finished('hook', { exitCode: 1 }), id: 'other' };
    expect(mergeDuplicate(stored, better)).toMatchObject({
      id: stored.id,
      channel: 'hook',
      exitCode: 1,
      durationMs: 900,
    });
  });

  it('a duplicate that adds nothing changes nothing', () => {
    const stored = finished('hook', { durationMs: 5 });
    expect(mergeDuplicate(stored, { ...finished('otel', { durationMs: 7 }), id: 'x' })).toBeUndefined();
  });

  it('events of different kinds are never merged', () => {
    const a = finished('hook', {});
    const b = SeyirEvent.parse({
      ...base,
      kind: 'tool.started',
      channel: 'mod',
      toolUseId: 'tu',
      tool: 'Bash',
      category: 'run',
    });
    expect(mergeDuplicate(a, b)).toBeUndefined();
  });
});
