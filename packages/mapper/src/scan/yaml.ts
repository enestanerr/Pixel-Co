// A small, forgiving YAML reader for the files the map reads: `pnpm-lock.yaml`,
// `pnpm-workspace.yaml`, `docker-compose.yml` and CI workflows. Block mappings and sequences,
// quoted and plain scalars, one-line flow collections. An anchor (`&name`) or a tag (`!tag`) before
// a value is dropped and the value read as if it were not there; an alias (`*name`), a merge key
// and multi-document files are kept as plain text. Every scalar stays a string. A lock file may
// come from a hostile project, so every line is read once: flow collections in one pass, and
// nesting deeper than 64 levels is kept as plain text instead of read (decision 0022).

export type YamlValue = string | YamlValue[] | { [key: string]: YamlValue };

interface Line {
  indent: number;
  text: string;
}

/** Drops a comment that starts a line or follows a space, outside quotes. */
function stripComment(s: string): string {
  let quote: string | undefined;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = undefined;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '#' && (i === 0 || s[i - 1] === ' ' || s[i - 1] === '\t')) return s.slice(0, i);
  }
  return s;
}

function lines(text: string): Line[] {
  const out: Line[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (/^(---|\.\.\.)\s*$/.test(raw)) continue;
    const body = stripComment(raw).trimEnd();
    if (body.trim() === '') continue;
    const indent = body.length - body.trimStart().length;
    out.push({ indent, text: body.trimStart() });
  }
  return out;
}

/** Deeper flow collections and blocks are kept as plain text. */
const MAX_DEPTH = 64;

