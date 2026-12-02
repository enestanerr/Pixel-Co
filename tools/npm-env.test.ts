// group: GUV-YEREL
// npm's environment in builds and tests (A13 gate, test finding T7): the cache and the user config are
// the test's own, even when the machine already names them under another case, as a CI runner may.
// The expected objects are written out by hand.
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { npmCli, npmEnv } from './pack.ts';

const DIR = path.join('t', 'npm');

describe('[GUV-YEREL] npm runs with its own cache and settings', () => {
  it("the settings come from the folder, and the machine's own under another case are left out", () => {
    const env = npmEnv(DIR, {
      PATH: '/bin',
      NPM_CONFIG_CACHE: '/runner/npm-cache',
      Npm_Config_Userconfig: '/runner/.npmrc',
      npm_config_fund: 'true',
    });
    expect(env).toEqual({
      PATH: '/bin',
      npm_config_cache: path.join(DIR, 'npm-cache'),
      npm_config_userconfig: path.join(DIR, 'npmrc'),
      npm_config_update_notifier: 'false',
      npm_config_fund: 'false',
    });
  });

  it('a name that only begins like a setting is not one, and stays', () => {
    const env = npmEnv(DIR, { NPM_CONFIG_CACHE_MAX: '9', npm_config_registry: 'https://r.example' });
    expect(env.NPM_CONFIG_CACHE_MAX).toBe('9');
    expect(env.npm_config_registry).toBe('https://r.example');
    expect(env.npm_config_cache).toBe(path.join(DIR, 'npm-cache'));
  });

  it("finds npm's own entry beside this Node, on every system", () => {
    const file = npmCli();
    expect(path.basename(file)).toBe('npm-cli.js');
    expect(fs.existsSync(file)).toBe(true);
    expect(path.isAbsolute(file)).toBe(true);
  });
});
