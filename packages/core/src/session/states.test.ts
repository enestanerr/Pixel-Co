// group: BRM-OTURUM
// The state machine as a table (docs/07 §2; A2 audit item T5): every documented state, every event
// that moves or must not move it. The expected cells are copied by hand from the transition table
// and the rules under it; "=" means the state stays. Silence and closing by time are in
// reduce.test.ts.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/index.ts';
import { reduceSession } from './reduce.ts';
import type { SessionState } from './schema.ts';

const T = Date.UTC(2026, 10, 20, 10, 0, 0);
const S = 1000;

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

const opening = [
  ev('session.started', 0, { source: 'startup', cwd: '/Users/demo/shop' }),
  ev('prompt.submitted', S, { length: 10, preview: '' }),
];

/** How each starting state is reached. */
const START: Record<Exclude<SessionState, 'silent'>, SeyirEvent[]> = {
  working: [],
  'waiting-permission': [ev('permission.requested', 2 * S, { tool: 'Bash' })],
  'waiting-user': [ev('turn.completed', 2 * S, { backgroundTasks: 0 })],
  background: [ev('turn.completed', 2 * S, { backgroundTasks: 2 })],
  compacting: [ev('compact.started', 2 * S, { trigger: 'auto' })],
  failed: [ev('turn.failed', 2 * S, { error: 'overloaded' })],
  ended: [ev('session.ended', 2 * S, { reason: 'other' })],
};
const COLUMNS = Object.keys(START) as Array<keyof typeof START>;

type Cell = SessionState | '=';
// Columns: working, waiting-permission, waiting-user, background, compacting, failed, ended.
const TABLE: Array<[string, SeyirEvent, Cell[]]> = [
  [
    'session.started (resume)',
    ev('session.started', 3 * S, { source: 'resume', cwd: '/Users/demo/shop' }),
    ['working', 'working', 'working', 'working', 'working', 'working', 'working'],
  ],
  [
    'session.started (startup)',
    ev('session.started', 3 * S, { source: 'startup', cwd: '/Users/demo/shop' }),
    ['working', 'working', 'working', 'working', 'working', 'working', '='],
  ],
  [
    'prompt.submitted',
    ev('prompt.submitted', 3 * S, { length: 3, preview: '' }),
    ['working', 'working', 'working', 'working', 'working', 'working', '='],
  ],
  [
    'tool.started',
    ev('tool.started', 3 * S, { toolUseId: 't9', tool: 'Read', category: 'read', paths: [] }),
    ['working', 'working', 'working', 'working', 'working', 'working', '='],
  ],
  [
    'tool.finished',
    ev('tool.finished', 3 * S, { toolUseId: 't9', tool: 'Read', ok: true, interrupted: false }),
    ['working', 'working', 'working', 'working', 'working', 'working', '='],
  ],
  [
    'subagent.started',
    ev('subagent.started', 3 * S, { subagentId: 'a1' }),
    ['working', '=', 'working', 'working', 'working', 'working', '='],
  ],
  [
    'permission.requested',
    ev('permission.requested', 3 * S, { tool: 'Bash' }),
    [
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      '=',
    ],
  ],
  [
    'notification permission_prompt',
    ev('notification', 3 * S, { type: 'permission_prompt', message: '' }),
    [
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      '=',
    ],
  ],
  [
    'notification agent_needs_input',
    ev('notification', 3 * S, { type: 'agent_needs_input', message: '' }),
    [
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      'waiting-permission',
      '=',
    ],
  ],
  [
    'notification idle_prompt',
    ev('notification', 3 * S, { type: 'idle_prompt', message: '' }),
    ['waiting-user', '=', 'waiting-user', 'waiting-user', 'waiting-user', 'waiting-user', '='],
  ],
  [
    'notification of another type',
    ev('notification', 3 * S, { type: 'auth_success', message: '' }),
    ['=', '=', '=', '=', '=', '=', '='],
  ],
  [
    'turn.completed',
    ev('turn.completed', 3 * S, { backgroundTasks: 0 }),
    ['waiting-user', 'waiting-user', 'waiting-user', 'waiting-user', 'waiting-user', 'waiting-user', '='],
  ],
  [
    'turn.completed with background work',
    ev('turn.completed', 3 * S, { backgroundTasks: 1 }),
    ['background', 'background', 'background', 'background', 'background', 'background', '='],
  ],
  [
    'turn.failed',
    ev('turn.failed', 3 * S, { error: 'rate_limit' }),
    ['failed', 'failed', 'failed', 'failed', 'failed', 'failed', '='],
  ],
  [
    'compact.started',
    ev('compact.started', 3 * S, { trigger: 'manual' }),
    ['compacting', '=', 'compacting', 'compacting', 'compacting', 'compacting', '='],
  ],
  // Back to the state before the compaction (working, for the compacting column); elsewhere nothing.
  ['compact.finished', ev('compact.finished', 3 * S, { trigger: 'manual' }), ['=', '=', '=', '=', 'working', '=', '=']],
  [
    'session.ended',
    ev('session.ended', 3 * S, { reason: 'logout' }),
    ['ended', 'ended', 'ended', 'ended', 'ended', 'ended', 'ended'],
  ],
];

describe('[BRM-OTURUM] the state machine, cell by cell (docs/07 §2)', () => {
  for (const [name, event, cells] of TABLE) {
    for (const [i, from] of COLUMNS.entries()) {
      const want = cells[i] === '=' ? from : cells[i];
      it(`${from} + ${name} -> ${want}`, () => {
        const s = reduceSession([...opening, ...START[from], event], T + 3 * S + 500);
        expect(s.state).toBe(want);
      });
    }
  }

  it('each starting state is what its events say', () => {
    for (const from of COLUMNS) expect(reduceSession([...opening, ...START[from]], T + 2 * S + 500).state).toBe(from);
  });

  // docs/07 §2 lists a denial among what leaves the permission wait without naming the next
  // state; the agent goes on after a denial, so it is working again.
  it('a denied permission ends the wait', () => {
    const denied = ev('permission.denied', 3 * S, { tool: 'Bash' });
    expect(reduceSession([...opening, ...START['waiting-permission'], denied], T + 3 * S + 500).state).toBe('working');
  });
});
