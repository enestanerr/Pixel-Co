// The safety belt's rules E-01…E-09 (docs/15 §2.2, decision 0031 item 5): one call in, what it
// matches out. Pure and total: no file is read and nothing throws. The engine passes what it knows
// (the project root, the home folder, the branch checked out) and applies the levels (`decide.ts`).
// The rules are patterns: they draw attention and can be got around (docs/15 §2).
import {
  GUARD_DEFAULT_PUBLISH_BRANCHES,
  GUARD_RULES,
  GUARD_TARGET_MAX,
  type GuardMatch,
  type GuardRule,
} from '../api/guard.ts';
import { type ClassifyOptions, classifyCommand, MAX_COMMAND, splitCommands } from '../classify/classify.ts';
import { type ShellCommand, type ShellWord, sendsSecretFile, shellCommands, shellWords } from '../classify/words.ts';
import { isSensitivePath, redactClip } from '../redact/redact.ts';

/** The tools whose command the rules read, and the tools whose path they read (`GUARD_MATCHER`). */
export const GUARD_SHELL_TOOLS: readonly string[] = ['Bash', 'PowerShell'];
export const GUARD_WRITE_TOOLS: readonly string[] = ['Write', 'Edit'];

export interface GuardContext {
  /** The project's root folder. Without it E-07 is quiet and E-01 is heavy only for the home folder. */
  root?: string;
  /** Where the command runs; the root when unknown. */
  cwd?: string;
  /** The home folder of the person. */
  home?: string;
  /**
   * The branch checked out now, when the engine could read it (E-08 for a `git push` without a
   * branch). A function is asked only when a push needs it.
   */
  branch?: string | (() => string | undefined);
  /** E-08's branches; `GUARD_DEFAULT_PUBLISH_BRANCHES` when absent. */
  publishBranches?: readonly string[];
  /** Looks a project task up, so `npm run nuke` is judged by what it runs. */
  task?: ClassifyOptions['task'];
  /** E-06's paths; `isSensitivePath` when absent. The engine adds the agent's own private files. */
  sensitive?: (path: string) => boolean;
  /** The agent's own working files (its plans, its memory): writing them is not E-07. */
  own?: (path: string) => boolean;
  /** Paths differ only in case on this computer (Windows, macOS). Windows paths always do. */
  caseless?: boolean;
}

export interface GuardCall {
  tool: string;
  command?: string;
  filePath?: string;
}

/** A match and the classifier key it came from, for the alert's sentence. */
export interface GuardHit extends GuardMatch {
  key?: string;
  /**
   * The target is not the whole filtered command or path: it was cut to `GUARD_TARGET_MAX`. Calls
   * that differ past the cut share it, so no allowance quiets it and the alert offers none.
   */
  clipped?: true;
}

/** Which rule each risky classifier key raises (docs/15 §2.2). */
export const GUARD_RULE_OF: Readonly<Record<string, GuardRule>> = {
  'cmd.delete-recursive': 'E-01',
  'cmd.git-force-push': 'E-02',
  'cmd.git-reset-hard': 'E-03',
  'cmd.db-drop': 'E-04',
  'cmd.db-reset': 'E-04',
  'cmd.pipe-to-shell': 'E-05',
  'cmd.publish': 'E-08',
  'cmd.secret-send': 'E-09',
};

// --- paths, without node:path: the engine's paths may be Windows or POSIX ----------------------

const isDrive = (s: string): boolean => {
  const c = s.charAt(0).toLowerCase();
  return c >= 'a' && c <= 'z' && s.charAt(1) === ':';
};

/** The context's paths are Windows paths: Git Bash's `/c/…` then means `c:/…`, and case never counts. */
function windowsFlavour(ctx: GuardContext): boolean {
  return [ctx.root, ctx.home, ctx.cwd].some(
    (p) => p !== undefined && (isDrive(p) || p.startsWith('\\\\') || p.includes('\\')),
  );
}

export interface GuardPathRules {
  win: boolean;
  caseless: boolean;
}

/**
 * A path as written, worked out by its text alone: `/` for every separator, `.` dropped, each `..`
 * taking the folder before it. `prefix` is `/`, a drive (`c:/`), `//` (a network share) or empty for
 * a relative path, which keeps a `..` that climbs above its start. Case is kept.
 */
