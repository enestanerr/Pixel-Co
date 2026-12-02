// The safety belt in the engine (docs/15 §2, decision 0031 items 2–9): it answers the guard hooks and
// the mod from the levels the person set, keeps this run's "allow this command in this session", and
// records every ask, deny and block as a `guard.blocked` event. It never answers `allow`, and it never
// waits: what it needs (the session's project, the branch) is already known or read at once.

import path from 'node:path';
import { AGENT_PRIVATE_FILES, CLAUDE_CODE_WORK_FILES, type ClaudeCodeGuardCall } from '@seyir/adapters';
import {
  type AlertChange,
  type AlertGuard,
  type Clock,
  type Draft,
  GUARD_REASON_MAX,
  GUARD_TARGET_MAX,
  type GuardAllowance,
  type GuardAllowBody,
  type GuardCall,
  type GuardContext,
  type GuardPolicy,
  type GuardPromptReply,
  type GuardRule,
  type GuardSettings,
  type GuardState,
  type GuardToolReply,
  type GuardVerdict,
  guardActs,
  guardDecision,
  guardToolReply,
  guardVerdict,
  type Lang,
  type ModGuardReply,
  type ModGuardRequest,
  matchGuard,
  modGuardReply,
  redactClip,
  sensitivePaths,
  withoutControls,
} from '@seyir/core';
import { readSettings } from '../findings/settings.ts';
import type { Logger } from '../runtime/log.ts';
import { isRemotePath, resolveProject } from '../sessions/project.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { SessionTracker } from '../sessions/tracker.ts';
import type { Store } from '../store/store.ts';
import { BranchCache } from './branch.ts';
import type { PromptBrake } from './ports.ts';

/** Allowances kept at most; the oldest goes first. They live in memory and end with the run (item 8). */
export const ALLOWANCES_MAX = 1000;
/** The same answer for the same call is recorded once in this time (the hook and the mod may both ask). */
export const RECORD_REPEAT_MS = 10_000;
const RECORDED_MAX = 500;
/** Matches kept per engine for "allow": the oldest goes first past this many. */
const SEEN_MAX = 2000;

/** Where a session works, as the engine knows it. */
export interface GuardPlace {
  root?: string;
  cwd?: string;
}

export interface GuardServiceOptions {
  clock: Clock;
  settings: () => GuardSettings;
  /** The session's project root and folder: from its summary and the store, or from the folder the call gave. */
  place: (sessionId: string, cwd: string | undefined) => GuardPlace;
  /** Whether the guard hooks are installed (`GuardState.hook`). */
  hook: () => GuardState['hook'];
  /** Records a `guard.blocked` event through the pipeline. */
  submit: (draft: Draft) => void;
  /** The person's home folder (E-01 heavy). */
  home?: string;
  /** Paths differ only in case on this computer. */
  caseless?: boolean;
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** E-06's paths, with the agent's private files. */
  sensitive?: (path: string) => boolean;
  /** The agent's own working files, which E-07 leaves alone. */
  own?: (path: string) => boolean;
  /** The branch checked out under a root; asked only for a `git push` that names none. */
  branch?: (root: string) => string | undefined;
  /** One line per allowance: a change any holder of the token can make, the agent too (decision 0026). */
  log?: Logger;
  onError?: (err: unknown) => void;
}

const slot = (sessionId: string, rule: string, target: string): string => `${sessionId}\u0000${rule}\u0000${target}`;

export interface EngineGuardOptions {
  store: Store;
  tracker: Pick<SessionTracker, 'summary'>;
  clock: Clock;
  submit: (draft: Draft) => void;
  hook: () => GuardState['hook'];
  /** The person's home folder. */
  userHome: string;
  /** The agent's own folder (`~/.claude`, or `CLAUDE_CONFIG_DIR`); its work files are not E-07. */
  agentDir?: string;
  platform?: string;
  tasks?: (cwd: string) => TaskLookup | undefined;
  log?: Logger;
  onError?: (err: unknown) => void;
}

/**
 * The service as the engine runs it: the levels from the settings, the session's root from the
 * store (or from the folder, for a session not stored yet), every agent's private files, Claude Code's own,
 * and the branch from `.git/HEAD`.
 */
