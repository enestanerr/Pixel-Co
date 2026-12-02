// Reading helpers of the app detectors (D-13, D-14, D-16, D-17): what a file imports and under which
// local names, the name path of a call, a node's line and the excerpt of a line. A detector's
// `detect` reads only its file (and the parts of the context the facts' version key covers:
// package managers and project folders); the stacks and the file list are read in `finalize`, so a
// file whose facts were kept from an earlier scan never carries a stale answer.
import { type Evidence, type MapNode, redactClip, withoutControls } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { named, stringValue } from '../../grammar/parsers.ts';
import { LANGUAGES } from '../../scan/languages.ts';
import type { Finding } from '../detector.ts';

/** A fully read code file: Python, JavaScript or TypeScript. */
export const isCode = (lang: string): boolean =>
  LANGUAGES[lang]?.support === 'full' && LANGUAGES[lang]?.grammar !== undefined;

/** How much of one line an excerpt is made from: the filter looks at this much past the clip. */
const MAX_LINE = 4096;

/** An excerpt as every detector writes one: controls dropped, filtered and clipped (TH-11, İ-12). */
export function excerpt(line: string): string {
  const head = line.trimStart();
  return redactClip(withoutControls(head.length > MAX_LINE ? head.slice(0, MAX_LINE) : head).trim(), 160);
}

/** A file's lines, split once when the first one is asked for. */
export class Lines {
  private readonly text: string;
  private split: string[] | undefined;
  constructor(text: string) {
    this.text = text;
  }
  /** The text of 1-based line `n`, or `''`. */
  at(n: number): string {
    this.split ??= this.text.split(/\r?\n/);
    return this.split[n - 1] ?? '';
  }
  get count(): number {
    this.split ??= this.text.split(/\r?\n/);
    return this.split.length;
  }
  evidence(path: string, line: number): Evidence {
    return { path, line, excerpt: excerpt(this.at(line)) };
  }
}

export const lineOf = (n: Node): number => n.startPosition.row + 1;

/** The named nodes of the given types under `root`, in source order, in one pass. */
export function nodesOf(root: Node, types: ReadonlySet<string>): Node[] {
  const out: Node[] = [];
  for (const n of named(root)) if (types.has(n.type)) out.push(n);
  return out;
}

/** Whether `text` holds any of `needles`: a cheap look before a file's tree is walked. */
export const mentions = (text: string, needles: readonly string[]): boolean => needles.some((n) => text.includes(n));

// --- Imports ---------------------------------------------------------------------------------

/**
 * A module name as a package manager knows it: Deno's `npm:` and `jsr:` prefixes and an `esm.sh`
 * address taken off, and a version after the name (`@supabase/supabase-js@2`) dropped.
 */
export function normalizeSpec(spec: string): string {
  let s = spec;
  for (const prefix of ['npm:', 'jsr:', 'https://esm.sh/', 'http://esm.sh/']) {
    if (s.startsWith(prefix)) {
      s = s.slice(prefix.length);
      break;
    }
  }
  const scoped = s.startsWith('@');
  const nameEnd = scoped ? s.indexOf('/', 1) : -1;
  const from = scoped ? (nameEnd < 0 ? s.length : nameEnd + 1) : 0;
  const slash = s.indexOf('/', from);
  const at = s.indexOf('@', from);
  if (at < 0 || (slash >= 0 && at > slash)) return s;
  return slash < 0 ? s.slice(0, at) : s.slice(0, at) + s.slice(slash);
}

/** A local name an import binds: the module itself (`member` `''`) or one name it exports. */
export interface Local {
  local: string;
  member: string;
}

export interface ImportSite {
  /** Normalized (`normalizeSpec`); a Python module as written (`app.prompts`, `.client`). */
  module: string;
  line: number;
  /** `import type` / `export type`: there for the type checker only. */
  typeOnly: boolean;
  /** Python `from m import a, b`: the names, any of which may be a submodule (`from google import genai`). */
  names: string[];
  locals: Local[];
}

/** The literal module of `require('x')` or `import('x')`, or undefined. */
function requiredSpec(n: Node | null | undefined): string | undefined {
  if (n?.type !== 'call_expression') return undefined;
  const fn = n.childForFieldName('function');
  if (!fn || !(fn.type === 'import' || (fn.type === 'identifier' && fn.text === 'require'))) return undefined;
  return stringValue(n.childForFieldName('arguments')?.namedChildren[0]);
}

