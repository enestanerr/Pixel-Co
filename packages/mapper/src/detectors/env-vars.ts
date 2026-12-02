// D-15 · Environment variables (docs/10 §8.2): where the code reads one and where the project
// declares it (`.env` examples, `.env` names, docker-compose, CI). Values are never read: for a
// `.env` file only the names at line starts reach this detector, and an excerpt is rebuilt from
// the name, so a default written in the code is not copied either.
import type { Evidence, MapEdge, MapNode } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { named, stringValue } from '../grammar/parsers.ts';
import { LANGUAGES } from '../scan/languages.ts';
import { baseOf } from '../scan/manifests.ts';
import { asList, asMap, asText, parseYaml, type YamlValue } from '../scan/yaml.ts';
import type { Detector, Finding, ParsedFile } from './detector.ts';

export type DeclSource = 'example' | 'env' | 'compose' | 'ci';

export interface EnvVarFacts {
  name: string;
  usedIn: Array<{ path: string; line: number }>;
  declaredIn: Array<{ path: string; line: number; source: DeclSource }>;
  hasDefault: boolean;
  clientExposed: boolean;
}

const NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Prefixes a bundler copies into the page's code (docs/10 §8.2). */
export const CLIENT_PREFIXES = ['NEXT_PUBLIC_', 'VITE_', 'PUBLIC_', 'REACT_APP_', 'EXPO_PUBLIC_', 'NUXT_PUBLIC_'];
export const clientExposed = (name: string): boolean => CLIENT_PREFIXES.some((p) => name.startsWith(p));

/** A name that reads like a secret: what must not reach the page (docs/11 G-07). */
export const secretLike = (name: string): boolean =>
  /(SECRET|PRIVATE|PASSWORD|PASSWD|TOKEN|API_?KEY|ACCESS_?KEY|SERVICE_?ROLE|CREDENTIAL|AUTH_?KEY|SIGNING)/i.test(name);

const isCompose = (rel: string): boolean => /^(docker-)?compose(\.[^/]+)?\.ya?ml$/i.test(baseOf(rel));
const isWorkflow = (rel: string): boolean => /(^|\/)\.github\/workflows\/[^/]+\.ya?ml$/.test(rel);
const isExample = (rel: string): boolean => /\.env\.(example|sample|template|ornek|dist|defaults)$/i.test(baseOf(rel));

interface Read {
  name: string;
  line: number;
  hasDefault: boolean;
  /** Rebuilt from the name: how the code reads it, never what follows. */
  excerpt: string;
}

function envNode(name: string, facts: Partial<EnvVarFacts>, evidence: Evidence): MapNode {
  return {
    id: `env-var:${name}`,
    kind: 'env-var',
    layer: 'config',
    title: name,
    facts: {
      name,
      usedIn: facts.usedIn ?? [],
      declaredIn: facts.declaredIn ?? [],
      hasDefault: facts.hasDefault ?? false,
      clientExposed: clientExposed(name),
    },
    evidence: [evidence],
    confidence: 'certain',
  };
}

// --- Code ------------------------------------------------------------------------------------

/** `process.env`, `Bun.env`, `import.meta.env`: the objects whose members are variables. */
function scriptContainer(n: Node | null): string | undefined {
  if (n?.type !== 'member_expression') return undefined;
  if (n.childForFieldName('property')?.text !== 'env') return undefined;
  const obj = n.childForFieldName('object');
  if (obj?.type === 'identifier' && (obj.text === 'process' || obj.text === 'Bun')) return `${obj.text}.env`;
  if (obj?.type === 'meta_property' && obj.text === 'import.meta') return 'import.meta.env';
  return undefined;
}

/** Whether a read sits on the left of `??` or `||`: the code has a fallback. */
function defaulted(n: Node): boolean {
  const p = n.parent;
  if (p?.type !== 'binary_expression') return false;
  const op = p.children.find((c) => c && !c.isNamed)?.text;
  return (op === '??' || op === '||') && p.childForFieldName('left')?.id === n.id;
}

function scriptReads(root: Node): Read[] {
  const out: Read[] = [];
  for (const n of named(root)) {
    const line = n.startPosition.row + 1;
    if (n.type === 'member_expression') {
      const via = scriptContainer(n.childForFieldName('object'));
      const name = n.childForFieldName('property')?.text;
      if (via && name && NAME.test(name)) out.push({ name, line, hasDefault: defaulted(n), excerpt: `${via}.${name}` });
    } else if (n.type === 'subscript_expression') {
      const via = scriptContainer(n.childForFieldName('object'));
      const name = stringValue(n.childForFieldName('index'));
      if (via && name && NAME.test(name))
        out.push({ name, line, hasDefault: defaulted(n), excerpt: `${via}["${name}"]` });
    } else if (n.type === 'call_expression') {
      const fn = n.childForFieldName('function');
      if (fn?.type !== 'member_expression' || fn.text.replace(/\s+/g, '') !== 'Deno.env.get') continue;
      const args = n.childForFieldName('arguments')?.namedChildren ?? [];
      const name = stringValue(args[0]);
      if (name && NAME.test(name))
        out.push({ name, line, hasDefault: defaulted(n), excerpt: `Deno.env.get("${name}")` });
    } else if (n.type === 'variable_declarator') {
      const via = scriptContainer(n.childForFieldName('value'));
      const pattern = n.childForFieldName('name');
      if (!via || pattern?.type !== 'object_pattern') continue;
      for (const p of pattern.namedChildren) {
        if (!p) continue;
        const key =
          p.type === 'shorthand_property_identifier_pattern'
            ? p.text
            : p.type === 'pair_pattern'
              ? p.childForFieldName('key')?.text
              : p.type === 'object_assignment_pattern'
                ? p.childForFieldName('left')?.text
                : undefined;
        if (key && NAME.test(key)) {
          const hasDefault =
            p.type === 'object_assignment_pattern' || p.childForFieldName('value')?.type === 'assignment_pattern';
          out.push({ name: key, line: p.startPosition.row + 1, hasDefault, excerpt: `{ ${key} } = ${via}` });
        }
      }
    }
  }
  return out;
}