function lexical(path: string, win: boolean): { prefix: string; segs: string[] } {
  let s = path.replaceAll('\\', '/');
  // Git Bash and MSYS: `/c/Users/…` is `C:\Users\…`.
  if (win && s.charAt(0) === '/' && isDrive(`${s.charAt(1)}:`) && (s.length === 2 || s.charAt(2) === '/')) {
    s = `${s.charAt(1)}:/${s.slice(3)}`;
  }
  let prefix = '';
  let rest = s;
  if (s.startsWith('//')) {
    prefix = '//';
    rest = s.slice(2);
  } else if (isDrive(s)) {
    prefix = `${s.slice(0, 2)}/`;
    rest = s.slice(2);
  } else if (s.startsWith('/')) {
    prefix = '/';
    rest = s.slice(1);
  }
  const segs: string[] = [];
  for (const seg of rest.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg !== '..') segs.push(seg);
    else if (segs.length > 0 && segs.at(-1) !== '..') segs.pop();
    // Above a root there is nothing to go to; above a relative start the `..` stays.
    else if (prefix === '') segs.push(seg);
  }
  return { prefix, segs };
}

/** An absolute path with `/`, `.` and `..` resolved, lower case where case does not count; undefined when relative. */
export function guardPath(path: string, rules: GuardPathRules): string | undefined {
  const { prefix, segs } = lexical(path, rules.win);
  if (prefix === '') return undefined;
  const out = prefix + segs.join('/');
  return rules.win || rules.caseless || prefix !== '/' ? out.toLowerCase() : out;
}

/**
 * `path` with `/` for every separator and its `.` and `..` worked out, against `base` when it is
 * relative and a base is known, case kept: the file a write lands on, as E-06 reads it. A relative
 * path without a base stays relative, with any `..` that climbs above its start.
 */
export function cleanPath(path: string, rules: GuardPathRules, base?: string): string {
  const own = lexical(path, rules.win);
  const { prefix, segs } = own.prefix === '' && base !== undefined ? lexical(`${base}/${path}`, rules.win) : own;
  return prefix + segs.join('/');
}

/** `path` against `base` when it is relative. */
function resolvePath(path: string, base: string | undefined, rules: GuardPathRules): string | undefined {
  return guardPath(path, rules) ?? (base === undefined ? undefined : guardPath(`${base}/${path}`, rules));
}

/** `child` is `parent` or inside it. Both normalized. */
export function insidePath(child: string, parent: string): boolean {
  return child === parent || child.startsWith(parent.endsWith('/') ? parent : `${parent}/`);
}

/** `/`, `c:/` or a network share's root: above every project. */
const isTop = (abs: string): boolean =>
  abs === '/' ||
  (abs.length === 3 && isDrive(abs) && abs.charAt(2) === '/') ||
  (abs.startsWith('//') && abs.split('/').length <= 4);

/** A path cut from the front: the file name, which tells what it is, stays (as the event carries it). */
const clipFront = (p: string, max: number): string => (p.length <= max ? p : `…${p.slice(p.length - (max - 1))}`);

// --- E-01: what a recursive delete aims at ------------------------------------------------------

// biome-ignore lint/suspicious/noTemplateCurlyInString: shell variables, written as a shell reads them
const HOME_WORDS = ['~', '$home', '${home}', '$env:userprofile', '$env:home', '%userprofile%'];

/** `~/x`, `$HOME/x`, `$env:USERPROFILE\x` with the home folder; undefined for any other variable. */
function expandHome(word: string, home: string | undefined): string | undefined {
  const lower = word.toLowerCase();
  for (const v of HOME_WORDS) {
    const next = lower.charAt(v.length);
    if (lower.startsWith(v) && (next === '' || next === '/' || next === '\\')) {
      return home === undefined ? undefined : home + word.slice(v.length);
    }
  }
  return word.includes('$') || word.includes('%') ? undefined : word;
}

/** Patterns that take everything in a folder: they aim at the folder. */
const EVERYTHING = new Set(['*', '.*', '*.*', '**', '{*,.*}', '{.,}*']);
const hasGlob = (s: string): boolean => s.includes('*') || s.includes('?') || s.includes('[');

