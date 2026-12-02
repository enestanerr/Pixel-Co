// Connection setup for Codex CLI (docs/06 §7, docs/16 §3, decision 0032 items 9–12). Pure: the
// current texts go in, the new texts and a plain-language summary come out; reading, the backup,
// the atomic write and the undo are the engine's (İ-03).
//
// Level 1: one forwarder entry for each installed event in `CODEX_HOME/hooks.json`, in the format of
// https://learn.chatgpt.com/docs/hooks.md as read on 2026-11-22 [K1]:
// `{"hooks": {"<Event>": [{"hooks": [{"type": "command", "command": …, "timeout": 2}]}]}}`. Codex asks
// the person to approve a changed hook in `/hooks` before it runs (item 12). The same hooks written
// inline in `config.toml` (`[hooks]`) make Codex read both sources: Seyir does not write then.
// Level 2: one `[mcp_servers.<name>]` table in `CODEX_HOME/config.toml` with `url` and `http_headers`
// (https://learn.chatgpt.com/docs/extend/mcp.md and the configuration reference [K9][K23]). There is
// no TOML library (item 10): the file is read line by line, only that table is found, added, changed
// or removed, and every other byte stays as it was. A shape the line reading cannot be sure of
// (an inline table, a dotted key, the header twice, a sub-table, a value over several lines) is not
// written; the plan is blocked instead.
import path from 'node:path';
import { brand } from '@seyir/core';
import type { AdapterEnv, FileChange, SetupInput, SetupPlan } from '../adapter.ts';
import type { ChannelState, PlanNote } from '../claude-code/setup.ts';
import { forwarderCommand, isForwarderCommand } from '../hook-command.ts';
import { codexHome } from './discover.ts';
import { CODEX_HOOK_EVENTS } from './hook-map.ts';

export const CODEX_HOOK_TIMEOUT_S = 2;
const HIDDEN = '«gizli»';

export const codexHooksFile = (env: AdapterEnv): string => path.join(codexHome(env), 'hooks.json');
export const codexConfigFile = (env: AdapterEnv): string => path.join(codexHome(env), 'config.toml');

/** The address the MCP entry points at: the engine on this computer. */
export const codexMcpUrl = (port: number): string => `http://127.0.0.1:${port}/mcp`;
const OUR_URL = /^http:\/\/127\.0\.0\.1:(\d{1,5})\/mcp$/;

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

// --- hooks.json ------------------------------------------------------------------------------

interface Layout {
  bom: boolean;
  indent: string;
  eol: string;
  finalNewline: boolean;
}

function layoutOf(text: string | undefined): Layout {
  if (text === undefined || text.trim() === '') return { bom: false, indent: '  ', eol: '\n', finalNewline: true };
  const indent = /\n([ \t]+)["}\]]/.exec(text)?.[1] ?? '  ';
  return {
    bom: text.charCodeAt(0) === 0xfeff,
    indent: indent.slice(0, 10),
    eol: text.includes('\r\n') ? '\r\n' : '\n',
    finalNewline: /\n$/.test(text),
  };
}

function render(value: Obj, layout: Layout): string {
  const body = JSON.stringify(value, null, layout.indent).replace(/\n/g, layout.eol);
  return (layout.bom ? '\ufeff' : '') + (layout.finalNewline ? body + layout.eol : body);
}

type Parsed = { ok: true; root: Obj } | { ok: false; blocked: PlanNote };

/** Strict JSON only (item 11): a comment or a trailing comma would be lost on rewriting. */
function parseHooks(text: string | undefined, file: string): Parsed {
  if (text === undefined || text.trim() === '') return { ok: true, root: {} };
  let value: unknown;
  try {
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, blocked: { key: 'setup.blocked.invalidJsonFile', params: { file } } };
  }
  const shape = (field: string): Parsed => ({
    ok: false,
    blocked: { key: 'setup.blocked.shapeFile', params: { file, field } },
  });
  if (!isObject(value)) return shape('hooks');
  const hooks = value.hooks;
  if (hooks !== undefined) {
    if (!isObject(hooks)) return shape('hooks');
    for (const event of CODEX_HOOK_EVENTS) {
      if (hooks[event] !== undefined && !Array.isArray(hooks[event])) return shape(`hooks.${event}`);
    }
  }
  return { ok: true, root: value };
}

