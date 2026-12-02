// The findings of each project and its scorecard (docs/11, docs/18 §4, decision 0025). After every
// scan the map gives (a full one, or an update from the watcher), the project is checked again: what
// the map's checks found, the sensitive files git tracks (G-02), the advisories of the exact package
// versions while the query is on (G-14, at most once a day), and the scorecard's gaps. What was kept
// is brought up to date by the lifecycle (`reconcile`) and written back; the scorecard's scores go
// into its history when they changed. Nothing here writes to the project or starts anything there:
// git runs only through `map/git.ts`, and a sensitive file is named, never opened.
import { claudeCodePromptLink } from '@seyir/adapters';
import {
  type Clock,
  type Finding,
  type FindingCore,
  type FindingsPage,
  type FindingsQuery,
  type Lang,
  type LensView,
  type MapNode,
  OfflineRegistry,
  type PlanStep,
  type ProjectMap,
  type Registry,
  type Scorecard,
  type Settings,
  type SettingsPatch,
  type SeyirEvent,
  type TaskDraft,
} from '@seyir/core';
import { gitRepo, type RepoFacts, type RepoReader, staleChanges } from '../map/git.ts';
import { lastTestRun, type MapEvents, type MapTarget } from '../map/service.ts';
import { findPlanFiles } from '../plans/files.ts';
import type { Logger } from '../runtime/log.ts';
import { errorCode } from '../runtime/log.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { Store } from '../store/store.ts';
import { systemTimers, type Timers } from '../timers.ts';
import { exactPackages, g02Findings, g14Findings, gitignoreEvidence } from './checks.ts';
import { compareFindings, reconcile } from './lifecycle.ts';
import { gapsOfCard, type ScorecardInputs, scorecardOf, securityLensOf } from './mapper-api.ts';
import { patchSettings, readSettings } from './settings.ts';
import { type PromptLinks, targetsFor, taskText } from './task.ts';

/** The prompt box of each agent's adapter (decision 0025); an agent without one gets copying only. */
export const PROMPT_LINKS: PromptLinks = { 'claude-code': claudeCodePromptLink };

/** The advisory query asks a project at most this often (decision 0025: once a day). */
export const ADVISORY_EVERY_MS = 24 * 60 * 60 * 1000;

const askedKey = (projectId: string) => `advisories.askedAt:${projectId}`;
const checkedKey = (projectId: string) => `findings.checkedAt:${projectId}`;
const truncatedKey = (projectId: string) => `findings.truncated:${projectId}`;
/** The settings this service keeps for a project: removed with the project's records (runtime/data.ts). */
export const findingsSettingKeys = (projectId: string): string[] => [
  askedKey(projectId),
  checkedKey(projectId),
  truncatedKey(projectId),
];

/** What the findings service needs of the maps. */
export interface FindingsMaps extends MapEvents {
  current(projectId: string): ProjectMap | undefined;
  target(projectId: string): MapTarget | undefined;
}

export interface FindingsServiceOptions {
  store: Store;
  clock: Clock;
  maps: FindingsMaps;
  /** Who last wrote a file: the session that closed a finding (the heat service). */
  heat?: { lastWriter(projectId: string, rels: readonly string[]): string | undefined };
  /** The project's declared plan (the plan service). */
  plans?: { report(projectId: string): { plan?: unknown } };
  /** What git says of a repository; `gitRepo()` by default. */
  git?: RepoReader;
  /** The registry for the switch: the advisory query only while it is on; offline by default. */
  registry?: (online: boolean) => Registry;
  /** A folder's own task names, for the tests lens's last run. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** Whether a root has a plan file (`findPlanFiles` by default). */
  planFiles?: (root: string) => unknown;
  /** Each agent's prompt box (`PROMPT_LINKS` by default). */
  links?: PromptLinks;
  /** The scorecard and its gaps; the mapper's by default. */
  card?: ScorecardSource;
  timers?: Timers;
  /** Wait after a map change before checking (1 s): a burst of updates costs one check. */
  delayMs?: number;
  log?: Logger;
  /** Told the settings after every patch (the budget brake reads its thresholds again). */
  onSettings?: (after: Settings) => void;
  onError?: (err: unknown) => void;
}

