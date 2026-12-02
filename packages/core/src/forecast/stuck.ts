// Signs that the agent may be going round in circles (docs/09 §7). They are prompts to look,
// never verdicts: the interface says "may be". Pure: the caller passes the events and the
// session's summary; nothing here reads a clock. Moved from reference/src/forecast.ts (A4.5) and
// extended with `test-loop`; calls are read per agent, so a subagent's loop is its own.
import type { SeyirEvent, ToolCategory } from '../events/schema.ts';
import type { SessionSummary } from '../session/schema.ts';

export const STUCK_KINDS = ['repeated-failure', 'edit-loop', 'silent', 'test-loop'] as const;
export type StuckKind = (typeof STUCK_KINDS)[number];

export type StuckSignal =
  | {
      kind: 'repeated-failure';
      /** The command, as stored: already short and filtered. */
      target: string;
      count: number;
      /** The first failure of the streak. */
      since: number;
      agentId?: string;
    }
  | { kind: 'edit-loop'; target: string; count: number; since: number; agentId?: string }
  | { kind: 'silent'; since: number }
  | {
      kind: 'test-loop';
      target: string;
      /** Test run, edit, test run: how many times round. */
      cycles: number;
      /** Failed tests in the last run, when the runner's summary said. */
      failed?: number;
      since: number;
      agentId?: string;
    };

export interface StuckOptions {
  /** Failures of one command with no success of it in between (3). */
  failures?: number;
  /** Edits of one file… (6) */
  edits?: number;
  /** …among this many of the latest tool calls (20). */
  editWindow?: number;
  /** Rounds of test run, edit, test run with no fewer failures (4). */
  cycles?: number;
}

/** Only this many of an agent's latest calls are looked at: every sign lives in the recent past. */
const RECENT_CALLS = 200;

interface Call {
  ts: number;
  tool: string;
  category: ToolCategory;
  target?: string;
  paths: readonly string[];
  shell: boolean;
  agentId?: string;
  /** Absent while the call runs. */
  ok?: boolean;
  interrupted: boolean;
  failedTests?: number;
}

const CHANGES: ReadonlySet<ToolCategory> = new Set(['edit', 'create']);
const SHELLS: ReadonlySet<string> = new Set(['Bash', 'PowerShell']);

/** Each tool call once, started and finished joined, per agent and in start order. */
function callsByAgent(events: readonly SeyirEvent[]): Map<string, Call[]> {
  const calls = new Map<string, Call>();
  for (const e of events) {
    if (e.kind === 'tool.started' && !calls.has(e.toolUseId)) {
      calls.set(e.toolUseId, {
        ts: e.ts,
        tool: e.tool,
        category: e.category,
        ...(e.target ? { target: e.target } : {}),
        paths: e.paths,
        shell: e.shell === true || SHELLS.has(e.tool),
        ...(e.agentId ? { agentId: e.agentId } : {}),
        interrupted: false,
      });
    }
  }
  for (const e of events) {
    if (e.kind !== 'tool.finished') continue;
    const call = calls.get(e.toolUseId);
    if (!call) continue;
    call.ok = e.ok;
    call.interrupted = e.interrupted;
    if (e.testSummary) call.failedTests = e.testSummary.failed;
  }
  const byAgent = new Map<string, Call[]>();
  for (const call of calls.values()) {
    const key = call.agentId ?? '';
    byAgent.set(key, [...(byAgent.get(key) ?? []), call]);
  }
  for (const [key, list] of byAgent) byAgent.set(key, list.sort((a, b) => a.ts - b.ts).slice(-RECENT_CALLS));
  return byAgent;
}

const agentOf = (agentId: string): { agentId?: string } => (agentId === '' ? {} : { agentId });

/** The latest shell command failed again, with no success of it since its first failure. */
function repeatedFailure(calls: readonly Call[], agentId: string, min: number): StuckSignal[] {
  const shell = calls.filter((c) => c.shell && c.target && c.ok !== undefined && !c.interrupted);
  const last = shell[shell.length - 1];
  if (!last?.target || last.ok) return [];
  let count = 0;
  let since = last.ts;
  for (let i = shell.length - 1; i >= 0; i--) {
    const c = shell[i];
    if (!c || c.target !== last.target) continue;
    if (c.ok) break;
    count += 1;
    since = c.ts;
  }
  return count >= min ? [{ kind: 'repeated-failure', target: last.target, count, since, ...agentOf(agentId) }] : [];
}

/** A file changed `min` times or more among the latest calls. */
function editLoop(calls: readonly Call[], agentId: string, min: number, window: number): StuckSignal[] {
  const seen = new Map<string, { count: number; since: number }>();
  for (const c of calls.slice(-window)) {
    if (!CHANGES.has(c.category)) continue;
    const files = new Set(c.paths.length > 0 ? c.paths : c.target ? [c.target] : []);
    for (const f of files) {
      const s = seen.get(f);
      seen.set(f, s ? { count: s.count + 1, since: s.since } : { count: 1, since: c.ts });
    }
  }
  return [...seen]
    .filter(([, s]) => s.count >= min)
    .map(
      ([target, s]): StuckSignal => ({
        kind: 'edit-loop',
        target,
        count: s.count,
        since: s.since,
        ...agentOf(agentId),
      }),
    );
}

const failedRun = (c: Call): boolean => c.ok === false || (c.failedTests ?? 0) > 0;

/**
 * Test runs that kept failing with a change in between each, and no fewer failed tests from one
 * to the next when the runner said how many (docs/09 §7). Read back from the latest run.
 */
function testLoop(calls: readonly Call[], agentId: string, min: number): StuckSignal[] {
  const runs = calls
    .map((c, i) => ({ c, i }))
    .filter(({ c }) => c.category === 'test' && c.ok !== undefined && !c.interrupted);
  const latest = runs[runs.length - 1];
  if (!latest || !failedRun(latest.c)) return [];
  let first = latest;
  let cycles = 0;
  for (let k = runs.length - 2; k >= 0; k--) {
    const earlier = runs[k];
    if (!earlier || !failedRun(earlier.c)) break;
    const changed = calls.slice(earlier.i + 1, first.i).some((c) => CHANGES.has(c.category));
    if (!changed) break;
    const before = earlier.c.failedTests;
    const after = first.c.failedTests;
    if (before !== undefined && after !== undefined && after < before) break;
    cycles += 1;
    first = earlier;
  }
  if (cycles < min) return [];
  return [
    {
      kind: 'test-loop',
      target: latest.c.target ?? latest.c.tool,
      cycles,
      ...(latest.c.failedTests === undefined ? {} : { failed: latest.c.failedTests }),
      since: first.c.ts,
      ...agentOf(agentId),
    },
  ];
}

/**
 * The signs that hold now (docs/09 §7): a command failing again and again, a file changed again
 * and again, a test loop that does not get better, and silence (the summary's own `silent`).
 */
export function detectStuck(
  events: readonly SeyirEvent[],
  summary: Pick<SessionSummary, 'state' | 'lastEventAt'>,
  opts: StuckOptions = {},
): StuckSignal[] {
  const out: StuckSignal[] = [];
  for (const [agentId, calls] of callsByAgent(events)) {
    out.push(
      ...repeatedFailure(calls, agentId, opts.failures ?? 3),
      ...editLoop(calls, agentId, opts.edits ?? 6, opts.editWindow ?? 20),
      ...testLoop(calls, agentId, opts.cycles ?? 4),
    );
  }
  if (summary.state === 'silent') out.push({ kind: 'silent', since: summary.lastEventAt });
  return out;
}
