// group: BRM-KANCA
// The test summary of a test command's output (docs/10 §8.4): pytest, Jest, Vitest, Mocha,
// node:test, go test, cargo test and Playwright, each with a line that must be read and one that
// must not; the last summary wins; a hostile output is read in bounded time. Counts were worked
// out by hand from each output.
import { describe, expect, it } from 'vitest';
import { mapClaudeCodeHook, readRunnerSummary } from './hook-map.ts';

const ESC = String.fromCharCode(27);

describe('[BRM-KANCA] test summaries of every runner', () => {
  it('pytest: errors count as failures, xfailed and skipped only in the total', () => {
    expect(readRunnerSummary('===== 2 failed, 5 passed, 1 skipped, 1 error in 1.20s =====')).toEqual({
      passed: 5,
      failed: 3,
      total: 9,
    });
    expect(readRunnerSummary('3 passed, 1 xfailed, 2 warnings in 0.50s (0:00:00)')).toEqual({
      passed: 3,
      failed: 0,
      total: 4,
    });
    expect(readRunnerSummary('==== 2 warnings in 0.10s ====')).toBeUndefined();
    expect(readRunnerSummary('Downloaded 3 passed packages in 2s')).toBeUndefined();
  });

  it('Jest: the total is the one the line gives', () => {
    expect(readRunnerSummary('Tests:       1 failed, 1 skipped, 3 passed, 5 total\nTime: 2 s')).toEqual({
      passed: 3,
      failed: 1,
      total: 5,
    });
    expect(readRunnerSummary('Tests: see the report below')).toBeUndefined();
  });

  it('Vitest: with and without colour codes; the file line is not the test line', () => {
    expect(readRunnerSummary('      Tests  2 failed | 1 skipped | 370 passed (373)')).toEqual({
      passed: 370,
      failed: 2,
      total: 373,
    });
    const coloured = `${ESC}[2m      Tests ${ESC}[22m ${ESC}[1m${ESC}[31m2 failed${ESC}[39m${ESC}[22m${ESC}[2m | ${ESC}[22m${ESC}[1m${ESC}[32m370 passed${ESC}[39m${ESC}[22m${ESC}[90m (372)${ESC}[39m`;
    expect(readRunnerSummary(coloured)).toEqual({ passed: 370, failed: 2, total: 372 });
    expect(readRunnerSummary(' Test Files  1 passed (1)')).toBeUndefined();
  });

  it('Mocha: passing, then pending and failing on the next lines', () => {
    const out = '\n  3 passing (12ms)\n  1 pending\n  2 failing\n\n  1) cart\n       adds:\n     Error: boom\n';
    expect(readRunnerSummary(out)).toEqual({ passed: 3, failed: 2, total: 6 });
    expect(readRunnerSummary('  3 passing tests were found')).toBeUndefined();
  });

  it('node:test: the spec reporter and TAP', () => {
    const spec = 'ℹ tests 5\nℹ suites 1\nℹ pass 4\nℹ fail 1\nℹ cancelled 0\nℹ skipped 0\nℹ todo 0\nℹ duration_ms 41.2';
    expect(readRunnerSummary(spec)).toEqual({ passed: 4, failed: 1, total: 5 });
    const tap = '# tests 3\n# suites 0\n# pass 3\n# fail 0\n# cancelled 0\n# skipped 0\n# todo 0\n# duration_ms 30.5';
    expect(readRunnerSummary(tap)).toEqual({ passed: 3, failed: 0, total: 3 });
    expect(readRunnerSummary('# tests are in tests/\n# pass the flag')).toBeUndefined();
  });

  it('go test: verbose top-level results, and gotestsum', () => {
    const verbose = [
      '=== RUN   TestAdd',
      '--- PASS: TestAdd (0.00s)',
      '=== RUN   TestSub',
      '=== RUN   TestSub/neg',
      '    --- FAIL: TestSub/neg (0.00s)',
      '--- FAIL: TestSub (0.00s)',
      '=== RUN   TestSkip',
      '--- SKIP: TestSkip (0.00s)',
      'FAIL',
      'FAIL\texample.com/calc\t0.004s',
    ].join('\n');
    expect(readRunnerSummary(verbose)).toEqual({ passed: 1, failed: 1, total: 3 });
    expect(readRunnerSummary('DONE 12 tests, 1 skipped, 2 failures in 0.512s')).toEqual({
      passed: 9,
      failed: 2,
      total: 12,
    });
    // Without -v only failures are listed: counting them would hide the passing tests.
    expect(readRunnerSummary('--- FAIL: TestSub (0.00s)\nFAIL\nFAIL\texample.com/calc\t0.004s')).toBeUndefined();
  });

  it('cargo test: one result line per test binary, added up', () => {
    const out = [
      'running 2 tests',
      'test a ... ok',
      'test b ... FAILED',
      'test result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s',
      '',
      'running 3 tests',
      'test result: ok. 2 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s',
      '',
      '   Doc-tests calc',
      'running 0 tests',
      'test result: ok. 0 passed; 0 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s',
    ].join('\n');
    expect(readRunnerSummary(out)).toEqual({ passed: 3, failed: 1, total: 5 });
    expect(readRunnerSummary('test result: see the log')).toBeUndefined();
  });

  it('Playwright: the closing block, flaky tests as passed, a run where all failed', () => {
    const out = [
      'Running 6 tests using 2 workers',
      '  ✘  1 [chromium] › login.spec.ts:3:5 › logs in (1.2s)',
      '',
      '  1 failed',
      '    [chromium] › login.spec.ts:3:5 › logs in ───────────────',
      '  1 flaky',
      '    [chromium] › cart.spec.ts:8:5 › adds an item ───────────',
      '  1 skipped',
      '  3 passed (5.4s)',
    ].join('\n');
    expect(readRunnerSummary(out)).toEqual({ passed: 4, failed: 1, total: 6 });
    const allFailed =
      '  2 failed\n    [chromium] › a.spec.ts:3:5 › one ───\n    [chromium] › a.spec.ts:9:5 › two ───\n';
    expect(readRunnerSummary(allFailed)).toEqual({ passed: 0, failed: 2, total: 2 });
    expect(readRunnerSummary('  2 passed')).toBeUndefined();
    expect(readRunnerSummary('  3 failed attempts to connect')).toBeUndefined();
  });

  it('the summary that comes last wins', () => {
    expect(readRunnerSummary('=== 1 passed in 0.10s ===\nbuilding…\n      Tests  2 passed (2)\n')).toEqual({
      passed: 2,
      failed: 0,
      total: 2,
    });
  });

  it('a hostile output is read in bounded time', () => {
    const garbage = `${'='.repeat(300)} 1 passed in ${'9'.repeat(50)}s\n`.repeat(1000);
    const started = performance.now();
    expect(readRunnerSummary(`${garbage}Tests:       1 passed, 1 total\n`)).toEqual({ passed: 1, failed: 0, total: 1 });
    expect(readRunnerSummary(`  1 failed\n${'    › '.repeat(1_000_000)}`)).toBeUndefined();
    expect(readRunnerSummary('x'.repeat(5_000_000))).toBeUndefined();
    expect(readRunnerSummary(`${ESC}[${'1;'.repeat(100_000)}m`)).toBeUndefined();
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

describe('[BRM-KANCA] the summary of a hook payload', () => {
  const base = { session_id: 's1', cwd: '/Users/demo/calc', tool_name: 'Bash', tool_use_id: 'toolu_t2' };

  it('node --test and cargo test carry their counts', () => {
    const [node] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { command: 'node --test' },
      tool_response: { stdout: '# tests 3\n# pass 3\n# fail 0\n# duration_ms 30.5', stderr: '' },
    });
    expect(node).toMatchObject({ kind: 'tool.finished', testSummary: { passed: 3, failed: 0, total: 3 } });
    expect(JSON.stringify(node)).not.toContain('duration_ms');
    // A failure keeps its clipped error text as `errorPreview` (docs/06); the counts come with it.
    const [cargo] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUseFailure',
      tool_input: { command: 'cargo test --workspace' },
      error:
        'Exit code 101\ntest result: FAILED. 1 passed; 1 failed; 0 ignored; 0 measured; 0 filtered out; finished in 0.00s\ntest result: ok. 2 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.01s',
    });
    expect(cargo).toMatchObject({ kind: 'tool.finished', ok: false, testSummary: { passed: 3, failed: 1, total: 5 } });
  });

  it('Jest writes its summary to stderr only: the counts are read from there', () => {
    const jest = [
      'PASS src/cart.test.js',
      'FAIL src/price.test.js',
      '  ● price › rounds',
      '',
      '    Expected: 3',
      '    Received: 2.99',
      '',
      'Test Suites: 1 failed, 1 passed, 2 total',
      'Tests:       1 failed, 4 passed, 5 total',
      'Snapshots:   0 total',
      'Time:        1.234 s',
      'Ran all test suites.',
    ].join('\n');
    // Nothing on stdout, or no stdout at all: the summary is the tests line (4 passed, 1 failed of
    // 5), not the suites line before it.
    for (const response of [{ stdout: '', stderr: jest }, { stderr: jest }]) {
      const [finished] = mapClaudeCodeHook({
        ...base,
        hook_event_name: 'PostToolUse',
        tool_input: { command: 'npx jest' },
        tool_response: response,
      });
      expect(finished).toMatchObject({ kind: 'tool.finished', testSummary: { passed: 4, failed: 1, total: 5 } });
    }
    // The tests' own logs fill stdout past the 64 KiB read from the end; the summary on stderr
    // comes after them and is still read. A passing run: 6 passed of 6.
    const logs = `  console.log\n    cart total 12.50\n${'    at Object.<anonymous> (src/cart.test.js:4:13)\n'.repeat(1600)}`;
    expect(logs.length).toBeGreaterThan(64 * 1024);
    const [passing] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { command: 'npx jest --ci' },
      tool_response: {
        stdout: logs,
        stderr:
          'PASS src/cart.test.js\n\nTest Suites: 1 passed, 1 total\nTests:       6 passed, 6 total\nTime: 0.9 s\n',
      },
    });
    expect(passing).toMatchObject({ kind: 'tool.finished', testSummary: { passed: 6, failed: 0, total: 6 } });
  });

  it('a command that runs no tests gets no counts, whatever it printed', () => {
    const [git] = mapClaudeCodeHook({
      ...base,
      hook_event_name: 'PostToolUse',
      tool_input: { command: 'git status' },
      tool_response: { stdout: '# tests 3\n# pass 3\n# fail 0', stderr: '' },
    });
    expect(git).toMatchObject({ kind: 'tool.finished' });
    expect(git).not.toHaveProperty('testSummary');
  });
});
