// group: BRM-KANCA
// Codex hook bodies -> drafts (docs/16 §3, decision 0032 items 5, 16). The bodies are the hand-made
// fixture (fixtures/codex/0.171.0/README.md); every expected draft is written out by hand.
import { readFileSync } from 'node:fs';
import { SeyirEvent } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  CODEX_HOOK_EVENTS,
  checkCodexHook,
  codexToolStartFields,
  describeCodexTool,
  mapCodexHook,
} from './hook-map.ts';

const BODIES = JSON.parse(
  readFileSync(new URL('../../../../fixtures/codex/0.171.0/hook-bodies.json', import.meta.url), 'utf8'),
) as Record<string, Record<string, unknown>>;
const body = (name: string): Record<string, unknown> => {
  const b = BODIES[name];
  if (!b) throw new Error(`no fixture body ${name}`);
  return b;
};

const SID = '019ab3c4-0000-7000-8000-000000000001';
const TRANSCRIPT =
  '/home/demo/.codex/sessions/2026/11/22/rollout-2026-11-22T10-15-03-019ab3c4-0000-7000-8000-000000000001.jsonl';
const common = { sessionId: SID, agent: 'codex', channel: 'hook' };
const valid = (drafts: unknown[]) =>
  drafts.every((d) => SeyirEvent.safeParse({ ...(d as object), id: 'e', ts: 1 }).success);

describe('[BRM-KANCA] Codex hook bodies become drafts', () => {
  it('a session start carries its folder, model, source and file', () => {
    expect(mapCodexHook(body('SessionStart'))).toEqual([
      {
        ...common,
        kind: 'session.started',
        source: 'resume',
        cwd: '/home/demo/shop',
        model: 'gpt-5-codex',
        transcriptPath: TRANSCRIPT,
      },
    ]);
  });

  it('a session start without a known source is a startup', () => {
    const [d] = mapCodexHook({ ...body('SessionStart'), source: 'reboot' });
    expect(d).toMatchObject({ kind: 'session.started', source: 'startup' });
  });

  it('a shell call is classified by its command, which is its target', () => {
    expect(mapCodexHook(body('PreToolUseBash'))).toEqual([
      {
        ...common,
        kind: 'tool.started',
        toolUseId: 'call_bash01',
        tool: 'Bash',
        category: 'test',
        target: 'npm test',
        paths: [],
        shell: true,
      },
    ]);
  });

  it('a command given as a list of words is joined with spaces', () => {
    expect(mapCodexHook(body('PreToolUseBashList'))[0]).toMatchObject({
      kind: 'tool.started',
      category: 'vcs',
      target: 'git status',
      shell: true,
    });
  });

  it('a secret in a command does not reach the target', () => {
    const [d] = mapCodexHook(body('PreToolUseSecret'));
    expect(d).toMatchObject({ kind: 'tool.started', target: 'API_TOKEN=«gizli» npm run deploy' });
    expect(JSON.stringify(d)).not.toContain('s3cr3t');
  });

  it('a sensitive path is kept as it is for the alert; any other target is filtered (A12 gate)', () => {
    const patch = (file: string) => ({
      input: `*** Begin Patch\n*** Update File: ${file}\n@@\n-A=1\n+A=2\n*** End Patch`,
    });
    expect(codexToolStartFields('apply_patch', patch('password=hunter2/.env'))).toEqual({
      category: 'edit',
      paths: ['password=hunter2/.env'],
      target: 'password=hunter2/.env',
    });
    // Not a sensitive file: the assignment rule hides the value up to the next space.
    expect(codexToolStartFields('apply_patch', patch('src/password=hunter2.ts'))).toEqual({
      category: 'edit',
      paths: ['src/password=hunter2.ts'],
      target: 'src/password=«gizli»',
    });
    const token = `ghp_${'a'.repeat(36)}`;
    expect(codexToolStartFields('Bash', { command: `GITHUB_TOKEN=${token} gh pr list` })).toMatchObject({
      paths: [],
      target: 'GITHUB_TOKEN=«gizli» gh pr list',
      shell: true,
    });
  });

  it('a patch names its files from its file lines only, never its edits', () => {
    const drafts = mapCodexHook(body('PreToolUsePatch'));
    expect(drafts).toEqual([
      {
        ...common,
        kind: 'tool.started',
        toolUseId: 'call_patch01',
        tool: 'apply_patch',
        category: 'edit',
        target: 'src/new.ts',
        paths: ['src/new.ts', 'src/lib.ts', 'src/old.ts'],
      },
    ]);
    expect(JSON.stringify(drafts)).not.toContain('secretEdit');
  });

  it('an MCP tool shows its server and tool, a plan update is a plan, a spawned agent a delegation', () => {
    expect(mapCodexHook(body('PreToolUseMcp'))[0]).toMatchObject({
      category: 'mcp',
      target: 'docs · search',
      paths: [],
    });
    const inSub = mapCodexHook(body('PreToolUseInSubagent'));
    expect(inSub).toEqual([
      {
        ...common,
        agentId: 'agent-7',
        kind: 'tool.started',
        toolUseId: 'call_plan01',
        tool: 'update_plan',
        category: 'plan',
        paths: [],
      },
    ]);
    expect(describeCodexTool('spawn_agent', { message: 'review this' })).toEqual({ category: 'delegate', paths: [] });
  });

  it('a finished tool is finished without anything of its response', () => {
    const drafts = mapCodexHook(body('PostToolUse'));
    expect(drafts).toEqual([
      { ...common, kind: 'tool.finished', toolUseId: 'call_bash01', tool: 'Bash', ok: true, interrupted: false },
    ]);
  });

  it('subagents start and stop by their id and type; the last answer is not kept', () => {
    expect(mapCodexHook(body('SubagentStart'))).toEqual([
      { ...common, agentId: 'agent-7', kind: 'subagent.started', subagentId: 'agent-7', subagentType: 'reviewer' },
    ]);
    expect(mapCodexHook(body('SubagentStop'))).toEqual([
      { ...common, agentId: 'agent-7', kind: 'subagent.stopped', subagentId: 'agent-7', subagentType: 'reviewer' },
    ]);
  });

  it('a stop completes the turn without the answer, an end ends the session', () => {
    expect(mapCodexHook(body('Stop'))).toEqual([{ ...common, kind: 'turn.completed', backgroundTasks: 0 }]);
    expect(mapCodexHook(body('SessionEnd'))).toEqual([{ ...common, kind: 'session.ended', reason: 'other' }]);
  });

  it('no prompt, answer, output or edit text reaches any draft, and every draft is a valid event', () => {
    const all = Object.values(BODIES).flatMap((b) => mapCodexHook(b));
    // 14 bodies; the prompt and the model request give none.
    expect(all).toHaveLength(12);
    expect(JSON.stringify(all)).not.toMatch(/secret/i);
    expect(valid(all)).toBe(true);
  });

  it('the prompt and model request events are not installed and give nothing', () => {
    expect(CODEX_HOOK_EVENTS).toEqual([
      'SessionStart',
      'PreToolUse',
      'PostToolUse',
      'SubagentStart',
      'SubagentStop',
      'Stop',
      'SessionEnd',
    ]);
    for (const name of ['UserPromptSubmit', 'PostModelRequest']) {
      expect(CODEX_HOOK_EVENTS).not.toContain(name);
      expect(mapCodexHook(body(name))).toEqual([]);
    }
    expect(mapCodexHook({ ...body('PostToolUse'), hook_event_name: 'PermissionRequest' })).toEqual([]);
  });

  it('a body without what an event needs gives nothing rather than a guess', () => {
    const { tool_use_id: _a, ...noToolId } = body('PreToolUseBash');
    expect(mapCodexHook(noToolId)).toEqual([]);
    const { agent_id: _b, ...noAgent } = body('SubagentStart');
    expect(mapCodexHook(noAgent)).toEqual([]);
    const { session_id: _c, ...noSession } = body('Stop');
    expect(mapCodexHook(noSession)).toEqual([]);
  });
});

