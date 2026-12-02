// Setup level 2 for Claude Code (docs/06 §6, decision 0028): the user-scope MCP entry. Claude Code
// keeps user-scope servers in `.claude.json`, inside `CLAUDE_CONFIG_DIR` when that is set, else in
// the home folder. Pure, like the level 1 planner: the file's text goes in, the new text and a
// plain-language summary come out; the engine reads, backs up and writes.
//
// Merge rules are level 1's (docs/06 §7.2): other keys stay and keep their order, the file keeps
// its indentation and line ending, a file that is not JSON is not touched. An entry under our name
// that points to the loopback `/mcp` is ours and follows the current port and key; any other entry
// under that name is someone else's and is never overwritten. Undo removes our entry by name.
//
// Claude Code puts the local scope (`projects[<folder>].mcpServers` in `.claude.json`) and the project
// scope (a project's `.mcp.json`) ahead of the user scope. An entry under our name there that is not
// this product would take its place in that folder; status and the contract plan warn about it.
import type { PlanNote } from '@seyir/adapters';
import { brand } from '@seyir/core';

const MCP_PATH = '/mcp';
export const CLAUDE_JSON = '.claude.json';
const MCP_SERVERS = 'mcpServers';
const OUR_URL = /^http:\/\/127\.0\.0\.1:\d{1,5}\/mcp$/;

type Obj = Record<string, unknown>;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Where Claude Code keeps its user-scope MCP servers. */
export function claudeJsonPath(env: Readonly<Record<string, string | undefined>>, userHome: string): string {
  const dir = env.CLAUDE_CONFIG_DIR;
  const base = dir && dir.trim() !== '' ? dir : userHome;
  return `${base.replace(/[\\/]+$/, '')}/${CLAUDE_JSON}`;
}

export function mcpEntryUrl(port: number): string {
  return `http://127.0.0.1:${port}${MCP_PATH}`;
}

export function claudeMcpEntry(port: number, token: string): Obj {
  return { type: 'http', url: mcpEntryUrl(port), headers: { Authorization: `Bearer ${token}` } };
}

/** `claude mcp add …` (docs/06 §6): shown as the manual way, never run. The key stays a placeholder. */
export function manualMcpCommand(port: number): string {
  return `claude mcp add --transport http --scope user ${brand.mcpServerName} ${mcpEntryUrl(port)} --header "Authorization: Bearer <token>"`;
}

/** An entry under our name that points to an engine's loopback `/mcp`, on any port. */
export function isOurMcpEntry(v: unknown): v is Obj {
  return isObject(v) && typeof v.url === 'string' && OUR_URL.test(v.url);
}

export type McpEntryState = 'on' | 'stale' | 'off' | 'foreign';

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

function parse(text: string | undefined, file: string): Parsed {
  if (text === undefined || text.trim() === '') return { ok: true, root: {} };
  let value: unknown;
  try {
    value = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return { ok: false, blocked: { key: 'setup.blocked.invalidJsonFile', params: { file } } };
  }
  if (!isObject(value)) return { ok: false, blocked: { key: 'setup.blocked.shapeFile', params: { file, field: '.' } } };
  if (value[MCP_SERVERS] !== undefined && !isObject(value[MCP_SERVERS])) {
    return { ok: false, blocked: { key: 'setup.blocked.shapeFile', params: { file, field: MCP_SERVERS } } };
  }
  return { ok: true, root: value };
}

/** What the file registers under our name now. */
export function inspectMcpEntry(text: string | undefined, port: number, token: string): McpEntryState {
  if (text === undefined) return 'off';
  const parsed = parse(text, CLAUDE_JSON);
  if (!parsed.ok) return 'off';
  const servers = parsed.root[MCP_SERVERS];
  const entry = isObject(servers) ? servers[brand.mcpServerName] : undefined;
  if (entry === undefined) return 'off';
  if (!isOurMcpEntry(entry)) return 'foreign';
  const headers = isObject(entry.headers) ? entry.headers : {};
  return entry.type === 'http' && entry.url === mcpEntryUrl(port) && headers.Authorization === `Bearer ${token}`
    ? 'on'
    : 'stale';
}

// --- entries under our name in the scopes that come first (docs/06 §6) ------------------------

/** The project scope's file at a project's root: shared with the repository. */
export const PROJECT_MCP_JSON = '.mcp.json';

/** `<cli>`, `<cli>.cmd` or `<cli>.exe`, with or without a folder before it. */
const BRIDGE_COMMAND = new RegExp(`(?:^|[\\\\/])${brand.cli}(?:\\.cmd|\\.exe)?$`, 'i');

/**
 * An entry that reaches this product: the loopback `/mcp` over HTTP on any port, or the stdio
 * bridge `<cli> mcp`. Anything else under our name is someone else's server.
 */
