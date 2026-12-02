// group: GUV-SIR
// Codex CLI's own files the map never reads or serves (decision 0022, A12 gate security finding 1):
// its sign-in file, its settings and hooks files, its session files and state databases, wherever a
// `.codex` folder sits and at any case; its folders as the root guard takes them. Its instructions and
// a project's own `codex` folder stay readable. Paths are made up.
import { sensitivePaths } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { CODEX_PRIVATE_FILES, codexOwnPaths } from './private.ts';

const isPrivate = sensitivePaths(CODEX_PRIVATE_FILES);

describe('[GUV-SIR] the Codex files the map never reads', () => {
  it.each([
    '/home/u/.codex/auth.json',
    '/home/u/.codex/config.toml',
    '.codex/config.toml',
    '/home/u/.codex/hooks.json',
    'C:\\Users\\demo\\.codex\\auth.json',
    '.CODEX/Config.TOML',
    '/home/u/.codex/sessions/2026/11/20/rollout-2026-11-20T10-00-00-abc.jsonl',
    '/home/u/.codex/archived_sessions/rollout-2026-11-20T10-00-00-abc.jsonl.zst',
    '/home/u/.codex/history.jsonl',
    '/home/u/.codex/state_5.sqlite',
    '/home/u/.codex/state_5.sqlite-wal',
  ])('%s is private', (p) => {
    expect(isPrivate(p)).toBe(true);
  });

  it.each(['AGENTS.md', '.codex/prompts/review.md', 'src/codex/auth.json', 'config.toml', 'docs/hooks.json'])(
    '%s is not',
    (p) => {
      expect(isPrivate(p)).toBe(false);
    },
  );

  it('its folders: an absolute `CODEX_HOME` and the home folder’s `.codex`; a relative one names none', () => {
    expect(codexOwnPaths({ env: { CODEX_HOME: '/srv/codex' }, home: '/home/u', platform: 'linux' })).toEqual([
      '/srv/codex',
      '/home/u/.codex',
    ]);
    expect(codexOwnPaths({ env: { CODEX_HOME: 'D:\\cx' }, home: 'C:\\Users\\u', platform: 'win32' })).toEqual([
      'D:\\cx',
      'C:\\Users\\u\\.codex',
    ]);
    expect(codexOwnPaths({ env: { CODEX_HOME: '.codex' }, home: '/home/u', platform: 'linux' })).toEqual([
      '/home/u/.codex',
    ]);
    expect(codexOwnPaths({ env: { CODEX_HOME: ' ' }, home: '/home/u', platform: 'linux' })).toEqual(['/home/u/.codex']);
  });
});
