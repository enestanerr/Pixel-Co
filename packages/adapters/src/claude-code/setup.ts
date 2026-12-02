// Connection setup for Claude Code (docs/06 §7, docs/16 §2): what level 1 writes into the user
// settings file, and how it is taken back. Pure: the current text goes in, the new text and a
// plain-language summary come out. Reading, the backup and the atomic write are the engine's.
//
// Merge rules (docs/06 §7.2): other keys are left alone and keep their order; existing hooks
// are never removed, ours is added to each listened event and recognised by its url; an env
// name that already holds another value is not overwritten and that channel is skipped; a
// file that is not valid JSON is not touched. Undo removes what was added, by name (§7.3).
import { brand, envVar, GUARD_HOOK_TIMEOUT_S, GUARD_MATCHER, type MessageKey } from '@seyir/core';

/** The hook events level 1 listens to (docs/06 §2.3). */
export const CLAUDE_CODE_HOOK_EVENTS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'StopFailure',
  'PreCompact',
  'PostCompact',
  'PostModelSwitch',
] as const;

export const CLAUDE_CODE_HOOK_PATH = '/ingest/claude-code/hooks';
/** The guard hooks (A11, docs/15 §2.1, decision 0031): installed by their own plan, only when the person asks. */
export const CLAUDE_CODE_GUARD_TOOL_PATH = '/guard/claude-code/pre-tool-use';
export const CLAUDE_CODE_GUARD_PROMPT_PATH = '/guard/claude-code/user-prompt-submit';
export const OTLP_INGEST_PATH = '/ingest/otlp';

/** The telemetry variables level 1 writes (docs/06 §3.1). Content logs are never among them. */
export const CLAUDE_CODE_TELEMETRY_ENV = [
  'CLAUDE_CODE_ENABLE_TELEMETRY',
  'OTEL_LOGS_EXPORTER',
  'OTEL_METRICS_EXPORTER',
  'OTEL_EXPORTER_OTLP_PROTOCOL',
  'OTEL_EXPORTER_OTLP_ENDPOINT',
  'OTEL_EXPORTER_OTLP_HEADERS',
  'OTEL_LOGS_EXPORT_INTERVAL',
] as const;

const HOOK_TIMEOUT_S = 2;
const ENDPOINT = 'OTEL_EXPORTER_OTLP_ENDPOINT';
const OUR_ENDPOINT = /^http:\/\/127\.0\.0\.1:\d{1,5}\/ingest\/otlp$/;

export interface PlanNote {
  key: MessageKey;
  params?: Record<string, string | number>;
}

export interface SettingsPlan {
  /** The text to write; the unchanged input when nothing changes; absent when blocked. */
  after?: string;
  changed: boolean;
  summary: PlanNote[];
  warnings: PlanNote[];
  /** Why nothing may be written (the file is not JSON, or a known key has another shape). */
  blocked?: PlanNote;
  /** Env names this plan adds, kept by the engine so undo removes exactly these. */
  addedEnv: string[];
  /** Env names this plan removes (undo). */
  removedEnv: string[];
}

export interface ClaudeCodeSetupInput {
  /** The settings file as it is now; undefined when there is none. */
  text: string | undefined;
  port: number;
  token: string;
  /** Also connect the status line (docs/06 §4); off unless asked for. */
  statusLine?: boolean;
  /** How the status line runs the CLI; defaults to `<cli> statusline`. */
  statusCommand?: string;
  /** Managed settings files, as text, for the warnings (docs/06 §7.2). */
  managed?: readonly (string | undefined)[];
  /** Names in the environment the agent inherits: a signal's own OTLP endpoint there would get our headers. */
  inheritedEnv?: readonly string[];
}

export interface ClaudeCodeUndoInput {
  text: string | undefined;
  /** Env names earlier setups added; without a record, the token and our telemetry. */
  envNames?: readonly string[];
  managed?: readonly (string | undefined)[];
}

export type ChannelState = 'on' | 'partial' | 'off' | 'foreign';

export interface ClaudeCodeSettingsState {
  file: 'missing' | 'invalid' | 'ok';
  /** Level 1 when every listened event has our handler and the token is there. */
  level: 0 | 1;
  hooks: 'on' | 'partial' | 'off';
  hookPort?: number;
  telemetry: 'on' | 'off' | 'foreign';
  statusLine: 'on' | 'wrapped' | 'off' | 'foreign';
  token: boolean;
  warnings: PlanNote[];
}

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** The status line command of ours, under whatever path the CLI was started from: the packaged
 * command, the CLI's entry file run by node before the package exists, or the installed package's
 * entry file `<package>/bin/cli.js` (A13.1; karar 0033). */
const OUR_STATUS = new RegExp(
  String.raw`(^|[\s/\\"'])(${brand.cli}(\.[A-Za-z0-9]+)?|apps/cli/src/bin\.ts|${brand.cli}/bin/cli\.js)["']?\s+statusline(\s|$)`,
);
const WRAP = ' --wrap ';
/** Our part of the command exactly as this CLI writes it: two quoted paths, or the bare name. */
const OUR_WRITTEN = new RegExp(String.raw`^(?:'[^']*' '[^']*'|${brand.cli}) statusline$`);

