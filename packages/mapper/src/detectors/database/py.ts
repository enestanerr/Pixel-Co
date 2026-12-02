// Small readers of Python syntax trees shared by the SQLAlchemy, Alembic and Django detectors:
// dotted names, call arguments, literals, class bodies. Every walk is bounded and iterative.
import type { Node } from 'web-tree-sitter';
import { stringValue } from '../../grammar/parsers.ts';
import { clean } from './model.ts';
import { squash } from './sql-read.ts';

/** `a.b.c` of an identifier or an attribute chain; undefined for anything else. At most 16 parts. */
export function dotted(n: Node | null | undefined): string | undefined {
  const parts: string[] = [];
  let cur = n;
  for (let i = 0; cur && i < 16; i++) {
    if (cur.type === 'identifier') {
      parts.unshift(cur.text);
      return parts.join('.');
    }
    if (cur.type !== 'attribute') return undefined;
    const attr = cur.childForFieldName('attribute');
    if (!attr) return undefined;
    parts.unshift(attr.text);
    cur = cur.childForFieldName('object');
  }
  return undefined;
}

export const lastPart = (s: string | undefined): string => (s === undefined ? '' : s.slice(s.lastIndexOf('.') + 1));

/** The dotted name a call calls: `sa.Column(…)` → `sa.Column`. */
export const calleeOf = (call: Node | null | undefined): string | undefined =>
  call?.type === 'call' ? dotted(call.childForFieldName('function')) : undefined;

export interface Args {
  positional: Node[];
  keywords: Map<string, Node>;
}

export function argsOf(call: Node): Args {
  const positional: Node[] = [];
  const keywords = new Map<string, Node>();
  const list = call.childForFieldName('arguments');
  if (list?.type !== 'argument_list') return { positional, keywords };
  for (const c of list.namedChildren) {
    if (!c || c.type === 'comment' || c.type === 'list_splat' || c.type === 'dictionary_splat') continue;
    if (c.type === 'keyword_argument') {
      const k = c.childForFieldName('name')?.text;
      const v = c.childForFieldName('value');
      if (k && v && !keywords.has(k)) keywords.set(k, v);
    } else positional.push(c);
  }
  return { positional, keywords };
}

/** A plain string literal's value, filtered and clipped to `max`; undefined for anything else or a longer literal. */
export function str(n: Node | null | undefined, max = 128): string | undefined {
  if (n?.type !== 'string' || n.endIndex - n.startIndex > Math.max(4096, max + 16)) return undefined;
  const v = stringValue(n);
  return v === undefined ? undefined : clean(v, max);
}

export const bool = (n: Node | null | undefined): boolean | undefined =>
  n?.type === 'true' ? true : n?.type === 'false' ? false : undefined;

/** The items of a list or tuple literal, at most 256. */
export function items(n: Node | null | undefined): Node[] {
  if (!n || (n.type !== 'list' && n.type !== 'tuple' && n.type !== 'parenthesized_expression')) return [];
  return n.namedChildren.filter((c): c is Node => c !== null && c.type !== 'comment').slice(0, 256);
}

/** The strings of a list or tuple literal; undefined when an item is not a string. */
export function strings(n: Node | null | undefined): string[] | undefined {
  if (!n || (n.type !== 'list' && n.type !== 'tuple')) return undefined;
  const out: string[] = [];
  for (const c of items(n)) {
    const s = str(c);
    if (s === undefined) return undefined;
    out.push(s);
  }
  return out;
}

/** `key: value` pairs of a dict literal with string keys. */
export function dict(n: Node | null | undefined): Map<string, Node> {
  const out = new Map<string, Node>();
  if (n?.type !== 'dictionary') return out;
  for (const p of n.namedChildren) {
    if (p?.type !== 'pair') continue;
    const k = str(p.childForFieldName('key'));
    const v = p.childForFieldName('value');
    if (k !== undefined && v && !out.has(k)) out.set(k, v);
  }
  return out;
}

/** The statements of a module or a block, a decorated definition unwrapped. */
export function statements(block: Node | null | undefined): Node[] {
  const out: Node[] = [];
  for (const c of block?.namedChildren ?? []) {
    if (!c) continue;
    if (c.type === 'decorated_definition') {
      const d = c.childForFieldName('definition');
      if (d) out.push(d);
    } else out.push(c);
  }
  return out;
}

