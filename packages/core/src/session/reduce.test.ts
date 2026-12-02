// group: BRM-OTURUM
// Session state machine (docs/07 §2), subagent tree (§3), active time (docs/09 §2) and phase
// (docs/08 §5). Every expected state and duration is read off the docs tables by hand.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/index.ts';
import { phaseOf, reduceSession } from './reduce.ts';
import type { SessionState } from './schema.ts';

const T = Date.UTC(2026, 10, 20, 10, 0, 0);
const S = 1000;
const MIN = 60 * S;

let n = 0;
const ev = (kind: SeyirEvent['kind'], at: number, extra: Record<string, unknown> = {}): SeyirEvent =>
  ({
    id: `E${String(++n).padStart(4, '0')}`,
    ts: T + at,
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'hook',
    kind,
    ...extra,
  }) as SeyirEvent;

const started = (at = 0, extra: Record<string, unknown> = {}) =>
  ev('session.started', at, { source: 'startup', cwd: '/Users/demo/shop', ...extra });
const prompt = (at: number) => ev('prompt.submitted', at, { length: 10, preview: '' });
const toolStart = (at: number, id: string, category = 'read', extra: Record<string, unknown> = {}) =>
  ev('tool.started', at, { toolUseId: id, tool: 'Bash', category, paths: [], ...extra });
const toolEnd = (at: number, id: string, ok = true, extra: Record<string, unknown> = {}) =>
  ev('tool.finished', at, { toolUseId: id, tool: 'Bash', ok, interrupted: false, ...extra });
const turnDone = (at: number, backgroundTasks = 0) => ev('turn.completed', at, { backgroundTasks });
const notice = (at: number, type: string) => ev('notification', at, { type, message: '' });

const stateOf = (events: SeyirEvent[], now = (events.at(-1)?.ts ?? T) + S): SessionState =>
  reduceSession(events, now).state;