/** Our part and the wrapped tail, when the status line holds a command this CLI wrote. */
function ourParts(command: string): { ours: string; tail: string } | undefined {
  const at = command.indexOf(WRAP);
  const ours = at < 0 ? command : command.slice(0, at);
  return OUR_WRITTEN.test(ours) ? { ours, tail: at < 0 ? '' : command.slice(at) } : undefined;
}

export function defaultStatusCommand(): string {
  return `${brand.cli} statusline`;
}

export function hookHandler(port: number): Obj {
  return {
    type: 'http',
    url: `http://127.0.0.1:${port}${CLAUDE_CODE_HOOK_PATH}`,
    timeout: HOOK_TIMEOUT_S,
    headers: { Authorization: `Bearer $${envVar.token}` },
    allowedEnvVars: [envVar.token],
  };
}

export function telemetryEnv(port: number, token: string): Record<(typeof CLAUDE_CODE_TELEMETRY_ENV)[number], string> {
  return {
    CLAUDE_CODE_ENABLE_TELEMETRY: '1',
    OTEL_LOGS_EXPORTER: 'otlp',
    OTEL_METRICS_EXPORTER: 'none',
    OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
    OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}${OTLP_INGEST_PATH}`,
    OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer ${token}`,
    OTEL_LOGS_EXPORT_INTERVAL: '2000',
  };
}

function isOurHandler(h: unknown): boolean {
  return isObject(h) && h.type === 'http' && typeof h.url === 'string' && h.url.endsWith(CLAUDE_CODE_HOOK_PATH);
}

function isOurEndpoint(v: unknown): boolean {
  return typeof v === 'string' && OUR_ENDPOINT.test(v);
}

