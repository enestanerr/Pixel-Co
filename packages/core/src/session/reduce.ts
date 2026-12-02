// Session reducer and state machine (docs/07 §1–3), active time (docs/09 §2) and activity
// phase (docs/08 §5). Pure: the caller passes `now`; nothing here reads a clock.
import { classifyCommand } from '../classify/classify.ts';
import type { Channel, EventOf, SeyirEvent, ToolCategory } from '../events/index.ts';
import { noPricing, type Pricing } from '../usage/price.ts';
import { contextFill, countedRequests, usageTotals } from '../usage/usage.ts';
import type { CurrentTool, Phase, SessionState, SessionSummary, SubagentNode } from './schema.ts';

export interface ReduceOptions {
  projectId?: string;
  pricing?: Pricing;
  /** `working` turns `silent` after this long without events (5 min)… */
  silentMs?: number;
  /** …or this long while a tool is running (15 min). */
  silentToolMs?: number;
  /** A session that never sent `session.ended` counts as ended after this long (30 min). */
  endAfterMs?: number;
  /** Gaps longer than this count only this much active time (2 min). */
  idleMs?: number;
  /** Window for `connection` (10 min). */
  connectionMs?: number;
  /**
   * Told of every stretch of active time, in time order: it starts at `from` and lasts `ms`. The
   * plan uses it to put a session's work on the step at hand (docs/09 §3.3).
   */
  onActive?: (from: number, ms: number) => void;
}

const MINUTE = 60_000;

/** States in which time is not active time (docs/09 §2). */
const WAITING: ReadonlySet<SessionState> = new Set(['waiting-permission', 'waiting-user', 'failed', 'ended']);

/** Events that may move a session out of `waiting-permission` (docs/07 §2). */
const LEAVES_PERMISSION: ReadonlySet<string> = new Set([
  'tool.started',
  'tool.finished',
  'permission.denied',
  'prompt.submitted',
  'turn.completed',
  'turn.failed',
  'session.started',
  'session.ended',
]);

const PERMISSION_NOTICES: ReadonlySet<string> = new Set(['permission_prompt', 'agent_needs_input']);