function reachesEngine(v: unknown): boolean {
  if (!isObject(v)) return false;
  if (typeof v.command === 'string') {
    const args = Array.isArray(v.args) ? v.args : [];
    return BRIDGE_COMMAND.test(v.command) && args[0] === 'mcp' && args.length === 1;
  }
  return (v.type === undefined || v.type === 'http') && isOurMcpEntry(v);
}

/**
 * The folders for which `.claude.json` defines, in the local scope (`projects[<folder>].mcpServers`),
 * a server under our name that is not this product. Claude Code puts the local scope ahead of the
 * user scope, so in those folders the agent talks to that server instead. The file is read as data:
 * nothing in it is run or followed.
 */
export function localShadows(text: string | undefined): string[] {
  if (text === undefined) return [];
  const parsed = parse(text, CLAUDE_JSON);
  if (!parsed.ok) return [];
  const projects = parsed.root.projects;
  if (!isObject(projects)) return [];
  const out: string[] = [];
  for (const [folder, entry] of Object.entries(projects)) {
    const servers = isObject(entry) ? entry[MCP_SERVERS] : undefined;
    const ours = isObject(servers) ? servers[brand.mcpServerName] : undefined;
    if (ours !== undefined && !reachesEngine(ours)) out.push(folder);
  }
  return out;
}

/**
 * Whether a project's `.mcp.json` (the project scope, also ahead of the user scope) defines a server
 * under our name that is not this product. Read as data, never run.
 */
export function projectShadow(text: string | undefined): boolean {
  if (text === undefined) return false;
  const parsed = parse(text, PROJECT_MCP_JSON);
  if (!parsed.ok) return false;
  const servers = parsed.root[MCP_SERVERS];
  const ours = isObject(servers) ? servers[brand.mcpServerName] : undefined;
  return ours !== undefined && !reachesEngine(ours);
}

export interface McpEntryPlan {
  /** The text to write; absent when nothing changes or the plan is blocked. */
  after?: string;
  outcome: 'add' | 'update' | 'present' | 'conflict' | 'remove' | 'none' | 'blocked';
  blocked?: PlanNote;
}

export function planMcpRegistration(input: {
  text: string | undefined;
  port: number;
  token: string;
  /** The file's name as the notes show it. */
  file: string;
}): McpEntryPlan {
  const parsed = parse(input.text, input.file);
  if (!parsed.ok) return { outcome: 'blocked', blocked: parsed.blocked };
  const root = parsed.root;
  let servers = root[MCP_SERVERS] as Obj | undefined;
  const name = brand.mcpServerName;
  const current = servers?.[name];
  if (current === undefined) {
    if (servers === undefined) {
      servers = {};
      root[MCP_SERVERS] = servers;
    }
    servers[name] = claudeMcpEntry(input.port, input.token);
    return { outcome: 'add', after: render(root, layoutOf(input.text)) };
  }
  if (!isOurMcpEntry(current)) return { outcome: 'conflict' };
  const before = JSON.stringify(current);
  // Ours: brought to the current port and key; keys the person added to it stay.
  current.type = 'http';
  current.url = mcpEntryUrl(input.port);
  current.headers = { ...(isObject(current.headers) ? current.headers : {}), Authorization: `Bearer ${input.token}` };
  if (JSON.stringify(current) === before) return { outcome: 'present' };
  return { outcome: 'update', after: render(root, layoutOf(input.text)) };
}

export function planMcpUndo(input: { text: string | undefined; file: string }): McpEntryPlan {
  if (input.text === undefined) return { outcome: 'none' };
  const parsed = parse(input.text, input.file);
  if (!parsed.ok) return { outcome: 'blocked', blocked: parsed.blocked };
  const servers = parsed.root[MCP_SERVERS];
  const name = brand.mcpServerName;
  if (!isObject(servers) || !isOurMcpEntry(servers[name])) return { outcome: 'none' };
  delete servers[name];
  return { outcome: 'remove', after: render(parsed.root, layoutOf(input.text)) };
}

/** A JSON string token, then whether a colon follows it (a key). Linear: no nested quantifier. */
const STRING_TOKEN = /"(?:[^"\\]|\\.)*"([ \t\r\n]*:)?/g;

/**
 * `.claude.json` holds much of the person's data (projects, account, other servers' keys). In the
 * difference every string value is hidden except the ones our entry writes; keys and numbers stay.
 */
export function maskClaudeJson(text: string, port: number, hidden: string): string {
  const shown = new Set([JSON.stringify('http'), JSON.stringify(mcpEntryUrl(port))]);
  return text.replace(STRING_TOKEN, (token, colon: string | undefined) => {
    if (colon !== undefined) return token;
    return shown.has(token) ? token : JSON.stringify(hidden);
  });
}