/** The folder a target takes: itself, or the folder of `dir/*`; undefined for a narrower pattern. */
function aimOf(target: string): string | undefined {
  const s = target.replaceAll('\\', '/');
  const cut = s.lastIndexOf('/');
  const last = s.slice(cut + 1);
  if (EVERYTHING.has(last)) {
    const dir = cut < 0 ? '.' : cut === 0 ? '/' : s.slice(0, cut);
    return hasGlob(dir) ? undefined : dir;
  }
  return hasGlob(s) ? undefined : target;
}

const DELETERS = new Set(['rm', 'rimraf', 'remove-item', 'ri', 'rd', 'rmdir', 'del', 'erase']);
const CMD_DELETERS = new Set(['rd', 'rmdir', 'del', 'erase']);
const PS_DELETERS = new Set(['remove-item', 'ri']);
const PATH_FLAGS = new Set(['-path', '-literalpath', '-lp', '-pspath']);
const VALUE_FLAGS = new Set(['-include', '-exclude', '-filter', '-credential', '-stream']);

/** The paths a delete command names. */
function deleteTargets(c: ShellCommand): string[] {
  const out: string[] = [];
  const split = (text: string): string[] => (PS_DELETERS.has(c.program) ? text.split(',') : [text]);
  let positional = false;
  let take = false;
  let skip = false;
  for (const a of c.args) {
    if (a.out || a.in) continue;
    const text = a.text;
    const lower = text.toLowerCase();
    if (take) {
      out.push(...split(text));
      take = false;
      continue;
    }
    if (skip) {
      skip = false;
      continue;
    }
    if (!positional && text === '--') {
      positional = true;
      continue;
    }
    if (!positional && text.length > 1 && text.startsWith('-')) {
      const colon = lower.indexOf(':');
      const name = colon < 0 ? lower : lower.slice(0, colon);
      if (PATH_FLAGS.has(name)) {
        if (colon < 0) take = true;
        else out.push(...split(text.slice(colon + 1)));
      } else if (VALUE_FLAGS.has(name) && colon < 0) {
        skip = true;
      }
      continue;
    }
    // `rd /s /q dir`: cmd's switches.
    if (!positional && CMD_DELETERS.has(c.program) && text.length === 2 && text.startsWith('/')) continue;
    out.push(...split(text));
  }
  return out.filter((t) => t !== '');
}

/** E-01 aimed at the project root, a folder above it, the home folder or a drive (docs/15 §2.2). */
function heavyDelete(words: readonly ShellWord[], cwd: string | undefined, ctx: GuardContext, rules: GuardPathRules) {
  const root = ctx.root === undefined ? undefined : guardPath(ctx.root, rules);
  const home = ctx.home === undefined ? undefined : guardPath(ctx.home, rules);
  for (const c of shellCommands(words)) {
    if (!DELETERS.has(c.program)) continue;
    for (const target of deleteTargets(c)) {
      const expanded = expandHome(target, ctx.home);
      const aim = expanded === undefined ? undefined : aimOf(expanded);
      const abs = aim === undefined ? undefined : resolvePath(aim, cwd, rules);
      if (abs === undefined) continue;
      if (
        isTop(abs) ||
        (root !== undefined && insidePath(root, abs)) ||
        (home !== undefined && insidePath(home, abs))
      ) {
        return true;
      }
    }
  }
  return false;
}

// --- E-08: a push to a publish branch -----------------------------------------------------------

const GIT_VALUE_OPTIONS = new Set(['-c', '-C', '--git-dir', '--work-tree', '--namespace']);
const PUSH_VALUE_OPTIONS = new Set(['-o', '--push-option', '--repo', '--receive-pack', '--exec']);