const unwrapAwait = (n: Node | null): Node | null =>
  n?.type === 'await_expression' ? (n.namedChildren[0] ?? null) : n;

/** The names an object pattern takes out: `{ a, b: c }` binds `a` to `a` and `c` to `b`. */
function patternLocals(pattern: Node): Local[] {
  const out: Local[] = [];
  for (const p of pattern.namedChildren) {
    if (p?.type === 'shorthand_property_identifier_pattern') out.push({ local: p.text, member: p.text });
    else if (p?.type === 'pair_pattern') {
      const key = p.childForFieldName('key')?.text;
      const value = p.childForFieldName('value');
      if (key && value?.type === 'identifier') out.push({ local: value.text, member: key });
    }
  }
  return out;
}

function scriptImport(n: Node): ImportSite | undefined {
  const spec = stringValue(n.childForFieldName('source'));
  if (spec === undefined) return undefined;
  const locals: Local[] = [];
  const clause = n.namedChildren.find((c) => c?.type === 'import_clause');
  for (const c of clause?.namedChildren ?? []) {
    if (!c) continue;
    if (c.type === 'identifier') locals.push({ local: c.text, member: '' });
    else if (c.type === 'namespace_import') {
      const id = c.namedChildren.find((x) => x?.type === 'identifier');
      if (id) locals.push({ local: id.text, member: '' });
    } else if (c.type === 'named_imports') {
      for (const s of c.namedChildren) {
        if (s?.type !== 'import_specifier') continue;
        const name = s.childForFieldName('name')?.text;
        const alias = s.childForFieldName('alias')?.text;
        if (name) locals.push({ local: alias ?? name, member: name });
      }
    }
  }
  const head = n.text.slice(0, 16);
  return { module: normalizeSpec(spec), line: lineOf(n), typeOnly: /^import\s+type\s/.test(head), names: [], locals };
}

/** `export { a } from 'x'`, `export * from 'x'`: the file hands on what a module exports and binds no name. */
function scriptReexport(n: Node): ImportSite | undefined {
  const spec = stringValue(n.childForFieldName('source'));
  if (spec === undefined) return undefined;
  const head = n.text.slice(0, 16);
  return {
    module: normalizeSpec(spec),
    line: lineOf(n),
    typeOnly: /^export\s+type\s/.test(head),
    names: [],
    locals: [],
  };
}

function pythonImport(n: Node): ImportSite[] {
  const line = lineOf(n);
  if (n.type === 'import_statement') {
    const out: ImportSite[] = [];
    for (const c of n.childrenForFieldName('name')) {
      if (c.type === 'aliased_import') {
        const name = c.childForFieldName('name')?.text;
        const alias = c.childForFieldName('alias')?.text;
        if (name && alias)
          out.push({ module: name, line, typeOnly: false, names: [], locals: [{ local: alias, member: '' }] });
      } else if (c.type === 'dotted_name') {
        // `import a.b.c` imports `a.b.c` and binds `a`: the name path `a.b.c.f` is read from `a`.
        const top = c.text.split('.')[0] ?? c.text;
        const own = top === c.text ? [{ local: top, member: '' }] : [];
        out.push({ module: c.text, line, typeOnly: false, names: [], locals: own });
        if (top !== c.text)
          out.push({ module: top, line, typeOnly: false, names: [], locals: [{ local: top, member: '' }] });
      }
    }
    return out;
  }
  const mod = n.childForFieldName('module_name');
  if (!mod) return [];
  const names: string[] = [];
  const locals: Local[] = [];
  for (const c of n.childrenForFieldName('name')) {
    const name = c.type === 'aliased_import' ? c.childForFieldName('name')?.text : c.text;
    const alias = c.type === 'aliased_import' ? c.childForFieldName('alias')?.text : undefined;
    if (!name) continue;
    names.push(name);
    locals.push({ local: alias ?? name, member: name });
  }
  return [{ module: mod.text.replace(/\s+/g, ''), line, typeOnly: false, names, locals }];
}

