// group: BRM-PLAN, BRM-TAHMIN, ENT-API
// Plan files and project plans (docs/09 §3–4, docs/18 §3). The reader runs on temporary folders;
// the service is driven with hand-made readings on the test clock. Expected steps, times and
// ranges are worked out by hand beside each check.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  type Draft,
  FixedClock,
  MAX_PLAN_LINE,
  MAX_PLAN_TEXT,
  type PlanStep,
  ProjectDetail,
  ProjectPlanReport,
  parsePlanFile,
  parsePlanText,
  SeqSource,
} from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { findPlanFiles, MAX_PLAN_FILE_BYTES, type PlanFiles, readPlanFiles } from '../src/plans/files.ts';
import { PlanService } from '../src/plans/service.ts';
import { type App, createApp } from '../src/server/app.ts';
import { projectId, resolveProject } from '../src/sessions/project.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/index.ts';
import type { Timers } from '../src/timers.ts';

const T0 = 1_795_176_000_000;
const S = 1000;
const MIN = 60 * S;
const PORT = 47321;
const TOKEN = 'p'.repeat(43);
const SHOP = projectId('/Users/demo/shop', 'linux');
const NOTES = projectId('/Users/demo/notes', 'linux');

// ---------------------------------------------------------------- the reader, on real folders