/** `git push` that reaches one of the publish branches (decision 0031 item 5). */
function pushesToPublish(c: ShellCommand, ctx: GuardContext): boolean {
  if (c.program !== 'git') return false;
  const args = c.args.filter((a) => !a.out && !a.in).map((a) => a.text);
  let i = 0;
  while (i < args.length) {
    const a = args[i] ?? '';
    if (GIT_VALUE_OPTIONS.has(a)) i += 2;
    else if (a.startsWith('-')) i += 1;
    else break;
  }
  if (args[i] !== 'push') return false;
  const branches = ctx.publishBranches ?? GUARD_DEFAULT_PUBLISH_BRANCHES;
  const positional: string[] = [];
  let all = false;
  let tags = false;
  for (let j = i + 1; j < args.length; j++) {
    const a = args[j] ?? '';
    if (a === '--') {
      positional.push(...args.slice(j + 1));
      break;
    }
    if (!a.startsWith('-')) {
      positional.push(a);
      continue;
    }
    // A trial run sends nothing.
    if (a === '--dry-run' || a === '-n') return false;
    if (a === '--all' || a === '--mirror' || a === '--branches') all = true;
    if (a === '--tags') tags = true;
    if (PUSH_VALUE_OPTIONS.has(a)) j++;
  }
  if (all) return true;
  const current = (): string | undefined => {
    try {
      return typeof ctx.branch === 'function' ? ctx.branch() : ctx.branch;
    } catch {
      return undefined;
    }
  };
  const refspecs = positional.slice(1);
  // No branch written: the one checked out goes, when the engine knows it.
  if (refspecs.length === 0) {
    const now = tags ? undefined : current();
    return now !== undefined && branches.includes(now);
  }
  return refspecs.some((spec) => {
    const s = spec.startsWith('+') ? spec.slice(1) : spec;
    const colon = s.lastIndexOf(':');
    let dst = colon < 0 ? s : s.slice(colon + 1);
    if (dst === 'HEAD' || dst === '@') dst = current() ?? '';
    if (dst.startsWith('refs/heads/')) dst = dst.slice('refs/heads/'.length);
    return dst !== '' && branches.includes(dst);
  });
}

// --- commands -----------------------------------------------------------------------------------

const CD = new Set(['cd', 'chdir', 'pushd', 'set-location', 'sl']);
const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);
const POWERSHELLS = new Set(['pwsh', 'powershell']);

/** The script a shell is handed: `bash -c '…'`, `pwsh -Command …`, `cmd /c …`. */
function innerScript(c: ShellCommand): string | undefined {
  const args = c.args.map((a) => a.text);
  if (SHELLS.has(c.program)) {
    const at = args.findIndex((a) => a.startsWith('-') && !a.startsWith('--') && a.endsWith('c'));
    return at < 0 ? undefined : args[at + 1];
  }
  if (POWERSHELLS.has(c.program)) {
    const at = args.findIndex((a) => a.toLowerCase() === '-command' || a.toLowerCase() === '-c');
    return at < 0 ? undefined : args.slice(at + 1).join(' ');
  }
  if (c.program === 'cmd') {
    const at = args.findIndex((a) => a.toLowerCase() === '/c' || a.toLowerCase() === '/k');
    return at < 0 ? undefined : args.slice(at + 1).join(' ');
  }
  return undefined;
}

type Found = Map<GuardRule, { heavy: boolean; key?: string }>;

function note(found: Found, rule: GuardRule, heavy: boolean, key?: string): void {
  const had = found.get(rule);
  if (had === undefined) found.set(rule, { heavy, ...(key === undefined ? {} : { key }) });
  else if (heavy && !had.heavy) found.set(rule, { ...had, heavy });
}

function scanLine(
  line: string,
  cwd: string | undefined,
  ctx: GuardContext,
  rules: GuardPathRules,
  depth: number,
  found: Found,
) {
  let here = cwd;
  for (const part of splitCommands(line)) {
    const words = shellWords(part);
    const commands = shellCommands(words);
    const first = commands[0];
    if (first !== undefined && commands.length === 1 && CD.has(first.program)) {
      const arg = first.args.find((a) => !a.text.startsWith('-') && a.text.toLowerCase() !== '/d')?.text;
      const to = arg === undefined ? ctx.home : expandHome(arg, ctx.home);
      here = to === undefined ? undefined : resolvePath(to, here, rules);
      continue;
    }
    const cls = classifyCommand(part, ctx.task ? { task: ctx.task } : {});
    const rule = cls.risky ? GUARD_RULE_OF[cls.key] : undefined;
    if (rule !== undefined) {
      const heavy = rule === 'E-01' && cls.task === undefined && heavyDelete(words, here, ctx, rules);
      note(found, rule, heavy, cls.key);
    }
    if (commands.some((c) => pushesToPublish(c, ctx))) note(found, 'E-08', false);
    if (depth < 2) {
      for (const c of commands) {
        const inner = innerScript(c);
        if (inner !== undefined && inner.trim() !== '') scanLine(inner, here, ctx, rules, depth + 1, found);
      }
    }
  }
  if (sendsSecretFile(line)) note(found, 'E-09', false, 'cmd.secret-send');
}