/** `os.environ`, or `environ` imported from `os`. */
const pyEnviron = (n: Node | null): boolean =>
  (n?.type === 'attribute' && n.text.replace(/\s+/g, '') === 'os.environ') ||
  (n?.type === 'identifier' && n.text === 'environ');

function pythonReads(root: Node): Read[] {
  const out: Read[] = [];
  for (const n of named(root)) {
    const line = n.startPosition.row + 1;
    if (n.type === 'subscript' && pyEnviron(n.childForFieldName('value'))) {
      const name = stringValue(n.childForFieldName('subscript'));
      if (name && NAME.test(name)) out.push({ name, line, hasDefault: false, excerpt: `os.environ["${name}"]` });
    } else if (n.type === 'call') {
      const fn = n.childForFieldName('function');
      const args = n.childForFieldName('arguments')?.namedChildren.filter((a) => a?.type !== 'comment') ?? [];
      const name = stringValue(args[0]);
      if (!name || !NAME.test(name)) continue;
      const hasDefault = args.length >= 2;
      const tail = hasDefault ? ', …' : '';
      if (
        fn?.type === 'attribute' &&
        fn.childForFieldName('attribute')?.text === 'get' &&
        pyEnviron(fn.childForFieldName('object'))
      )
        out.push({ name, line, hasDefault, excerpt: `os.environ.get("${name}"${tail})` });
      else if (
        (fn?.type === 'attribute' && fn.text.replace(/\s+/g, '') === 'os.getenv') ||
        (fn?.type === 'identifier' && fn.text === 'getenv')
      )
        out.push({ name, line, hasDefault, excerpt: `os.getenv("${name}"${tail})` });
    } else if (n.type === 'class_definition') {
      out.push(...settingsFields(n));
    }
  }
  return out;
}

/** Fields of a pydantic `BaseSettings` class: each is read from the variable of its name. */
function settingsFields(cls: Node): Read[] {
  const supers = cls.childForFieldName('superclasses')?.namedChildren ?? [];
  if (!supers.some((s) => s && /(^|\.)BaseSettings$/.test(s.text))) return [];
  const body = cls.childForFieldName('body');
  const className = cls.childForFieldName('name')?.text ?? 'Settings';
  if (!body) return [];
  let prefix = '';
  const fields: Array<{ name: string; line: number; hasDefault: boolean }> = [];
  for (const stmt of body.namedChildren) {
    if (stmt?.type === 'class_definition' && stmt.childForFieldName('name')?.text === 'Config') {
      for (const s of named(stmt)) {
        if (s.type === 'assignment' && s.childForFieldName('left')?.text === 'env_prefix')
          prefix = stringValue(s.childForFieldName('right')) ?? prefix;
      }
      continue;
    }
    const a = stmt?.type === 'expression_statement' ? stmt.namedChildren[0] : undefined;
    if (a?.type !== 'assignment') continue;
    const left = a.childForFieldName('left');
    if (left?.type !== 'identifier') continue;
    if (left.text === 'model_config') {
      for (const s of named(a)) {
        if (s.type === 'keyword_argument' && s.childForFieldName('name')?.text === 'env_prefix')
          prefix = stringValue(s.childForFieldName('value')) ?? prefix;
      }
      continue;
    }
    if (!a.childForFieldName('type') || left.text.startsWith('_')) continue;
    fields.push({ name: left.text, line: a.startPosition.row + 1, hasDefault: a.childForFieldName('right') !== null });
  }
  return fields.map((f) => {
    const name = `${prefix}${f.name}`.toUpperCase();
    return { name, line: f.line, hasDefault: f.hasDefault, excerpt: `${className}.${f.name}` };
  });
}

// --- Declarations ----------------------------------------------------------------------------

/** Line of the first line naming `key` as a key (`KEY=`, `KEY:`, `- KEY`). */
function keyLine(lines: readonly string[], key: string): number {
  const re = new RegExp(`(^|[\\s"'-])${key}\\s*(=|:|$|["'])`);
  const at = lines.findIndex((l) => re.test(l));
  return at < 0 ? 1 : at + 1;
}