describe('[BRM-KANCA] Codex tool classes', () => {
  it('a patch that only adds files creates; one that also updates or deletes edits', () => {
    expect(
      describeCodexTool('apply_patch', { input: '*** Begin Patch\n*** Add File: docs/a.md\n+x\n*** End Patch' }),
    ).toEqual({ category: 'create', target: 'docs/a.md', paths: ['docs/a.md'] });
    expect(describeCodexTool('apply_patch', { patch: '*** Delete File: old.txt\r\n' })).toEqual({
      category: 'edit',
      target: 'old.txt',
      paths: ['old.txt'],
    });
  });

  it('a patch without file lines names no file: the files are unknown, not made up', () => {
    expect(describeCodexTool('apply_patch', {})).toEqual({ category: 'edit', paths: [] });
    expect(
      describeCodexTool('apply_patch', { command: 'Add File: a.ts\n**** Update File: b.ts\n*** Move to: c.ts' }),
    ).toEqual({ category: 'edit', paths: [] });
  });

  it('a file named twice is listed once', () => {
    const text = '*** Update File: a.ts\n*** Update File: a.ts\n*** Add File: b.ts';
    expect(describeCodexTool('apply_patch', { command: text }).paths).toEqual(['a.ts', 'b.ts']);
  });

  it('the shell names of the session file read `cmd` as well as `command`', () => {
    expect(describeCodexTool('exec_command', { cmd: 'npm test' })).toEqual({
      category: 'test',
      target: 'npm test',
      paths: [],
      shell: true,
    });
    expect(describeCodexTool('shell', { command: ['git', 'status'] })).toMatchObject({
      target: 'git status',
      shell: true,
    });
  });

  it('an unknown tool is other, whatever its input', () => {
    expect(describeCodexTool('view_image', { path: '/home/demo/a.png' })).toEqual({ category: 'other', paths: [] });
    expect(describeCodexTool('Bash', 42 as never)).toMatchObject({ shell: true, paths: [] });
  });
});

describe('[BRM-KANCA] Codex hook format check', () => {
  it('a complete body of an installed event passes with its name', () => {
    expect(checkCodexHook(body('PreToolUseBash'))).toEqual({ name: 'PreToolUse' });
    expect(checkCodexHook(body('Stop'))).toEqual({ name: 'Stop' });
  });

  it('names the first missing field, never a value', () => {
    const { tool_use_id: _a, ...noId } = body('PreToolUseBash');
    expect(checkCodexHook(noId)).toEqual({ name: 'PreToolUse', missing: 'tool_use_id' });
    const { source: _b, ...noSource } = body('SessionStart');
    expect(checkCodexHook(noSource)).toEqual({ name: 'SessionStart', missing: 'source' });
    expect(checkCodexHook({ hook_event_name: 'Stop' })).toEqual({ name: 'Stop', missing: 'session_id' });
    expect(checkCodexHook({ session_id: SID })).toEqual({ missing: 'hook_event_name' });
  });

  it('an event it does not install is unknown, and an odd name is not shown', () => {
    expect(checkCodexHook(body('UserPromptSubmit'))).toEqual({ name: 'UserPromptSubmit', unknown: true });
    expect(checkCodexHook({ hook_event_name: 'drop table; --', session_id: SID })).toEqual({
      name: '<?>',
      unknown: true,
    });
  });
});
