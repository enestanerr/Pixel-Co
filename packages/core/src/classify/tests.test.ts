// group: BRM-KOMUT
// Test runner summary lines (docs/10 §8.4). Every sample was written by hand in the runner's
// documented format; the expected counts are read off the sample, not off the function.
import { describe, expect, it } from 'vitest';
import { MAX_TEST_OUTPUT, readTestSummary } from './tests.ts';

describe('[BRM-KOMUT] test counts are read from the summary line', () => {
  const cases: Array<[string, string, { passed: number; failed: number; total: number }]> = [
    [
      'pytest, all passed',
      '============================= 5 passed in 0.03s ==============================',
      { passed: 5, failed: 0, total: 5 },
    ],
    [
      'pytest, mixed with skips and a warning',
      '==== 1 failed, 3 passed, 2 skipped, 1 warning in 0.50s ====',
      { passed: 3, failed: 1, total: 6 },
    ],
    [
      'pytest, collection errors count as failures',
      '=== 2 passed, 1 error in 1.20s ===',
      { passed: 2, failed: 1, total: 3 },
    ],
    ['jest', 'Tests:       1 failed, 3 passed, 4 total', { passed: 3, failed: 1, total: 4 }],
    ['jest with skips', 'Tests:       2 skipped, 7 passed, 9 total', { passed: 7, failed: 0, total: 9 }],
    ['vitest', '      Tests  2 failed | 370 passed (372)', { passed: 370, failed: 2, total: 372 }],
    ['vitest, all passed', '      Tests  34 passed (34)', { passed: 34, failed: 0, total: 34 }],
    [
      'cargo',
      'test result: FAILED. 8 passed; 1 failed; 2 ignored; 0 measured; 0 filtered out; finished in 0.21s',
      { passed: 8, failed: 1, total: 11 },
    ],
    [
      'dotnet',
      'Passed!  - Failed:     0, Passed:    12, Skipped:     1, Total:    13, Duration: 52 ms',
      { passed: 12, failed: 0, total: 13 },
    ],
    ['rspec', '5 examples, 1 failure', { passed: 4, failed: 1, total: 5 }],
    ['phpunit, all passed', 'OK (5 tests, 10 assertions)', { passed: 5, failed: 0, total: 5 }],
    ['phpunit, failures', 'Tests: 6, Assertions: 9, Failures: 2.', { passed: 4, failed: 2, total: 6 }],
  ];
  for (const [name, line, want] of cases) {
    it(name, () => {
      expect(readTestSummary(`some output\n${line}\nmore output`)).toEqual(want);
    });
  }

  it('mocha prints passing and failing on two lines', () => {
    const out = ['  12 passing (340ms)', '  2 failing', '', '  1) cart totals:'].join('\n');
    expect(readTestSummary(out)).toEqual({ passed: 12, failed: 2, total: 14 });
    expect(readTestSummary('  3 passing (5ms)\n')).toEqual({ passed: 3, failed: 0, total: 3 });
  });

  it('colour codes are ignored and Windows line ends are fine', () => {
    const esc = String.fromCharCode(27);
    expect(readTestSummary(`${esc}[32m      Tests  ${esc}[1m9 passed${esc}[22m (9)${esc}[39m\r\n`)).toEqual({
      passed: 9,
      failed: 0,
      total: 9,
    });
  });

  it('the last summary in the output wins', () => {
    const out = 'Tests:       1 failed, 1 passed, 2 total\nrerun\nTests:       2 passed, 2 total\n';
    expect(readTestSummary(out)).toEqual({ passed: 2, failed: 0, total: 2 });
  });

  it('long output is read from its end', () => {
    const out = `${'x'.repeat(MAX_TEST_OUTPUT * 2)}\n=== 4 passed in 2.00s ===`;
    expect(readTestSummary(out)).toEqual({ passed: 4, failed: 0, total: 4 });
  });

  it('output without a summary gives nothing', () => {
    for (const out of [
      '',
      'Error: Cannot find module express',
      'Tests: see the docs for how to run them',
      '3 passed the review',
      'Compiled 12 files in 3.2s',
      'Test Files  1 failed | 10 passed (11)',
    ]) {
      expect(readTestSummary(out), out).toBeUndefined();
    }
  });
});
