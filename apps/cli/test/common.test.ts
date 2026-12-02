// group: ENT-KURULUM
// One agent's line in `status`, `setup` and `doctor` (decision 0032 annex 11): a channel the agent does
// not have is left out rather than shown as off. Every expected line is written by hand from the catalogs.
import { describe, expect, it } from 'vitest';
import { agentLine } from '../src/common.ts';

describe('[ENT-KURULUM] an agent’s connection line', () => {
  it('the first agent shows its hooks, usage data and status line', () => {
    const line = agentLine('en', {
      agent: 'claude-code',
      level: 1,
      channels: { hooks: 'on', telemetry: 'off', statusLine: 'wrapped' },
    });
    expect(line).toBe('Claude Code: level 1 · hooks on · usage data off · status line wrapped');
  });

  it('Codex has neither usage data nor a status line of ours: only its hooks are written', () => {
    expect(agentLine('en', { agent: 'codex', level: 1, channels: { hooks: 'partial' } })).toBe(
      'Codex CLI: level 1 · hooks partial',
    );
    expect(agentLine('tr', { agent: 'codex', level: 0, channels: { hooks: 'off' } })).toBe(
      'Codex CLI: seviye 0 · kancalar kapalı',
    );
  });

  it('Gemini has usage data and no status line', () => {
    expect(agentLine('en', { agent: 'gemini-cli', level: 2, channels: { hooks: 'on', telemetry: 'foreign' } })).toBe(
      'Gemini CLI: level 2 · hooks on · usage data pointed elsewhere',
    );
  });

  it('without an agent named it is the first agent', () => {
    expect(agentLine('tr', { level: 0, channels: { hooks: 'off', telemetry: 'off', statusLine: 'off' } })).toBe(
      'Claude Code: seviye 0 · kancalar kapalı · kullanım ölçümü kapalı · durum satırı kapalı',
    );
  });
});
