// group: GUV-SIR
// The agent's own files the map never reads or serves (decision 0022): its settings and the local
// ones, its sign-in file and its transcripts, wherever they sit and at any case. Its instructions,
// agents and commands stay readable, and the core's list stands under it. Paths are made up.
import { sensitivePaths } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { CLAUDE_CODE_PRIVATE_FILES } from './private.ts';

const isPrivate = sensitivePaths(CLAUDE_CODE_PRIVATE_FILES);

describe('[GUV-SIR] the agent files the map never reads', () => {
  it.each([
    '/home/u/.claude.json',
    '/home/u/.claude/.credentials.json',
    '/home/u/.claude/settings.json',
    '.claude/settings.local.json',
    'C:\\Users\\demo\\.claude\\settings.json',
    '.CLAUDE/Settings.json',
    '/home/u/.claude/projects/-home-u-shop/s1.jsonl',
  ])('%s is private', (p) => {
    expect(isPrivate(p)).toBe(true);
  });

  it.each([
    'CLAUDE.md',
    '.claude/agents/reviewer.md',
    '.claude/commands/ship.md',
    'src/claude.ts',
    'docs/settings.json',
  ])('%s is not', (p) => {
    expect(isPrivate(p)).toBe(false);
  });

  it('the core list stands under it, and the same test twice gives the same answer', () => {
    expect([isPrivate('.env'), isPrivate('certs/server.key'), isPrivate('src/app.ts')]).toEqual([true, true, false]);
    expect([isPrivate('/home/u/.claude.json'), isPrivate('/home/u/.claude.json')]).toEqual([true, true]);
  });
});