describe('[BRM-OTURUM] transitions', () => {
  it('follows the docs/07 §2 table event by event', () => {
    const steps: Array<[SeyirEvent, SessionState]> = [
      [started(0), 'working'],
      [prompt(1 * S), 'working'],
      [toolStart(2 * S, 't1'), 'working'],
      [ev('permission.requested', 3 * S, { tool: 'Bash' }), 'waiting-permission'],
      [toolEnd(4 * S, 't1'), 'working'],
      [turnDone(5 * S), 'waiting-user'],
      [prompt(6 * S), 'working'],
      [turnDone(7 * S, 2), 'background'],
      [prompt(8 * S), 'working'],
      [notice(9 * S, 'permission_prompt'), 'waiting-permission'],
      [ev('permission.denied', 10 * S, { tool: 'Bash' }), 'working'],
      [notice(11 * S, 'agent_needs_input'), 'waiting-permission'],
      [prompt(12 * S), 'working'],
      [notice(13 * S, 'idle_prompt'), 'waiting-user'],
      [prompt(14 * S), 'working'],
      [ev('turn.failed', 15 * S, { error: 'rate_limit' }), 'failed'],
      [prompt(16 * S), 'working'],
      [ev('subagent.started', 17 * S, { subagentId: 'a1' }), 'working'],
      [ev('session.ended', 18 * S, { reason: 'other' }), 'ended'],
    ];
    const seen: SessionState[] = [];
    for (let i = 0; i < steps.length; i++) seen.push(stateOf(steps.slice(0, i + 1).map(([e]) => e)));
    expect(seen).toEqual(steps.map(([, s]) => s));
  });

  it('compaction returns to the state it interrupted', () => {
    const base = [started(0), prompt(S), turnDone(2 * S)];
    expect(stateOf([...base, ev('compact.started', 3 * S, { trigger: 'manual' })])).toBe('compacting');
    expect(
      stateOf([
        ...base,
        ev('compact.started', 3 * S, { trigger: 'manual' }),
        ev('compact.finished', 4 * S, { trigger: 'manual' }),
      ]),
    ).toBe('waiting-user');
  });

  it('only a tool, a denial, a prompt or a turn end leaves waiting-permission', () => {
    const waiting = [
      started(0),
      prompt(S),
      toolStart(2 * S, 't1'),
      ev('permission.requested', 3 * S, { tool: 'Bash' }),
    ];
    for (const other of [
      notice(4 * S, 'idle_prompt'),
      ev('subagent.started', 4 * S, { subagentId: 'a1' }),
      ev('usage.request', 4 * S, {
        model: 'm',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
      ev('compact.started', 4 * S, { trigger: 'auto' }),
    ]) {
      expect(stateOf([...waiting, other])).toBe('waiting-permission');
    }
    const s = reduceSession([...waiting, ev('model.switched', 4 * S, { to: 'model-b' })], T + 5 * S);
    expect(s).toMatchObject({ state: 'waiting-permission', model: 'model-b', waitingSince: T + 3 * S });
    expect(s.current).toMatchObject({ toolUseId: 't1', startedAt: T + 2 * S });
  });

  it('records the failure and the time waiting began', () => {
    const s = reduceSession([started(0), prompt(S), ev('turn.failed', 2 * S, { error: 'overloaded' })], T + 3 * S);
    expect(s.lastFailure).toEqual({ ts: T + 2 * S, error: 'overloaded' });
    expect(reduceSession([started(0), prompt(S), turnDone(2 * S)], T + 3 * S).waitingSince).toBe(T + 2 * S);
  });
});

describe('[BRM-OTURUM] silence and closing', () => {
  const working = [started(0), prompt(S)];

  it('working goes silent after 5 minutes without events, 15 while a tool runs', () => {
    expect(stateOf(working, T + S + 5 * MIN)).toBe('working');
    expect(stateOf(working, T + S + 5 * MIN + 1)).toBe('silent');
    const running = [...working, toolStart(2 * S, 't1', 'test')];
    expect(stateOf(running, T + 2 * S + 15 * MIN)).toBe('working');
    expect(stateOf(running, T + 2 * S + 15 * MIN + 1)).toBe('silent');
  });

  it('a waiting session is not silent; after 30 quiet minutes any session is ended', () => {
    const waiting = [...working, turnDone(2 * S)];
    expect(stateOf(waiting, T + 2 * S + 20 * MIN)).toBe('waiting-user');
    expect(stateOf(waiting, T + 2 * S + 30 * MIN)).toBe('waiting-user');
    const s = reduceSession(waiting, T + 2 * S + 30 * MIN + 1);
    expect(s).toMatchObject({ state: 'ended', endedAt: T + 2 * S });
    expect(s.waitingSince).toBeUndefined();
  });

  it('a resumed session opens again; a fresh start after the end does not', () => {
    const ended = [started(0), prompt(S), ev('session.ended', 2 * S, { reason: 'other' })];
    const resumed = reduceSession([...ended, started(3 * S, { source: 'resume' })], T + 4 * S);
    expect(resumed.state).toBe('working');
    expect(resumed.endedAt).toBeUndefined();
    expect(resumed.startedAt).toBe(T);
    expect(stateOf([...ended, started(3 * S, { source: 'startup' })])).toBe('ended');
  });

  it('a session known only from its log is ended at its last event', () => {
    const log = [started(0, { source: 'import' }), prompt(S)].map(
      (e) => ({ ...e, channel: 'transcript' }) as SeyirEvent,
    );
    expect(reduceSession(log, T + 2 * S)).toMatchObject({ state: 'ended', endedAt: T + S });
  });

  it('events that arrive late give the same summary as events in order', () => {
    const events = [started(0), prompt(S), toolStart(2 * S, 't1'), toolEnd(3 * S, 't1'), turnDone(4 * S)];
    const shuffled = [events[3], events[0], events[4], events[2], events[1]] as SeyirEvent[];
    expect(reduceSession(shuffled, T + 5 * S)).toEqual(reduceSession(events, T + 5 * S));
  });
});

describe('[BRM-OTURUM] subagent tree', () => {
  it('opens, nests, counts tools and closes subagents', () => {
    const events = [
      started(0),
      prompt(S),
      ev('subagent.started', 10 * S, { subagentId: 'a1', subagentType: 'Explore' }),
      toolStart(11 * S, 'g1', 'search', { agentId: 'a1' }),
      ev('subagent.started', 12 * S, { subagentId: 'a2', subagentType: 'Plan', agentId: 'a1' }),
      toolEnd(13 * S, 'g1', true, { agentId: 'a1' }),
      toolStart(14 * S, 'g2', 'read', { agentId: 'a1' }),
      ev('subagent.stopped', 15 * S, { subagentId: 'a2', subagentType: 'Plan', lastMessagePreview: 'Plan hazır' }),
      ev('usage.request', 16 * S, {
        channel: 'otel',
        agentId: 'a1',
        model: 'm',
        inputTokens: 4,
        outputTokens: 6,
        cacheReadTokens: 0,
        cacheWriteTokens: 2,
      }),
    ];
    const s = reduceSession(events, T + 17 * S);
    expect(s.subagents).toEqual([
      {
        id: 'a1',
        type: 'Explore',
        state: 'working',
        startedAt: T + 10 * S,
        toolCalls: 2,
        current: { toolUseId: 'g2', tool: 'Bash', category: 'read', startedAt: T + 14 * S, agentId: 'a1' },
        usage: { input: 4, output: 6, cacheRead: 0, cacheWrite: 2 },
      },
      {
        id: 'a2',
        type: 'Plan',
        state: 'done',
        startedAt: T + 12 * S,
        endedAt: T + 15 * S,
        toolCalls: 0,
        parentId: 'a1',
        lastMessagePreview: 'Plan hazır',
      },
    ]);
    // the newest open tool belongs to the subagent, so "now" shows it
    expect(s.current).toMatchObject({ toolUseId: 'g2', agentId: 'a1' });
  });

  it('takes the parent of a nested subagent from telemetry when hooks do not name it', () => {
    const usage = (ts: number, agentId: string, parentAgentId?: string) =>
      ev('usage.request', ts, {
        channel: 'otel',
        agentId,
        ...(parentAgentId ? { parentAgentId } : {}),
        model: 'm',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      });
    const events = [
      started(0),
      prompt(S),
      // hooks: the SubagentStart payload carries only the new subagent's own id
      ev('subagent.started', 2 * S, { subagentId: 'a1', agentId: 'a1' }),
      ev('subagent.started', 3 * S, { subagentId: 'a2', agentId: 'a2' }),
      usage(4 * S, 'a2', 'a1'),
      // a later, different parent does not move the node; a self-parent is ignored
      usage(5 * S, 'a2', 'a9'),
      usage(6 * S, 'a1', 'a1'),
      // a parent for a subagent that never started opens no node
      usage(7 * S, 'a7', 'a1'),
    ];
    const s = reduceSession(events, T + 8 * S);
    expect(s.subagents.map((n) => [n.id, n.parentId])).toEqual([
      ['a1', undefined],
      ['a2', 'a1'],
    ]);
  });
});

describe('[BRM-OTURUM] active time, turns, connection, facts', () => {
  it('counts tool time fully, caps idle gaps at 2 minutes and skips waiting', () => {
    const events = [
      started(0),
      prompt(10 * S), // +10 s
      toolStart(20 * S, 't1', 'test'), // +10 s
      toolEnd(620 * S, 't1'), // +600 s: a tool was running
      turnDone(650 * S), // +30 s
      prompt(4250 * S), // +0: waiting for the user
      turnDone(4550 * S), // +120 s: a 300 s gap with no tool counts 2 min
    ];
    const s = reduceSession(events, T + 4560 * S); // +0: waiting again
    expect(s.activeMs).toBe((10 + 10 + 600 + 30 + 120) * S);
    expect(s.turns).toBe(2);
  });

  it('adds the time since the last event while working, capped the same way', () => {
    expect(reduceSession([started(0)], T + 30 * S).activeMs).toBe(30 * S);
    expect(reduceSession([started(0)], T + 4 * MIN).activeMs).toBe(2 * MIN);
  });

  it('shows which channels sent something in the last ten minutes', () => {
    const now = T + 20 * MIN;
    const events = [
      ev('session.started', 20 * MIN - 11 * MIN, { source: 'startup', cwd: '/x' }),
      ev('usage.request', 20 * MIN - 5 * MIN, {
        channel: 'otel',
        model: 'm',
        inputTokens: 1,
        outputTokens: 1,
        cacheReadTokens: 0,
        cacheWriteTokens: 0,
      }),
      ev('usage.snapshot', 20 * MIN - MIN, { channel: 'statusline', rateLimits: [] }),
    ];
    expect(reduceSession(events, now).connection).toEqual({
      hook: false,
      otel: true,
      statusline: true,
      mod: false,
      mcp: false,
    });
  });

  it('keeps folder, title, model and project, and passes usage through', () => {
    const s = reduceSession(
      [
        started(0, { title: 'Sepet', model: 'model-a' }),
        ev('model.switched', S, { from: 'model-a', to: 'model-b' }),
        ev('usage.request', 2 * S, {
          channel: 'transcript',
          model: 'model-b',
          inputTokens: 3,
          outputTokens: 4,
          cacheReadTokens: 5,
          cacheWriteTokens: 6,
        }),
      ],
      T + 3 * S,
      { projectId: 'p1' },
    );
    expect(s).toMatchObject({
      id: 's1',
      agent: 'claude-code',
      projectId: 'p1',
      cwd: '/Users/demo/shop',
      title: 'Sepet',
      model: 'model-b',
      usage: { input: 3, output: 4, cacheRead: 5, cacheWrite: 6, channel: 'transcript', provenance: 'estimated' },
      context: { tokens: 14, provenance: 'estimated' },
    });
  });

  it('takes the model from the last main request when the start did not say', () => {
    const s = reduceSession(
      [
        started(0),
        ev('usage.request', S, {
          channel: 'otel',
          model: 'model-c',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        }),
      ],
      T + 2 * S,
    );
    expect(s.model).toBe('model-c');
  });
});

describe('[BRM-OTURUM] activity phase', () => {
  const starts = (...cats: string[]) => cats.map((c, i) => toolStart(i * S, `p${i}`, c));
  const fail = (id: string) => toolEnd(99 * S, id, false);

  it('names what the agent has mostly been doing', () => {
    expect(phaseOf([])).toBe('idle');
    expect(phaseOf([...starts('test', 'edit', 'test'), fail('p0'), fail('p2')])).toBe('fixing');
    expect(phaseOf(starts('test', 'test', 'read'))).toBe('testing');
    const git = (i: number, command: string) => toolStart(i * S, `g${i}`, 'vcs', { target: command });
    expect(phaseOf([git(0, 'git add -A'), git(1, 'git commit -m "x"'), toolStart(2 * S, 'r', 'read')])).toBe(
      'shipping',
    );
    // Looking at the history is not saving it.
    const reads = [toolStart(2 * S, 'r1', 'read'), toolStart(3 * S, 'r2', 'read')];
    expect(phaseOf([git(0, 'git status'), git(1, 'git diff'), ...reads])).toBe('exploring');
    expect(phaseOf(starts('edit', 'create', 'edit', 'read', 'read', 'read', 'read'))).toBe('building');
    expect(phaseOf(starts('read', 'search', 'web', 'shell'))).toBe('exploring');
    expect(phaseOf(starts('shell', 'shell', 'read'))).toBe('building');
  });

  it('looks only at the last twelve tool starts and the failures among them', () => {
    // two failed tests, then twelve starts: test, test, edit and nine reads. Counting the old
    // failures would say "fixing"; inside the window there are none, so it is "testing".
    const old = [
      toolStart(S, 'o1', 'test'),
      toolStart(2 * S, 'o2', 'test'),
      toolEnd(3 * S, 'o1', false),
      toolEnd(4 * S, 'o2', false),
    ];
    const cats = ['test', 'test', 'edit', ...Array<string>(9).fill('read')];
    const recent = cats.map((c, i) => toolStart((10 + i) * S, `r${i}`, c));
    expect(reduceSession([started(0), ...old, ...recent], T + 30 * S).phase).toBe('testing');
    expect(phaseOf([...old, ...recent])).toBe('fixing');
  });
});
