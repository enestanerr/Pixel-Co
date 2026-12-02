// group: ENT-KURULUM
// The detail of a level 3 apply whose command failed (decision 0029, İ-03): its place, and whether
// the agent's files were copied before the commands ran.
import { describe, expect, it } from 'vitest';
import { commandFailedAt, commandFailedBackedUp, commandFailedDetail, SetupApplied } from './setup.ts';

describe('[ENT-KURULUM] the failed command detail', () => {
  it('names the place, and the copy when one was taken', () => {
    expect(commandFailedDetail(2, false)).toBe('command:2');
    expect(commandFailedDetail(0, true)).toBe('command:0:backup');
    expect(commandFailedAt('command:2')).toBe(2);
    expect(commandFailedAt('command:0:backup')).toBe(0);
    expect(commandFailedBackedUp('command:0:backup')).toBe(true);
    expect(commandFailedBackedUp('command:2')).toBe(false);
  });

  it('anything else is no failed command', () => {
    for (const detail of [
      undefined,
      '',
      'command:',
      'command:x',
      'command:-1',
      'command:12345',
      'changed',
      ':backup',
    ]) {
      expect(commandFailedAt(detail)).toBeUndefined();
      expect(commandFailedBackedUp(detail)).toBe(false);
    }
  });

  it('an applied answer may name the copies taken before the commands', () => {
    const answer = {
      agent: 'claude-code',
      kind: 'setup',
      file: '/a/plugin/marketplace.json',
      changeId: 'C1',
      backups: [{ file: '/u/agent/settings.json', backup: '/h/backups/x/settings.json' }],
    };
    expect(SetupApplied.parse(answer).backups).toEqual(answer.backups);
  });
});