export function engineGuard(opts: EngineGuardOptions): GuardService {
  const platform = opts.platform ?? process.platform;
  const branches = new BranchCache(opts.clock);
  const agentDir = opts.agentDir === undefined ? undefined : path.resolve(opts.agentDir);
  // Resolved first, so `..` cannot walk out, and taken relative to the agent's own folder: the same
  // names under another project's `.claude/` are not the agent's work files.
  const own = (p: string): boolean => {
    if (agentDir === undefined || !path.isAbsolute(p)) return false;
    const rel = path.relative(agentDir, path.resolve(p));
    if (rel === '' || rel.startsWith('..') || path.isAbsolute(rel)) return false;
    const s = rel.replaceAll('\\', '/').toLowerCase();
    return CLAUDE_CODE_WORK_FILES.some((re) => re.test(s));
  };
  return new GuardService({
    clock: opts.clock,
    settings: () => readSettings(opts.store).guard,
    place: (sessionId, cwd) => {
      const s = opts.tracker.summary(sessionId);
      const at = cwd ?? s?.cwd;
      let root = s === undefined ? undefined : opts.store.getProject(s.projectId)?.root;
      if (root === undefined && at !== undefined && !isRemotePath(at)) {
        try {
          root = resolveProject(at).root;
        } catch {
          // no root known: E-07 stays quiet
        }
      }
      return { ...(root === undefined ? {} : { root }), ...(at === undefined ? {} : { cwd: at }) };
    },
    hook: opts.hook,
    submit: opts.submit,
    home: opts.userHome,
    caseless: platform === 'win32' || platform === 'darwin',
    ...(opts.tasks ? { tasks: opts.tasks } : {}),
    // Every agent's own files: Claude Code reading Codex's sign-in file is as sensitive (A12 gate).
    sensitive: sensitivePaths(AGENT_PRIVATE_FILES),
    own,
    branch: (root) => branches.branch(root),
    ...(opts.log ? { log: opts.log } : {}),
    ...(opts.onError ? { onError: opts.onError } : {}),
  });
}

/**
 * The alert center's listener that tells the guard which matches a session had: a raised U-08 names
 * its rule and the filtered target, the one "allow" may then silence. A cut target is not noted: no
 * allowance holds for it.
 */
export function guardWarnings(guard: Pick<GuardService, 'noteMatch'>): (change: AlertChange) => void {
  return (change) => {
    if (change.type !== 'raised' || change.alert.rule !== 'U-08') return;
    const { sessionId, guardRule, detail, guardClipped } = change.alert;
    if (guardRule !== undefined && detail !== undefined && guardClipped !== true) {
      guard.noteMatch(sessionId, guardRule, detail);
    }
  };
}

export class GuardService {
  private readonly opts: GuardServiceOptions;
  private readonly allowances = new Map<string, GuardAllowance>();
  private readonly recorded = new Map<string, number>();
  /** Rule matches seen in each session (an ask, a stop, or a U-08 warning): what "allow" may silence. */
  private readonly seen = new Set<string>();

  constructor(opts: GuardServiceOptions) {
    this.opts = opts;
  }

  private policy(sessionId: string, settings = this.opts.settings()): GuardPolicy {
    return { levels: settings.levels, allowed: (rule, target) => this.allowances.has(slot(sessionId, rule, target)) };
  }

  /** What the rules know of the session: root, folder, home, branch, tasks, private and own files. */
  private context(sessionId: string, cwd: string | undefined, settings: GuardSettings): GuardContext {
    const place = this.opts.place(sessionId, cwd);
    const { root } = place;
    const at = place.cwd;
    const task = at === undefined ? undefined : this.opts.tasks?.(at);
    const branch = this.opts.branch;
    return {
      ...(root === undefined ? {} : { root }),
      ...(at === undefined ? {} : { cwd: at }),
      ...(this.opts.home === undefined ? {} : { home: this.opts.home }),
      ...(root !== undefined && branch ? { branch: () => branch(root) } : {}),
      publishBranches: settings.publishBranches,
      ...(task ? { task } : {}),
      ...(this.opts.sensitive ? { sensitive: this.opts.sensitive } : {}),
      ...(this.opts.own ? { own: this.opts.own } : {}),
      ...(this.opts.caseless ? { caseless: true } : {}),
    };
  }

  /** The deciding match of a call; nothing when no rule asks or stops (the hook has no work then). */
  private decide(sessionId: string, cwd: string | undefined, call: GuardCall): GuardVerdict | undefined {
    const settings = this.opts.settings();
    const policy = this.policy(sessionId, settings);
    if (!guardActs(policy)) return undefined;
    const v = guardVerdict(matchGuard(call, this.context(sessionId, cwd, settings)), policy);
    return v === undefined || v.level === 'explain' ? undefined : v;
  }

  /**
   * The `PreToolUse` guard hook's answer; undefined is the empty `204`. Recorded only while `inTime`:
   * an answer the agent never gets did not ask or stop anything.
   */
  toolReply(call: ClaudeCodeGuardCall, lang: Lang, inTime: () => boolean = () => true): GuardToolReply | undefined {
    const v = this.decide(call.sessionId, call.cwd, call);
    const reply = guardToolReply(v, lang);
    if (v && reply && v.level !== 'explain' && inTime()) {
      this.record(call.sessionId, 'hook', v.match.rule, call.tool, v.match.target, guardDecision(v.level));
    }
    return reply;
  }

