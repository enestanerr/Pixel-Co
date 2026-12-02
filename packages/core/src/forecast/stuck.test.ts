// group: BRM-TAKILMA
// Signs of being stuck (docs/09 §7): for each sign a sequence that raises it and one that does
// not. Sequences are written by hand; each expected count is read off the sequence beside it.
import { describe, expect, it } from 'vitest';
import type { SeyirEvent, ToolCategory } from '../events/schema.ts';
import { detectStuck } from './stuck.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const working = { state: 'working' as const, lastEventAt: T0 };
let seq = 0;

interface CallSpec {
  tool?: string;
  category: ToolCategory;
  target?: string;
  paths?: string[];
  ok?: boolean;
  interrupted?: boolean;
  failed?: number;
  agentId?: string;
}

/** One tool call: started at `ts`, finished a second later unless `ok` is left out. */
function call(ts: number, spec: CallSpec): SeyirEvent[] {
  seq += 1;
  const id = `t${seq}`;
  const base = {
    sessionId: 's1',
    agent: 'claude-code',
    channel: 'hook',
    ...(spec.agentId ? { agentId: spec.agentId } : {}),
  };
  const tool = spec.tool ?? (spec.category === 'edit' ? 'Edit' : 'Bash');
  const shell = tool === 'Bash';
  const out: SeyirEvent[] = [
    {
      ...base,
      id: `S${String(seq).padStart(25, '0')}`,
      ts,
      kind: 'tool.started',
      toolUseId: id,
      tool,
      category: spec.category,
      ...(spec.target ? { target: spec.target } : {}),
      paths: spec.paths ?? [],
      ...(shell ? { shell: true } : {}),
    } as SeyirEvent,
  ];
  if (spec.ok !== undefined) {
    out.push({
      ...base,
      id: `F${String(seq).padStart(25, '0')}`,
      ts: ts + S,
      kind: 'tool.finished',
      toolUseId: id,
      tool,
      ok: spec.ok,
      interrupted: spec.interrupted ?? false,
      ...(spec.failed === undefined
        ? {}
        : { testSummary: { passed: 10, failed: spec.failed, total: 10 + spec.failed } }),
    } as SeyirEvent);
  }
  return out;
}

const at = (i: number) => T0 + i * 10 * S;
const run = (i: number, target: string, ok: boolean, extra: Partial<CallSpec> = {}) =>
  call(at(i), { category: 'run', target, ok, ...extra });
const edit = (i: number, path: string, extra: Partial<CallSpec> = {}) =>
  call(at(i), { category: 'edit', paths: [path], ok: true, ...extra });
const test = (i: number, ok: boolean, failed?: number, extra: Partial<CallSpec> = {}) =>
  call(at(i), { category: 'test', target: 'npm test', ok, ...(failed === undefined ? {} : { failed }), ...extra });
/** Only the test loop: its failing runs are also repeated failures of the same command. */
const loops = (events: SeyirEvent[]) => detectStuck(events, working).filter((s) => s.kind === 'test-loop');

describe('[BRM-TAKILMA] repeated-failure: the same command failed three times', () => {
  it('three failures of `npm run build`, other commands in between: raised from the first failure', () => {
    const events = [
      ...run(0, 'npm run build', false),
      ...run(1, 'ls', true),
      ...run(2, 'npm run build', false),
      ...run(3, 'npm run build', false),
    ];
    expect(detectStuck(events, working)).toEqual([
      { kind: 'repeated-failure', target: 'npm run build', count: 3, since: at(0) },
    ]);
  });

  it('a success in between starts the count again; two failures are not enough', () => {
    const events = [
      ...run(0, 'npm run build', false),
      ...run(1, 'npm run build', true),
      ...run(2, 'npm run build', false),
      ...run(3, 'npm run build', false),
    ];
    expect(detectStuck(events, working)).toEqual([]);
  });

  it('the latest command worked: the earlier streak is over', () => {
    const events = [
      ...run(0, 'make', false),
      ...run(1, 'make', false),
      ...run(2, 'make', false),
      ...run(3, 'git status', true),
    ];
    expect(detectStuck(events, working)).toEqual([]);
  });

  it('calls the person stopped and calls still running do not count as failures', () => {
    const events = [
      ...run(0, 'make', false),
      ...run(1, 'make', false, { interrupted: true }),
      ...run(2, 'make', false),
      ...call(at(3), { category: 'run', target: 'make' }),
    ];
    expect(detectStuck(events, working)).toEqual([]);
  });
});

