// group: ENT-BAGDASTIRICI
// The shapes of `GET /api/v1/agents` and of the setup requests that name an agent (docs/18 §6,
// decision 0032 annexes 11 and 12): an agent outside the known kinds, a capability left out or a usage
// that is not one of the three is refused; level 3 and the status line belong to the first agent alone.
import { describe, expect, it } from 'vitest';
import { AgentInfo, AgentList } from './agents.ts';
import { SetupPlanRequest, SetupUndoRequest } from './setup.ts';

const CAPS = {
  hooks: true,
  usage: 'per-request',
  limits: false,
  history: true,
  mcp: true,
  inSessionUi: false,
  guard: false,
};

describe('[ENT-BAGDASTIRICI] the agent list', () => {
  it('takes an agent with a name and one without', () => {
    const list = {
      agents: [
        { agent: 'codex', name: 'Agent One', capabilities: CAPS },
        { agent: 'unknown', capabilities: { ...CAPS, hooks: false, usage: 'none', history: false } },
      ],
    };
    expect(AgentList.parse(list)).toEqual(list);
  });

  it('refuses an unknown kind, a missing capability, a usage that is not one, an empty or long name', () => {
    const { guard: _left, ...missing } = CAPS;
    for (const bad of [
      { agent: 'cursor', capabilities: CAPS },
      { agent: 'codex', capabilities: missing },
      { agent: 'codex', capabilities: { ...CAPS, usage: 'some' } },
      { agent: 'codex', capabilities: { ...CAPS, limits: 'yes' } },
      { agent: 'codex', name: '', capabilities: CAPS },
      { agent: 'codex', name: 'x'.repeat(65), capabilities: CAPS },
    ]) {
      expect(AgentInfo.safeParse(bad).success).toBe(false);
    }
    expect(
      AgentList.safeParse({ agents: Array.from({ length: 17 }, () => ({ agent: 'codex', capabilities: CAPS })) })
        .success,
    ).toBe(false);
  });
});

describe('[ENT-BAGDASTIRICI] a setup request names the agent it is for', () => {
  it('levels 1 and 2 for every agent; level 3 and the status line for the first agent', () => {
    for (const ok of [
      { agent: 'codex', level: 1 },
      { agent: 'gemini-cli', level: 2 },
      { agent: 'codex', level: 2, statusLine: false },
      { agent: 'claude-code', level: 3 },
      { agent: 'claude-code', level: 1, statusLine: true },
    ]) {
      expect(SetupPlanRequest.safeParse(ok).success).toBe(true);
    }
  });

  it('refuses a tool with no setup and a level that is none; which agent has level 3 is the engine’s rule', () => {
    // A12 gate, test finding 9: the core knows no agent, so the engine refuses level 3 and the status
    // line for the others (engine setup.test.ts, `detail: 'level'`); the schema takes them.
    expect(SetupPlanRequest.safeParse({ agent: 'codex', level: 3 }).success).toBe(true);
    for (const bad of [
      { agent: 'unknown', level: 1 },
      { agent: 'codex', level: 4 },
      { agent: 'codex', level: 0 },
      { agent: 'codex' },
    ]) {
      expect(SetupPlanRequest.safeParse(bad).success).toBe(false);
    }
    expect(SetupUndoRequest.safeParse({ agent: 'gemini-cli' }).success).toBe(true);
    expect(SetupUndoRequest.safeParse({ agent: 'unknown' }).success).toBe(false);
  });
});