/** Where the scorecard comes from: the mapper's `scorecard` and `gapsOf`. */
export interface ScorecardSource {
  scorecard(map: ProjectMap, inputs: ScorecardInputs): Scorecard | undefined;
  gapsOf(card: Scorecard): FindingCore[];
}

const MAPPER_CARD: ScorecardSource = { scorecard: scorecardOf, gapsOf: gapsOfCard };

/** Why a change asked for could not be made. */
export type ChangeRefusal = 'not-found' | 'ambiguous' | 'safeguard' | 'resolved' | 'not-dismissed';
export type FindingChange = { ok: true; finding: Finding } | { ok: false; why: ChangeRefusal };

interface State {
  timer: unknown;
  /** A check waits for its timer; `afterScan` when it follows a scan. */
  waiting: boolean;
  afterScan: boolean;
  running: Promise<void> | undefined;
  /** The last scorecard of this run, without its history. */
  card: Scorecard | undefined;
  /** The root holds no repository git may open (none, a link, or one the vetting refused). */
  noGit: boolean;
  /** Packages the advisory query could not ask about: no exact version. */
  ranged: number;
  checked: boolean;
}

const severityOrder = (a: Finding, b: Finding) => compareFindings(a, b);

/** A plan reading's steps and their states, to see whether one changed. */
const statusesOf = (steps: readonly PlanStep[]): string =>
  JSON.stringify(steps.map((s) => [s.id, s.status]).sort((a, b) => (String(a[0]) < String(b[0]) ? -1 : 1)));

export class FindingsService {
  private readonly opts: FindingsServiceOptions;
  private readonly timers: Timers;
  private readonly git: RepoReader;
  private readonly states = new Map<string, State>();
  private readonly listeners = new Set<(projectId: string) => void>();
  private readonly onError: (err: unknown) => void;
  private closed = false;

  constructor(opts: FindingsServiceOptions) {
    this.opts = opts;
    this.timers = opts.timers ?? systemTimers;
    this.git = opts.git ?? gitRepo();
    this.onError = opts.onError ?? (() => {});
  }

  /** Checks each project again after its map changed; returns the unsubscribe function. */
  attach(): () => void {
    return this.opts.maps.subscribe((e) => {
      if (e.type === 'map.changed') this.schedule(e.projectId, true);
    });
  }