export function orderEvents(events: readonly SeyirEvent[]): SeyirEvent[] {
  return [...events].sort((a, b) => a.ts - b.ts || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

const SAVING = new Set(['cmd.git-stage', 'cmd.git-commit', 'cmd.git-push', 'cmd.git-force-push']);

export function phaseOf(recent: readonly SeyirEvent[]): Phase {
  const starts = recent.filter((e): e is EventOf<'tool.started'> => e.kind === 'tool.started').slice(-12);
  if (starts.length === 0) return 'idle';
  const failures = recent.filter((e) => e.kind === 'tool.finished' && !e.ok).length;
  const count = (...c: ToolCategory[]) => starts.filter((e) => c.includes(e.category)).length;
  const tests = count('test');
  const edits = count('edit', 'create');
  if (tests >= 2 && failures >= 2 && edits >= 1) return 'fixing';
  if (tests >= 2) return 'testing';
  // Saving is staging, committing and pushing; looking at the history (status, diff, log) is not.
  const saves = starts.filter((e) => e.category === 'vcs' && SAVING.has(classifyCommand(e.target ?? '').key)).length;
  if (saves >= 2 && edits === 0) return 'shipping';
  if (edits >= 3) return 'building';
  return count('read', 'search', 'web') >= starts.length / 2 ? 'exploring' : 'building';
}

/** Events from the twelfth-last tool start on: the window `phaseOf` looks at. */
function recentWindow(ordered: readonly SeyirEvent[]): SeyirEvent[] {
  let seen = 0;
  for (let i = ordered.length - 1; i >= 0; i--) {
    if (ordered[i]?.kind === 'tool.started' && ++seen === 12) return ordered.slice(i);
  }
  return [...ordered];
}

const asCurrent = (e: EventOf<'tool.started'>): CurrentTool => ({
  toolUseId: e.toolUseId,
  tool: e.tool,
  category: e.category,
  ...(e.target === undefined ? {} : { target: e.target }),
  startedAt: e.ts,
  ...(e.agentId === undefined ? {} : { agentId: e.agentId }),
});

export function reduceSession(events: readonly SeyirEvent[], now: number, opts: ReduceOptions = {}): SessionSummary {
  const silentMs = opts.silentMs ?? 5 * MINUTE;
  const silentToolMs = opts.silentToolMs ?? 15 * MINUTE;
  const endAfterMs = opts.endAfterMs ?? 30 * MINUTE;
  const idleMs = opts.idleMs ?? 2 * MINUTE;
  const connectionMs = opts.connectionMs ?? 10 * MINUTE;
  const pricing = opts.pricing ?? noPricing;

  const ordered = orderEvents(events);
  const first = ordered[0];
  const last = ordered.at(-1);

  // asserted, not annotated: `setState` changes it inside a closure, which narrowing cannot see
  let state = 'working' as SessionState;
  let beforeCompact: SessionState = 'working';
  let waitingSince: number | undefined;
  let endedAt: number | undefined;
  let lastFailure: SessionSummary['lastFailure'];
  let cwd = '';
  let title: string | undefined;
  let model: string | undefined;
  let startedAt = first?.ts ?? now;
  let started = false;
  let turns = 0;
  let activeMs = 0;
  const open = new Map<string, CurrentTool>();
  const nodes = new Map<string, SubagentNode>();

  const setState = (next: SessionState, ts: number) => {
    const waiting = next === 'waiting-permission' || next === 'waiting-user';
    if (waiting && waitingSince === undefined) waitingSince = ts;
    if (!waiting) waitingSince = undefined;
    state = next;
  };
  const closeOpen = (agentId?: string) => {
    for (const [id, t] of open) if (t.agentId === agentId) open.delete(id);
  };
  const gapActive = (gap: number) => {
    if (gap <= 0 || WAITING.has(state)) return 0;
    return open.size > 0 ? gap : Math.min(gap, idleMs);
  };

  const addActive = (from: number, gap: number) => {
    const ms = gapActive(gap);
    activeMs += ms;
    if (ms > 0) opts.onActive?.(from, ms);
  };

  let prevTs: number | undefined;
  for (const e of ordered) {
    if (prevTs !== undefined) addActive(prevTs, e.ts - prevTs);
    prevTs = e.ts;

    if (state === 'ended' && !(e.kind === 'session.started' && e.source === 'resume')) continue;
    // Telemetry names the parent of a nested subagent; hooks do not (docs/07 §3).
    if (e.agentId && e.parentAgentId && e.parentAgentId !== e.agentId) {
      const node = nodes.get(e.agentId);
      if (node && !node.parentId) node.parentId = e.parentAgentId;
    }
    // Facts that do not move the state machine are recorded in every state.
    if (e.kind === 'model.switched') {
      model = e.to;
      continue;
    }
    if (e.kind === 'subagent.started' || e.kind === 'subagent.stopped') {
      trackSubagent(e);
      if (e.kind === 'subagent.started' && state !== 'waiting-permission') setState('working', e.ts);
      continue;
    }
    if (state === 'waiting-permission' && !LEAVES_PERMISSION.has(e.kind)) continue;

    switch (e.kind) {
      case 'session.started':
        if (!started) startedAt = e.ts;
        started = true;
        cwd = e.cwd || cwd;
        if (e.title) title = e.title;
        if (e.model) model = e.model;
        endedAt = undefined;
        setState('working', e.ts);
        break;
      case 'prompt.submitted':
        turns++;
        setState('working', e.ts);
        break;
      case 'tool.started':
        open.set(e.toolUseId, asCurrent(e));
        if (e.agentId) bumpTools(e);
        setState('working', e.ts);
        break;
      case 'tool.finished':
        open.delete(e.toolUseId);
        setState('working', e.ts);
        break;
      case 'permission.requested':
        setState('waiting-permission', e.ts);
        break;
      case 'permission.denied':
        setState('working', e.ts);
        break;
      case 'notification':
        if (PERMISSION_NOTICES.has(e.type)) setState('waiting-permission', e.ts);
        else if (e.type === 'idle_prompt') setState('waiting-user', e.ts);
        break;
      case 'turn.completed':
        closeOpen(undefined);
        setState(e.backgroundTasks > 0 ? 'background' : 'waiting-user', e.ts);
        break;
      case 'turn.failed':
        closeOpen(undefined);
        lastFailure = { ts: e.ts, error: e.error };
        setState('failed', e.ts);
        break;
      case 'compact.started':
        if (state !== 'compacting') beforeCompact = state;
        setState('compacting', e.ts);
        break;
      case 'compact.finished':
        if (state === 'compacting') setState(beforeCompact, e.ts);
        break;
      case 'session.ended':
        open.clear();
        endedAt = e.ts;
        setState('ended', e.ts);
        break;
      default:
        break;
    }
  }

  function trackSubagent(e: EventOf<'subagent.started'> | EventOf<'subagent.stopped'>) {
    const node = nodes.get(e.subagentId) ?? {
      id: e.subagentId,
      state: 'working' as const,
      startedAt: e.ts,
      toolCalls: 0,
    };
    if (e.subagentType && !node.type) node.type = e.subagentType;
    if (e.kind === 'subagent.started') {
      // the event's own agentId is the subagent that was running when this one started
      if (e.agentId && e.agentId !== e.subagentId) node.parentId = e.agentId;
    } else {
      node.state = 'done';
      node.endedAt = e.ts;
      if (e.lastMessagePreview) node.lastMessagePreview = e.lastMessagePreview;
      closeOpen(e.subagentId);
    }
    nodes.set(node.id, node);
  }

  function bumpTools(e: EventOf<'tool.started'>) {
    if (!e.agentId) return;
    const node = nodes.get(e.agentId) ?? { id: e.agentId, state: 'working' as const, startedAt: e.ts, toolCalls: 0 };
    node.toolCalls++;
    nodes.set(node.id, node);
  }

  const lastEventAt = last?.ts ?? startedAt;

  // A session known only from its log is over; so is one that went quiet for half an hour.
  if (state !== 'ended' && ordered.length > 0 && ordered.every((e) => e.channel === 'transcript')) {
    state = 'ended';
    endedAt = lastEventAt;
    waitingSince = undefined;
  } else if (state !== 'ended' && now - lastEventAt > endAfterMs) {
    // ended at its last event: nothing after it is active time
    state = 'ended';
    endedAt = lastEventAt;
    waitingSince = undefined;
    open.clear();
  } else if (state !== 'ended') {
    addActive(lastEventAt, now - lastEventAt);
    if (state === 'working' && now - lastEventAt > (open.size > 0 ? silentToolMs : silentMs)) state = 'silent';
  }

  const counted = countedRequests(ordered);
  for (const node of nodes.values()) {
    for (const [, tool] of open) if (tool.agentId === node.id) node.current = tool;
    const own = counted.channel === 'otel' ? counted.requests.filter((r) => r.agentId === node.id) : [];
    if (own.length > 0) {
      const u = usageTotals(own, pricing);
      node.usage = { input: u.input, output: u.output, cacheRead: u.cacheRead, cacheWrite: u.cacheWrite };
    }
  }

  const current = [...open.values()].sort((a, b) => a.startedAt - b.startedAt).at(-1);
  if (!model) {
    const main = counted.requests.filter((r) => !r.agentId && r.querySource !== 'auxiliary').at(-1);
    if (main) model = main.model;
  }
  const seen = (c: Channel) => ordered.some((e) => e.channel === c && now - e.ts <= connectionMs);
  const context = contextFill(ordered, pricing);

  return {
    id: first?.sessionId ?? '',
    agent: first?.agent ?? 'unknown',
    projectId: opts.projectId ?? '',
    cwd,
    ...(title === undefined ? {} : { title }),
    ...(model === undefined ? {} : { model }),
    state,
    startedAt,
    lastEventAt,
    ...(endedAt === undefined ? {} : { endedAt }),
    activeMs,
    turns,
    ...(current === undefined || state === 'ended' ? {} : { current }),
    phase: phaseOf(recentWindow(ordered)),
    ...(waitingSince === undefined ? {} : { waitingSince }),
    subagents: [...nodes.values()].sort((a, b) => a.startedAt - b.startedAt),
    usage: usageTotals(ordered, pricing),
    ...(context === undefined ? {} : { context }),
    ...(lastFailure === undefined ? {} : { lastFailure }),
    connection: {
      hook: seen('hook'),
      otel: seen('otel'),
      statusline: seen('statusline'),
      mod: seen('mod'),
      mcp: seen('mcp'),
    },
  };
}

/** When a session was at work and what it spent, for putting its work on plan steps (docs/09 §3.3). */
export interface SessionActivity {
  /** Stretches of active time, `[start, end)` in epoch ms: sorted, never overlapping. */
  spans: Array<readonly [number, number]>;
  /** Each counted model request: when, and its total tokens (input, output, cache writes). */
  tokens: Array<readonly [number, number]>;
}

/**
 * The session's active time as stretches, by the same rules as `activeMs` (docs/09 §2): a gap
 * counts from its start, as much of it as was active. Its requests are the counted ones, so
 * telemetry and the session log are never added together.
 */
export function sessionActivity(events: readonly SeyirEvent[], now: number, opts: ReduceOptions = {}): SessionActivity {
  const spans: Array<[number, number]> = [];
  reduceSession(events, now, {
    ...opts,
    onActive: (from, ms) => {
      const last = spans.at(-1);
      if (last && from <= last[1]) last[1] = Math.max(last[1], from + ms);
      else spans.push([from, from + ms]);
    },
  });
  const tokens = countedRequests(events)
    .requests.map((r) => [r.ts, r.inputTokens + r.outputTokens + r.cacheWriteTokens] as const)
    .sort((a, b) => a[0] - b[0]);
  return { spans, tokens };
}