const handlerOf = (command: string): Obj => ({ type: 'command', command, timeout: CODEX_HOOK_TIMEOUT_S });

/** Our entry: a command handler whose command is the forwarder this CLI writes for Codex. */
const isOurHandler = (h: unknown): h is Obj =>
  isObject(h) && h.type === 'command' && isForwarderCommand(h.command, 'codex');

/** The forwarder command for the shell Codex runs hooks with: `cmd.exe /C` on Windows, `$SHELL -lc` elsewhere. */
function hookCommand(input: SetupInput): string | undefined {
  return forwarderCommand(input.command, 'codex', input.env.platform === 'win32' ? 'cmd' : 'posix');
}

/** Adds our entry to every installed event; one of ours with another command or timeout is rewritten. */
function planHooks(root: Obj, command: string): { added: number; updated: number } {
  const wanted = JSON.stringify(handlerOf(command));
  if (root.hooks === undefined) root.hooks = {};
  const hooks = root.hooks as Obj;
  let added = 0;
  let updated = 0;
  for (const event of CODEX_HOOK_EVENTS) {
    if (hooks[event] === undefined) hooks[event] = [];
    const list = hooks[event] as unknown[];
    let ours = 0;
    for (const group of list) {
      if (!isObject(group) || !Array.isArray(group.hooks)) continue;
      const handlers = group.hooks as unknown[];
      for (let i = 0; i < handlers.length; i++) {
        if (!isOurHandler(handlers[i])) continue;
        ours++;
        if (JSON.stringify(handlers[i]) !== wanted) {
          handlers[i] = handlerOf(command);
          updated++;
        }
      }
    }
    if (ours === 0) {
      // No matcher: every tool, every source (the hooks page: a missing matcher matches all).
      list.push({ hooks: [handlerOf(command)] });
      added++;
    }
  }
  return { added, updated };
}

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

// --- config.toml, line by line ----------------------------------------------------------------

interface TomlLine {
  text: string;
  /** `\n`, `\r\n`, or empty for a last line without one. */
  eol: string;
  /** The line starts a statement: it is not inside a multi-line string, array or inline table. */
  top: boolean;
}

/** Follows strings, comments and brackets through one line; what is still open carries to the next. */
function scanLine(
  body: string,
  depth: number,
  multi: string | undefined,
): { depth: number; multi: string | undefined } {
  let i = 0;
  while (i < body.length) {
    if (multi !== undefined) {
      const k = body.indexOf(multi, i);
      if (k < 0) return { depth, multi };
      i = k + 3;
      multi = undefined;
      continue;
    }
    const c = body[i];
    if (c === '#') break;
    if (c === '"' || c === "'") {
      const triple = c.repeat(3);
      if (body.startsWith(triple, i)) {
        multi = triple;
        i += 3;
        continue;
      }
      i++;
      while (i < body.length && body[i] !== c) i += c === '"' && body[i] === '\\' ? 2 : 1;
      i++;
      continue;
    }
    if (c === '[' || c === '{') depth++;
    else if ((c === ']' || c === '}') && depth > 0) depth--;
    i++;
  }
  return { depth, multi };
}

function tomlLines(text: string): { lines: TomlLine[]; open: boolean } {
  const lines: TomlLine[] = [];
  let state: { depth: number; multi: string | undefined } = { depth: 0, multi: undefined };
  let at = 0;
  while (at < text.length) {
    const nl = text.indexOf('\n', at);
    const cr = nl > at && text[nl - 1] === '\r';
    const body = text.slice(at, nl < 0 ? text.length : cr ? nl - 1 : nl);
    lines.push({ text: body, eol: nl < 0 ? '' : cr ? '\r\n' : '\n', top: state.depth === 0 && !state.multi });
    state = scanLine(body, state.depth, state.multi);
    at = nl < 0 ? text.length : nl + 1;
  }
  return { lines, open: state.depth !== 0 || state.multi !== undefined };
}

const joinLines = (lines: readonly TomlLine[]): string => lines.map((l) => l.text + l.eol).join('');

const BARE = /^[A-Za-z0-9_-]+/;