  /** Hears the project of each check that stored its findings; returns the unsubscribe function. */
  subscribe(fn: (projectId: string) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** A check after the delay; one already waiting takes this one in. */
  schedule(projectId: string, afterScan: boolean): void {
    if (this.closed) return;
    const st = this.state(projectId);
    st.afterScan ||= afterScan;
    if (st.waiting) return;
    st.waiting = true;
    st.timer = this.timers.set(() => {
      st.timer = undefined;
      st.waiting = false;
      const after = st.afterScan;
      st.afterScan = false;
      void this.check(projectId, after);
    }, this.opts.delayMs ?? 1000);
  }

  /** Checks the project now, after the check running, if any. */
  async check(projectId: string, afterScan = true): Promise<void> {
    const st = this.state(projectId);
    while (st.running) await st.running;
    if (this.closed) return;
    const run = this.run(projectId, afterScan).catch((err) => this.onError(err));
    st.running = run;
    try {
      await run;
    } finally {
      if (st.running === run) st.running = undefined;
    }
  }

  /** Resolves once no check waits or runs for the project (tests, routes). */
  async idle(projectId: string): Promise<void> {
    const st = this.states.get(projectId);
    while (st && (st.waiting || st.running)) {
      if (st.running) await st.running;
      else await new Promise((resolve) => setTimeout(resolve, 5));
    }
  }

  /** Checks the project once in this run before answering about it: a stored map was never checked here. */
  async ensure(projectId: string): Promise<void> {
    const st = this.state(projectId);
    if (st.checked) return;
    await this.check(projectId, false);
  }

  dispose(): void {
    this.closed = true;
    for (const st of this.states.values()) {
      this.timers.clear(st.timer);
      st.timer = undefined;
      st.waiting = false;
    }
  }

  // --- Reading --------------------------------------------------------------------------------

  /** The project's findings, filtered, most severe first (docs/11 §5). */
  list(projectId: string, q: FindingsQuery = {}): FindingsPage {
    const items = this.opts.store
      .findings(projectId)
      .filter(
        (f) =>
          (q.state === undefined || f.state === q.state) &&
          (q.rule === undefined || f.rule === q.rule) &&
          (q.kind === undefined || f.kind === q.kind),
      )
      .sort(severityOrder);
    const truncated = this.opts.store.getSetting(truncatedKey(projectId)) === true;
    return { items, total: items.length, ...(truncated ? { truncated: true as const } : {}) };
  }

  /** Whether the project was ever checked (kept across runs). */
  checked(projectId: string): boolean {
    return typeof this.opts.store.getSetting(checkedKey(projectId)) === 'number';
  }

  /** The open findings about a map item: it is among their items, or it is the file of their evidence. */
  forNode(projectId: string, node: MapNode): Finding[] | undefined {
    if (!this.checked(projectId)) return undefined;
    return this.opts.store
      .findings(projectId)
      .filter(
        (f) =>
          f.state === 'open' &&
          (f.nodes.includes(node.id) || (node.kind === 'file' && f.evidence.some((e) => e.path === node.path))),
      )
      .sort(severityOrder);
  }

  /** The security lens from the kept findings (decision 0025). */
  securityLens(projectId: string, map: ProjectMap): LensView {
    const st = this.states.get(projectId);
    // Not checked in this run yet (a map kept from before): check it, so the next view knows git.
    if (!st?.checked) this.schedule(projectId, false);
    const outbound = readSettings(this.opts.store).outbound.advisories;
    const view = securityLensOf(map, this.opts.store.findings(projectId), {
      outbound,
      ...(st?.noGit ? { noGit: true } : {}),
    });
    // The packages without an exact version are the engine's to count (decision 0025).
    if (view.lens !== 'security' || !('areas' in view) || !outbound || !st || st.ranged === 0) return view;
    return {
      ...view,
      areas: view.areas.map((a) =>
        a.id === 'dependencies'
          ? {
              ...a,
              notChecked: [...a.notChecked, { rule: 'G-14' as const, why: 'no-version' as const, count: st.ranged }],
            }
          : a,
      ),
    };
  }

  /** The scorecard with its history; undefined while the project has no map or the mapper no scorecard. */
  async scorecard(projectId: string): Promise<Scorecard | undefined> {
    await this.ensure(projectId);
    const card = this.states.get(projectId)?.card;
    return card ? { ...card, history: this.opts.store.scoreHistory(projectId) } : undefined;
  }

  // --- Changing -------------------------------------------------------------------------------

  private one(id: string, projectId?: string): { projectId: string; finding: Finding } | ChangeRefusal {
    const rows = this.opts.store.findingsById(id).filter((r) => projectId === undefined || r.projectId === projectId);
    if (rows.length === 0) return 'not-found';
    if (rows.length > 1) return 'ambiguous';
    return rows[0] as { projectId: string; finding: Finding };
  }

  /** Closed by the person with a reason; a safeguard or a resolved finding is not (`409`). */
  dismiss(id: string, reason: string, projectId?: string): FindingChange {
    const row = this.one(id, projectId);
    if (typeof row === 'string') return { ok: false, why: row };
    const f = row.finding;
    if (f.kind === 'safeguard') return { ok: false, why: 'safeguard' };
    if (f.state === 'resolved') return { ok: false, why: 'resolved' };
    const next: Finding = { ...f, state: 'dismissed', dismissed: { at: this.opts.clock.now(), reason } };
    this.opts.store.putFinding(row.projectId, next);
    this.changed('finding-dismissed', row.projectId, f.id);
    return { ok: true, finding: next };
  }

  /** A dismissal undone: the finding is open again. */
  reopen(id: string, projectId?: string): FindingChange {
    const row = this.one(id, projectId);
    if (typeof row === 'string') return { ok: false, why: row };
    const { dismissed: _dismissed, ...rest } = row.finding;
    if (row.finding.state !== 'dismissed') return { ok: false, why: 'not-dismissed' };
    const next: Finding = { ...rest, state: 'open' };
    this.opts.store.putFinding(row.projectId, next);
    this.changed('finding-reopened', row.projectId, rest.id);
    return { ok: true, finding: next };
  }

  /**
   * One log line for a change any holder of the token can make, the agent too (decision 0026): the
   * token file is readable by every process of the user, so a second token would be no boundary;
   * the change is made visible instead. The project and the finding, never the reason given.
   */
  private changed(msg: 'finding-dismissed' | 'finding-reopened', project: string, finding: string): void {
    this.opts.log?.({ level: 'info', msg, project, finding });
  }

  /** The task text of these findings went out (copied, or written to a prompt box). */
  markSent(projectId: string, ids: readonly string[]): { ok: true; items: Finding[] } | { ok: false; missing: string } {
    const byId = new Map(this.opts.store.findings(projectId).map((f) => [f.id, f]));
    const unique = [...new Set(ids)];
    const missing = unique.find((id) => !byId.has(id));
    if (missing !== undefined) return { ok: false, missing };
    const at = this.opts.clock.now();
    const items = unique.map((id) => {
      const next: Finding = { ...(byId.get(id) as Finding), sent: { at } };
      this.opts.store.putFinding(projectId, next);
      return next;
    });
    return { ok: true, items };
  }

  /** A task text of up to five findings and where it can be written; nothing is sent. */
  draft(
    projectId: string,
    ids: readonly string[],
    lang: Lang,
  ): { ok: true; draft: TaskDraft } | { ok: false; missing: string } {
    const byId = new Map(this.opts.store.findings(projectId).map((f) => [f.id, f]));
    const unique = [...new Set(ids)];
    const missing = unique.find((id) => !byId.has(id));
    if (missing !== undefined) return { ok: false, missing };
    const list = unique.map((id) => byId.get(id) as Finding);
    const agents = this.opts.store.projectStats(projectId).agents;
    return {
      ok: true,
      draft: { text: taskText(list, lang), ids: unique, targets: targetsFor(agents, this.opts.links ?? PROMPT_LINKS) },
    };
  }

  settings(): Settings {
    return readSettings(this.opts.store);
  }

  /**
   * Writes the patch; each switch it changed is one log line, its key and new value (decision 0026).
   * A guard level is one line per rule; the budget list and the checkpoint switch one line each, the
   * budget by its count only (decision 0031).
   */
  patchSettings(patch: SettingsPatch): Settings {
    const before = readSettings(this.opts.store);
    const after = patchSettings(this.opts.store, patch);
    const changed = (setting: string, value: boolean | string | number) =>
      this.opts.log?.({ level: 'info', msg: 'setting-changed', setting, value });
    for (const key of Object.keys(after.outbound) as Array<keyof Settings['outbound']>)
      if (after.outbound[key] !== before.outbound[key]) changed(`outbound.${key}`, after.outbound[key]);
    for (const rule of Object.keys(after.guard.levels) as Array<keyof Settings['guard']['levels']>)
      if (after.guard.levels[rule] !== before.guard.levels[rule]) changed(`guard.${rule}`, after.guard.levels[rule]);
    if (after.guard.publishBranches.join('\n') !== before.guard.publishBranches.join('\n'))
      changed('guard.publishBranches', after.guard.publishBranches.length);
    if (JSON.stringify(after.budget) !== JSON.stringify(before.budget))
      changed('budget.thresholds', after.budget.thresholds.length);
    if (after.checkpoints.auto !== before.checkpoints.auto) changed('checkpoints.auto', after.checkpoints.auto);
    try {
      this.opts.onSettings?.(after);
    } catch (err) {
      this.opts.onError?.(err);
    }
    return after;
  }

  // --- The check ------------------------------------------------------------------------------

  private state(projectId: string): State {
    let st = this.states.get(projectId);
    if (!st) {
      st = {
        timer: undefined,
        waiting: false,
        afterScan: false,
        running: undefined,
        card: undefined,
        noGit: false,
        ranged: 0,
        checked: false,
      };
      this.states.set(projectId, st);
    }
    return st;
  }

  private registryFor(online: boolean): Registry {
    return this.opts.registry?.(online) ?? new OfflineRegistry();
  }

  private async run(projectId: string, afterScan: boolean): Promise<void> {
    const { store, clock } = this.opts;
    const map = this.opts.maps.current(projectId);
    const target = this.opts.maps.target(projectId);
    if (!map || !target) return;
    const st = this.state(projectId);
    const now = clock.now();

    // Everything read from the disk, git and the registry first; then the store, in one go.
    let facts: RepoFacts | undefined;
    try {
      facts = await this.git.read(target.root);
    } catch {
      facts = undefined;
    }
    const fresh: FindingCore[] = (map.findings ?? []).filter((f) => f.rule !== 'G-02' && f.rule !== 'G-14');
    let g02 = false;
    if (!facts) {
      // No repository: no G-02 finding, and the lens says why (decision 0025).
      g02 = true;
    } else if (facts.tracked) {
      g02 = true;
      fresh.push(...g02Findings(map, facts.tracked, await gitignoreEvidence(target.root)));
    }

    const outbound = readSettings(store).outbound.advisories;
    const { asked, ranged } = exactPackages(map);
    let g14 = false;
    const askedAt = store.getSetting(askedKey(projectId));
    const due = typeof askedAt !== 'number' || now - askedAt >= ADVISORY_EVERY_MS || askedAt > now;
    // Built only while the switch is on; an offline registry knows nothing, so it is not asked.
    const registry = outbound && afterScan && due ? this.registryFor(true) : undefined;
    if (registry?.online) {
      // The attempt counts, not its outcome: a query that timed out, failed or was refused (too
      // large, the wrong shape) waits a day too, so a failing registry is not asked after every scan.
      store.setSetting(askedKey(projectId), now);
      try {
        if (asked.length > 0) {
          const found = await registry.advisories(asked.map((p) => p.ref));
          fresh.push(...g14Findings(asked, found, now));
        }
        g14 = true;
      } catch (err) {
        // G-14 stays uncovered: what the last good query found is kept as it is, and this one claims
        // nothing, not even "no known advisory".
        this.opts.log?.({ level: 'warn', msg: 'advisories-failed', code: errorCode(err) });
      }
    }

    let stale: number | undefined;
    const lastCommit = facts?.commits?.[0];
    if (facts?.head && lastCommit) {
      const files = map.nodes.flatMap((n) =>
        n.kind === 'file' && n.path !== undefined && n.facts.sensitive !== true ? [n.path] : [],
      );
      stale = await staleChanges({ root: target.root, files, head: facts.head, lastCommitAt: lastCommit.at, now });
    }
    if (this.closed) return;

    // While outside requests are off there are no G-14 findings (decision 0025).
    const stored = store.findings(projectId).filter((f) => outbound || f.rule !== 'G-14');
    const closer = (f: Finding) => this.opts.heat?.lastWriter(projectId, [...new Set(f.evidence.map((e) => e.path))]);
    // The map's own checks ran with this scan; the scorecard's gaps are reconciled after it.
    const covered = (rule: string) => (rule === 'G-02' ? g02 : rule === 'G-14' ? g14 : !rule.startsWith('KR-'));
    // A map cut short (`coverage.truncated`) only says a finding is gone where it reached: one with an
    // evidence file the map lacks stays as it is. G-02 is git's whole listing, not the map's.
    const reached = map.coverage.truncated
      ? new Set(map.nodes.flatMap((n) => (n.kind === 'file' && n.path !== undefined ? [n.path] : [])))
      : undefined;
    const canResolve = (f: Finding) => !reached || f.rule === 'G-02' || f.evidence.every((e) => reached.has(e.path));
    const first = reconcile({ stored, fresh, covered, now, closer, canResolve });

    let card: Scorecard | undefined;
    try {
      card = (this.opts.card ?? MAPPER_CARD).scorecard(
        map,
        this.inputs(projectId, target.root, now, first.findings, facts, stale),
      );
    } catch (err) {
      this.onError(err);
    }
    const second = card
      ? reconcile({
          stored: first.findings,
          fresh: (this.opts.card ?? MAPPER_CARD).gapsOf(card),
          covered: (rule) => rule.startsWith('KR-'),
          now,
          closer,
          canResolve,
        })
      : first;

    store.replaceFindings(projectId, second.findings);
    store.setSetting(truncatedKey(projectId), first.truncated || second.truncated);
    store.setSetting(checkedKey(projectId), now);
    st.noGit = facts === undefined;
    st.ranged = ranged;
    st.checked = true;
    if (card) {
      st.card = card;
      const scores = card.categories.map((c) => c.score);
      const last = store.scoreHistory(projectId).at(-1);
      if (!last || JSON.stringify(last.scores) !== JSON.stringify(scores))
        store.addScorePoint(projectId, { at: now, scores });
    }
    for (const fn of [...this.listeners]) {
      try {
        fn(projectId);
      } catch (err) {
        this.onError(err);
      }
    }
  }

  /** What only the engine knows: git, the latest session, the last test run, the plan. */
  private inputs(
    projectId: string,
    root: string,
    now: number,
    findings: readonly Finding[],
    facts: RepoFacts | undefined,
    stale: number | undefined,
  ): ScorecardInputs {
    const { store } = this.opts;
    const latest = store.sessions({ projectId, limit: 1 })[0];
    const lastRun = lastTestRun(store, projectId, this.opts.tasks);
    let declared = false;
    try {
      declared = this.opts.plans?.report(projectId).plan !== undefined;
    } catch (err) {
      this.onError(err);
    }
    const hasPlan = declared || (this.opts.planFiles ?? findPlanFiles)(root) !== undefined;
    return {
      projectId,
      at: now,
      findings,
      // Commits that could not be read are not "none": the git criteria then do not apply.
      ...(facts?.commits
        ? { git: { commits: facts.commits, ...(stale === undefined ? {} : { staleChanges: stale }) } }
        : {}),
      ...(latest ? { latestSessionId: latest.id } : {}),
      ...(lastRun ? { lastRun } : {}),
      ...(hasPlan ? { plan: { changedInLatestSession: latest ? this.planChanged(projectId, latest.id) : false } } : {}),
    };
  }

  /**
   * Whether a step's state changed in the latest session (KR-I2): it reported a step or finished a
   * task, or a plan reading whose states differ from the one before it (a first reading counts).
   */
  private planChanged(projectId: string, sessionId: string): boolean {
    const { store } = this.opts;
    const kinds = ['plan.reported', 'plan.step', 'task.completed'];
    const events = store.events({ sessionId, kinds });
    if (events.some((e) => e.kind === 'plan.step' || e.kind === 'task.completed')) return true;
    const reports = events.filter(
      (e): e is Extract<SeyirEvent, { kind: 'plan.reported' }> => e.kind === 'plan.reported',
    );
    if (reports.length === 0) return false;
    let before: string | undefined;
    for (const s of store.sessions({ projectId, limit: 6 }).slice(1)) {
      const earlier = store
        .events({ sessionId: s.id, kinds: ['plan.reported'] })
        .filter((e): e is Extract<SeyirEvent, { kind: 'plan.reported' }> => e.kind === 'plan.reported')
        .at(-1);
      if (earlier) {
        before = statusesOf(earlier.steps);
        break;
      }
    }
    for (const r of reports) {
      const now = statusesOf(r.steps);
      if (before === undefined || now !== before) return true;
      before = now;
    }
    return false;
  }
}
