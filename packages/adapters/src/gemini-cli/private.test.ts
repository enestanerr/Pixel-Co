// group: GUV-SIR
// Gemini CLI's own files the map never reads or serves (decision 0022, A12 gate security finding 1):
// its settings, its sign-in and token files, its project registry and everything under `tmp/` and
// `history/`, wherever a `.gemini` folder sits and at any case; its folders as the root guard takes
// them. Its instructions and commands stay readable. Paths are made up.
import { sensitivePaths } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { GEMINI_PRIVATE_FILES, geminiOwnPaths } from './private.ts';

const isPrivate = sensitivePaths(GEMINI_PRIVATE_FILES);

describe('[GUV-SIR] the Gemini files the map never reads', () => {
  it.each([
    '/home/u/.gemini/settings.json',
    '.gemini/settings.json',
    '/home/u/.gemini/oauth_creds.json',
    '/home/u/.gemini/google_accounts.json',
    '/home/u/.gemini/mcp-oauth-tokens.json',
    'C:\\Users\\demo\\.gemini\\oauth_creds.json',
    '.GEMINI/Settings.JSON',
    '/home/u/.gemini/projects.json',
    '/home/u/.gemini/tmp/shop/chats/session-2026-11-20T10-00-abc.jsonl',
    '/home/u/.gemini/tmp/shop/logs.json',
    '/home/u/.gemini/history/shop/HEAD',
  ])('%s is private', (p) => {
    expect(isPrivate(p)).toBe(true);
  });

  it.each(['GEMINI.md', '.gemini/commands/review.toml', 'src/gemini/settings.json', 'docs/oauth_creds.md'])(
    '%s is not',
    (p) => {
      expect(isPrivate(p)).toBe(false);
    },
  );

  it('its folders: `.gemini` in an absolute `GEMINI_CLI_HOME` and in the home folder; a relative one names none', () => {
    expect(geminiOwnPaths({ env: { GEMINI_CLI_HOME: '/srv/gh' }, home: '/home/u', platform: 'linux' })).toEqual([
      '/srv/gh/.gemini',
      '/home/u/.gemini',
    ]);
    expect(geminiOwnPaths({ env: { GEMINI_CLI_HOME: 'gh' }, home: 'C:\\Users\\u', platform: 'win32' })).toEqual([
      'C:\\Users\\u\\.gemini',
    ]);
  });
});