/** A dotted key starting at `s[at]`: its parts and where it ends; undefined when there is none. */
function keyPath(s: string, at: number): { keys: string[]; end: number } | undefined {
  const keys: string[] = [];
  let i = at;
  for (;;) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      let key = '';
      while (j < s.length && s[j] !== '"') {
        if (s[j] === '\\') j++;
        key += s[j] ?? '';
        j++;
      }
      if (s[j] !== '"') return undefined;
      keys.push(key);
      i = j + 1;
    } else if (c === "'") {
      const j = s.indexOf("'", i + 1);
      if (j < 0) return undefined;
      keys.push(s.slice(i + 1, j));
      i = j + 1;
    } else {
      const m = BARE.exec(s.slice(i));
      if (!m) return undefined;
      keys.push(m[0]);
      i += m[0].length;
    }
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (s[i] !== '.') return { keys, end: i };
    i++;
  }
}

type Statement =
  | { kind: 'blank' }
  | { kind: 'header'; keys: string[]; array: boolean }
  | { kind: 'key'; keys: string[]; value: string }
  | { kind: 'unknown' };

/** What a line that starts a statement is: a comment or blank, a table header, a `key = value`. */
function statementOf(text: string): Statement {
  const t = text.trimStart();
  if (t === '' || t.startsWith('#')) return { kind: 'blank' };
  if (t.startsWith('[')) {
    const array = t.startsWith('[[');
    const k = keyPath(t, array ? 2 : 1);
    const close = array ? ']]' : ']';
    if (!k || !t.startsWith(close, k.end)) return { kind: 'unknown' };
    const rest = t.slice(k.end + close.length).trim();
    return rest === '' || rest.startsWith('#') ? { kind: 'header', keys: k.keys, array } : { kind: 'unknown' };
  }
  const k = keyPath(t, 0);
  if (!k || t[k.end] !== '=') return { kind: 'unknown' };
  return { kind: 'key', keys: k.keys, value: t.slice(k.end + 1).trim() };
}

/** A one-line string value (`"…"` or `'…'`, a comment may follow); undefined for anything else. */
function stringValue(value: string): string | undefined {
  return (/^"((?:[^"\\]|\\.)*)"\s*(?:#.*)?$/.exec(value) ?? /^'([^']*)'\s*(?:#.*)?$/.exec(value))?.[1];
}

const HEADERS_VALUE = /^\{\s*(?:Authorization|"Authorization")\s*=\s*"Bearer ([^"\\]*)"\s*\}\s*(?:#.*)?$/;

/** Whether `config.toml` holds hooks inline: a `[hooks…]` table or a root key `hooks…` (item 9). */
export function codexTomlHasHooks(text: string | undefined): boolean {
  if (!text) return false;
  let root = true;
  for (const line of tomlLines(text).lines) {
    if (!line.top) continue;
    const st = statementOf(line.text);
    if (st.kind === 'header') {
      if (st.keys[0] === 'hooks') return true;
      root = false;
    } else if (root && st.kind === 'key' && st.keys[0] === 'hooks') return true;
  }
  return false;
}

/**
 * Whether `config.toml` turns hooks off for every session: `hooks = false` in `[features]`, or the
 * dotted `features.hooks = false` (docs/16 §3). A profile's own `[profiles.x.features]` applies only
 * with that profile and is not read; an inline `features = {…}` is not read either.
 */