function composeNames(text: string): string[] {
  const out: string[] = [];
  for (const svc of Object.values(asMap(asMap(parseYaml(text)).services))) {
    const env = asMap(svc).environment;
    if (Array.isArray(env)) {
      for (const item of env) {
        const name = asText(item)?.split('=')[0]?.trim();
        if (name) out.push(name);
      }
    } else out.push(...Object.keys(asMap(env)));
  }
  return out;
}

function workflowNames(text: string): string[] {
  const out: string[] = [];
  const doc = asMap(parseYaml(text));
  const take = (v: YamlValue | undefined) => out.push(...Object.keys(asMap(v)));
  take(doc.env);
  for (const job of Object.values(asMap(doc.jobs))) {
    take(asMap(job).env);
    for (const step of asList(asMap(job).steps)) take(asMap(step).env);
  }
  return out;
}

function declarations(file: ParsedFile): Array<{ name: string; line: number; source: DeclSource }> {
  if (file.lang === 'env') {
    const source: DeclSource = isExample(file.rel) ? 'example' : 'env';
    return (file.names ?? []).map((n) => ({ ...n, source }));
  }
  const lines = file.text.split(/\r?\n/);
  const names = isCompose(file.rel) ? composeNames(file.text) : isWorkflow(file.rel) ? workflowNames(file.text) : [];
  const source: DeclSource = isCompose(file.rel) ? 'compose' : 'ci';
  return [...new Set(names)].filter((n) => NAME.test(n)).map((name) => ({ name, line: keyLine(lines, name), source }));
}

// --- The detector ----------------------------------------------------------------------------

const byPlace = (a: { path: string; line: number }, b: { path: string; line: number }) =>
  a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line;

/** At most this many evidence lines on one variable; every place stays in `usedIn`/`declaredIn`. */
const MAX_EVIDENCE = 10;

export const envVars: Detector = {
  id: 'D-15',
  title: 'Environment variables',
  applies: () => true,
  files: (ctx) =>
    ctx.files
      .filter(
        (f) =>
          f.lang === 'env' ||
          (LANGUAGES[f.lang]?.support === 'full' && LANGUAGES[f.lang]?.grammar !== undefined) ||
          isCompose(f.rel) ||
          isWorkflow(f.rel),
      )
      .map((f) => f.rel),

  detect(file) {
    const out: Finding[] = [];
    if (file.root) {
      const reads = file.lang === 'python' ? pythonReads(file.root) : scriptReads(file.root);
      for (const r of reads) {
        out.push({
          type: 'node',
          node: envNode(
            r.name,
            { usedIn: [{ path: file.rel, line: r.line }], hasDefault: r.hasDefault },
            { path: file.rel, line: r.line, excerpt: r.excerpt },
          ),
        });
        const edge: MapEdge = {
          from: `file:${file.rel}`,
          to: `env-var:${r.name}`,
          kind: 'uses-env',
          evidence: { path: file.rel, line: r.line, excerpt: r.excerpt },
        };
        out.push({ type: 'edge', edge });
      }
      return out;
    }
    for (const d of declarations(file)) {
      out.push({
        type: 'node',
        node: envNode(
          d.name,
          { declaredIn: [{ path: file.rel, line: d.line, source: d.source }] },
          { path: file.rel, line: d.line, excerpt: d.name },
        ),
      });
    }
    return out;
  },

  finalize(all) {
    const nodes = new Map<string, MapNode>();
    const edges = new Map<string, MapEdge>();
    for (const f of all) {
      if (f.type === 'edge') {
        const key = `${f.edge.from}\u0000${f.edge.to}`;
        const had = edges.get(key);
        if (!had || (f.edge.evidence && had.evidence && byPlace(f.edge.evidence, had.evidence) < 0))
          edges.set(key, f.edge);
        continue;
      }
      if (f.type !== 'node') continue;
      const n = f.node;
      const had = nodes.get(n.id);
      if (!had) {
        nodes.set(n.id, { ...n, facts: { ...n.facts }, evidence: [...n.evidence] });
        continue;
      }
      const a = had.facts as unknown as EnvVarFacts;
      const b = n.facts as unknown as EnvVarFacts;
      a.usedIn = [...a.usedIn, ...b.usedIn];
      a.declaredIn = [...a.declaredIn, ...b.declaredIn];
      a.hasDefault = a.hasDefault || b.hasDefault;
      had.evidence.push(...n.evidence);
    }
    const out: Finding[] = [];
    for (const n of nodes.values()) {
      const facts = n.facts as unknown as EnvVarFacts;
      const uniq = <T extends { path: string; line: number }>(list: T[]): T[] => {
        const seen = new Set<string>();
        return list.sort(byPlace).filter((x) => {
          const k = `${x.path}:${x.line}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      };
      facts.usedIn = uniq(facts.usedIn);
      facts.declaredIn = uniq(facts.declaredIn);
      n.evidence = uniq(n.evidence).slice(0, MAX_EVIDENCE);
      out.push({ type: 'node', node: n });
    }
    for (const e of edges.values()) out.push({ type: 'edge', edge: e });
    return out;
  },
};