  /** The mod's question (decision 0031 item 9): empty unless a rule asks or stops. */
  modReply(req: ModGuardRequest, lang: Lang, inTime: () => boolean = () => true): ModGuardReply {
    // `ask` and `stop` act only while the guard hook is installed (decision 0031 item 2); until then
    // the rules only explain, in the mod as in the hook.
    if (this.opts.hook() !== 'on') return {};
    const call: GuardCall = {
      tool: req.tool,
      ...(req.command === undefined ? {} : { command: req.command }),
      ...(req.filePath === undefined ? {} : { filePath: req.filePath }),
    };
    const v = this.decide(req.sessionId, undefined, call);
    const reply = modGuardReply(v, lang);
    if (v && reply.match && inTime()) {
      this.record(req.sessionId, 'mod', v.match.rule, req.tool, v.match.target, guardDecision(reply.match.level));
    }
    return reply;
  }

  /** The `UserPromptSubmit` guard hook: the budget brake's block, recorded (decision 0031 item 7). */
  promptReply(
    sessionId: string,
    brake: PromptBrake | undefined,
    inTime: () => boolean = () => true,
  ): GuardPromptReply | undefined {
    if (!brake) return undefined;
    const verdict = brake.check(sessionId, this.opts.clock.now());
    if (!verdict.block) return undefined;
    const reason = redactClip(withoutControls(verdict.reason).trim(), GUARD_REASON_MAX);
    if (reason === '' || !inTime()) return undefined;
    this.record(sessionId, 'hook', `budget:${verdict.thresholdId}`, 'prompt', undefined, 'block');
    return { decision: 'block', reason };
  }

  /**
   * "Allow this command in this session": the rule is quiet there for that filtered target, when a
   * call's target is whole (`GuardHit.clipped`). One log line names the rule and the session, never
   * the target (decision 0026: the agent holds the token too, so the change is made visible).
   */
  allow(body: GuardAllowBody): GuardAllowance | undefined {
    const target = redactClip(body.target, GUARD_TARGET_MAX);
    const key = slot(body.sessionId, body.rule, target);
    // Only a match this session had: the agent holds the token too, and must not allow a target ahead
    // of the call (security finding G5 at the A13 gate).
    if (!this.seen.has(key)) return undefined;
    this.allowances.delete(key);
    while (this.allowances.size >= ALLOWANCES_MAX) {
      const oldest = this.allowances.keys().next().value;
      if (oldest === undefined) break;
      this.allowances.delete(oldest);
    }
    const allowance: GuardAllowance = { sessionId: body.sessionId, rule: body.rule, target, at: this.opts.clock.now() };
    this.allowances.set(key, allowance);
    try {
      this.opts.log?.({ level: 'info', msg: 'guard-allowed', setting: `guard.${body.rule}`, session: body.sessionId });
    } catch (err) {
      this.opts.onError?.(err);
    }
    return allowance;
  }

  /**
   * A rule match the session had: an ask or a stop of the guard hook or the mod, or a U-08 warning the
   * alert center raised. The target is the filtered one the alert shows and "allow" sends.
   */
  noteMatch(sessionId: string, rule: string, target: string): void {
    const key = slot(sessionId, rule, redactClip(target, GUARD_TARGET_MAX));
    this.seen.delete(key);
    while (this.seen.size >= SEEN_MAX) {
      const oldest = this.seen.values().next().value;
      if (oldest === undefined) break;
      this.seen.delete(oldest);
    }
    this.seen.add(key);
  }

  allowed(sessionId: string, rule: GuardRule, target: string): boolean {
    return this.allowances.has(slot(sessionId, rule, target));
  }

  /** `GET /api/v1/guard`. */
  state(): GuardState {
    return { settings: this.opts.settings(), hook: this.opts.hook(), allowed: [...this.allowances.values()] };
  }

  /** What U-08 reads for a session (decision 0031 item 2): the levels, the allowances, the project. */
  alertGuard(sessionId: string): AlertGuard {
    const settings = this.opts.settings();
    return { ...this.policy(sessionId, settings), context: this.context(sessionId, undefined, settings) };
  }

  private record(
    sessionId: string,
    channel: 'hook' | 'mod',
    rule: string,
    tool: string,
    target: string | undefined,
    decision: 'ask' | 'deny' | 'block',
  ): void {
    if (decision !== 'block') this.noteMatch(sessionId, rule, target ?? '');
    try {
      const now = this.opts.clock.now();
      const key = `${slot(sessionId, rule, target ?? '')}\u0000${decision}`;
      const last = this.recorded.get(key);
      if (last !== undefined && now - last >= 0 && now - last < RECORD_REPEAT_MS) return;
      if (this.recorded.size >= RECORDED_MAX) {
        for (const [k, at] of this.recorded) if (now - at >= RECORD_REPEAT_MS || now < at) this.recorded.delete(k);
        if (this.recorded.size >= RECORDED_MAX) this.recorded.clear();
      }
      this.recorded.set(key, now);
      this.opts.submit({
        sessionId,
        agent: 'claude-code',
        channel,
        kind: 'guard.blocked',
        rule,
        tool: redactClip(tool, 100),
        ...(target === undefined ? {} : { target: redactClip(target, GUARD_TARGET_MAX) }),
        decision,
      });
    } catch (err) {
      this.opts.onError?.(err);
    }
  }
}