describe('[BRM-TAKILMA] edit-loop: the same file changed six times among the last 20 calls', () => {
  it('six edits of src/app.ts with reads in between', () => {
    const events = Array.from({ length: 6 }, (_, i) => [
      ...edit(2 * i, '/Users/demo/shop/src/app.ts'),
      ...call(at(2 * i + 1), { category: 'read', tool: 'Read', paths: ['/Users/demo/shop/src/app.ts'], ok: true }),
    ]).flat();
    expect(detectStuck(events, working)).toEqual([
      { kind: 'edit-loop', target: '/Users/demo/shop/src/app.ts', count: 6, since: at(0) },
    ]);
  });

  it('six edits spread over more than 20 calls: the first falls out of the window', () => {
    // Edit at call 0, fifteen reads, then five more edits: the last 20 calls hold five edits.
    const events = [
      ...edit(0, '/Users/demo/shop/src/app.ts'),
      ...Array.from({ length: 15 }, (_, i) =>
        call(at(1 + i), { category: 'read', tool: 'Read', paths: ['/Users/demo/shop/README.md'], ok: true }),
      ).flat(),
      ...Array.from({ length: 5 }, (_, i) => edit(16 + i, '/Users/demo/shop/src/app.ts')).flat(),
    ];
    expect(detectStuck(events, working)).toEqual([]);
  });

  it('six edits over three files: no loop', () => {
    const files = ['a.ts', 'b.ts', 'c.ts'];
    const events = Array.from({ length: 6 }, (_, i) => edit(i, `/Users/demo/shop/${files[i % 3]}`)).flat();
    expect(detectStuck(events, working)).toEqual([]);
  });
});

