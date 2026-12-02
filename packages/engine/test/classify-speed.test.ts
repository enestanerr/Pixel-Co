// group: BRM-KOMUT, BRM-ANLATICI
// The classifier runs inside the ingest request (docs/08 §3), so a hostile command must cost
// milliseconds. So must a project's own files and paths, which the narrator reads to tell a call
// (G2, A3 audit). Core tests carry no clock (BRM-MIMARI); the timing lives here.
import { classifyCommand, fileRole, MAX_COMMAND } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { makeRecipe, ruleTargets } from '../src/sessions/tasks.ts';

/** Milliseconds a call may take: a few here; a quadratic read needs seconds at these lengths. */
const BUDGET_MS = 100;
function timed<T>(fn: () => T): [T, number] {
  const started = performance.now();
  const out = fn();
  return [out, performance.now() - started];
}

describe('[BRM-KOMUT] long input stays fast', () => {
  it('a full-length near miss for each A3.1 pattern is classified in milliseconds', () => {
    const fill = (head: string, unit: string) => `${head} ${unit.repeat(Math.ceil(MAX_COMMAND / unit.length))}`;
    const inputs = [
      fill('psql', 'drop '),
      fill('pwsh', '-a b '),
      fill('node', '-x '),
      fill('iex', '('),
      fill('pip install', 'a== '),
      fill('npm run', 'x'),
    ];
    for (const line of inputs) {
      const [, ms] = timed(() => classifyCommand(line));
      expect(ms, line.slice(0, 20)).toBeLessThan(BUDGET_MS);
    }
  });
});

describe('[BRM-KOMUT] a Makefile cannot make the task lookup slow (G2, A3 audit)', () => {
  // The task book reads files up to 256 KB; these are that size.
  it('one 256 KB line is skipped, not read', () => {
    const text = `${'a '.repeat(128 * 1024)}deploy:\n\tnpm run ship\n`;
    const [recipe, ms] = timed(() => makeRecipe(text, 'deploy'));
    expect(recipe).toBeUndefined();
    expect(ms).toBeLessThan(BUDGET_MS);
  });

  it('64 near-miss lines of 4 KB each, then the rule: the rule is still found', () => {
    const nearMisses = [
      `${'a '.repeat(2047)}a`, // no colon
      `${'a='.repeat(2047)}:`, // a variable
      `${'a '.repeat(2046)}b:`, // a rule with 2,047 targets
      `#${':'.repeat(4094)}`, // a comment
    ];
    const lines = Array.from({ length: 64 }, (_, i) => nearMisses[i % nearMisses.length]);
    const text = `${lines.join('\n')}\ndeploy: build\n\tnpm run build\n\t@npm run ship\n`;
    const [recipe, ms] = timed(() => makeRecipe(text, 'deploy'));
    expect(recipe).toBe('npm run build && npm run ship');
    expect(ms).toBeLessThan(BUDGET_MS);
    for (const line of nearMisses) expect(timed(() => ruleTargets(line))[1]).toBeLessThan(BUDGET_MS);
  });
});

describe('[BRM-ANLATICI] a long path cannot make the file role slow (G2, A3 audit)', () => {
  it('a 200 KB path is read from its end, in milliseconds', () => {
    const folders = 'pages/'.repeat(34_000);
    const [code, ms1] = timed(() => fileRole(`/Users/demo/shop/${folders}helpers.ts`));
    const [page, ms2] = timed(() => fileRole(`/Users/demo/shop/${folders}Home.tsx`));
    expect([code, page]).toEqual(['code', 'page']);
    expect(ms1).toBeLessThan(BUDGET_MS);
    expect(ms2).toBeLessThan(BUDGET_MS);
  });
});