/** POSIX single quotes: the status line runs under a POSIX shell, Git Bash on Windows (docs/06 §4). */
export function shellQuote(s: string): string {
  return `'${s.replaceAll("'", `'\\''`)}'`;
}

/** The inverse of `shellQuote`; undefined for anything it did not write. */
export function shellUnquote(s: string): string | undefined {
  let out = '';
  let i = 0;
  while (i < s.length) {
    if (s[i] === "'") {
      const end = s.indexOf("'", i + 1);
      if (end < 0) return undefined;
      out += s.slice(i + 1, end);
      i = end + 1;
    } else if (s[i] === '\\' && s[i + 1] === "'") {
      out += "'";
      i += 2;
    } else {
      return undefined;
    }
  }
  return out;
}

// --- layout: the file keeps its indentation, line ending and final newline -------------------

interface Layout {
  indent: string;
  eol: string;
  finalNewline: boolean;
}

function layoutOf(text: string | undefined): Layout {
  if (text === undefined || text.trim() === '') return { indent: '  ', eol: '\n', finalNewline: true };
  const indent = /\n([ \t]+)["}\]]/.exec(text)?.[1] ?? '  ';
  return {
    indent: indent.slice(0, 10),
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    finalNewline: /\n$/.test(text),
  };
}

function render(value: Obj, layout: Layout): string {
  const body = JSON.stringify(value, null, layout.indent).replace(/\n/g, layout.eol);
  return layout.finalNewline ? body + layout.eol : body;
}

type Parsed = { ok: true; root: Obj } | { ok: false; blocked: PlanNote };

function parse(text: string | undefined): Parsed {
  if (text === undefined || text.trim() === '') return { ok: true, root: {} };
  let value: unknown;
  try {
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, blocked: { key: 'setup.blocked.invalidJson' } };
  }
  if (!isObject(value)) return { ok: false, blocked: { key: 'setup.blocked.shape', params: { field: 'settings' } } };
  return { ok: true, root: value };
}

/** A key the plan edits that holds something other than what Claude Code reads there. */
function shapeProblem(root: Obj): string | undefined {
  if (root.hooks !== undefined) {
    if (!isObject(root.hooks)) return 'hooks';
    for (const event of CLAUDE_CODE_HOOK_EVENTS) {
      const list = root.hooks[event];
      if (list !== undefined && !Array.isArray(list)) return `hooks.${event}`;
    }
  }
  if (root.env !== undefined && !isObject(root.env)) return 'env';
  return undefined;
}

function warningsOf(root: Obj | undefined, managed: readonly (string | undefined)[]): PlanNote[] {
  const out: PlanNote[] = [];
  if (root?.disableAllHooks === true) out.push({ key: 'setup.warn.disableAllHooks' });
  let hooksOnly = false;
  let disableAll = false;
  for (const text of managed) {
    if (text === undefined) continue;
    const parsed = parse(text);
    if (!parsed.ok) continue;
    if (parsed.root.allowManagedHooksOnly === true) hooksOnly = true;
    if (parsed.root.disableAllHooks === true) disableAll = true;
  }
  if (disableAll) out.push({ key: 'setup.warn.managedDisableAll' });
  if (hooksOnly) out.push({ key: 'setup.warn.managedHooksOnly' });
  return out;
}

// --- inspection ------------------------------------------------------------------------------

/**
 * What the file connects now. With `expected` (the running engine's port and token), hooks
 * that point elsewhere or carry another token do not count as connected and say so.
 */
export function inspectClaudeCodeSettings(
  text: string | undefined,
  managed: readonly (string | undefined)[] = [],
  expected?: { port: number; token: string; statusCommand?: string },
): ClaudeCodeSettingsState {
  const off: ClaudeCodeSettingsState = {
    file: text === undefined ? 'missing' : 'ok',
    level: 0,
    hooks: 'off',
    telemetry: 'off',
    statusLine: 'off',
    token: false,
    warnings: warningsOf(undefined, managed),
  };
  if (text === undefined) return off;
  const parsed = parse(text);
  if (!parsed.ok) return { ...off, file: 'invalid' };
  const root = parsed.root;
  let withOurs = 0;
  let hookPort: number | undefined;
  const hooks = isObject(root.hooks) ? root.hooks : {};
  for (const event of CLAUDE_CODE_HOOK_EVENTS) {
    const list = hooks[event];
    const ours = (Array.isArray(list) ? list : [])
      .flatMap((g) => (isObject(g) && Array.isArray(g.hooks) ? g.hooks : []))
      .find(isOurHandler) as Obj | undefined;
    if (!ours) continue;
    withOurs++;
    const port = /^https?:\/\/[^/]*:(\d{1,5})\//.exec(String(ours.url))?.[1];
    if (port !== undefined && hookPort === undefined) hookPort = Number(port);
  }
  const env = isObject(root.env) ? root.env : {};
  const token = typeof env[envVar.token] === 'string' && env[envVar.token] !== '';
  const endpoint = env[ENDPOINT];
  // Another exporter variable sends the logs elsewhere: ours is not what the agent uses.
  const elsewhere = foreignTelemetry(env, managedEnvNames(managed), []).length > 0;
  const telemetry = isOurEndpoint(endpoint)
    ? elsewhere
      ? 'foreign'
      : env.CLAUDE_CODE_ENABLE_TELEMETRY === '1'
        ? 'on'
        : 'off'
    : endpoint === undefined && !elsewhere
      ? 'off'
      : 'foreign';
  const sl = root.statusLine;
  const command = isObject(sl) && typeof sl.command === 'string' ? sl.command : undefined;
  const statusLine =
    sl === undefined
      ? 'off'
      : command !== undefined && OUR_STATUS.test(command)
        ? command.includes(WRAP)
          ? 'wrapped'
          : 'on'
        : 'foreign';
  const hooksState = withOurs === CLAUDE_CODE_HOOK_EVENTS.length ? 'on' : withOurs > 0 ? 'partial' : 'off';
  const warnings = warningsOf(root, managed);
  let current = true;
  if (expected && hookPort !== undefined && hookPort !== expected.port) {
    warnings.push({ key: 'setup.warn.otherPort', params: { port: hookPort } });
    current = false;
  }
  if (expected && token && env[envVar.token] !== expected.token) {
    warnings.push({ key: 'setup.warn.otherToken' });
    current = false;
  }
  // Ours, written from a path this CLI no longer runs from: when that path is gone the line stays
  // empty. The status line is not part of level 1, so only the warning says it (decision 0020).
  const parts = command === undefined ? undefined : ourParts(command);
  if (expected?.statusCommand && parts && parts.ours !== expected.statusCommand) {
    warnings.push({ key: 'setup.warn.statusOld' });
  }
  return {
    file: 'ok',
    level: hooksState === 'on' && token && current ? 1 : 0,
    hooks: hooksState,
    ...(hookPort !== undefined ? { hookPort } : {}),
    telemetry,
    statusLine,
    token,
    warnings,
  };
}

// --- setup -----------------------------------------------------------------------------------

function blockedPlan(blocked: PlanNote, warnings: PlanNote[]): SettingsPlan {
  return { changed: false, summary: [], warnings, blocked, addedEnv: [], removedEnv: [] };
}

/** Adds our handler to every listened event; an existing one is brought to the current port. */
function planHooks(root: Obj, port: number): 'add' | 'update' | 'present' {
  const wanted = hookHandler(port);
  const wantedText = JSON.stringify(wanted);
  let hooks = root.hooks as Obj | undefined;
  if (hooks === undefined) {
    hooks = {};
    root.hooks = hooks;
  }
  let added = 0;
  let updated = 0;
  for (const event of CLAUDE_CODE_HOOK_EVENTS) {
    let list = hooks[event] as unknown[] | undefined;
    if (list === undefined) {
      list = [];
      hooks[event] = list;
    }
    let ours = 0;
    for (const group of list) {
      if (!isObject(group) || !Array.isArray(group.hooks)) continue;
      const handlers = group.hooks as unknown[];
      for (let i = 0; i < handlers.length; i++) {
        if (!isOurHandler(handlers[i])) continue;
        ours++;
        if (JSON.stringify(handlers[i]) !== wantedText) {
          handlers[i] = hookHandler(port);
          updated++;
        }
      }
    }
    if (ours === 0) {
      list.push({ matcher: '*', hooks: [hookHandler(port)] });
      added++;
    }
  }
  return added > 0 ? 'add' : updated > 0 ? 'update' : 'present';
}

interface EnvResult {
  token: 'add' | 'update' | 'present';
  telemetry: 'add' | 'update' | 'present' | 'conflict';
  conflicts: string[];
  added: string[];
}

const OTLP_PREFIX = 'OTEL_EXPORTER_OTLP_';
const HEADERS = 'OTEL_EXPORTER_OTLP_HEADERS';

/** Env names an organisation's managed settings set: they win over the user's file. */
function managedEnvNames(managed: readonly (string | undefined)[]): string[] {
  const names: string[] = [];
  for (const text of managed) {
    if (text === undefined) continue;
    const parsed = parse(text);
    if (parsed.ok && isObject(parsed.root.env)) names.push(...Object.keys(parsed.root.env));
  }
  return names;
}

/**
 * Telemetry settings the agent would combine with ours. A signal's own exporter variable
 * (`OTEL_EXPORTER_OTLP_LOGS_ENDPOINT`…) wins over the general one but still gets the general
 * headers, so our token would travel to that collector; managed settings win over the file.
 */
function foreignTelemetry(env: Obj, managed: readonly string[], inherited: readonly string[]): string[] {
  const ours = new Set<string>(CLAUDE_CODE_TELEMETRY_ENV);
  const names = new Set<string>();
  for (const name of [...Object.keys(env), ...inherited]) {
    if (name.startsWith(OTLP_PREFIX) && !ours.has(name)) names.add(name);
  }
  for (const name of managed) if (ours.has(name) || name.startsWith(OTLP_PREFIX)) names.add(name);
  return [...names].sort();
}

function planEnv(root: Obj, port: number, token: string, foreign: readonly string[]): EnvResult {
  let env = root.env as Obj | undefined;
  if (env === undefined) {
    env = {};
    root.env = env;
  }
  const added: string[] = [];
  // The token's name carries the product prefix: it is ours, and a new token replaces the old one.
  const current = env[envVar.token];
  const tokenState = current === token ? 'present' : current === undefined ? 'add' : 'update';
  if (tokenState !== 'present') env[envVar.token] = token;
  if (tokenState === 'add') added.push(envVar.token);

  if (foreign.length > 0) return { token: tokenState, telemetry: 'conflict', conflicts: [...foreign], added };
  const wanted = telemetryEnv(port, token);
  if (isOurEndpoint(env[ENDPOINT])) {
    let changes = 0;
    for (const name of CLAUDE_CODE_TELEMETRY_ENV) {
      if (env[name] === wanted[name]) continue;
      if (env[name] === undefined) added.push(name);
      env[name] = wanted[name];
      changes++;
    }
    return { token: tokenState, telemetry: changes > 0 ? 'update' : 'present', conflicts: [], added };
  }
  const conflicts = CLAUDE_CODE_TELEMETRY_ENV.filter((n) => env[n] !== undefined && env[n] !== wanted[n]);
  if (conflicts.length > 0) return { token: tokenState, telemetry: 'conflict', conflicts, added };
  for (const name of CLAUDE_CODE_TELEMETRY_ENV) {
    if (env[name] !== undefined) continue;
    env[name] = wanted[name];
    added.push(name);
  }
  return { token: tokenState, telemetry: 'add', conflicts: [], added };
}

function planStatusLine(root: Obj, command: string): 'add' | 'wrap' | 'update' | 'present' | 'unknown' {
  const current = root.statusLine;
  if (current === undefined) {
    root.statusLine = { type: 'command', command };
    return 'add';
  }
  if (!isObject(current) || current.type !== 'command' || typeof current.command !== 'string') return 'unknown';
  if (OUR_STATUS.test(current.command)) {
    // Written from another path (node updated, the folder moved): our part takes the path of
    // now, the command it wraps stays byte for byte. A command we did not write is left as it is.
    const parts = ourParts(current.command);
    if (!parts || parts.ours === command) return 'present';
    current.command = `${command}${parts.tail}`;
    return 'update';
  }
  current.command = `${command}${WRAP}${shellQuote(current.command)}`;
  return 'wrap';
}

export function planClaudeCodeSetup(input: ClaudeCodeSetupInput): SettingsPlan {
  const managed = input.managed ?? [];
  const parsed = parse(input.text);
  if (!parsed.ok) return blockedPlan(parsed.blocked, warningsOf(undefined, managed));
  const root = parsed.root;
  const warnings = warningsOf(root, managed);
  const field = shapeProblem(root);
  if (field !== undefined) return blockedPlan({ key: 'setup.blocked.shape', params: { field } }, warnings);

  const summary: PlanNote[] = [];
  const hooks = planHooks(root, input.port);
  const foreign = foreignTelemetry(
    isObject(root.env) ? root.env : {},
    managedEnvNames(managed),
    input.inheritedEnv ?? [],
  );
  const env = planEnv(root, input.port, input.token, foreign);
  if (hooks === 'add')
    summary.push({ key: 'setup.plan.hooks.add', params: { events: CLAUDE_CODE_HOOK_EVENTS.length } });
  if (hooks === 'update') summary.push({ key: 'setup.plan.hooks.update', params: { port: input.port } });
  if (env.token === 'add') summary.push({ key: 'setup.plan.token.add' });
  if (env.token === 'update') summary.push({ key: 'setup.plan.token.update' });
  if (env.telemetry === 'add') summary.push({ key: 'setup.plan.telemetry.add' });
  if (env.telemetry === 'update') summary.push({ key: 'setup.plan.telemetry.update' });
  if (env.telemetry === 'conflict') {
    summary.push({ key: 'setup.plan.telemetry.conflict', params: { names: env.conflicts.join(', ') } });
  }
  let status: ReturnType<typeof planStatusLine> | undefined;
  if (input.statusLine) {
    status = planStatusLine(root, input.statusCommand ?? defaultStatusCommand());
    if (status === 'add') summary.push({ key: 'setup.plan.statusLine.add' });
    if (status === 'wrap') summary.push({ key: 'setup.plan.statusLine.wrap' });
    if (status === 'update') summary.push({ key: 'setup.plan.statusLine.update' });
    if (status === 'unknown') summary.push({ key: 'setup.plan.statusLine.unknown' });
  }
  const changed =
    hooks !== 'present' ||
    env.token !== 'present' ||
    env.telemetry === 'add' ||
    env.telemetry === 'update' ||
    status === 'add' ||
    status === 'wrap' ||
    status === 'update';
  if (!changed) {
    const unchanged = summary.filter((n) => n.key === 'setup.plan.telemetry.conflict' || n.key.endsWith('.unknown'));
    return {
      after: input.text ?? '',
      changed: false,
      summary: [...unchanged, { key: 'setup.plan.nothing' }],
      warnings,
      addedEnv: [],
      removedEnv: [],
    };
  }
  summary.push({ key: 'setup.plan.restart' });
  return {
    after: render(root, layoutOf(input.text)),
    changed: true,
    summary,
    warnings,
    addedEnv: env.added,
    removedEnv: [],
  };
}

// --- undo ------------------------------------------------------------------------------------

/** Removes our handlers; a group, an event or `hooks` itself goes only when we emptied it. */
function undoHooks(root: Obj, isOurs: (h: unknown) => boolean = isOurHandler): number {
  const hooks = root.hooks;
  if (!isObject(hooks)) return 0;
  let removed = 0;
  for (const event of Object.keys(hooks)) {
    const list = hooks[event];
    if (!Array.isArray(list)) continue;
    let emptied = false;
    for (let g = list.length - 1; g >= 0; g--) {
      const group = list[g];
      if (!isObject(group) || !Array.isArray(group.hooks)) continue;
      const before = group.hooks.length;
      const kept = (group.hooks as unknown[]).filter((h) => !isOurs(h));
      if (kept.length === before) continue;
      removed += before - kept.length;
      if (kept.length === 0) {
        list.splice(g, 1);
        emptied = true;
      } else {
        group.hooks = kept;
      }
    }
    if (emptied && list.length === 0) delete hooks[event];
  }
  if (removed > 0 && Object.keys(hooks).length === 0) delete root.hooks;
  return removed;
}

function undoEnv(root: Obj, recorded: readonly string[] | undefined): string[] {
  const env = root.env;
  if (!isObject(env)) return [];
  const telemetryOurs = env[ENDPOINT] === undefined || isOurEndpoint(env[ENDPOINT]);
  const telemetry = new Set<string>(CLAUDE_CODE_TELEMETRY_ENV);
  const names = new Set<string>(recorded ?? (isOurEndpoint(env[ENDPOINT]) ? CLAUDE_CODE_TELEMETRY_ENV : []));
  names.add(envVar.token);
  const ourHeader = typeof env[envVar.token] === 'string' ? `Authorization=Bearer ${env[envVar.token]}` : undefined;
  const removed: string[] = [];
  for (const name of names) {
    if (!(name in env)) continue;
    // A collector the user has since pointed elsewhere is theirs now, with its variables.
    if (telemetry.has(name) && !telemetryOurs) continue;
    delete env[name];
    removed.push(name);
  }
  // Except our token: it must not keep travelling to that collector.
  if (!telemetryOurs && ourHeader !== undefined && env[HEADERS] === ourHeader) {
    delete env[HEADERS];
    removed.push(HEADERS);
  }
  if (removed.length > 0 && Object.keys(env).length === 0) delete root.env;
  return removed;
}

function undoStatusLine(root: Obj): 'restore' | 'remove' | 'unknown' | undefined {
  const sl = root.statusLine;
  if (!isObject(sl) || typeof sl.command !== 'string' || !OUR_STATUS.test(sl.command)) return undefined;
  const at = sl.command.indexOf(WRAP);
  if (at < 0) {
    delete root.statusLine;
    return 'remove';
  }
  const original = shellUnquote(sl.command.slice(at + WRAP.length));
  if (original === undefined) return 'unknown';
  sl.command = original;
  return 'restore';
}

export function planClaudeCodeUndo(input: ClaudeCodeUndoInput): SettingsPlan {
  const managed = input.managed ?? [];
  if (input.text === undefined) {
    return {
      after: '',
      changed: false,
      summary: [{ key: 'setup.undo.nothing' }],
      warnings: warningsOf(undefined, managed),
      addedEnv: [],
      removedEnv: [],
    };
  }
  const parsed = parse(input.text);
  if (!parsed.ok) return blockedPlan(parsed.blocked, warningsOf(undefined, managed));
  const root = parsed.root;
  const warnings = warningsOf(root, managed);
  const summary: PlanNote[] = [];
  // The guard entries go too: left behind without the engine, they would send every command, file
  // write and prompt to a port that another program may hold by then.
  const handlers = undoHooks(root, (h) => isOurHandler(h) || isGuardHandler(h));
  const env = undoEnv(root, input.envNames);
  const status = undoStatusLine(root);
  if (handlers > 0) summary.push({ key: 'setup.undo.hooks', params: { count: handlers } });
  if (env.length > 0) summary.push({ key: 'setup.undo.env', params: { names: env.join(', ') } });
  if (status === 'restore') summary.push({ key: 'setup.undo.statusLine.restore' });
  if (status === 'remove') summary.push({ key: 'setup.undo.statusLine.remove' });
  if (status === 'unknown') summary.push({ key: 'setup.plan.statusLine.unknown' });
  const changed = handlers > 0 || env.length > 0 || status === 'restore' || status === 'remove';
  if (!changed) {
    return {
      after: input.text,
      changed: false,
      summary: [...summary, { key: 'setup.undo.nothing' }],
      warnings,
      addedEnv: [],
      removedEnv: [],
    };
  }
  summary.push({ key: 'setup.plan.restart' });
  return {
    after: render(root, layoutOf(input.text)),
    changed: true,
    summary,
    warnings,
    addedEnv: [],
    removedEnv: env,
  };
}

// --- level 3: the plugin (decision 0029 items 26–28) ----------------------------------------

export interface ClaudeCodePluginSettingsInput extends ClaudeCodeSetupInput {
  /**
   * Leave our hooks in place: the plugin's own hooks have not been heard yet (`${user_config.*}` in
   * their address is not verified, decision 0029 item 9). Neither added nor removed then.
   */
  keepHooks?: boolean;
}

/**
 * Level 3 in the settings file: the plugin brings the hooks itself, so ours go once the plugin's are
 * heard (`keepHooks` until then); the token and the telemetry stay, or are added as level 1 adds
 * them, since each level holds the one below (docs/03 §6); the status line is added only when
 * asked for, and kept as it is otherwise. With `keepHooks`, `keptHooks` counts our handlers left.
 */
export function planClaudeCodePluginSettings(input: ClaudeCodePluginSettingsInput): SettingsPlan & {
  keptHooks?: number;
} {
  const managed = input.managed ?? [];
  const parsed = parse(input.text);
  if (!parsed.ok) return blockedPlan(parsed.blocked, warningsOf(undefined, managed));
  const root = parsed.root;
  const warnings = warningsOf(root, managed);
  const field = shapeProblem(root);
  if (field !== undefined) return blockedPlan({ key: 'setup.blocked.shape', params: { field } }, warnings);

  const summary: PlanNote[] = [];
  // Counted on a copy when they stay: the text written keeps them as they are.
  const kept = input.keepHooks ? undoHooks(JSON.parse(JSON.stringify(root)) as typeof root) : 0;
  const handlers = input.keepHooks ? 0 : undoHooks(root);
  const foreign = foreignTelemetry(
    isObject(root.env) ? root.env : {},
    managedEnvNames(managed),
    input.inheritedEnv ?? [],
  );
  const env = planEnv(root, input.port, input.token, foreign);
  if (handlers > 0) summary.push({ key: 'setup.plan.plugin.hooks', params: { count: handlers } });
  if (env.token === 'add') summary.push({ key: 'setup.plan.token.add' });
  if (env.token === 'update') summary.push({ key: 'setup.plan.token.update' });
  if (env.telemetry === 'add') summary.push({ key: 'setup.plan.telemetry.add' });
  if (env.telemetry === 'update') summary.push({ key: 'setup.plan.telemetry.update' });
  if (env.telemetry === 'conflict') {
    summary.push({ key: 'setup.plan.telemetry.conflict', params: { names: env.conflicts.join(', ') } });
  }
  let status: ReturnType<typeof planStatusLine> | undefined;
  if (input.statusLine) {
    status = planStatusLine(root, input.statusCommand ?? defaultStatusCommand());
    if (status === 'add') summary.push({ key: 'setup.plan.statusLine.add' });
    if (status === 'wrap') summary.push({ key: 'setup.plan.statusLine.wrap' });
    if (status === 'update') summary.push({ key: 'setup.plan.statusLine.update' });
    if (status === 'unknown') summary.push({ key: 'setup.plan.statusLine.unknown' });
  }
  const changed =
    handlers > 0 ||
    env.token !== 'present' ||
    env.telemetry === 'add' ||
    env.telemetry === 'update' ||
    status === 'add' ||
    status === 'wrap' ||
    status === 'update';
  const keptHooks = input.keepHooks ? { keptHooks: kept } : {};
  if (!changed) {
    return { after: input.text ?? '', changed: false, summary, warnings, addedEnv: [], removedEnv: [], ...keptHooks };
  }
  return {
    after: render(root, layoutOf(input.text)),
    changed: true,
    summary,
    warnings,
    addedEnv: env.added,
    removedEnv: [],
    ...keptHooks,
  };
}

// --- the guard hooks (A11, decision 0031 item 3) ---------------------------------------------

/**
 * The two guard entries, each in a group of its own next to the monitoring hook's. They do not
 * depend on the connection level: level 1–3 plans leave them alone (`isOurHandler` reads only the
 * monitoring address), and they stay in the user settings file at level 3 too. The full undo
 * (`planClaudeCodeUndo`) takes them out with the rest.
 */
const GUARD_ENTRIES: ReadonlyArray<{
  event: (typeof CLAUDE_CODE_HOOK_EVENTS)[number];
  path: string;
  matcher?: string;
}> = [
  { event: 'PreToolUse', path: CLAUDE_CODE_GUARD_TOOL_PATH, matcher: GUARD_MATCHER },
  { event: 'UserPromptSubmit', path: CLAUDE_CODE_GUARD_PROMPT_PATH },
];

export function guardHandler(port: number, path: string): Obj {
  return {
    type: 'http',
    url: `http://127.0.0.1:${port}${path}`,
    timeout: GUARD_HOOK_TIMEOUT_S,
    headers: { Authorization: `Bearer $${envVar.token}` },
    allowedEnvVars: [envVar.token],
  };
}

