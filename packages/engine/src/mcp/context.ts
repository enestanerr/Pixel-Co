// What the MCP tools read and write, and which project and session a call is about (docs/12 §1,
// decision 0028 items 4–5). The protocol keeps no session, so each call names its project by root folder,
// (or a folder inside it), or leaves it to the engine: the project of the most recently active
// session that has not ended. `next_task` and `ask_user` hand the person's words over and always
// need `project`.
// When sessions of two or more projects were active in the last 30 minutes, a call without `project`
// is answered with their roots and asked again. A write tool attaches to the most recently active
// session of its project; without one the agent's session is not watched and the tool says so.
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { brand, type Clock, type Draft, type SessionSummary } from '@seyir/core';
import type { FindingsService } from '../findings/service.ts';
import type { MapService } from '../map/service.ts';
import type { PlanService } from '../plans/service.ts';
import { flavor, isRemotePath, normalizeRoot, projectId, resolveProject } from '../sessions/project.ts';
import type { SessionTracker } from '../sessions/tracker.ts';
import type { ProjectRow, Store } from '../store/store.ts';
import type { CheckpointBook } from '../tasks/checkpoints.ts';
import type { QuestionBook } from '../tasks/questions.ts';
import type { TaskQueue } from '../tasks/queue.ts';
import type { ConnectedSessions } from './connected.ts';
import { clean, Reply } from './data.ts';

export interface McpDeps {
  store: Store;
  clock: Clock;
  tracker: Pick<SessionTracker, 'openSessions' | 'summary'>;
  maps: Pick<MapService, 'current' | 'summary' | 'ensure'>;
  findings: Pick<FindingsService, 'ensure' | 'list' | 'scorecard'>;
  plans: Pick<PlanService, 'report' | 'sourceSteps'>;
  /** Puts an event of the agent's session into the pipeline (channel `mcp`). */
  submit: (draft: Draft) => void;
  /** Resolves once the pipeline has taken in what was submitted. */
  settle: () => Promise<void>;
  tasks: TaskQueue;
  questions: QuestionBook;
  checkpoints: CheckpointBook;
  /** The engine's version, as the server names itself. */
  version: string;
  /** How long one `ask_user` call waits for the person (50 s). */
  askWaitMs?: number;
  /** Sessions of two projects active within this time make a call without `project` ambiguous (30 min). */
  activeWindowMs?: number;
  /** The connected tool sessions of MCP-only clients (docs/16 §5); without it a call opens none. */
  connected?: ConnectedSessions;
  onError?: (err: unknown) => void;
}

/** How long one `ask_user` call waits: under the 60 s a client waits for an answer by default. */
export const ASK_WAIT_MS = 50_000;
export const ACTIVE_WINDOW_MS = 30 * 60_000;

/** What `next_task` and `ask_user` say when they are called without `project` (docs/12 §3). */
export const PROJECT_NEEDED =
  'Pass `project`: the absolute path of the folder you work in (the project root or a folder inside it). This tool hands over what the person wrote for one project, so it does not guess the project from other sessions.';

/** A tool's error answer: what was wrong and what to do, in a sentence the agent can act on. */
export function failure(reply: Reply | string): CallToolResult {
  const text = typeof reply === 'string' ? reply : reply.text();
  return { content: [{ type: 'text', text }], isError: true };
}

export type Resolved = { ok: true; project: ProjectRow } | { ok: false; result: CallToolResult };

/** The root a result names: cleaned and clipped like every project value. */
export const rootOf = (p: ProjectRow): string => clean(p.root);

/** Open sessions that have not ended, newest activity first. */
function liveSessions(deps: Pick<McpDeps, 'tracker'>): SessionSummary[] {
  const out: SessionSummary[] = [];
  for (const id of deps.tracker.openSessions()) {
    const s = deps.tracker.summary(id);
    if (s && s.state !== 'ended' && s.endedAt === undefined && s.projectId !== '') out.push(s);
  }
  return out.sort((a, b) => b.lastEventAt - a.lastEventAt || (a.id < b.id ? -1 : 1));
}

/**
 * The known project at this root, at the repository root above it, or the known project whose root
 * holds this folder (the longest such root: a project inside another is the nearer one).
 */
function projectAt(store: Store, root: string): ProjectRow | undefined {
  const isAbsolute = /^[A-Za-z]:[\\/]/.test(root) || root.startsWith('/');
  if (!isAbsolute || isRemotePath(root) || root.includes('\0')) return undefined;
  const resolved = flavor(root).resolve(root);
  const direct = store.getProject(projectId(resolved));
  if (direct) return direct;
  try {
    const above = store.getProject(resolveProject(root).id);
    if (above) return above;
  } catch {
    // an unreadable folder: the known roots still tell
  }
  const inside = normalizeRoot(resolved);
  let best: { row: ProjectRow; length: number } | undefined;
  for (const row of store.projects()) {
    if (isRemotePath(row.root)) continue;
    const known = normalizeRoot(flavor(row.root).resolve(row.root));
    const prefix = known.endsWith('/') ? known : `${known}/`;
    if ((inside === known || inside.startsWith(prefix)) && (!best || known.length > best.length))
      best = { row, length: known.length };
  }
  return best?.row;
}