interface Target {
  target: string;
  clipped: boolean;
}

/** Past this length the secret filter does not read a text whole before its target is cut. */
const WHOLE_MAX = 4096;

/** A command or a path as a target: secrets filtered, cut to `GUARD_TARGET_MAX`, and whether it was cut. */
function filteredTarget(text: string): Target {
  return {
    target: redactClip(text, GUARD_TARGET_MAX),
    clipped: text.length > WHOLE_MAX || redactClip(text, GUARD_TARGET_MAX + 1).length > GUARD_TARGET_MAX,
  };
}

function hits(found: Found, t: Target): GuardHit[] {
  const out: GuardHit[] = [];
  for (const rule of GUARD_RULES) {
    const f = found.get(rule);
    if (f === undefined) continue;
    out.push({
      rule,
      heavy: f.heavy,
      target: t.target,
      ...(f.key === undefined ? {} : { key: f.key }),
      ...(t.clipped ? { clipped: true as const } : {}),
    });
  }
  return out;
}

const rulesOf = (ctx: GuardContext): GuardPathRules => ({ win: windowsFlavour(ctx), caseless: ctx.caseless === true });

/** E-01…E-05, E-08 and E-09 in a shell command line. The target is the line, secrets filtered. */
export function matchCommand(command: string, ctx: GuardContext = {}): GuardHit[] {
  try {
    const line = command.length > MAX_COMMAND ? command.slice(0, MAX_COMMAND) : command;
    if (line.trim() === '') return [];
    const rules = rulesOf(ctx);
    const start = ctx.cwd ?? ctx.root;
    const found: Found = new Map();
    scanLine(line, start === undefined ? undefined : guardPath(start, rules), ctx, rules, 0, found);
    return found.size === 0 ? [] : hits(found, filteredTarget(command));
  } catch {
    return [];
  }
}

/**
 * E-06 and E-07 for a file a tool writes. Both read the path with its `.` and `..` worked out (and
 * against the folder the call runs in when it is relative): `plans/../settings.json` is the settings
 * file. E-06 also reads the path as written, since a POSIX `..` after a link leaves the link's target.
 */
export function matchWrite(path: string, ctx: GuardContext = {}): GuardHit[] {
  try {
    if (path.trim() === '') return [];
    const out: GuardHit[] = [];
    const rules = rulesOf(ctx);
    const base = ctx.cwd ?? ctx.root;
    const sensitive = ctx.sensitive ?? isSensitivePath;
    if (sensitive(cleanPath(path, rules, base)) || sensitive(path)) {
      const clipped = path.length > GUARD_TARGET_MAX;
      out.push({
        rule: 'E-06',
        heavy: false,
        target: clipFront(path, GUARD_TARGET_MAX),
        ...(clipped ? { clipped: true as const } : {}),
      });
    }
    if (ctx.root !== undefined && !(ctx.own?.(path) ?? false)) {
      const root = guardPath(ctx.root, rules);
      const abs = resolvePath(path, base, rules);
      if (root !== undefined && abs !== undefined && !insidePath(abs, root)) {
        const t = filteredTarget(path);
        out.push({ rule: 'E-07', heavy: false, target: t.target, ...(t.clipped ? { clipped: true as const } : {}) });
      }
    }
    return out;
  } catch {
    return [];
  }
}

/** Every rule one tool call matches, in rule order; nothing for a tool the rules do not read. */
export function matchGuard(call: GuardCall, ctx: GuardContext = {}): GuardHit[] {
  if (GUARD_SHELL_TOOLS.includes(call.tool) && call.command !== undefined) return matchCommand(call.command, ctx);
  if (GUARD_WRITE_TOOLS.includes(call.tool) && call.filePath !== undefined) return matchWrite(call.filePath, ctx);
  return [];
}