export function codexTomlHooksOff(text: string | undefined): boolean {
  if (!text) return false;
  let table: string[] = [];
  for (const line of tomlLines(text).lines) {
    if (!line.top) continue;
    const st = statementOf(line.text);
    // An array of tables is never `[features]`; its keys must not read as the root's.
    if (st.kind === 'header') table = st.array ? ['[[', ...st.keys] : st.keys;
    else if (st.kind === 'key') {
      const full = [...table, ...st.keys];
      if (full.length === 2 && full[0] === 'features' && full[1] === 'hooks' && /^false\s*(?:#.*)?$/.test(st.value)) {
        return true;
      }
    }
  }
  return false;
}

/** What level 1 tells the person besides the change: hooks switched off in `config.toml` (item 9). */
export function codexSetupWarnings(input: SetupInput): PlanNote[] {
  const off: PlanNote[] = codexTomlHooksOff(input.texts[codexConfigFile(input.env)])
    ? [{ key: 'setup.warn.hooksOff' }]
    : [];
  return [...off, ...shellWarnings(input.env)];
}

/** The shells the POSIX wrapper's quoting and redirection are written for. */
const POSIX_SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh']);

/**
 * Codex runs a hook with `$SHELL -lc` outside Windows (A12 gate, security finding 6): in another
 * shell (tcsh, nu, fish, pwsh) the wrapper's quotes and `2>&1` may fail and print an error on every
 * hook. Only the name is put in the note, cut to the characters a program name holds.
 */
function shellWarnings(env: AdapterEnv): PlanNote[] {
  if (env.platform === 'win32') return [];
  const shell = env.env.SHELL?.trim();
  if (!shell) return [];
  const name = shell.slice(shell.lastIndexOf('/') + 1);
  if (POSIX_SHELLS.has(name)) return [];
  return [{ key: 'setup.warn.shell', params: { shell: name.replace(/[^A-Za-z0-9._+-]/g, '').slice(0, 32) || '?' } }];
}

/**
 * A `CODEX_HOME` that is not an absolute path on this computer (A12 gate, security finding 5): Codex
 * resolves a relative one from whatever folder it starts in, so no one file is the person's, and the
 * engine would write into its own working folder, maybe a project. A network path is never touched.
 * Judged with this computer's path rules, the ones the engine writes the files with: on Windows only
 * a path with its drive letter.
 */
function homeProblem(env: AdapterEnv): PlanNote | undefined {
  const value = env.env.CODEX_HOME?.trim();
  if (!value) return undefined;
  const local =
    path.isAbsolute(value) && !/^[\\/]{2}/.test(value) && (path.sep === '/' || /^[A-Za-z]:[\\/]/.test(value));
  return local ? undefined : { key: 'setup.blocked.agentHome', params: { name: 'CODEX_HOME' } };
}

interface McpTable {
  header: number;
  /** The table's last line that holds a key or a value; comments and blank lines after it are not its. */
  end: number;
  url?: { line: number; value: string | undefined };
  headers?: { line: number; token: string };
}

interface McpScan {
  lines: TomlLine[];
  /** The field to name when the file holds the table in a shape the line reading does not write. */
  problem?: string;
  table?: McpTable;
}

const sameKeys = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((k, i) => k === b[i]);

/** Finds the `[mcp_servers.<name>]` table, or the reason it may not be written by lines. */
function scanMcp(text: string, name: string): McpScan {
  const { lines, open } = tomlLines(text);
  const ours = ['mcp_servers', name];
  const field = `mcp_servers.${name}`;
  if (open) return { lines, problem: field };
  let table: string[] = [];
  let found: McpTable | undefined;
  let inOurs = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] as TomlLine;
    if (!line.top) {
      // The rest of a value over several lines. Seyir writes `url` and `http_headers` on one line each.
      if (inOurs && found) {
        if (found.end === found.url?.line || found.end === found.headers?.line) return { lines, problem: field };
        found.end = i;
      }
      continue;
    }
    const st = statementOf(line.text);
    if (st.kind === 'blank') continue;
    if (st.kind === 'unknown') return { lines, problem: field };
    if (st.kind === 'header') {
      table = st.keys;
      inOurs = !st.array && sameKeys(st.keys, ours);
      if (st.keys[0] !== 'mcp_servers') continue;
      if (st.array && (st.keys.length === 1 || st.keys[1] === name)) return { lines, problem: field };
      if (st.keys.length > 2 && st.keys[1] === name) return { lines, problem: field };
      if (inOurs) {
        if (found) return { lines, problem: field };
        found = { header: i, end: i };
      }
      continue;
    }
    if (inOurs && found) {
      found.end = i;
      const key = st.keys[0];
      if ((key === 'url' || key === 'http_headers') && st.keys.length > 1) return { lines, problem: field };
      if (key === 'url' && st.keys.length === 1) {
        if (found.url) return { lines, problem: field };
        found.url = { line: i, value: stringValue(st.value) };
      }
      if (key === 'http_headers' && st.keys.length === 1) {
        const m = HEADERS_VALUE.exec(st.value);
        if (!m || found.headers) return { lines, problem: field };
        found.headers = { line: i, token: m[1] ?? '' };
      }
      continue;
    }
    // A key elsewhere that defines the table another way: `mcp_servers = {…}` at the root,
    // `mcp_servers.<name>…` as a dotted key, `<name> = {…}` under `[mcp_servers]`.
    const full = [...table, ...st.keys];
    if (full[0] === 'mcp_servers' && (full.length === 1 || full[1] === name)) return { lines, problem: field };
  }
  return { lines, ...(found ? { table: found } : {}) };
}