const isGuardHandler = (h: unknown, path?: string): boolean =>
  isObject(h) &&
  h.type === 'http' &&
  typeof h.url === 'string' &&
  (path === undefined
    ? h.url.endsWith(CLAUDE_CODE_GUARD_TOOL_PATH) || h.url.endsWith(CLAUDE_CODE_GUARD_PROMPT_PATH)
    : h.url.endsWith(path));

/** The groups of `event` that hold a guard handler for `path`. */
function guardGroups(root: Obj, event: string, path: string): Obj[] {
  const hooks = isObject(root.hooks) ? root.hooks : {};
  const list = hooks[event];
  return (Array.isArray(list) ? list : []).filter(
    (g): g is Obj => isObject(g) && Array.isArray(g.hooks) && g.hooks.some((h) => isGuardHandler(h, path)),
  );
}

/**
 * The guard hooks in the file (`SetupChannels.guard`): `on` when both entries are there for the
 * running engine (its port, the tool entry's matcher, its token), `off` when neither is, and
 * `partial` otherwise. With `expected` absent, any port and a token of any value count.
 */
export function inspectClaudeCodeGuard(
  text: string | undefined,
  expected?: { port: number; token: string },
): 'on' | 'partial' | 'off' {
  if (text === undefined) return 'off';
  const parsed = parse(text);
  if (!parsed.ok) return 'off';
  const root = parsed.root;
  let present = 0;
  let good = 0;
  for (const entry of GUARD_ENTRIES) {
    const groups = guardGroups(root, entry.event, entry.path);
    if (groups.length === 0) continue;
    present++;
    const right = groups.some((g) => {
      const handler = (g.hooks as unknown[]).find((h) => isGuardHandler(h, entry.path)) as Obj;
      const port = expected === undefined || handler.url === `http://127.0.0.1:${expected.port}${entry.path}`;
      return port && (entry.matcher === undefined || g.matcher === entry.matcher);
    });
    if (right) good++;
  }
  if (present === 0) return 'off';
  const env = isObject(root.env) ? root.env : {};
  const token =
    expected === undefined
      ? typeof env[envVar.token] === 'string' && env[envVar.token] !== ''
      : env[envVar.token] === expected.token;
  return good === GUARD_ENTRIES.length && token ? 'on' : 'partial';
}

