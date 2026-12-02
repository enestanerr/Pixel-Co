// group: BRM-GUVENLIK
// The scanned repository may be hostile (A7 shared rules): every reader of the security checks
// stays linear in its input. One timing test per reader, each with its own bound: the line scan of
// G-01 and the filter's hidden values, G-07's names, G-11's template markers, G-20's Dockerfile and
// compose readers, the endpoint traces of G-15…G-17 and the sign-in paths, and a full scan whose
// code walk (G-05…G-19) and text readers (G-12) meet deep, long and repeated input.
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { envNamesOn, rawHtmlOn } from '../src/security/checks.ts';
import { maskSpans } from '../src/security/common.ts';
import { readCompose, readDockerfile } from '../src/security/docker.ts';
import { isAuthPath, traceOf } from '../src/security/endpoints.ts';
import { certainOnLine, hiddenValues, isPlaceholder, secretOnLine } from '../src/security/secrets.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

/** Milliseconds `run` takes. */
function timed(run: () => void): number {
  const start = performance.now();
  run();
  return performance.now() - start;
}

const BOUND_MS = 2000;

describe('[BRM-GUVENLIK] hostile input: each reader stays linear', () => {
  it('G-01: long lines of secret words, quotes and masks', { timeout: 30_000 }, () => {
    const lines = [
      `token=${'a'.repeat(4090)}`,
      'password = "'.repeat(340),
      'secret'.repeat(682),
      `${'«gizli»'.repeat(500)}`,
      `x = os.getenv("TOKEN", "${'b'.repeat(4000)}")`,
    ];
    const ms = timed(() => {
      for (let i = 0; i < 40; i++) for (const l of lines) secretOnLine(l);
      hiddenValues('token=a '.repeat(500), 'token=«gizli» '.repeat(500));
    });
    expect(ms).toBeLessThan(BOUND_MS * 2);
  });

  it('G-01 and G-13: placeholder words, fixed-prefix pieces and many secret spans on one line', {
    timeout: 30_000,
  }, () => {
    const spans = Array.from({ length: 10_000 }, (_, i) => ({ line: 1, from: i % 4000, to: (i % 4000) + 3 }));
    const ms = timed(() => {
      for (let i = 0; i < 40; i++) {
        isPlaceholder(`your${'-'.repeat(100_000)}`);
        isPlaceholder('x'.repeat(100_000));
        isPlaceholder('.'.repeat(100_000));
        certainOnLine('akia'.repeat(1024));
        certainOnLine('ghp_'.repeat(1024));
        certainOnLine(`sk-${'a'.repeat(4093)}`);
        maskSpans('a'.repeat(4096), 1, spans);
      }
    });
    expect(ms).toBeLessThan(BOUND_MS * 2);
    // At most 16 spans are written: the rest of the line is left as it was.
    expect(maskSpans('a'.repeat(4096), 1, spans).length).toBeGreaterThan(4000);
  });

  it('G-07 and G-11: repeated environment objects, bars and markers on one line', { timeout: 30_000 }, () => {
    const ms = timed(() => {
      for (let i = 0; i < 200; i++) {
        envNamesOn('process.env.'.repeat(340));
        envNamesOn(`import.meta.env.${'A'.repeat(4080)}`);
        rawHtmlOn('|'.repeat(4096));
        rawHtmlOn('| '.repeat(2048));
        rawHtmlOn('{{'.repeat(2048));
      }
    });
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it('G-20: a Dockerfile of long continued ENV lines and a compose file of deep indentation', {
    timeout: 30_000,
  }, () => {
    const docker = `FROM x\n${`ENV ${'A_TOKEN=1 '.repeat(400)}\\\n`.repeat(1000)}USER app\n`;
    const compose = `services:\n  a:\n    environment:\n${`${' '.repeat(3000)}SECRET_KEY: v\n`.repeat(1000)}`;
    const ms = timed(() => {
      readDockerfile(docker);
      readCompose(compose);
      readCompose(`environment:\n${'  - X=\n'.repeat(50_000)}`);
    });
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it('G-15…G-17: a megabyte of near-misses for the trace words; a very long path', { timeout: 30_000 }, () => {
    const text = `${'delimiter joinx zodiac '.repeat(40_000)}\n${'x\n'.repeat(50_000)}`;
    const ms = timed(() => {
      traceOf({ rel: 'a.js', lang: 'javascript', text });
      isAuthPath('/'.repeat(5000));
      isAuthPath(`/${'a'.repeat(100_000)}`);
    });
    expect(ms).toBeLessThan(BOUND_MS);
  });

  it('a full scan: deep nesting, a long concatenation into execute, long lines and many password-like lines', {
    timeout: 60_000,
  }, async () => {
    const deep = `x = ${'('.repeat(2000)}1${')'.repeat(2000)}\n`;
    const concat = `cursor.execute("SELECT " + ${Array.from({ length: 5000 }, (_, i) => `a${i}`).join(' + ')})\n`;
    const files = {
      'app/deep.py': deep,
      'app/concat.py': concat,
      'app/long.js': `const s = "${'password='.repeat(100_000)}";\n`,
      'prisma/schema.prisma': `model U {\n${'  password String\n'.repeat(20_000)}}\n`,
      'db/init.sql': `CREATE TABLE t (\n${'  password TEXT,\n'.repeat(20_000)});\n`,
      'templates/a.html': `${'{{ x|safe }}'.repeat(300)}\n`.repeat(200),
    };
    const start = performance.now();
    const map = await new ProjectIndex(project(files)).scan();
    const ms = performance.now() - start;
    expect(ms).toBeLessThan(30_000);
    // The per-file caps hold: no check gives more than 50 findings from one file.
    const perFile = new Map<string, number>();
    for (const f of map.findings ?? []) {
      const key = `${f.rule} ${f.evidence[0]?.path}`;
      perFile.set(key, (perFile.get(key) ?? 0) + 1);
    }
    expect(Math.max(0, ...perFile.values())).toBeLessThanOrEqual(50);
  });
});
