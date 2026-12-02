// Reads a test runner's summary line out of a command's output (docs/10 §8.4). Only the counts
// leave this function; the output itself is never kept. The last summary in the text wins, since
// runners print theirs at the end.

export interface TestSummary {
  passed: number;
  failed: number;
  total: number;
}

/** Output longer than this is read from its end only: the summary is there. */
export const MAX_TEST_OUTPUT = 64 * 1024;

const num = (s: string | undefined): number => (s === undefined ? 0 : Number(s));

function counts(line: string, words: Record<'passed' | 'failed' | 'skipped', RegExp>): TestSummary | undefined {
  const pick = (re: RegExp): number | undefined => {
    const m = re.exec(line);
    return m ? num(m[1]) : undefined;
  };
  const passed = pick(words.passed);
  const failed = pick(words.failed);
  if (passed === undefined && failed === undefined) return undefined;
  const skipped = pick(words.skipped) ?? 0;
  const p = passed ?? 0;
  const f = failed ?? 0;
  return { passed: p, failed: f, total: p + f + skipped };
}

type Reader = (line: string) => TestSummary | undefined;

const READERS: readonly Reader[] = [
  // Jest: "Tests:       1 failed, 3 passed, 4 total"
  (line) => {
    const m = /^\s*Tests:\s+(.*\d+ total)\s*$/.exec(line);
    if (!m?.[1]) return undefined;
    const body = m[1];
    const c = counts(body, { passed: /(\d+) passed/, failed: /(\d+) failed/, skipped: /(\d+) skipped/ });
    const total = /(\d+) total/.exec(body);
    return c && total ? { ...c, total: num(total[1]) } : c;
  },
  // Vitest: "      Tests  2 failed | 370 passed (372)"
  (line) => {
    const m = /^\s*Tests\s+(.*)\((\d+)\)\s*$/.exec(line);
    if (!m?.[1]) return undefined;
    const c = counts(m[1], { passed: /(\d+) passed/, failed: /(\d+) failed/, skipped: /(\d+) skipped/ });
    return c ? { ...c, total: num(m[2]) } : undefined;
  },
  // Cargo: "test result: ok. 3 passed; 0 failed; 0 ignored; …"
  (line) =>
    /^test result: /.test(line)
      ? counts(line, { passed: /(\d+) passed/, failed: /(\d+) failed/, skipped: /(\d+) ignored/ })
      : undefined,
  // .NET: "Passed!  - Failed:     0, Passed:    12, Skipped:     0, Total:    12"
  (line) => {
    const m = /Failed:\s*(\d+),\s*Passed:\s*(\d+),\s*Skipped:\s*(\d+),\s*Total:\s*(\d+)/.exec(line);
    return m ? { passed: num(m[2]), failed: num(m[1]), total: num(m[4]) } : undefined;
  },
  // RSpec: "5 examples, 1 failure"
  (line) => {
    const m = /^(\d+) examples?, (\d+) failures?/.exec(line.trim());
    return m ? { passed: num(m[1]) - num(m[2]), failed: num(m[2]), total: num(m[1]) } : undefined;
  },
  // PHPUnit: "OK (5 tests, 10 assertions)" and "Tests: 5, Assertions: 9, Failures: 1."
  (line) => {
    const ok = /^OK \((\d+) tests?,/.exec(line.trim());
    if (ok) return { passed: num(ok[1]), failed: 0, total: num(ok[1]) };
    const m = /^Tests: (\d+), Assertions: \d+(?:, (?:Errors|Failures): (\d+))?(?:, (?:Errors|Failures): (\d+))?/.exec(
      line.trim(),
    );
    if (!m) return undefined;
    const failed = num(m[2]) + num(m[3]);
    return { passed: num(m[1]) - failed, failed, total: num(m[1]) };
  },
  // Mocha: "  3 passing (12ms)" then "  1 failing" on the next line; read together below.
  // Pytest: "===== 3 passed, 1 failed, 2 skipped in 0.12s =====", "5 passed in 0.03s"
  (line) => {
    const m =
      /^=*\s*((?:\d+ (?:passed|failed|skipped|errors?|deselected|xfailed|xpassed|warnings?)(?:, )?)+) in [\d.]+s/.exec(
        line.trim(),
      );
    if (!m?.[1]) return undefined;
    const c = counts(m[1], { passed: /(\d+) passed/, failed: /(\d+) failed/, skipped: /(\d+) skipped/ });
    if (!c) return undefined;
    const errors = /(\d+) errors?/.exec(m[1]);
    const extra = errors ? num(errors[1]) : 0;
    return { passed: c.passed, failed: c.failed + extra, total: c.total + extra };
  },
];

function mocha(lines: readonly string[]): TestSummary | undefined {
  for (let i = lines.length - 1; i >= 0; i--) {
    const m = /^\s*(\d+) passing \(/.exec(lines[i] ?? '');
    if (!m) continue;
    const next = /^\s*(\d+) failing\s*$/.exec(lines[i + 1] ?? '') ?? /^\s*(\d+) failing\s*$/.exec(lines[i + 2] ?? '');
    const pending = /^\s*(\d+) pending\s*$/.exec(lines[i + 1] ?? '');
    const passed = num(m[1]);
    const failed = next ? num(next[1]) : 0;
    return { passed, failed, total: passed + failed + (pending ? num(pending[1]) : 0) };
  }
  return undefined;
}

// Colour codes some runners print even when piped.
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, 'g');

/** The counts of the last test summary in the output, or undefined when there is none. */
export function readTestSummary(output: string): TestSummary | undefined {
  const text = (output.length > MAX_TEST_OUTPUT ? output.slice(-MAX_TEST_OUTPUT) : output).replace(ANSI, '');
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? '';
    if (line.length > 400 || !/\d/.test(line)) continue;
    for (const read of READERS) {
      const found = read(line);
      if (found && found.total >= found.passed + found.failed && found.passed >= 0) return found;
    }
  }
  return mocha(lines);
}