/** Adds the guard entries, or brings ours to the current port and matcher. */
function planGuardHooks(root: Obj, port: number): 'add' | 'update' | 'present' {
  let hooks = root.hooks as Obj | undefined;
  if (hooks === undefined) {
    hooks = {};
    root.hooks = hooks;
  }
  let added = 0;
  let updated = 0;
  for (const entry of GUARD_ENTRIES) {
    let list = hooks[entry.event] as unknown[] | undefined;
    if (list === undefined) {
      list = [];
      hooks[entry.event] = list;
    }
    const wantedText = JSON.stringify(guardHandler(port, entry.path));
    let ours = 0;
    for (const group of list) {
      if (!isObject(group) || !Array.isArray(group.hooks)) continue;
      const handlers = group.hooks as unknown[];
      let mine = 0;
      for (let i = 0; i < handlers.length; i++) {
        if (!isGuardHandler(handlers[i], entry.path)) continue;
        mine++;
        if (JSON.stringify(handlers[i]) !== wantedText) {
          handlers[i] = guardHandler(port, entry.path);
          updated++;
        }
      }
      ours += mine;
      // A group of ours alone takes the matcher back; a group someone shares is theirs to set.
      const alone = mine > 0 && mine === handlers.length;
      if (alone && entry.matcher !== undefined && group.matcher !== entry.matcher) {
        group.matcher = entry.matcher;
        updated++;
      }
    }
    if (ours === 0) {
      const handler = guardHandler(port, entry.path);
      list.push(entry.matcher === undefined ? { hooks: [handler] } : { matcher: entry.matcher, hooks: [handler] });
      added++;
    }
  }
  return added > 0 ? 'add' : updated > 0 ? 'update' : 'present';
}