/** A quoted or plain scalar as text: quotes taken off, `''` and the usual escapes undone. */
function unquote(t: string): string {
  if (t.length >= 2 && t.startsWith("'") && t.endsWith("'")) return t.slice(1, -1).replaceAll("''", "'");
  if (t.length >= 2 && t.startsWith('"') && t.endsWith('"')) {
    return t.slice(1, -1).replace(/\\(["\\/nt])/g, (_, c: string) => (c === 'n' ? '\n' : c === 't' ? '\t' : c));
  }
  return t;
}

/** Reads flow collections (`[a, {b: c}]`) left to right, each character once. */
class Flow {
  i = 0;
  readonly s: string;
  constructor(s: string) {
    this.s = s;
  }

  private spaces(): void {
    while (this.s[this.i] === ' ' || this.s[this.i] === '\t') this.i++;
  }

  /**
   * Plain text up to a `,` or a closing bracket of this level, brackets and quotes inside kept
   * whole; with `key`, also up to a `:` followed by a space or by the end of the item.
   */
  private text(key: boolean): string {
    const start = this.i;
    let depth = 0;
    let quote: string | undefined;
    for (; this.i < this.s.length; this.i++) {
      const c = this.s[this.i];
      if (quote) {
        if (c === quote) quote = undefined;
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') {
        if (depth === 0) break;
        depth--;
      } else if (depth === 0 && c === ',') break;
      else if (key && depth === 0 && c === ':') {
        const n = this.s[this.i + 1];
        if (n === undefined || n === ' ' || n === '\t' || n === ',' || n === '}' || n === ']') break;
      }
    }
    return this.s.slice(start, this.i).trim();
  }

  /** One item: a collection or a scalar; after a collection, stray text turns the item into text. */
  value(depth: number): YamlValue {
    this.spaces();
    const start = this.i;
    const c = this.s[this.i];
    if ((c === '[' || c === '{') && depth < MAX_DEPTH) {
      const v = c === '[' ? this.sequence(depth + 1) : this.mapping(depth + 1);
      this.spaces();
      const n = this.s[this.i];
      if (n === undefined || n === ',' || n === ']' || n === '}') return v;
      this.text(false);
      return this.s.slice(start, this.i).trim();
    }
    return unquote(this.text(false));
  }

  private sequence(depth: number): YamlValue[] {
    const out: YamlValue[] = [];
    this.i++;
    for (;;) {
      this.spaces();
      const c = this.s[this.i];
      if (c === undefined) return out;
      if (c === ']' || c === '}') {
        this.i++;
        return out;
      }
      if (c === ',') {
        this.i++;
        continue;
      }
      const v = this.value(depth);
      if (v !== '') out.push(v);
    }
  }

  private mapping(depth: number): { [key: string]: YamlValue } {
    const out: { [key: string]: YamlValue } = {};
    this.i++;
    for (;;) {
      this.spaces();
      const c = this.s[this.i];
      if (c === undefined) return out;
      if (c === '}' || c === ']') {
        this.i++;
        return out;
      }
      if (c === ',') {
        this.i++;
        continue;
      }
      const key = unquote(this.text(true));
      let value: YamlValue = '';
      if (this.s[this.i] === ':') {
        this.i++;
        value = this.value(depth);
      }
      if (key !== '' || value !== '') out[key] = value;
    }
  }
}

/** A key and the rest after `: `; the colon must end the key (not `http://x`). */
function splitKey(s: string): [string, string] | undefined {
  let quote: string | undefined;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quote) {
      if (c === quote) quote = undefined;
      continue;
    }
    if ((c === '"' || c === "'") && i === 0) quote = c;
    else if (c === ':' && (i === s.length - 1 || s[i + 1] === ' ' || s[i + 1] === '\t')) {
      return [scalar(s.slice(0, i).trim()) as string, s.slice(i + 1).trim()];
    }
  }
  return undefined;
}

export function scalar(s: string): YamlValue {
  const t = s.trim();
  if ((t.startsWith('[') && t.endsWith(']')) || (t.startsWith('{') && t.endsWith('}'))) {
    const flow = new Flow(t);
    const v = flow.value(0);
    // Text after the collection closed (`[a] b`) makes the whole line text, as before.
    return flow.i >= t.length ? v : t;
  }
  return unquote(t);
}

/** An anchor (`&name`) or a tag (`!tag`) before a value is dropped: the value is read as if it were not there. */
const withoutProps = (s: string): string => s.replace(/^(?:[&!]\S*(?:\s+|$))+/, '');

class Reader {
  i = 0;
  private depth = 0;
  readonly ls: Line[];
  constructor(ls: Line[]) {
    this.ls = ls;
  }

  peek(): Line | undefined {
    return this.ls[this.i];
  }

  /** The block starting at the current line, whose lines are indented by more than `parent`. */
  block(parent: number): YamlValue {
    const first = this.peek();
    if (!first || first.indent <= parent) return '';
    if (this.depth < MAX_DEPTH) {
      this.depth++;
      try {
        if (first.text === '-' || first.text.startsWith('- ')) return this.sequence(first.indent);
        if (splitKey(first.text)) return this.mapping(first.indent);
      } finally {
        this.depth--;
      }
    }
    // A plain multi-line scalar, or a block nested too deep to read.
    const parts: string[] = [];
    for (let l = this.peek(); l && l.indent > parent; l = this.peek()) {
      parts.push(l.text);
      this.i++;
    }
    return parts.join(' ');
  }

  private value(raw: string, indent: number, seqAtSameIndent: boolean): YamlValue {
    const rest = withoutProps(raw);
    if (rest === '|' || rest === '>' || /^[|>][+-]?\d*$/.test(rest)) {
      const parts: string[] = [];
      for (let l = this.peek(); l && l.indent > indent; l = this.peek()) {
        parts.push(l.text);
        this.i++;
      }
      return parts.join(rest.startsWith('|') ? '\n' : ' ');
    }
    if (rest !== '') return scalar(rest);
    const next = this.peek();
    // `key:` followed by a sequence at the key's own indent is a YAML idiom.
    if (seqAtSameIndent && next && next.indent === indent && (next.text === '-' || next.text.startsWith('- ')))
      return this.sequence(indent);
    return this.block(indent);
  }

  mapping(indent: number): { [key: string]: YamlValue } {
    const obj: { [key: string]: YamlValue } = {};
    for (let l = this.peek(); l && l.indent === indent; l = this.peek()) {
      const kv = splitKey(l.text);
      if (!kv) break;
      this.i++;
      obj[kv[0]] = this.value(kv[1], indent, true);
    }
    return obj;
  }

  sequence(indent: number): YamlValue[] {
    const arr: YamlValue[] = [];
    for (
      let l = this.peek();
      l && l.indent === indent && (l.text === '-' || l.text.startsWith('- '));
      l = this.peek()
    ) {
      const rest = l.text === '-' ? '' : withoutProps(l.text.slice(2).trim());
      if (rest === '') {
        this.i++;
        arr.push(this.block(indent));
      } else if (splitKey(rest) && !rest.startsWith('[') && !rest.startsWith('{')) {
        // `- key: value` opens a mapping whose keys sit two columns in.
        this.ls[this.i] = { indent: indent + 2, text: rest };
        arr.push(this.mapping(indent + 2));
      } else {
        this.i++;
        arr.push(scalar(rest));
      }
    }
    return arr;
  }
}

/** Reads a YAML document; anything it cannot read becomes a string or is left out, never thrown. */
export function parseYaml(text: string): YamlValue {
  try {
    return new Reader(lines(text)).block(-1);
  } catch {
    return '';
  }
}

/** The mapping at `value`, or an empty one. */
export const asMap = (value: YamlValue | undefined): { [key: string]: YamlValue } =>
  value !== undefined && typeof value === 'object' && !Array.isArray(value) ? value : {};

export const asList = (value: YamlValue | undefined): YamlValue[] => (Array.isArray(value) ? value : []);

export const asText = (value: YamlValue | undefined): string | undefined =>
  typeof value === 'string' ? value : undefined;