/** A TOML basic string; undefined when the text holds a control character. */
function tomlString(s: string): string | undefined {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return undefined;
  }
  return `"${s.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;
}

function serverHeader(name: string): string {
  return /^[A-Za-z0-9_-]+$/.test(name) ? `[mcp_servers.${name}]` : `[mcp_servers.${tomlString(name) ?? '""'}]`;
}

/** Our table as the last part of the file: one blank line before it unless the file is empty. */
function appendTable(text: string, block: readonly string[], eol: string): string {
  const body = block.join(eol);
  if (text === '') return body + eol;
  if (text.endsWith('\n')) return text + eol + body + eol;
  // The file ends without a line break and keeps doing so.
  return text + eol + eol + body;
}

/** The inverse of `appendTable`: the table, the one blank line before it, and the line break added. */
function removeTable(lines: readonly TomlLine[], table: McpTable): TomlLine[] {
  const out = [...lines];
  const lastWithoutBreak = table.end === lines.length - 1 && lines[table.end]?.eol === '';
  let start = table.header;
  if (start > 0 && out[start - 1]?.text.trim() === '') start--;
  out.splice(start, table.end - start + 1);
  const before = out[start - 1];
  if (lastWithoutBreak && before) out[start - 1] = { ...before, eol: '' };
  return out;
}

const eolOf = (text: string) => (text.includes('\r\n') ? '\r\n' : '\n');

// --- the plans -------------------------------------------------------------------------------

function blockedPlan(blocked: PlanNote, warnings: PlanNote[] = [], after?: PlanNote[]): SetupPlan {
  return { files: [], summary: [], warnings, blocked, ...(after ? { after } : {}) };
}

/** Stands for the key in a part the person adds by hand; the engine names the file that holds it. */
const TOKEN_PLACEHOLDER = '<token>';

/**
 * The part a person adds by hand when the file may not be written (decision 0032 items 10–11): it never
 * holds the token, only `<token>`.
 */
const manualPart = (file: string, text: string): PlanNote => ({ key: 'setup.manual.part', params: { file, text } });

/** Our hooks object for `hooks.json`, as level 1 would write it into an empty file. */
function manualHooks(file: string, command: string): PlanNote {
  const root: Obj = {};
  planHooks(root, command);
  return manualPart(file, JSON.stringify(root, null, 2));
}

/** Our table for `config.toml`, as level 2 would add it, with the placeholder for the key. */
function manualTable(file: string, port: number): PlanNote {
  const lines = [
    serverHeader(brand.mcpServerName),
    `url = "${codexMcpUrl(port)}"`,
    `http_headers = { Authorization = "Bearer ${TOKEN_PLACEHOLDER}" }`,
  ];
  return manualPart(file, lines.join('\n'));
}

function planLevel1(input: SetupInput): SetupPlan {
  const file = codexHooksFile(input.env);
  const config = codexConfigFile(input.env);
  const warnings = codexSetupWarnings(input);
  if (codexTomlHasHooks(input.texts[config])) {
    return blockedPlan({ key: 'setup.blocked.inlineHooks', params: { file: config, hooksFile: file } }, warnings);
  }
  const command = hookCommand(input);
  if (command === undefined)
    return blockedPlan({ key: 'setup.blocked.hookCommand', params: { root: input.command.cli } }, warnings);
  const text = input.texts[file];
  const parsed = parseHooks(text, file);
  if (!parsed.ok) return blockedPlan(parsed.blocked, warnings, [manualHooks(file, command)]);
  const { added, updated } = planHooks(parsed.root, command);
  if (added === 0 && updated === 0) {
    return { files: [{ file, after: undefined }], summary: [{ key: 'setup.plan.nothing' }], warnings };
  }
  return {
    files: [{ file, after: render(parsed.root, layoutOf(text)) }],
    summary: [{ key: 'setup.plan.hooks.add', params: { events: CODEX_HOOK_EVENTS.length } }],
    warnings,
    // Codex runs a new or changed hook only once the person approves it in `/hooks` (item 12).
    after: [{ key: 'setup.plan.approveHooks' }],
  };
}

function planLevel2(input: SetupInput): SetupPlan {
  const file = codexConfigFile(input.env);
  const name = brand.mcpServerName;
  const text = input.texts[file] ?? '';
  const url = tomlString(codexMcpUrl(input.port));
  const bearer = tomlString(`Bearer ${input.token}`);
  const scan = scanMcp(text, name);
  if (scan.problem || url === undefined || bearer === undefined) {
    const blocked: PlanNote = {
      key: 'setup.blocked.shapeFile',
      params: { file, field: scan.problem ?? `mcp_servers.${name}` },
    };
    // The part is a whole `[mcp_servers.<name>]` table: added to a file that names the server in any
    // shape, it would define it twice and Codex would not read the file (A12 gate, finding Y4).
    return blockedPlan(blocked, [], text.includes(name) ? undefined : [manualTable(file, input.port)]);
  }
  const urlLine = `url = ${url}`;
  const headersLine = `http_headers = { Authorization = ${bearer} }`;
  const eol = eolOf(text);
  const restart: PlanNote = { key: 'setup.plan.restart' };
  const table = scan.table;
  if (!table) {
    return {
      files: [{ file, after: appendTable(text, [serverHeader(name), urlLine, headersLine], eol) }],
      summary: [{ key: 'setup.plan.mcp.add', params: { file } }, restart],
      warnings: [],
    };
  }
  const own = OUR_URL.exec(table.url?.value ?? '');
  if (!table.url || !own) {
    // The name is another server's: a second table of that name would break the file, so no part.
    return blockedPlan({ key: 'setup.plan.mcp.conflict', params: { name } });
  }
  const lines = [...scan.lines];
  let changed = false;
  if (table.url.value !== codexMcpUrl(input.port)) {
    lines[table.url.line] = { ...(lines[table.url.line] as TomlLine), text: urlLine };
    changed = true;
  }
  if (!table.headers) {
    const at = table.url.line;
    const urlRow = lines[at] as TomlLine;
    lines.splice(at, 1, { ...urlRow, eol: urlRow.eol || eol }, { text: headersLine, eol: urlRow.eol, top: true });
    changed = true;
  } else if (table.headers.token !== input.token) {
    lines[table.headers.line] = { ...(lines[table.headers.line] as TomlLine), text: headersLine };
    changed = true;
  }
  if (!changed) return { files: [{ file, after: undefined }], summary: [{ key: 'setup.plan.nothing' }], warnings: [] };
  return {
    files: [{ file, after: joinLines(lines) }],
    summary: [{ key: 'setup.plan.mcp.update' }, restart],
    warnings: [],
  };
}

export function planCodexSetup(level: 1 | 2, input: SetupInput): SetupPlan {
  const home = homeProblem(input.env);
  if (home) return blockedPlan(home);
  return level === 1 ? planLevel1(input) : planLevel2(input);
}

/** Takes out only what Seyir wrote: its hook entries and its MCP table. */
export function planCodexUndo(input: SetupInput): SetupPlan {
  const home = homeProblem(input.env);
  if (home) return blockedPlan(home);
  const hooksFile = codexHooksFile(input.env);
  const configFile = codexConfigFile(input.env);
  const files: FileChange[] = [];
  const summary: PlanNote[] = [];
  const warnings: PlanNote[] = [];

  const hooksText = input.texts[hooksFile];
  if (hooksText !== undefined) {
    const parsed = parseHooks(hooksText, hooksFile);
    if (!parsed.ok) return blockedPlan(parsed.blocked);
    const removed = undoHooks(parsed.root);
    files.push({ file: hooksFile, after: removed > 0 ? render(parsed.root, layoutOf(hooksText)) : undefined });
    if (removed > 0) summary.push({ key: 'setup.undo.hooks', params: { count: removed } });
  }

  const configText = input.texts[configFile];
  if (configText !== undefined) {
    const scan = scanMcp(configText, brand.mcpServerName);
    const ours = scan.table !== undefined && OUR_URL.test(scan.table.url?.value ?? '');
    if (scan.problem) {
      warnings.push({ key: 'setup.blocked.shapeFile', params: { file: configFile, field: scan.problem } });
    }
    const after = !scan.problem && ours && scan.table ? joinLines(removeTable(scan.lines, scan.table)) : undefined;
    files.push({ file: configFile, after });
    if (after !== undefined) summary.push({ key: 'setup.undo.mcp', params: { file: configFile } });
  }

  const changed = files.some((f) => f.after !== undefined);
  summary.push(changed ? { key: 'setup.plan.restart' } : { key: 'setup.undo.nothing' });
  return { files, summary, warnings };
}

/** What the files connect now: the hooks (`on` once every installed event has the current entry) and the MCP table. */
export function inspectCodexSetup(input: SetupInput): Record<string, ChannelState> {
  const hooksFile = codexHooksFile(input.env);
  const parsed = parseHooks(input.texts[hooksFile], hooksFile);
  const command = hookCommand(input);
  let ours = 0;
  let current = 0;
  if (parsed.ok && isObject(parsed.root.hooks)) {
    for (const event of CODEX_HOOK_EVENTS) {
      const list = parsed.root.hooks[event];
      const handlers = (Array.isArray(list) ? list : []).flatMap((g) =>
        isObject(g) && Array.isArray(g.hooks) ? (g.hooks as unknown[]) : [],
      );
      const mine = handlers.filter(isOurHandler);
      if (mine.length === 0) continue;
      ours++;
      if (mine.some((h) => h.command === command && h.timeout === CODEX_HOOK_TIMEOUT_S)) current++;
    }
  }
  const hooks: ChannelState = current === CODEX_HOOK_EVENTS.length ? 'on' : ours > 0 ? 'partial' : 'off';

  const text = input.texts[codexConfigFile(input.env)];
  let mcp: ChannelState = 'off';
  if (text !== undefined) {
    const scan = scanMcp(text, brand.mcpServerName);
    const own = OUR_URL.exec(scan.table?.url?.value ?? '');
    if (scan.problem || (scan.table && !own)) mcp = 'foreign';
    else if (scan.table && own) {
      const right = Number(own[1]) === input.port && scan.table.headers?.token === input.token;
      mcp = right ? 'on' : 'partial';
    }
  }
  return { hooks, mcp };
}

// --- the difference on screen ---------------------------------------------------------------

const JSON_STRING = /"(?:[^"\\\n]|\\.)*"(\s*:)?/g;
/** A string (multi-line first), or a comment to step over; a string followed by `=` or `.` is a key. */
const TOML_STRING = /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'[^'\n]*'|#[^\n]*)(\s*[=.])?/g;

function maskJson(text: string): string {
  return text.replace(JSON_STRING, (s, colon: string | undefined) => {
    if (colon !== undefined) return s;
    let value: unknown;
    try {
      value = JSON.parse(s);
    } catch {
      return JSON.stringify(HIDDEN);
    }
    return value === 'command' || isForwarderCommand(value, 'codex') ? s : JSON.stringify(HIDDEN);
  });
}

function maskTomlValues(chunk: string): string {
  return chunk.replace(TOML_STRING, (s, literal: string, after: string | undefined) => {
    if (literal.startsWith('#') || after !== undefined) return s;
    const inner = literal.startsWith('"""') || literal.startsWith("'''") ? '' : literal.slice(1, -1);
    return OUR_URL.test(inner) ? s : `"${HIDDEN}"`;
  });
}

/** Table headers stay as they are (their quoted names are names); no string spans one. */
function maskToml(text: string): string {
  let out = '';
  let chunk = '';
  for (const line of tomlLines(text).lines) {
    if (line.top && statementOf(line.text).kind === 'header') {
      out += maskTomlValues(chunk) + line.text + line.eol;
      chunk = '';
    } else chunk += line.text + line.eol;
  }
  return out + maskTomlValues(chunk);
}

/**
 * Hides the token and the person's own values (TH-06): every string value but the names, our
 * forwarder command and our address. `hooks.json` is JSON, `config.toml` anything else.
 */
export function maskCodexText(text: string, token: string): string {
  const t = token ? text.split(token).join(HIDDEN) : text;
  return t.trimStart().startsWith('{') ? maskJson(t) : maskToml(t);
}