describe('[BRM-TAKILMA] test-loop: test, change, test four times round, failures not falling', () => {
  it('five failing runs with a change before each next one, 3 failed tests every time', () => {
    // Runs at 0, 2, 4, 6, 8 with edits at 1, 3, 5, 7: four rounds.
    const events = [
      ...test(0, false, 3),
      ...edit(1, '/Users/demo/shop/src/app.ts'),
      ...test(2, false, 3),
      ...edit(3, '/Users/demo/shop/src/app.ts'),
      ...test(4, false, 4),
      ...edit(5, '/Users/demo/shop/src/util.ts'),
      ...test(6, false, 4),
      ...edit(7, '/Users/demo/shop/src/app.ts'),
      ...test(8, false, 4),
    ];
    expect(loops(events)).toEqual([{ kind: 'test-loop', target: 'npm test', cycles: 4, failed: 4, since: at(0) }]);
    // The same five runs are five failures of `npm test` too: both signs hold.
    expect(detectStuck(events, working).map((s) => s.kind)).toEqual(['repeated-failure', 'test-loop']);
  });

  it('fewer failures in one round: the loop counts only from there, too few rounds', () => {
    // 5 → 3 fell between runs 2 and 4, so only runs 4, 6, 8 count: two rounds.
    const events = [
      ...test(0, false, 5),
      ...edit(1, '/Users/demo/shop/a.ts'),
      ...test(2, false, 5),
      ...edit(3, '/Users/demo/shop/a.ts'),
      ...test(4, false, 3),
      ...edit(5, '/Users/demo/shop/a.ts'),
      ...test(6, false, 3),
      ...edit(7, '/Users/demo/shop/a.ts'),
      ...test(8, false, 3),
    ];
    expect(loops(events)).toEqual([]);
  });

  it('runs with no change in between are not rounds; a passing last run ends the loop', () => {
    const again = [...test(0, false), ...test(1, false), ...test(2, false), ...test(3, false), ...test(4, false)];
    // Five failing runs of `npm test` in a row are a repeated failure, not a test loop.
    expect(detectStuck(again, working).map((s) => s.kind)).toEqual(['repeated-failure']);
    const fixed = [
      ...test(0, false),
      ...edit(1, '/Users/demo/shop/a.ts'),
      ...test(2, false),
      ...edit(3, '/Users/demo/shop/a.ts'),
      ...test(4, false),
      ...edit(5, '/Users/demo/shop/a.ts'),
      ...test(6, false),
      ...edit(7, '/Users/demo/shop/a.ts'),
      ...test(8, true, 0),
    ];
    expect(detectStuck(fixed, working)).toEqual([]);
  });

  it('a runner that does not say how many: failing runs alone make the rounds', () => {
    const events = [0, 2, 4, 6, 8].flatMap((i) =>
      i === 8 ? test(i, false) : [...test(i, false), ...edit(i + 1, '/Users/demo/shop/a.ts')],
    );
    expect(loops(events)).toEqual([{ kind: 'test-loop', target: 'npm test', cycles: 4, since: at(0) }]);
  });

  it('an earlier passing run ends the count: the three rounds after it are not enough', () => {
    // Run 0 passed; runs 2, 4, 6, 8 failed with an edit before each: rounds 2→4, 4→6, 6→8.
    const events = [
      ...test(0, true, 0),
      ...edit(1, '/Users/demo/shop/a.ts'),
      ...test(2, false, 3),
      ...edit(3, '/Users/demo/shop/a.ts'),
      ...test(4, false, 3),
      ...edit(5, '/Users/demo/shop/a.ts'),
      ...test(6, false, 3),
      ...edit(7, '/Users/demo/shop/a.ts'),
      ...test(8, false, 3),
    ];
    expect(loops(events)).toEqual([]);
  });

  it('four failing runs with a change before each next one are three rounds: no loop yet', () => {
    const events = [
      ...test(0, false, 2),
      ...edit(1, '/Users/demo/shop/a.ts'),
      ...test(2, false, 2),
      ...edit(3, '/Users/demo/shop/a.ts'),
      ...test(4, false, 2),
      ...edit(5, '/Users/demo/shop/a.ts'),
      ...test(6, false, 2),
    ];
    expect(loops(events)).toEqual([]);
  });

  it('a run that exits cleanly but whose summary says 3 failed is a failing run', () => {
    // A runner piped through another command can end with 0 while its summary counts failures.
    const events = [0, 2, 4, 6, 8].flatMap((i) =>
      i === 8 ? test(i, true, 3) : [...test(i, true, 3), ...edit(i + 1, '/Users/demo/shop/a.ts')],
    );
    expect(detectStuck(events, working)).toEqual([
      { kind: 'test-loop', target: 'npm test', cycles: 4, failed: 3, since: at(0) },
    ]);
  });
});

describe('[BRM-TAKILMA] silent, and each agent on its own', () => {
  it('the summary says silent: the sign starts at the last event', () => {
    expect(detectStuck([], { state: 'silent', lastEventAt: T0 - 6 * MIN })).toEqual([
      { kind: 'silent', since: T0 - 6 * MIN },
    ]);
    expect(detectStuck([], working)).toEqual([]);
  });

  it("a subagent's failures are its own; the main conversation's success does not end them", () => {
    const events = [
      ...run(0, 'npm run lint', false, { agentId: 'a1' }),
      ...run(1, 'npm run lint', true),
      ...run(2, 'npm run lint', false, { agentId: 'a1' }),
      ...run(3, 'npm run lint', false, { agentId: 'a1' }),
    ];
    expect(detectStuck(events, working)).toEqual([
      { kind: 'repeated-failure', target: 'npm run lint', count: 3, since: at(0), agentId: 'a1' },
    ]);
  });
});