export interface ClaudeCodeGuardInput {
  text: string | undefined;
  port: number;
  token: string;
  /** Install (`true`) or take out. */
  on: boolean;
  managed?: readonly (string | undefined)[];
}

/**
 * The guard plan (decision 0031 item 3). Installing adds both entries with the token header and
 * the token when the file has none; taking out removes only the guard handlers and leaves the
 * token, which the monitoring hook may still use. Everything else stays as it is.
 */
export function planClaudeCodeGuard(input: ClaudeCodeGuardInput): SettingsPlan {
  const managed = input.managed ?? [];
  const nothing = (key: MessageKey, warnings: PlanNote[]): SettingsPlan => ({
    after: input.text ?? '',
    changed: false,
    summary: [{ key }],
    warnings,
    addedEnv: [],
    removedEnv: [],
  });
  if (!input.on && input.text === undefined)
    return nothing('guard.setup.nothingToRemove', warningsOf(undefined, managed));
  const parsed = parse(input.text);
  if (!parsed.ok) return blockedPlan(parsed.blocked, warningsOf(undefined, managed));
  const root = parsed.root;
  const warnings = warningsOf(root, managed);
  const field = shapeProblem(root);
  if (field !== undefined) return blockedPlan({ key: 'setup.blocked.shape', params: { field } }, warnings);

  if (!input.on) {
    const removed = undoHooks(root, (h) => isGuardHandler(h));
    if (removed === 0) return nothing('guard.setup.nothingToRemove', warnings);
    return {
      after: render(root, layoutOf(input.text)),
      changed: true,
      summary: [{ key: 'guard.setup.remove', params: { count: removed } }, { key: 'setup.plan.restart' }],
      warnings,
      addedEnv: [],
      removedEnv: [],
    };
  }
  const hooks = planGuardHooks(root, input.port);
  let env = root.env as Obj | undefined;
  if (env === undefined) {
    env = {};
    root.env = env;
  }
  const current = env[envVar.token];
  const token = current === input.token ? 'present' : current === undefined ? 'add' : 'update';
  if (token !== 'present') env[envVar.token] = input.token;
  if (hooks === 'present' && token === 'present') return nothing('guard.setup.nothing', warnings);
  const summary: PlanNote[] = [];
  if (hooks === 'add') summary.push({ key: 'guard.setup.add' });
  if (hooks === 'update') summary.push({ key: 'guard.setup.update', params: { port: input.port } });
  if (token === 'add') summary.push({ key: 'setup.plan.token.add' });
  if (token === 'update') summary.push({ key: 'setup.plan.token.update' });
  summary.push({ key: 'setup.plan.restart' });
  return {
    after: render(root, layoutOf(input.text)),
    changed: true,
    summary,
    warnings,
    addedEnv: token === 'add' ? [envVar.token] : [],
    removedEnv: [],
  };
}