/** The node types `importsIn` reads, to be gathered in the same pass as the others a detector needs. */
export const IMPORT_TYPES: Readonly<Record<'python' | 'script', readonly string[]>> = {
  python: ['import_statement', 'import_from_statement'],
  script: ['import_statement', 'export_statement', 'variable_declarator', 'call_expression'],
};

/**
 * What a file imports, from the nodes `nodesOf` gathered (with `IMPORT_TYPES`): ES imports and
 * re-exports (`export … from`), `require()` and `import()` with the names a declaration takes out
 * of them, Python `import` and `from … import`. Only literal module names count.
 */
export function importsIn(nodes: readonly Node[], python: boolean): ImportSite[] {
  const out: ImportSite[] = [];
  const bound = new Set<number>();
  for (const n of nodes) {
    if (python) {
      if (n.type === 'import_statement' || n.type === 'import_from_statement') out.push(...pythonImport(n));
      continue;
    }
    if (n.type === 'import_statement') {
      const site = scriptImport(n);
      if (site) out.push(site);
    } else if (n.type === 'export_statement') {
      const site = scriptReexport(n);
      if (site) out.push(site);
    } else if (n.type === 'variable_declarator') {
      const value = unwrapAwait(n.childForFieldName('value'));
      const spec = requiredSpec(value);
      if (spec === undefined || !value) continue;
      bound.add(value.id);
      const name = n.childForFieldName('name');
      const locals: Local[] =
        name?.type === 'identifier'
          ? [{ local: name.text, member: '' }]
          : name?.type === 'object_pattern'
            ? patternLocals(name)
            : [];
      out.push({ module: normalizeSpec(spec), line: lineOf(n), typeOnly: false, names: [], locals });
    } else if (n.type === 'call_expression' && !bound.has(n.id)) {
      const spec = requiredSpec(n);
      if (spec !== undefined)
        out.push({ module: normalizeSpec(spec), line: lineOf(n), typeOnly: false, names: [], locals: [] });
    }
  }
  return out;
}

/** Local name → the module and member it stands for; the first binding of a name wins. */
export function bindingsOf(sites: readonly ImportSite[]): Map<string, { module: string; member: string }> {
  const out = new Map<string, { module: string; member: string }>();
  for (const s of sites)
    for (const l of s.locals) if (!out.has(l.local)) out.set(l.local, { module: s.module, member: l.member });
  return out;
}

// --- Calls -----------------------------------------------------------------------------------

export interface Callee {
  /** The identifier the name path starts from (`client` in `client.messages.create`), when it is one. */
  root?: string;
  /** The member names after it, in order. */
  names: string[];
  /** The node of the last name: the line the call is on. */
  last: Node;
}

/** Name paths longer than this are not followed. */
const MAX_PATH = 64;

/** The name path of a call's callee (or of a `new` expression's constructor). */
export function calleeOf(call: Node, python: boolean): Callee | undefined {
  const fn =
    call.type === 'new_expression' ? call.childForFieldName('constructor') : call.childForFieldName('function');
  const member = python ? 'attribute' : 'member_expression';
  const names: string[] = [];
  let last: Node | undefined;
  let cur: Node | null = fn;
  for (let depth = 0; cur && depth < MAX_PATH; depth++) {
    if (cur.type === member) {
      const prop = cur.childForFieldName(python ? 'attribute' : 'property');
      if (!prop) return undefined;
      names.push(prop.text);
      last ??= prop;
      cur = cur.childForFieldName('object');
      continue;
    }
    names.reverse();
    if (cur.type === 'identifier' || cur.type === 'this') return { root: cur.text, names, last: last ?? cur };
    // A call, a `new`, a parenthesized or a subscript expression: the path starts there.
    return { names, last: last ?? cur };
  }
  return undefined;
}

/** Whether `names` ends with the dotted `path` (`messages.create`). */
export function endsWith(names: readonly string[], path: readonly string[]): boolean {
  if (path.length === 0 || names.length < path.length) return false;
  const off = names.length - path.length;
  for (let i = 0; i < path.length; i++) if (names[off + i] !== path[i]) return false;
  return true;
}