const made: string[] = [];
function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'plan-test-'));
  made.push(root);
  for (const [rel, text] of Object.entries(files)) {
    const full = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
}
afterAll(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

const step = (id: string, title: string, status: PlanStep['status'], parentId?: string): PlanStep => ({
  id,
  title,
  status,
  weight: 1,
  ...(parentId ? { parentId } : {}),
});

describe('[BRM-PLAN] plan files of a project (docs/09 §3.2)', () => {
  it('a project without plan files has none; a relative or network path is not looked at', () => {
    expect(findPlanFiles(folder({ 'README.md': '# Shop\n' }))).toBeUndefined();
    expect(findPlanFiles('shop')).toBeUndefined();
    expect(findPlanFiles('\\\\server\\share\\shop')).toBeUndefined();
    // The NT and long forms, in either slash and any case.
    for (const nt of ['\\??\\UNC\\server\\share\\shop', '/??/unc/server/share/shop', '//?/UNC/server/share/shop'])
      expect(findPlanFiles(nt)).toBeUndefined();
  });

  it('the root comes first: steps from the plan, states from the progress file', () => {
    const root = folder({
      'PLAN.md': '### A1 · Kurulum\n- **A1.1** Depo: tablo ve göç.\n- **A1.2** Uç: POST /refunds.\n',
      'ILERLEME.md': '- [x] A1.1 Depo\n- [ ] A1.2 Uç\n',
      'docs/PLAN.md': '- [ ] X1 Another plan\n',
    });
    const files = findPlanFiles(root);
    expect(files).toMatchObject({ dir: '', plan: 'PLAN.md', progress: 'ILERLEME.md' });
    // A1 has one work done and one not: it is under way
    expect(readPlanFiles(root, files as PlanFiles).steps).toEqual([
      step('A1', 'Kurulum', 'active'),
      step('A1.1', 'Depo', 'done', 'A1'),
      step('A1.2', 'Uç', 'pending', 'A1'),
    ]);
  });

  it('then docs/; a folder named like a plan file is not one', () => {
    const root = folder({ 'docs/ROADMAP.md': '- [x] R1 One\n- [ ] R2 Two\n' });
    fs.mkdirSync(path.join(root, 'PLAN.md'));
    const files = findPlanFiles(root);
    expect(files).toMatchObject({ dir: 'docs', plan: 'docs/ROADMAP.md' });
    expect(files?.progress).toBeUndefined();
    expect(readPlanFiles(root, files as PlanFiles).steps.map((s) => [s.id, s.status])).toEqual([
      ['R1', 'done'],
      ['R2', 'pending'],
    ]);
  });

  it('among spec folders the one changed last; a linked folder is not followed', () => {
    const root = folder({
      '.kiro/specs/login/tasks.md': '- [x] 1. Form\n- [ ] 2. Check\n',
      '.kiro/specs/refunds/tasks.md': '- [ ] 1. Table\n',
    });
    const at = (rel: string, ms: number) => fs.utimesSync(path.join(root, ...rel.split('/')), ms / 1000, ms / 1000);
    at('.kiro/specs/login/tasks.md', T0 - 60 * MIN);
    at('.kiro/specs/refunds/tasks.md', T0 - 5 * MIN);
    // A newer plan outside the project, linked in: it must not be read.
    const outside = folder({ 'tasks.md': '- [ ] 9. Elsewhere\n' });
    fs.utimesSync(path.join(outside, 'tasks.md'), T0 / 1000, T0 / 1000);
    fs.symlinkSync(outside, path.join(root, '.kiro', 'specs', 'zz-linked'), 'junction');
    const files = findPlanFiles(root);
    expect(files).toMatchObject({ dir: '.kiro/specs/refunds', plan: '.kiro/specs/refunds/tasks.md' });
    expect(readPlanFiles(root, files as PlanFiles).steps.map((s) => s.title)).toEqual(['Table']);
  });

  it('a hostile plan costs milliseconds, not minutes: the whole 512 KiB, line after line', () => {
    // Each shape as long as a line is read, repeated up to the size that is read. The old
    // expressions took 2.2 s for one heading of 3,200 characters, and grew with its cube (A4
    // audit, G1); the parser runs on the engine's only thread.
    const L = MAX_PLAN_LINE - 8;
    const shapes = [
      `# a${' '.repeat(L)}x`,
      `# ${' x'.repeat(L / 2)}`,
      `## ${'#'.repeat(L)} x`,
      '['.repeat(L),
      '[]('.repeat(L / 3),
      `- [ ] ${' '.repeat(L)}`,
      `- ${' '.repeat(L)}`,
      `- [ ] x${' '.repeat(L)}\u2028x`,
      `- **${'a'.repeat(L)}`,
      `- **A1**${' '.repeat(L)}\u2028x`,
      `| ${'a |'.repeat(L / 3)}`,
    ];
    for (const shape of shapes) {
      const text = `${shape}\n`.repeat(Math.ceil(MAX_PLAN_TEXT / (shape.length + 1)));
      for (const parse of [parsePlanFile, parsePlanText]) {
        const t = performance.now();
        parse(text);
        expect(performance.now() - t, `${parse.name}: ${shape.slice(0, 12)}`).toBeLessThan(1000);
      }
    }
  });

  it('a linked folder on the way is not followed: docs/, openspec/, .kiro/, .kiro/specs/, specs/', () => {
    // Outside the project, every plan the five links could reach.
    const outside = folder({
      'PLAN.md': '- [ ] 9. Elsewhere\n',
      'specs/one/tasks.md': '- [ ] 9. Elsewhere\n',
      'one/tasks.md': '- [ ] 9. Elsewhere\n',
    });
    for (const link of ['docs', 'openspec', '.kiro', '.kiro/specs', 'specs']) {
      const root = folder({});
      const parts = link.split('/');
      if (parts.length > 1) fs.mkdirSync(path.join(root, ...parts.slice(0, -1)), { recursive: true });
      fs.symlinkSync(outside, path.join(root, ...parts), 'junction');
      expect([link, findPlanFiles(root)]).toEqual([link, undefined]);
    }
    // A folder found as its own and swapped for a link before it is read is not read either.
    const root = folder({ 'docs/PLAN.md': '- [ ] D1 Here\n' });
    const files = findPlanFiles(root) as PlanFiles;
    expect(files).toMatchObject({ dir: 'docs', plan: 'docs/PLAN.md' });
    fs.rmSync(path.join(root, 'docs'), { recursive: true });
    fs.symlinkSync(outside, path.join(root, 'docs'), 'junction');
    expect(readPlanFiles(root, files).steps).toEqual([]);
  });

  it('a file too large to be a plan is passed over; reading changes nothing', () => {
    const root = folder({ 'PLAN.md': 'x'.repeat(MAX_PLAN_FILE_BYTES + 1), 'TODO.md': '- [ ] T1 Small\n' });
    const stat = (name: string) => fs.statSync(path.join(root, name));
    const before = [stat('PLAN.md').mtimeMs, stat('TODO.md').mtimeMs];
    const files = findPlanFiles(root);
    expect(files).toMatchObject({ dir: '', plan: 'TODO.md' });
    expect(readPlanFiles(root, files as PlanFiles).steps.map((s) => s.id)).toEqual(['T1']);
    expect([stat('PLAN.md').mtimeMs, stat('TODO.md').mtimeMs]).toEqual(before);
    expect(fs.readFileSync(path.join(root, 'TODO.md'), 'utf8')).toBe('- [ ] T1 Small\n');
  });

  it('the stamp follows the file: the same file, the same stamp', () => {
    const root = folder({ 'TODO.md': '- [ ] T1 Small\n' });
    const first = findPlanFiles(root)?.stamp;
    expect(findPlanFiles(root)?.stamp).toBe(first);
    fs.writeFileSync(path.join(root, 'TODO.md'), '- [x] T1 Small, done\n');
    expect(findPlanFiles(root)?.stamp).not.toBe(first);
  });
});

// ---------------------------------------------------------------- the service, on the test clock

/** One-shot timers on the test clock; `advance` runs what comes due, in time order. */
class TestTimers implements Timers {
  private seq = 0;
  private readonly tasks = new Map<number, { run: () => void; at: number }>();
  private readonly clock: FixedClock;
  constructor(clock: FixedClock) {
    this.clock = clock;
  }
  set(run: () => void, ms: number): unknown {
    this.seq += 1;
    this.tasks.set(this.seq, { run, at: this.clock.now() + ms });
    return this.seq;
  }
  clear(handle: unknown): void {
    this.tasks.delete(handle as number);
  }
  advance(ms: number): void {
    const end = this.clock.now() + ms;
    for (;;) {
      const first = [...this.tasks.entries()]
        .filter(([, t]) => t.at <= end)
        .sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!first) break;
      this.tasks.delete(first[0]);
      this.clock.set(Math.max(this.clock.now(), first[1].at));
      first[1].run();
    }
    this.clock.set(end);
  }
}

