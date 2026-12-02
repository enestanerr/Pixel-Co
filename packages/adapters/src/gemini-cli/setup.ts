// Connection setup for Gemini CLI (docs/06 §7, docs/16 §4, decision 0032 items 4, 9, 11, 12).
// One file: the user `settings.json` in Gemini's folder (`GEMINI_CLI_HOME`, else the home folder,
// then `.gemini`). Formats from the hooks reference (R-42), the telemetry page (R-43) and the MCP
// server page (R-44), read on 2026-11-22:
// - level 1, the hooks: `hooks.<Event>` is a list of groups `{"matcher", "hooks": [handler]}`, a
//   handler `{"type": "command", "name", "command", "timeout"}` with the timeout in milliseconds;
// - level 1, the telemetry: the `telemetry` block (decision 0032 item 4);
// - level 2, the MCP entry: `mcpServers.<name>` with `httpUrl` (Streamable HTTP) and `headers`;
//   `trust` is never written.
// Pure: the current text goes in, the new text and a plain-language summary come out. Other keys
// are left alone and keep their order. A file that is not strict JSON (comments, a trailing comma)
// is not written, since writing it again would drop the person's comments; nor is one where a key
// we edit holds another shape. Then the plan gives the part to add by hand, with `<token>` in place
// of the token (decision 0032 item 11). Undo removes only what
// Seyir wrote: the person's hooks, their own telemetry block and their MCP servers stay.
import { brand } from '@seyir/core';
import type { FileChange, SetupInput, SetupPlan } from '../adapter.ts';
import type { ChannelState, PlanNote } from '../claude-code/setup.ts';
import { forwarderCommand, isForwarderCommand } from '../hook-command.ts';
import { GEMINI_HOOK_EVENTS } from './hook-map.ts';
import { GEMINI_OTLP_PATH } from './otlp.ts';

/** Two seconds: an observing hook must never hold the agent up (docs/06 §2). */
export const GEMINI_HOOK_TIMEOUT_MS = 2000;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

const OUR_ENDPOINT = new RegExp(`^http://127\\.0\\.0\\.1:(\\d{1,5})${GEMINI_OTLP_PATH.replaceAll('/', '\\/')}$`);
const OUR_MCP_URL = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/mcp$/;
/**
 * Settings the person's environment holds that Gemini, or the OpenTelemetry exporter under it, may read
 * in place of the file's telemetry block. Which of Gemini's own and the general OTLP variables wins is
 * not verified (A12 gate, security finding 2): a general OTLP address could send our token and the
 * tool arguments elsewhere, so any of them leaves the block unwritten.
 */
const TELEMETRY_ENV = /^(GEMINI_TELEMETRY_|OTEL_EXPORTER_OTLP_)|^OTEL_(LOGS|METRICS|TRACES)_EXPORTER$/;

/** The hook name of an event: it starts with the product's command name. */
export const geminiHookName = (event: string): string => `${brand.cli}-${event}`;

export function geminiTelemetry(port: number, token: string): Obj {
  return {
    enabled: true,
    target: 'local',
    otlpProtocol: 'http',
    otlpEndpoint: `http://127.0.0.1:${port}${GEMINI_OTLP_PATH}`,
    otlpHeaders: { Authorization: `Bearer ${token}` },
    logPrompts: false,
  };
}

export function geminiMcpEntry(port: number, token: string): Obj {
  return { httpUrl: `http://127.0.0.1:${port}/mcp`, headers: { Authorization: `Bearer ${token}` } };
}

const TELEMETRY_KEYS = Object.keys(geminiTelemetry(0, ''));

// --- layout: the file keeps its indentation, line ending and final newline -------------------

interface Layout {
  indent: string;
  eol: string;
  finalNewline: boolean;
}

