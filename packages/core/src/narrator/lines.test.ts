// group: BRM-ANLATICI
// Lines after the A3 audit (decision 0018): which lines the "changes only" filter keeps, how a
// merged line counts files and calls, how a failed run and a stopped turn are told, and that an
// ended session still says its last turn failed. Every expected sentence is written by hand from
// the catalogs.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent } from '../events/schema.ts';
import { narratorTr } from '../i18n/narrator.ts';
import { reduceSession } from '../session/reduce.ts';
import { buildFeed, isChangeLine } from './feed.ts';
import { failureLine, narrate } from './narrate.ts';
import { summarizeSession } from './summary.ts';

const T0 = 1_795_176_000_000;
let seq = 0;
type Kind = SeyirEvent['kind'];
type Of<K extends Kind> = Extract<SeyirEvent, { kind: K }>;
type Fields<K extends Kind> = Omit<Of<K>, 'id' | 'ts' | 'sessionId' | 'agent' | 'channel' | 'kind'>;

function ev<K extends Kind>(kind: K, fields: Fields<K>, ts = T0): SeyirEvent {
  seq += 1;
  return {
    id: `L${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'hook',
    kind,
    ...fields,
  } as unknown as SeyirEvent;
}
const read = (path: string, id: string, ts = T0) =>
  ev('tool.started', { toolUseId: id, tool: 'Read', category: 'read', target: path, paths: [path] }, ts);
const tr = { lang: 'tr' as const };
const en = { lang: 'en' as const };

describe('[BRM-ANLATICI] the "changes only" filter (T2, A3 audit)', () => {
  // What changes the project's files, its libraries, the computer's programs, the database or the
  // saved history. Decided key by key; a new key must be put in one of the two lists.
  const CHANGES = new Set([
    ...[
      'env',
      'test',
      'migration',
      'schema',
      'deps',
      'doc',
      'plan',
      'prompt',
      'style',
      'api',
      'page',
      'component',
      'config',
      'default',
    ].map((r) => `narrator.edit.${r}`),
    'narrator.create.default',
    'narrator.cmd.format',
    'narrator.cmd.install',
    'narrator.cmd.install.named',
    'narrator.cmd.install-app',
    'narrator.cmd.install-app.named',
    'narrator.cmd.db-prepare',
    'narrator.cmd.db-migrate',
    'narrator.cmd.db-drop',
    'narrator.cmd.db-reset',
    'narrator.cmd.git-commit',
    'narrator.cmd.git-push',
    'narrator.cmd.git-force-push',
    'narrator.cmd.git-reset-hard',
    // A12 (decision 0032 annex 6): the project's files changed under a connected tool.
    'narrator.fs.changed',
    'narrator.cmd.git-pull',
    'narrator.cmd.git-branch',
    'narrator.cmd.git-merge',
    'narrator.cmd.git-stash',
    'narrator.cmd.git-stage',
    'narrator.cmd.delete',
    'narrator.cmd.delete-recursive',
    'narrator.cmd.files-move',
    'narrator.cmd.files-create',
    'narrator.cmd.files-write',
    'narrator.cmd.files-perm',
  ]);
  // Reading, searching, building, testing, looking at the history, talking, and keys that are not
  // feed lines at all (states, phases, counts, actors).
  const OTHER = new Set([
    'narrator.search',
    'narrator.cmd.test',
    'narrator.cmd.lint',
    'narrator.cmd.build',
    'narrator.cmd.serve',
    'narrator.cmd.docker',
    'narrator.cmd.db-query',
    'narrator.cmd.git-inspect',
    'narrator.cmd.gh',
    'narrator.cmd.http',
    'narrator.cmd.search',
    'narrator.cmd.read',
    'narrator.cmd.pipe-to-shell',
    // A11 (decision 0031 item 5): risky, so kept by tone like pipe-to-shell.
    'narrator.cmd.publish',
    'narrator.cmd.secret-send',
    'narrator.cmd.run-script',
    'narrator.cmd.run-task',
    'narrator.cmd.other',
    'narrator.delegate',
    'narrator.plan',
    'narrator.ask',
    'narrator.mcp',
    'narrator.other',
    'narrator.permission',
    'narrator.permission.denied',
    'narrator.compact',
  ]);
  const OTHER_PREFIX = [
    'narrator.read.',
    'narrator.web.',
    'narrator.failed.',
    'narrator.tests.',
    'narrator.turn.',
    'narrator.subagent.',
    'narrator.session.',
    'narrator.count.',
    'narrator.state.',
    'narrator.phase.',
    'narrator.actor.',
    // What the agent reported (A8): a finished step and its notes.
    'narrator.plan.step.',
    'narrator.note.',
    // What the guard did (A11): not a change; kept by its risk tone.
    'narrator.guard.',
  ];
  const keys = Object.keys(narratorTr).filter((k) => k.startsWith('narrator.'));

  it('every narrator key is decided once', () => {
    for (const key of keys) {
      const other = OTHER.has(key) || OTHER_PREFIX.some((p) => key.startsWith(p));
      expect(CHANGES.has(key) !== other, key).toBe(true);
    }
  });

  it('keeps the changes and leaves the rest out', () => {
    for (const key of keys) {
      expect(isChangeLine({ key: key as never, tone: 'work' }), key).toBe(CHANGES.has(key));
    }
  });

  it('a risky line is kept whatever it is', () => {
    expect(isChangeLine({ key: 'narrator.cmd.pipe-to-shell', tone: 'risk' })).toBe(true);
    expect(isChangeLine({ key: 'narrator.cmd.other', tone: 'risk' })).toBe(true);
  });
});

describe('[BRM-ANLATICI] merged lines count files and calls (D8, A3 audit)', () => {
  const textOf = (events: SeyirEvent[], lang: 'tr' | 'en') =>
    buildFeed(events, { lang }).flatMap((t) => t.lines)[0]?.text;

  it('each call on another file: the files', () => {
    const events = [read('/p/a.ts', 'r1'), read('/p/b.ts', 'r2', T0 + 1), read('/p/c.ts', 'r3', T0 + 2)];
    expect(textOf(events, 'tr')).toBe('Kodu okuyor (3 dosya)');
    expect(textOf(events, 'en')).toBe('Reading the code (3 files)');
  });

  it('a file read again: files and calls', () => {
    const events = [read('/p/a.ts', 'r1'), read('/p/b.ts', 'r2', T0 + 1), read('/p/a.ts', 'r3', T0 + 2)];
    expect(textOf(events, 'tr')).toBe('Kodu okuyor (2 dosya, 3 kez)');
    expect(textOf(events, 'en')).toBe('Reading the code (2 files, 3 times)');
  });

  it('one file again and again: one file, the calls', () => {
    const events = [read('/p/a.ts', 'r1'), read('/p/a.ts', 'r2', T0 + 1)];
    expect(textOf(events, 'tr')).toBe('Kodu okuyor (1 dosya, 2 kez)');
    expect(textOf(events, 'en')).toBe('Reading the code (1 file, 2 times)');
  });
});

describe('[BRM-ANLATICI] failed runs and stopped turns (A3 audit)', () => {
  const finished = (testSummary: { passed: number; failed: number; total: number }) =>
    ev('tool.finished', { toolUseId: 't', tool: 'Bash', ok: false, interrupted: false, exitCode: 1, testSummary });

  it('one failed test is singular; skipped tests are named', () => {
    expect(failureLine(finished({ passed: 9, failed: 1, total: 10 }) as never, tr)?.text).toBe(
      '1 test başarısız oldu (9 geçti)',
    );
    expect(failureLine(finished({ passed: 9, failed: 1, total: 10 }) as never, en)?.text).toBe(
      '1 test failed (9 passed)',
    );
    expect(failureLine(finished({ passed: 7, failed: 1, total: 10 }) as never, en)?.text).toBe(
      '1 test failed (7 passed, 2 skipped)',
    );
    expect(failureLine(finished({ passed: 5, failed: 3, total: 10 }) as never, tr)?.text).toBe(
      '3 test başarısız oldu (5 geçti, 2 atlandı)',
    );
  });

  it('a stopped turn says why, in words a newcomer knows', () => {
    const say = (error: string) => [
      narrate(ev('turn.failed', { error }) as never, tr)?.text,
      narrate(ev('turn.failed', { error }) as never, en)?.text,
    ];
    expect(say('authentication_failed')).toEqual(['Giriş sorunu yüzünden durdu', 'Stopped: a sign-in problem']);
    expect(say('billing_error')).toEqual(['Ödeme sorunu yüzünden durdu', 'Stopped: a billing problem']);
    expect(say('max_output_tokens')).toEqual(['Cevap çok uzadığı için kesildi', 'Stopped: the answer got too long']);
    expect(say('overloaded')).toEqual([
      'Hizmet yoğun ya da arızalı olduğu için durdu',
      'Stopped: the service is busy or failing',
    ]);
    expect(say('something_new')).toEqual(['Bir hata yüzünden durdu', 'Stopped because of an error']);
  });

  it('an ended session whose last turn failed still says so in its summary (P2)', () => {
    const events = [
      ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }),
      ev('prompt.submitted', { length: 4, preview: 'test' }, T0 + 1000),
      ev('turn.failed', { error: 'overloaded' }, T0 + 2000),
      ev('session.ended', { reason: 'exit' }, T0 + 3000),
    ];
    const s = reduceSession(events, T0 + 10_000);
    expect(s.state).toBe('ended');
    expect(summarizeSession(events, s, tr).attention).toBe('Dikkat: oturum hata ile durdu.');
  });
});