/** The arguments a call names: Python keyword arguments, the keys of a JavaScript call's first object. */
export function namedArgs(call: Node, python: boolean): Map<string, Node> {
  const out = new Map<string, Node>();
  const args = call.childForFieldName('arguments');
  if (!args) return out;
  if (python) {
    for (const a of args.namedChildren) {
      if (a?.type !== 'keyword_argument') continue;
      const name = a.childForFieldName('name')?.text;
      const value = a.childForFieldName('value');
      if (name && value && !out.has(name)) out.set(name, value);
    }
    return out;
  }
  const first = args.namedChildren[0];
  if (first?.type !== 'object') return out;
  for (const p of first.namedChildren) {
    if (p?.type === 'shorthand_property_identifier') {
      if (!out.has(p.text)) out.set(p.text, p);
    } else if (p?.type === 'pair') {
      const key = keyName(p.childForFieldName('key'));
      const value = p.childForFieldName('value');
      if (key && value && !out.has(key)) out.set(key, value);
    }
  }
  return out;
}

/** An object key as text: a name, a string, a number. */
export function keyName(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  if (n.type === 'property_identifier' || n.type === 'identifier' || n.type === 'number') return n.text;
  return stringValue(n);
}

/** Module-level names set to a string literal: `MODEL = "…"`, `const MODEL = '…'`, `export const …`. */
export function stringConstants(root: Node, python: boolean): Map<string, string> {
  const out = new Map<string, string>();
  for (const st of root.namedChildren) {
    if (!st) continue;
    if (python) {
      const a = st.type === 'expression_statement' ? st.namedChildren[0] : undefined;
      if (a?.type !== 'assignment') continue;
      const left = a.childForFieldName('left');
      const value = stringValue(a.childForFieldName('right'));
      if (left?.type === 'identifier' && value !== undefined && !out.has(left.text)) out.set(left.text, value);
      continue;
    }
    const decl = st.type === 'export_statement' ? st.childForFieldName('declaration') : st;
    if (decl?.type !== 'lexical_declaration' && decl?.type !== 'variable_declaration') continue;
    for (const d of decl.namedChildren) {
      if (d?.type !== 'variable_declarator') continue;
      const name = d.childForFieldName('name');
      const value = stringValue(d.childForFieldName('value'));
      if (name?.type === 'identifier' && value !== undefined && !out.has(name.text)) out.set(name.text, value);
    }
  }
  return out;
}

/** A string argument's value, a module constant it names, or undefined. */
export function stringOf(n: Node | undefined, constants: ReadonlyMap<string, string>): string | undefined {
  if (!n) return undefined;
  if (n.type === 'identifier' || n.type === 'shorthand_property_identifier') return constants.get(n.text);
  return stringValue(n);
}

// --- Places ----------------------------------------------------------------------------------

export const byPlace = (a: { path: string; line: number }, b: { path: string; line: number }): number =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line;

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** The deepest of `dirs` (project folders, `''` the root) that holds `rel`. */
export function projectOf(rel: string, dirs: ReadonlySet<string>): string {
  for (let at = rel.lastIndexOf('/'); at > 0; at = rel.lastIndexOf('/', at - 1)) {
    const d = rel.slice(0, at);
    if (dirs.has(d)) return d;
  }
  return '';
}

// --- What `detect` hands to `finalize` -------------------------------------------------------

/** The id prefix of the helper nodes that carry one file's data to `finalize`, which drops them. */
export const SCAN = 'app-scan:';

/**
 * One file's plain data on its way to `finalize`, inside a node that `finalize` never returns: the
 * stacks, the file list and the other files are known only there.
 */
export function carrier(detector: string, rel: string, kind: MapNode['kind'], data: object): Finding {
  return {
    type: 'node',
    node: {
      id: `${SCAN}${detector}:${rel}`,
      kind,
      layer: 'tooling',
      title: '',
      path: rel,
      facts: { data },
      evidence: [{ path: rel, line: 1, excerpt: '' }],
      confidence: 'unsure',
    },
  };
}

/** The data `carrier` carried for `detector`, by file path order. */
export function carried<T>(all: readonly Finding[], detector: string): Array<{ rel: string; data: T }> {
  const prefix = `${SCAN}${detector}:`;
  const out: Array<{ rel: string; data: T }> = [];
  for (const f of all) {
    if (f.type !== 'node' || !f.node.id.startsWith(prefix)) continue;
    const data = f.node.facts.data;
    if (data && typeof data === 'object') out.push({ rel: f.node.id.slice(prefix.length), data: data as T });
  }
  return out.sort((a, b) => byText(a.rel, b.rel));
}