/** `seyir@seyir`: the plugin in the marketplace the repository is (decision 0029). */
export const CLAUDE_CODE_PLUGIN = `${brand.pluginName}@${brand.marketplaceName}`;
/** The agent's command; it is looked up on PATH, never run to find out (decision 0008). */
export const CLAUDE_CODE_COMMAND = 'claude';

export interface PluginCommand {
  /** The arguments after the agent's command. */
  args: string[];
  note: PlanNote;
  /** The values it reads from its standard input, by name; never on the command line. */
  stdin?: Array<'port' | 'token'>;
}

/**
 * The commands of level 3, in the order they run (decision 0029 items 10, 26): the marketplace from
 * the folder that holds `.claude-plugin/marketplace.json`, the plugin for the user, then its two
 * values through standard input, so the key never shows in a process list.
 */
export function pluginInstallCommands(root: string, port: number): PluginCommand[] {
  return [
    {
      args: ['plugin', 'marketplace', 'add', root],
      note: { key: 'setup.command.marketplaceAdd', params: { root } },
    },
    {
      args: ['plugin', 'install', CLAUDE_CODE_PLUGIN, '--scope', 'user'],
      note: { key: 'setup.command.install' },
    },
    {
      args: ['plugin', 'configure', CLAUDE_CODE_PLUGIN, '--values-stdin'],
      note: { key: 'setup.command.configure', params: { port } },
      stdin: ['port', 'token'],
    },
  ];
}

/** Undo of level 3 (decision 0029 item 28): the plugin, then its marketplace. */
export function pluginUndoCommands(): PluginCommand[] {
  return [
    {
      args: ['plugin', 'uninstall', CLAUDE_CODE_PLUGIN, '--scope', 'user'],
      note: { key: 'setup.command.uninstall' },
    },
    {
      args: ['plugin', 'marketplace', 'remove', brand.marketplaceName],
      note: { key: 'setup.command.marketplaceRemove' },
    },
  ];
}

/** What `configure --values-stdin` reads: one JSON object of one-line strings (decision 0029 item 10). */
export function pluginConfigInput(port: number, token: string): string {
  return JSON.stringify({ port: String(port), token });
}

/** Where an organisation's managed settings live (read only, for the warnings). */
export function claudeCodeManagedSettingsPaths(platform: string): string[] {
  if (platform === 'win32') {
    return ['C:/Program Files/ClaudeCode/managed-settings.json', 'C:/ProgramData/ClaudeCode/managed-settings.json'];
  }
  if (platform === 'darwin') return ['/Library/Application Support/ClaudeCode/managed-settings.json'];
  return ['/etc/claude-code/managed-settings.json'];
}