/**
 * The project a call is about (decision 0028 item 4). `named`: the tool hands the person's words to
 * the agent (`next_task`, `ask_user`), so it never falls back to the newest session's project.
 */
export function resolveTarget(deps: McpDeps, given: string | undefined, named = false): Resolved {
  if (given !== undefined) {
    const project = projectAt(deps.store, given);
    if (project) return { ok: true, project };
    const r = new Reply();
    r.add(
      `No project with the root ${r.d(given)}, or with a root above it, is known to ${brand.name}.`,
      named
        ? 'Pass the absolute path of the folder you work in: the root of a project an agent session has worked in, or a folder inside it.'
        : 'Pass the absolute path of a project an agent session has worked in (its root or a folder inside it), or leave `project` out to use the project of the most recently active session.',
    );
    return { ok: false, result: failure(r) };
  }
  if (named) return { ok: false, result: failure(PROJECT_NEEDED) };
  const live = liveSessions(deps);
  const since = deps.clock.now() - (deps.activeWindowMs ?? ACTIVE_WINDOW_MS);
  const recent = [...new Set(live.filter((s) => s.lastEventAt >= since).map((s) => s.projectId))];
  if (recent.length >= 2) {
    const r = new Reply();
    r.add(
      'Sessions in more than one project were active in the last 30 minutes. Call again with `project` set to one of these roots:',
    );
    for (const id of recent) {
      const p = deps.store.getProject(id);
      if (p) r.add(`- ${r.d(p.root)}`);
    }
    return { ok: false, result: failure(r) };
  }
  const newest = live[0];
  const project = newest ? deps.store.getProject(newest.projectId) : undefined;
  if (project) return { ok: true, project };
  const r = new Reply();
  r.add(
    `No agent session is being watched by ${brand.name} now, so the project is not known. Call again with \`project\` set to the absolute root folder of the project.`,
  );
  const known = deps.store.projects().slice(0, 5);
  if (known.length > 0) {
    r.add('Projects seen lately:');
    for (const p of known) r.add(`- ${r.d(p.root)}`);
  }
  return { ok: false, result: failure(r) };
}

/**
 * A call that names a folder (docs/16 §5, decision 0032 annex 6): when no watched session works in
 * its project, a connected tool session opens there; a call to a project whose newest session is a
 * connected one keeps it open. A project an agent session is watched in is left as it is.
 */
export async function openConnected(
  deps: Pick<McpDeps, 'store' | 'tracker' | 'submit' | 'settle' | 'connected'>,
  given: unknown,
): Promise<void> {
  const connected = deps.connected;
  if (!connected || typeof given !== 'string') return;
  const known = projectAt(deps.store, given);
  const live = known ? sessionOf(deps, known.id) : undefined;
  if (live) {
    if (connected.owns(live.id)) connected.touched(live.id);
    return;
  }
  // A folder inside a known project opens the session at that project's root, as the tools read it.
  const root = connected.localRoot(known ? known.root : given);
  if (root === undefined) return;
  const open = connected.sessionOf(resolveProject(root).id);
  // Not yet in the tracker: the call that opened it is still settling.
  const summary = open === undefined ? undefined : deps.tracker.summary(open);
  if (open !== undefined && (summary === undefined || (summary.state !== 'ended' && summary.endedAt === undefined))) {
    connected.touched(open);
    return;
  }
  const draft = open === undefined ? connected.start(root) : connected.resume(open);
  if (!draft) return;
  deps.submit(draft);
  await deps.settle();
}

/** The most recently active session of the project that has not ended (decision 0028 item 5). */
export function sessionOf(deps: Pick<McpDeps, 'tracker'>, projectId: string): SessionSummary | undefined {
  return liveSessions(deps).find((s) => s.projectId === projectId);
}

/** The answer of a write tool whose project has no session being watched. */
export function unwatched(project: ProjectRow): CallToolResult {
  const r = new Reply();
  r.add(
    `The agent's session in ${r.d(project.root)} is not being watched (its hooks are not connected), so ${brand.name} cannot record this.`,
    'Carry on with the work without this tool.',
  );
  return failure(r);
}

/** Whether `a` and `b` name the same folder, compared as the file system would. */
export function sameRoot(a: string, b: string): boolean {
  const f = flavor(a);
  const x = f.resolve(a);
  const y = flavor(b).resolve(b);
  return f === path.win32 || process.platform === 'darwin' ? x.toLowerCase() === y.toLowerCase() : x === y;
}
