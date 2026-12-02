// The desktop app's preview configurations (docs/14 §2, decision 0030 item 4): `.claude/launch.json` in
// the project, read as data. Each configuration names a program, its arguments, the port it opens, the
// folder it runs in and the address to open first. The file is the project's: it is read up to a size
// limit, comments and trailing commas are tolerated, a bad file or a bad entry is left out, and nothing
// here throws. What runs, and whether, is the engine's call after the person approves it.
import fs from 'node:fs';
import path from 'node:path';

/** Where the desktop app keeps its preview configurations, relative to the project's root. */
export const CLAUDE_CODE_LAUNCH_FILE = path.join('.claude', 'launch.json');
/** A larger launch file is not read. */
export const LAUNCH_FILE_MAX = 64 * 1024;
/** Configurations kept from one file, in its order. */
export const LAUNCH_CONFIGS_MAX = 20;
const ARGS_MAX = 64;
const TEXT_MAX = 2048;
const NAME_MAX = 120;

export interface LaunchConfig {
  /** The configuration's name; `#<n>` (1-based) when it has none. */
  name: string;
  /** The program as written: a bare name looked up on PATH, or a path. */
  runtimeExecutable: string;
  runtimeArgs: string[];
  port?: number;
  /** The folder it runs in as written, relative to the project's root when not absolute. */
  cwd?: string;
  /** The address or path to open first, as written. */
  url?: string;
  /**
   * A field holds a control, format, bidirectional or separator character (U+202E and the like): what
   * it shows is not what runs. The entry is kept so the engine can say why it will not run it.
   */
  unreadable?: true;
}

/** Characters that hide or reorder text: never part of a command a person approves. */
const HIDING = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const BOM = String.fromCharCode(0xfeff);

type Obj = Record<string, unknown>;
const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max = TEXT_MAX): string | undefined =>
  typeof v === 'string' && v.trim() !== '' && v.length <= max && !v.includes('\0') ? v : undefined;

/**
 * The JSON text without `//` and `/* *\/` comments and without a comma right before `}` or `]`, the way
 * an editor's configuration file is often written. One pass, strings kept as they are.
 */
export function relaxedJson(input: string): string {
  let out = '';
  let i = 0;
  const n = input.length;
  while (i < n) {
    const c = input[i] ?? '';
    if (c === '"') {
      let j = i + 1;
      while (j < n && input[j] !== '"') j += input[j] === '\\' ? 2 : 1;
      out += input.slice(i, j + 1);
      i = j + 1;
    } else if (c === '/' && input[i + 1] === '/') {
      while (i < n && input[i] !== '\n') i++;
    } else if (c === '/' && input[i + 1] === '*') {
      const end = input.indexOf('*/', i + 2);
      i = end < 0 ? n : end + 2;
    } else if (c === ',') {
      let j = i + 1;
      while (j < n && /\s/.test(input[j] ?? '')) j++;
      if (input[j] !== '}' && input[j] !== ']') out += c;
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

function parseJson(input: string): unknown {
  const body = input.startsWith(BOM) ? input.slice(1) : input;
  try {
    return JSON.parse(body) as unknown;
  } catch {
    try {
      return JSON.parse(relaxedJson(body)) as unknown;
    } catch {
      return undefined;
    }
  }
}

function configOf(raw: unknown, at: number): LaunchConfig | undefined {
  if (!isObject(raw)) return undefined;
  const runtimeExecutable = text(raw.runtimeExecutable, 1024);
  if (runtimeExecutable === undefined) return undefined;
  let runtimeArgs: string[] = [];
  if (raw.runtimeArgs !== undefined) {
    if (!Array.isArray(raw.runtimeArgs) || raw.runtimeArgs.length > ARGS_MAX) return undefined;
    const args = raw.runtimeArgs.filter((a): a is string => typeof a === 'string' && a.length <= TEXT_MAX);
    // A part that is not a string would change what runs: the whole entry is left out.
    if (args.length !== raw.runtimeArgs.length || args.some((a) => a === '' || a.includes('\0'))) return undefined;
    runtimeArgs = args;
  }
  const name = text(raw.name, NAME_MAX) ?? `#${at + 1}`;
  const port = raw.port;
  const cwd = text(raw.cwd, 1024);
  const url = text(raw.url);
  const hiding = [name, runtimeExecutable, ...runtimeArgs, cwd ?? '', url ?? ''].some((s) => HIDING.test(s));
  return {
    name,
    runtimeExecutable,
    runtimeArgs,
    ...(typeof port === 'number' && Number.isInteger(port) && port >= 1 && port <= 65_535 ? { port } : {}),
    ...(cwd !== undefined ? { cwd } : {}),
    ...(url !== undefined ? { url } : {}),
    ...(hiding ? { unreadable: true as const } : {}),
  };
}

/** The configurations of a launch file's text; none when it is not the shape the desktop app writes. */
export function parseLaunchFile(input: string): LaunchConfig[] {
  if (input.length > LAUNCH_FILE_MAX) return [];
  const json = parseJson(input);
  if (!isObject(json) || !Array.isArray(json.configurations)) return [];
  const out: LaunchConfig[] = [];
  const names = new Set<string>();
  json.configurations.forEach((raw: unknown, at: number) => {
    if (out.length >= LAUNCH_CONFIGS_MAX) return;
    const config = configOf(raw, at);
    // Two of one name could not be told apart when one is chosen: the first stays.
    if (!config || names.has(config.name)) return;
    names.add(config.name);
    out.push(config);
  });
  return out;
}

/** The launch file of the project at `root`; none when it is missing, too large, a link or unreadable. */
export function readLaunchFile(root: string): LaunchConfig[] {
  try {
    const file = path.join(root, CLAUDE_CODE_LAUNCH_FILE);
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > LAUNCH_FILE_MAX) return [];
    return parseLaunchFile(fs.readFileSync(file, 'utf8'));
  } catch {
    return [];
  }
}