/** What the fake plan file says now; `undefined` files: the project has none. */
interface Disk {
  files: PlanFiles | undefined;
  steps: PlanStep[];
}

interface Rig {
  clock: FixedClock;
  timers: TestTimers;
  store: MemoryStore;
  tracker: SessionTracker;
  plans: PlanService;
  app: App;
  disk: Disk;
  finds: string[];
  send(sessionId: string, draft: Record<string, unknown>, channel?: string): void;
  /** Runs the timers due within `ms` and stores what they put in. */
  wait(ms: number): void;
}

const exists = (p: string) => p === '/Users/demo/shop/.git' || p === '/Users/demo/notes/.git';
const resolve = (cwd: string) => resolveProject(cwd, { exists, platform: 'linux' });

function rig(
  opts: { store?: MemoryStore; ids?: string; at?: number; skip?: (id: string) => boolean; disk?: Disk } = {},
): Rig {
  const clock = new FixedClock(opts.at ?? T0);
  const timers = new TestTimers(clock);
  const store = opts.store ?? new MemoryStore();
  const queued: Array<() => void> = [];
  const pipeline = new Pipeline({
    store,
    clock,
    ids: new SeqSource(opts.ids ?? 'E'),
    schedule: (run) => queued.push(run),
  });
  const tracker = new SessionTracker({
    store,
    clock,
    pricing: () => undefined,
    resolve,
    timers: { set: () => 0, clear: () => {} },
  });
  tracker.resume();
  tracker.attach(pipeline);
  const disk: Disk = opts.disk ?? { files: undefined, steps: [] };
  const finds: string[] = [];
  const plans = new PlanService({
    store,
    tracker,
    clock,
    timers,
    resolve,
    submit: (draft) => pipeline.submit({ draft }),
    find: (root) => {
      finds.push(root);
      return disk.files;
    },
    read: (_root, files) => ({ ...files, steps: disk.steps.map((s) => ({ ...s })), unreadable: [] }),
    readDelayMs: 0,
    ...(opts.skip ? { skip: opts.skip } : {}),
  });
  plans.attach(pipeline);
  const settle = () => {
    while (queued.length > 0) queued.shift()?.();
    tracker.flush();
  };
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, api: { store, tracker, plans } });
  return {
    clock,
    timers,
    store,
    tracker,
    plans,
    app,
    disk,
    finds,
    send: (sessionId, draft, channel = 'hook') => {
      pipeline.submit({ draft: { sessionId, agent: 'claude-code', channel, ...draft } as Draft, ts: clock.now() });
      settle();
    },
    wait: (ms) => {
      timers.advance(ms);
      settle();
    },
  };
}

const stamp = (s: string): PlanFiles => ({ dir: '', plan: 'PLAN.md', stamp: s });
const readings = (r: Rig) =>
  r.store
    .events({ kinds: ['plan.reported'] })
    .map((e) => (e.kind === 'plan.reported' ? [e.sessionId, e.channel, e.source, e.steps.map((s) => s.status)] : []));