export interface Assign {
  name: string;
  type?: Node;
  value?: Node;
  /** 1-based. */
  line: number;
}

/** `name = value`, `name: T = value` or `name: T` as a statement. */
export function assignmentOf(stmt: Node): Assign | undefined {
  if (stmt.type !== 'expression_statement') return undefined;
  const a = stmt.namedChildren[0];
  if (a?.type !== 'assignment') return undefined;
  const left = a.childForFieldName('left');
  if (left?.type !== 'identifier') return undefined;
  const out: Assign = { name: left.text, line: stmt.startPosition.row + 1 };
  const type = a.childForFieldName('type');
  const value = a.childForFieldName('right');
  if (type) out.type = type;
  if (value) out.value = value;
  return out;
}

export interface PyClass {
  name: string;
  /** The bases as dotted names (`db.Model`, `Base`); others (`Generic[T]`, keywords) are left out. */
  bases: string[];
  body: Node | null;
  line: number;
}

/** The classes at the top of a module and inside its `if` blocks. */
export function classesOf(root: Node): PyClass[] {
  const out: PyClass[] = [];
  const queue: Node[] = statements(root);
  for (let i = 0; i < queue.length && i < 20_000; i++) {
    const s = queue[i];
    if (!s) continue;
    if (s.type === 'if_statement') {
      for (const b of s.namedChildren) {
        if (b?.type === 'block') queue.push(...statements(b));
        else if (b?.type === 'else_clause' || b?.type === 'elif_clause')
          for (const x of b.namedChildren) if (x?.type === 'block') queue.push(...statements(x));
      }
      continue;
    }
    if (s.type !== 'class_definition') continue;
    const name = s.childForFieldName('name')?.text;
    if (!name) continue;
    const bases: string[] = [];
    for (const b of s.childForFieldName('superclasses')?.namedChildren ?? []) {
      const d = dotted(b);
      if (d && bases.length < 64) bases.push(d);
    }
    out.push({ name, bases, body: s.childForFieldName('body'), line: s.startPosition.row + 1 });
  }
  return out;
}

/** A nested class of a body (`class Meta:`). */
export function innerClass(body: Node | null, name: string): Node | undefined {
  for (const s of statements(body)) {
    if (s.type === 'class_definition' && s.childForFieldName('name')?.text === name)
      return s.childForFieldName('body') ?? undefined;
  }
  return undefined;
}

/**
 * A type as written in code: `String(50)`, `Integer`, `UUID(as_uuid=True)`. The last part of the
 * name, then the arguments; `()` is left out.
 */
export function pyType(n: Node | null | undefined): string {
  if (!n) return '';
  if (n.type === 'identifier' || n.type === 'attribute') return clean(lastPart(dotted(n)), 64);
  if (n.type !== 'call') return '';
  const name = lastPart(calleeOf(n));
  if (name === '') return '';
  const args = n.childForFieldName('arguments');
  const text = args ? squash(args.text.slice(0, 200)) : '';
  return clean(text === '()' || text === '' ? name : `${name}${text}`, 64);
}

/** The value inside `Mapped[…]`, with whether it may be None: `Mapped[Optional[str]]` → `str`, optional. */
export function mappedType(type: Node | undefined): { inner: string; optional: boolean } | undefined {
  if (!type) return undefined;
  const t = squash(type.text.slice(0, 300));
  const at = t.indexOf('Mapped[');
  if (at < 0 || !t.endsWith(']') || (at > 0 && t.charAt(at - 1) !== '.')) return undefined;
  if (at > 0 && !/^[A-Za-z_][\w.]{0,64}$/.test(t.slice(0, at - 1))) return undefined;
  let inner = t.slice(at + 7, -1).trim();
  let optional = false;
  if (inner.startsWith('Optional[') && inner.endsWith(']')) {
    inner = inner.slice(9, -1).trim();
    optional = true;
  }
  if (inner.endsWith('| None')) {
    inner = inner.slice(0, -6).trim();
    optional = true;
  } else if (inner.startsWith('None |')) {
    inner = inner.slice(6).trim();
    optional = true;
  }
  return { inner, optional };
}