function layoutOf(text: string | undefined): Layout {
  if (text === undefined || text.trim() === '') return { indent: '  ', eol: '\n', finalNewline: true };
  const indent = /\n([ \t]+)["}\]]/.exec(text)?.[1] ?? '  ';
  return { indent: indent.slice(0, 10), eol: text.includes('\r\n') ? '\r\n' : '\n', finalNewline: /\n$/.test(text) };
}

function render(value: Obj, layout: Layout): string {
  const body = JSON.stringify(value, null, layout.indent).replace(/\n/g, layout.eol);
  return layout.finalNewline ? body + layout.eol : body;
}

type Parsed = { ok: true; root: Obj } | { ok: false; blocked: PlanNote };

/** Strict JSON only (decision 0032 item 11): a comment or a trailing comma refuses the file. */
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

/** A key the plan edits that holds something other than what Gemini reads there. */
function shapeProblem(root: Obj): string | undefined {
  if (root.hooks !== undefined) {
    if (!isObject(root.hooks)) return 'hooks';
    for (const event of GEMINI_HOOK_EVENTS) {
      const list = root.hooks[event];
      if (list !== undefined && !Array.isArray(list)) return `hooks.${event}`;
    }
  }
  if (root.telemetry !== undefined && !isObject(root.telemetry)) return 'telemetry';
  if (root.mcpServers !== undefined && !isObject(root.mcpServers)) return 'mcpServers';
  if (isObject(root.mcpServers)) {
    const entry = root.mcpServers[brand.mcpServerName];
    if (entry !== undefined && !isObject(entry)) return `mcpServers.${brand.mcpServerName}`;
  }
  return undefined;
}

const handlersOf = (list: unknown): unknown[] =>
  (Array.isArray(list) ? list : []).flatMap((g) => (isObject(g) && Array.isArray(g.hooks) ? g.hooks : []));

const isOurHandler = (h: unknown): boolean => isObject(h) && isForwarderCommand(h.command, 'gemini-cli');

const isOurTelemetry = (t: unknown): t is Obj =>
  isObject(t) && typeof t.otlpEndpoint === 'string' && OUR_ENDPOINT.test(t.otlpEndpoint);

const isOurMcp = (m: unknown): m is Obj => isObject(m) && typeof m.httpUrl === 'string' && OUR_MCP_URL.test(m.httpUrl);

/** Telemetry names set where the agent runs (`TELEMETRY_ENV`): they could send our token elsewhere. */
function envConflicts(env: Readonly<Record<string, string | undefined>>): string[] {
  return Object.keys(env)
    .filter((k) => TELEMETRY_ENV.test(k) && env[k] !== undefined)
    .sort();
}

function warningsOf(root: Obj | undefined): PlanNote[] {
  const config = isObject(root?.hooksConfig) ? root.hooksConfig : {};
  const disabled = Array.isArray(config.disabled) ? config.disabled : [];
  const ours = GEMINI_HOOK_EVENTS.some((e) => disabled.includes(geminiHookName(e)));
  return config.enabled === false || ours ? [{ key: 'setup.warn.hooksOff' }] : [];
}

// --- inspection ------------------------------------------------------------------------------

export function inspectGeminiSettings(input: SetupInput, file: string): Record<string, ChannelState> {
  const off: Record<string, ChannelState> = { hooks: 'off', telemetry: 'off', mcp: 'off' };
  const parsed = parse(input.texts[file]);
  if (!parsed.ok) return off;
  const root = parsed.root;
  const hooks = isObject(root.hooks) ? root.hooks : {};
  const withOurs = GEMINI_HOOK_EVENTS.filter((e) => handlersOf(hooks[e]).some(isOurHandler)).length;
  const t = root.telemetry;
  const wantedT = JSON.stringify(geminiTelemetry(input.port, input.token));
  const telemetry: ChannelState =
    t === undefined
      ? 'off'
      : !isOurTelemetry(t) || envConflicts(input.env.env).length > 0
        ? 'foreign'
        : JSON.stringify(Object.fromEntries(TELEMETRY_KEYS.map((k) => [k, t[k]]))) === wantedT
          ? 'on'
          : 'partial';
  const m = isObject(root.mcpServers) ? root.mcpServers[brand.mcpServerName] : undefined;
  const wantedM = geminiMcpEntry(input.port, input.token);
  const mcp: ChannelState =
    m === undefined
      ? 'off'
      : !isOurMcp(m)
        ? 'foreign'
        : m.httpUrl === wantedM.httpUrl && isObject(m.headers) && m.headers.Authorization === `Bearer ${input.token}`
          ? 'on'
          : 'partial';
  return {
    hooks: withOurs === GEMINI_HOOK_EVENTS.length ? 'on' : withOurs > 0 ? 'partial' : 'off',
    telemetry,
    mcp,
  };
}

// --- setup -----------------------------------------------------------------------------------

/** Ours on every event, as this CLI writes it now; another one of ours is brought up to date. */
function planHooks(root: Obj, command: string): 'add' | 'update' | 'present' {
  const hooks = (root.hooks ?? {}) as Obj;
  root.hooks = hooks;
  let added = 0;
  let updated = 0;
  for (const event of GEMINI_HOOK_EVENTS) {
    const wanted = { type: 'command', name: geminiHookName(event), command, timeout: GEMINI_HOOK_TIMEOUT_MS };
    const list = (hooks[event] ?? []) as unknown[];
    hooks[event] = list;
    let ours = 0;
    for (const group of list) {
      if (!isObject(group) || !Array.isArray(group.hooks)) continue;
      const handlers = group.hooks as unknown[];
      for (let i = 0; i < handlers.length; i++) {
        if (!isOurHandler(handlers[i])) continue;
        ours++;
        if (JSON.stringify(handlers[i]) !== JSON.stringify(wanted)) {
          handlers[i] = { ...wanted };
          updated++;
        }
      }
    }
    if (ours === 0) {
      list.push({ matcher: '*', hooks: [{ ...wanted }] });
      added++;
    }
  }
  return added > 0 ? 'add' : updated > 0 ? 'update' : 'present';
}

/** Our telemetry block; the person's own is never touched (decision 0032 item 4). */
function planTelemetry(root: Obj, input: SetupInput): 'add' | 'update' | 'present' | 'foreign' {
  if (envConflicts(input.env.env).length > 0) return 'foreign';
  const wanted = geminiTelemetry(input.port, input.token);
  const current = root.telemetry;
  if (current === undefined) {
    root.telemetry = wanted;
    return 'add';
  }
  if (!isOurTelemetry(current)) return 'foreign';
  let changes = 0;
  for (const key of TELEMETRY_KEYS) {
    if (JSON.stringify(current[key]) === JSON.stringify(wanted[key])) continue;
    current[key] = wanted[key];
    changes++;
  }
  return changes > 0 ? 'update' : 'present';
}

function planMcp(root: Obj, input: SetupInput): 'add' | 'update' | 'present' | 'foreign' {
  const servers = (root.mcpServers ?? {}) as Obj;
  const wanted = geminiMcpEntry(input.port, input.token);
  const current = servers[brand.mcpServerName];
  if (current === undefined) {
    servers[brand.mcpServerName] = wanted;
    root.mcpServers = servers;
    return 'add';
  }
  if (!isOurMcp(current)) return 'foreign';
  const headers = isObject(current.headers) ? current.headers : {};
  if (current.httpUrl === wanted.httpUrl && headers.Authorization === `Bearer ${input.token}`) return 'present';
  current.httpUrl = wanted.httpUrl;
  current.headers = { ...headers, Authorization: `Bearer ${input.token}` };
  return 'update';
}

const unchanged = (file: string): FileChange[] => [{ file, after: undefined }];

const hookCommand = (input: SetupInput): string | undefined =>
  forwarderCommand(input.command, 'gemini-cli', input.env.platform === 'win32' ? 'powershell' : 'posix');

/** What the person types in place of the token; the engine names the file that holds it. */
const TOKEN_PLACEHOLDER = '<token>';

/**
 * The part to add by hand when the file cannot be written (decision 0032 item 11): what this level
 * writes into a file that has none of it, with `<token>` in place of the token. Level 1 leaves the
 * telemetry block out, with the same warning, when the environment holds telemetry settings. No
 * part when the hook command cannot be built, or when the token would show in it anyway.
 */
function manualPart(
  level: 1 | 2,
  input: SetupInput,
  file: string,
): { note: PlanNote; warnings: PlanNote[] } | undefined {
  const placeholder: SetupInput = { ...input, token: TOKEN_PLACEHOLDER };
  const root: Obj = {};
  const warnings: PlanNote[] = [];
  if (level === 1) {
    const command = hookCommand(input);
    if (command === undefined) return undefined;
    planHooks(root, command);
    if (planTelemetry(root, placeholder) === 'foreign') warnings.push(telemetryConflict(input));
  } else {
    planMcp(root, placeholder);
  }
  const text = JSON.stringify(root, null, 2);
  if (input.token !== '' && text.includes(input.token)) return undefined;
  return { note: { key: 'setup.manual.part', params: { file, text } }, warnings };
}

/**
 * The note for a telemetry the person set themselves: the variables that hold it, or, with none, their
 * own block in the file (A12 gate, finding O5: the key's name is not put into a sentence).
 */
function telemetryConflict(input: SetupInput): PlanNote {
  const names = envConflicts(input.env.env);
  return names.length > 0
    ? { key: 'setup.plan.telemetry.conflict', params: { names: names.join(', ') } }
    : { key: 'setup.plan.telemetry.own' };
}

function blockedPlan(
  level: 1 | 2,
  input: SetupInput,
  file: string,
  blocked: PlanNote,
  warnings: PlanNote[],
): SetupPlan {
  const plan: SetupPlan = { files: unchanged(file), summary: [], warnings, blocked };
  const part = manualPart(level, input, file);
  return part === undefined ? plan : { ...plan, warnings: [...warnings, ...part.warnings], after: [part.note] };
}

export function planGeminiSetup(level: 1 | 2, input: SetupInput, file: string): SetupPlan {
  const text = input.texts[file];
  const parsed = parse(text);
  if (!parsed.ok) return blockedPlan(level, input, file, parsed.blocked, []);
  const root = parsed.root;
  const warnings = warningsOf(root);
  const field = shapeProblem(root);
  if (field !== undefined) {
    return blockedPlan(level, input, file, { key: 'setup.blocked.shape', params: { field } }, warnings);
  }
  const summary: PlanNote[] = [];
  let changed: boolean;
  if (level === 1) {
    const command = hookCommand(input);
    if (command === undefined) {
      const blocked: PlanNote = { key: 'setup.blocked.hookCommand', params: { root: input.command.cli } };
      return { files: unchanged(file), summary: [], warnings, blocked };
    }
    const hooks = planHooks(root, command);
    const telemetry = planTelemetry(root, input);
    if (hooks === 'add') summary.push({ key: 'setup.plan.hooks.add', params: { events: GEMINI_HOOK_EVENTS.length } });
    // The port is not in the command (the forwarder reads it): an update is a new program path.
    if (hooks === 'update') summary.push({ key: 'setup.plan.hooks.command' });
    if (telemetry === 'add') summary.push({ key: 'setup.plan.telemetry.add' });
    if (telemetry === 'update') summary.push({ key: 'setup.plan.telemetry.update' });
    if (telemetry === 'foreign') warnings.push(telemetryConflict(input));
    changed = hooks !== 'present' || telemetry === 'add' || telemetry === 'update';
  } else {
    const mcp = planMcp(root, input);
    if (mcp === 'foreign') {
      const blocked: PlanNote = { key: 'setup.plan.mcp.conflict', params: { name: brand.mcpServerName } };
      return { files: unchanged(file), summary: [], warnings, blocked };
    }
    if (mcp === 'add') summary.push({ key: 'setup.plan.mcp.add', params: { file } });
    if (mcp === 'update') summary.push({ key: 'setup.plan.mcp.update' });
    changed = mcp !== 'present';
  }
  if (!changed) return { files: unchanged(file), summary: [{ key: 'setup.plan.nothing' }], warnings };
  summary.push({ key: 'setup.plan.restart' });
  return { files: [{ file, after: render(root, layoutOf(text)) }], summary, warnings };
}

// --- undo ------------------------------------------------------------------------------------

/** Removes our handlers; a group, an event or `hooks` itself goes only when we emptied it. */
function undoHooks(root: Obj): number {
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
      const kept = (group.hooks as unknown[]).filter((h) => !isOurHandler(h));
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

/** Our keys of our telemetry block; the block goes when nothing of the person's is left in it. */
function undoTelemetry(root: Obj): boolean {
  const t = root.telemetry;
  if (!isOurTelemetry(t)) return false;
  for (const key of TELEMETRY_KEYS) delete t[key];
  if (Object.keys(t).length === 0) delete root.telemetry;
  return true;
}

function undoMcp(root: Obj): boolean {
  const servers = root.mcpServers;
  if (!isObject(servers) || !isOurMcp(servers[brand.mcpServerName])) return false;
  delete servers[brand.mcpServerName];
  if (Object.keys(servers).length === 0) delete root.mcpServers;
  return true;
}

export function planGeminiUndo(input: SetupInput, file: string): SetupPlan {
  const text = input.texts[file];
  if (text === undefined) return { files: unchanged(file), summary: [{ key: 'setup.undo.nothing' }], warnings: [] };
  const parsed = parse(text);
  if (!parsed.ok) return { files: unchanged(file), summary: [], warnings: [], blocked: parsed.blocked };
  const root = parsed.root;
  const warnings = warningsOf(root);
  const handlers = undoHooks(root);
  const telemetry = undoTelemetry(root);
  const mcp = undoMcp(root);
  const summary: PlanNote[] = [];
  if (handlers > 0) summary.push({ key: 'setup.undo.hooks', params: { count: handlers } });
  if (telemetry) summary.push({ key: 'setup.undo.telemetry' });
  if (mcp) summary.push({ key: 'setup.undo.mcp', params: { file } });
  if (handlers === 0 && !telemetry && !mcp) {
    return { files: unchanged(file), summary: [{ key: 'setup.undo.nothing' }], warnings };
  }
  summary.push({ key: 'setup.plan.restart' });
  return { files: [{ file, after: render(root, layoutOf(text)) }], summary, warnings };
}

// --- the difference shown to the person -----------------------------------------------------

const HIDDEN = '«gizli»';
/** A string, and the colon after it when it is a key. */
const JSON_STRING = /"(?:[^"\\\r\n]|\\.)*"(\s*:)?/g;
/** The words Seyir writes as values: the handler type, the matcher, the telemetry target and protocol, our hook names. */
const OUR_WORDS: ReadonlySet<string> = new Set([
  'command',
  '*',
  'local',
  'http',
  ...GEMINI_HOOK_EVENTS.map(geminiHookName),
]);

const isOurValue = (value: unknown): boolean =>
  typeof value === 'string' &&
  (OUR_WORDS.has(value) ||
    OUR_ENDPOINT.test(value) ||
    OUR_MCP_URL.test(value) ||
    isForwarderCommand(value, 'gemini-cli'));

/**
 * Hides the token and the person's own values (TH-06, TH-20; A12 gate, security finding 3): every
 * string value but the keys and what Seyir writes itself, as for Codex. A key's name does not say
 * whether its value is a secret (`DD_APP_KEY`, an `args` list, a URL with a key in its path).
 */
export function maskGeminiSettings(text: string, token: string): string {
  const t = token ? text.split(token).join(HIDDEN) : text;
  return t.replace(JSON_STRING, (s, colon: string | undefined) => {
    if (colon !== undefined) return s;
    let value: unknown;
    try {
      value = JSON.parse(s);
    } catch {
      return JSON.stringify(HIDDEN);
    }
    return value === HIDDEN || isOurValue(value) ? s : JSON.stringify(HIDDEN);
  });
}