describe('[BRM-PLAN] when the plan file is read, and what goes into the session', () => {
  it('at the start of a session, and again only when the file changed and says something new', () => {
    const r = rig({
      disk: { files: stamp('v1'), steps: [step('A1', 'One', 'pending'), step('A2', 'Two', 'pending')] },
    });
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    expect(readings(r)).toEqual([['s1', 'fs', 'plan-file', ['pending', 'pending']]]);
    // The turn ends with the file as it was: looked at, not reported.
    r.send('s1', { kind: 'turn.completed', backgroundTasks: 0 });
    r.wait(0);
    expect(r.finds).toHaveLength(2);
    // Touched but saying the same: not reported either.
    r.disk.files = stamp('v2');
    r.send('s1', { kind: 'turn.completed', backgroundTasks: 0 });
    r.wait(0);
    expect(readings(r)).toHaveLength(1);
    r.disk.files = stamp('v3');
    r.disk.steps = [step('A1', 'One', 'done'), step('A2', 'Two', 'pending')];
    r.send('s1', { kind: 'turn.completed', backgroundTasks: 0 });
    r.wait(0);
    expect(readings(r)).toEqual([
      ['s1', 'fs', 'plan-file', ['pending', 'pending']],
      ['s1', 'fs', 'plan-file', ['done', 'pending']],
    ]);
  });

  it('an edit of a plan file is a reason to look; an edit of another file is not', () => {
    const r = rig();
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    const edit = (id: string, file: string) => {
      r.send('s1', {
        kind: 'tool.started',
        toolUseId: id,
        tool: 'Edit',
        category: 'edit',
        target: file,
        paths: [file],
      });
      r.send('s1', { kind: 'tool.finished', toolUseId: id, tool: 'Edit', ok: true, interrupted: false });
      r.wait(0);
    };
    edit('e1', '/Users/demo/shop/src/cart.ts');
    expect(r.finds).toHaveLength(1);
    edit('e2', '/Users/demo/shop/PLAN.md');
    expect(r.finds).toEqual(['/Users/demo/shop', '/Users/demo/shop']);
  });

  it('a restart does not report the same plan again; a plan file that went away is said once', () => {
    const disk: Disk = { files: stamp('v1'), steps: [step('A1', 'One', 'pending')] };
    const first = rig({ disk });
    first.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    first.wait(0);
    expect(readings(first)).toHaveLength(1);

    const second = rig({ store: first.store, ids: 'F', at: T0 + 60 * MIN, disk });
    second.send('s2', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    second.wait(0);
    expect(second.finds).toHaveLength(1);
    expect(readings(second)).toHaveLength(1);

    disk.files = undefined;
    second.send('s2', { kind: 'turn.completed', backgroundTasks: 0 });
    second.wait(0);
    second.send('s2', { kind: 'turn.completed', backgroundTasks: 0 });
    second.wait(0);
    expect(readings(second)).toEqual([
      ['s1', 'fs', 'plan-file', ['pending']],
      ['s2', 'fs', 'plan-file', []],
    ]);
  });

  it('an imported log and the demo make nothing read', () => {
    const r = rig({ skip: (id) => id === 'demo', disk: { files: stamp('v1'), steps: [step('A1', 'One', 'pending')] } });
    r.send('old', { kind: 'session.started', source: 'import', cwd: '/Users/demo/shop' }, 'transcript');
    r.send('demo', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    expect(r.finds).toEqual([]);
    expect(readings(r)).toEqual([]);
  });
});

async function get(app: App, url: string) {
  const res = await app.fetch(
    new Request(`http://127.0.0.1:${PORT}${url}`, {
      headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
    }),
  );
  return { status: res.status, body: (await res.json()) as unknown };
}

describe('[BRM-TAHMIN] a project plan: each step costs the active time it was at hand', () => {
  it('a checklist step ticked at the end of a turn took the turn; the person’s wait is not on it', async () => {
    const r = rig({
      disk: { files: stamp('v1'), steps: [step('A1', 'One', 'pending'), step('A2', 'Two', 'pending')] },
    });
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    r.clock.set(T0 + 1 * S);
    r.send('s1', { kind: 'prompt.submitted', length: 2, preview: 'go' });
    r.clock.set(T0 + 2 * S);
    r.send('s1', { kind: 'tool.started', toolUseId: 'b1', tool: 'Bash', category: 'test', paths: [], shell: true });
    r.clock.set(T0 + 300 * S);
    r.send('s1', { kind: 'tool.finished', toolUseId: 'b1', tool: 'Bash', ok: true, interrupted: false });
    r.disk.files = stamp('v2');
    r.disk.steps = [step('A1', 'One', 'done'), step('A2', 'Two', 'pending')];
    r.clock.set(T0 + 301 * S);
    r.send('s1', { kind: 'turn.completed', backgroundTasks: 0 });
    r.wait(0);
    // The person reads for ten minutes: waiting is not working time.
    r.clock.set(T0 + 901 * S);

    const res = await get(r.app, `/api/v1/projects/${SHOP}/plan`);
    expect(res.status).toBe(200);
    const report = ProjectPlanReport.parse(res.body);
    // A1 was at hand from the first reading (T0) to the tick (T0 + 301 s), all of it active:
    // 1 s to the prompt, 1 s to the command, 298 s of the command, 1 s to the end of the turn.
    expect(report).toEqual({
      projectId: SHOP,
      plan: {
        source: 'plan-file',
        others: [],
        steps: [
          { ...step('A1', 'One', 'done'), activeMs: 301 * S, tokens: 0, startedAt: T0, doneAt: T0 + 301 * S },
          step('A2', 'Two', 'pending'),
        ],
        tracked: true,
        updatedAt: T0 + 301 * S,
      },
      progress: 0.5,
      // one finished step is not enough for a time estimate
      forecast: { ok: false, reason: 'too-early' },
      at: T0 + 901 * S,
    });
    const detail = await get(r.app, `/api/v1/projects/${SHOP}`);
    expect(ProjectDetail.parse(detail.body).plan).toEqual({ source: 'plan-file', steps: 2, done: 1, progress: 0.5 });
  });

  it('three finished to-do items give the time left for the fourth', async () => {
    const r = rig();
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    for (const [id, subject] of [
      ['1', 'Add the table'],
      ['2', 'Add the endpoint'],
      ['3', 'Write the tests'],
      ['4', 'Update the docs'],
    ] as const) {
      r.send('s1', { kind: 'task.created', taskId: id, subject });
    }
    r.clock.set(T0 + 1 * S);
    r.send('s1', { kind: 'tool.started', toolUseId: 'w1', tool: 'Bash', category: 'run', paths: [], shell: true });
    // While one long command runs, every minute is active: the items take 5, 6 and 7 minutes.
    const done = (id: string, subject: string, at: number) => {
      r.clock.set(at);
      r.send('s1', { kind: 'task.completed', taskId: id, subject });
    };
    done('1', 'Add the table', T0 + 5 * MIN);
    done('2', 'Add the endpoint', T0 + 11 * MIN);
    done('3', 'Write the tests', T0 + 18 * MIN);
    r.clock.set(T0 + 20 * MIN);
    r.send('s1', { kind: 'tool.finished', toolUseId: 'w1', tool: 'Bash', ok: true, interrupted: false });

    const report = ProjectPlanReport.parse((await get(r.app, `/api/v1/projects/${SHOP}/plan`)).body);
    expect(report.plan?.source).toBe('tasks');
    expect(report.plan?.steps.map((s) => [s.title, s.status, s.activeMs])).toEqual([
      ['Add the table', 'done', 5 * MIN],
      ['Add the endpoint', 'done', 6 * MIN],
      ['Write the tests', 'done', 7 * MIN],
      ['Update the docs', 'pending', undefined],
    ]);
    // Quartiles of 5, 6, 7 min: 5.5, 6 and 6.5 min per unit; one unit is left.
    expect(report.forecast).toEqual({
      ok: true,
      progress: 0.75,
      doneSteps: 3,
      totalSteps: 4,
      measuredSteps: 3,
      remainingActiveMs: { low: 5.5 * MIN, mid: 6 * MIN, high: 6.5 * MIN },
      confidence: 'low',
    });
    expect(report.progress).toBe(0.75);
  });

  it('worked out again as the active step grows, the forecast moves only by a tenth (docs/09 §1.5)', () => {
    const r = rig();
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    const report = (...statuses: PlanStep['status'][]) =>
      r.send('s1', {
        kind: 'plan.reported',
        source: 'mcp',
        steps: statuses.map((s, i) => step(`#${i + 1}`, `Step ${i + 1}`, s)),
      });
    report('active', 'pending', 'pending', 'pending');
    r.clock.set(T0 + 1 * S);
    // While one long command runs, every minute is active.
    r.send('s1', { kind: 'tool.started', toolUseId: 'w1', tool: 'Bash', category: 'run', paths: [], shell: true });
    r.clock.set(T0 + 5 * MIN);
    report('done', 'active', 'pending', 'pending');
    r.clock.set(T0 + 11 * MIN);
    report('done', 'done', 'active', 'pending');

    // A minute into the third step. Steps of 5 and 6 min: 5.25, 5.5 and 5.75 min a step. The third
    // has spent 1 / 5.5 of a step, so 2 − 1/5.5 steps are left: mid 5.5 · 2 − 1 = 10 min.
    r.clock.set(T0 + 12 * MIN);
    const first = r.plans.report(SHOP).forecast;
    expect(first).toMatchObject({ ok: true, doneSteps: 2, remainingActiveMs: { mid: expect.closeTo(10 * MIN, 3) } });
    // 31 s on, 91 s spent: 11 − 91/60 = 9.48 min, 5.2% less. The plan is worked out again (the
    // step's time grew) and the shown forecast stays.
    r.clock.set(T0 + 12 * MIN + 31 * S);
    const again = r.plans.report(SHOP);
    expect(again.plan?.steps[2]).toMatchObject({ status: 'active', activeMs: 91 * S });
    expect(again.forecast).toEqual(first);
    // At 14 min, 3 min spent: 11 − 3 = 8 min, a fifth less: it moves.
    r.clock.set(T0 + 14 * MIN);
    expect(r.plans.report(SHOP).forecast).toMatchObject({ remainingActiveMs: { mid: expect.closeTo(8 * MIN, 3) } });
    // A finished step shows at once, inside the 30 s: steps of 5, 6 and 3 min 10 s, median 5 min,
    // one step left.
    r.clock.set(T0 + 14 * MIN + 10 * S);
    report('done', 'done', 'done', 'active');
    expect(r.plans.report(SHOP).forecast).toMatchObject({
      ok: true,
      doneSteps: 3,
      remainingActiveMs: { low: 245 * S, mid: 300 * S, high: 330 * S },
    });
  });

  it('a project without a plan says so; an unknown project is not found', async () => {
    const r = rig();
    r.send('n1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/notes' });
    r.wait(0);
    const res = await get(r.app, `/api/v1/projects/${NOTES}/plan`);
    expect(ProjectPlanReport.parse(res.body)).toEqual({
      projectId: NOTES,
      forecast: { ok: false, reason: 'no-plan' },
      at: T0,
    });
    expect(ProjectDetail.parse((await get(r.app, `/api/v1/projects/${NOTES}`)).body).plan).toBeUndefined();
    expect((await get(r.app, '/api/v1/projects/nope/plan')).status).toBe(404);
  });

  it('the plan accepted in plan mode is listed without a time', async () => {
    const r = rig();
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.send('s1', {
      kind: 'plan.reported',
      source: 'plan-mode',
      steps: [step('#a', 'Add the table', 'pending'), step('#b', 'Add the endpoint', 'pending')],
    });
    const report = ProjectPlanReport.parse((await get(r.app, `/api/v1/projects/${SHOP}/plan`)).body);
    expect([report.plan?.source, report.plan?.tracked, report.forecast, report.progress]).toEqual([
      'plan-mode',
      false,
      { ok: false, reason: 'untracked' },
      0,
    ]);
  });
});

describe('[BRM-PLAN] listeners hear of plan changes', () => {
  it('at once on a step change, and every 30 s while a step is at work', () => {
    const r = rig({ disk: { files: stamp('v1'), steps: [step('A1', 'One', 'active'), step('A2', 'Two', 'pending')] } });
    const heard: string[] = [];
    r.plans.subscribe((id) => heard.push(id));
    r.send('s1', { kind: 'session.started', source: 'startup', cwd: '/Users/demo/shop' });
    r.wait(0);
    expect(heard).toEqual([SHOP]);
    r.plans.report(SHOP);
    r.clock.set(T0 + 20 * S);
    r.plans.tick();
    expect(heard).toHaveLength(1);
    r.clock.set(T0 + 31 * S);
    r.plans.tick();
    expect(heard).toEqual([SHOP, SHOP]);
    // Worked out again 31 s on: the session has been working since T0, all of it on A1.
    expect(r.plans.report(SHOP).plan?.steps[0]).toMatchObject({ id: 'A1', status: 'active', activeMs: 31 * S });
  });
});
