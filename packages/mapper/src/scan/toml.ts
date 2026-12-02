// A small, forgiving TOML reader for `pyproject.toml`, `Pipfile`, `Cargo.toml`, `uv.lock` and
// `poetry.lock`: tables, arrays of tables, dotted and quoted keys, strings of all four kinds,
// numbers, booleans, arrays and inline tables. A line it cannot read is skipped, never thrown.

export type TomlValue = string | number | boolean | TomlValue[] | TomlTable;
export interface TomlTable {
  [key: string]: TomlValue;
}

class Parser {
  i = 0;
  readonly s: string;
  constructor(s: string) {
    this.s = s;
  }

  private ws(): void {
    while (this.i < this.s.length && (this.s[this.i] === ' ' || this.s[this.i] === '\t')) this.i++;
  }

  /** Spaces, newlines and comments: inside arrays they may come anywhere. */
  private wsAll(): void {
    for (;;) {
      const c = this.s[this.i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') this.i++;
      else if (c === '#') this.skipLine();
      else return;
    }
  }

  skipLine(): void {
    while (this.i < this.s.length && this.s[this.i] !== '\n') this.i++;
  }

  private basic(): string {
    const multi = this.s.startsWith('"""', this.i);
    this.i += multi ? 3 : 1;
    if (multi && this.s[this.i] === '\n') this.i++;
    let out = '';
    while (this.i < this.s.length) {
      if (multi ? this.s.startsWith('"""', this.i) : this.s[this.i] === '"') {
        this.i += multi ? 3 : 1;
        return out;
      }
      const c = this.s[this.i];
      if (!multi && c === '\n') throw new Error('unterminated string');
      if (c === '\\') {
        const n = this.s[this.i + 1] ?? '';
        const map: Record<string, string> = { n: '\n', t: '\t', r: '\r', '"': '"', '\\': '\\', b: '\b', f: '\f' };
        if (n === 'u' || n === 'U') {
          const len = n === 'u' ? 4 : 8;
          const code = Number.parseInt(this.s.slice(this.i + 2, this.i + 2 + len), 16);
          out += Number.isFinite(code) ? String.fromCodePoint(code) : '';
          this.i += 2 + len;
          continue;
        }
        if (multi && (n === '\n' || n === '\r' || n === ' ')) {
          this.i++;
          this.wsAll();
          continue;
        }
        out += map[n] ?? n;
        this.i += 2;
        continue;
      }
      out += c;
      this.i++;
    }
    throw new Error('unterminated string');
  }

  private literal(): string {
    const multi = this.s.startsWith("'''", this.i);
    this.i += multi ? 3 : 1;
    if (multi && this.s[this.i] === '\n') this.i++;
    const end = this.s.indexOf(multi ? "'''" : "'", this.i);
    if (end < 0) throw new Error('unterminated string');
    const out = this.s.slice(this.i, end);
    if (!multi && out.includes('\n')) throw new Error('unterminated string');
    this.i = end + (multi ? 3 : 1);
    return out;
  }

  key(): string[] {
    const parts: string[] = [];
    for (;;) {
      this.ws();
      const c = this.s[this.i];
      if (c === '"') parts.push(this.basic());
      else if (c === "'") parts.push(this.literal());
      else {
        const m = /^[A-Za-z0-9_-]+/.exec(this.s.slice(this.i, this.i + 256));
        if (!m) throw new Error('bad key');
        parts.push(m[0]);
        this.i += m[0].length;
      }
      this.ws();
      if (this.s[this.i] !== '.') return parts;
      this.i++;
    }
  }

  value(): TomlValue {
    this.ws();
    const c = this.s[this.i];
    if (c === '"') return this.basic();
    if (c === "'") return this.literal();
    if (c === '[') {
      this.i++;
      const arr: TomlValue[] = [];
      for (;;) {
        this.wsAll();
        if (this.s[this.i] === ']') {
          this.i++;
          return arr;
        }
        arr.push(this.value());
        this.wsAll();
        if (this.s[this.i] === ',') this.i++;
        else if (this.s[this.i] !== ']') throw new Error('bad array');
      }
    }
    if (c === '{') {
      this.i++;
      const table: TomlTable = {};
      for (;;) {
        this.wsAll();
        if (this.s[this.i] === '}') {
          this.i++;
          return table;
        }
        const k = this.key();
        if (this.s[this.i] !== '=') throw new Error('bad inline table');
        this.i++;
        setPath(table, k, this.value());
        this.wsAll();
        if (this.s[this.i] === ',') this.i++;
        else if (this.s[this.i] !== '}') throw new Error('bad inline table');
      }
    }
    const m = /^[^\s,\]}#]+/.exec(this.s.slice(this.i, this.i + 256));
    if (!m) throw new Error('bad value');
    this.i += m[0].length;
    const raw = m[0];
    if (raw === 'true') return true;
    if (raw === 'false') return false;
    const n = Number(raw.replaceAll('_', ''));
    return /^[+-]?(\d[\d_]*)(\.\d+)?([eE][+-]?\d+)?$/.test(raw) && Number.isFinite(n) ? n : raw;
  }
}

function child(table: TomlTable, key: string): TomlTable {
  const at = table[key];
  if (Array.isArray(at)) {
    const last = at[at.length - 1];
    if (last !== undefined && typeof last === 'object' && !Array.isArray(last)) return last;
  }
  if (at !== undefined && typeof at === 'object' && !Array.isArray(at)) return at;
  const made: TomlTable = {};
  table[key] = made;
  return made;
}

function setPath(table: TomlTable, keys: readonly string[], value: TomlValue): void {
  let t = table;
  for (const k of keys.slice(0, -1)) t = child(t, k);
  const last = keys[keys.length - 1];
  if (last !== undefined) t[last] = value;
}

export function parseToml(text: string): TomlTable {
  const root: TomlTable = {};
  let current = root;
  const p = new Parser(text.replace(/\r\n/g, '\n'));
  while (p.i < p.s.length) {
    const start = p.i;
    try {
      while (p.s[p.i] === ' ' || p.s[p.i] === '\t' || p.s[p.i] === '\n') p.i++;
      const c = p.s[p.i];
      if (c === undefined) break;
      if (c === '#') {
        p.skipLine();
        continue;
      }
      if (c === '[') {
        const array = p.s[p.i + 1] === '[';
        p.i += array ? 2 : 1;
        const keys = p.key();
        if (!p.s.startsWith(array ? ']]' : ']', p.i)) throw new Error('bad header');
        p.i += array ? 2 : 1;
        if (array) {
          let t = root;
          for (const k of keys.slice(0, -1)) t = child(t, k);
          const last = keys[keys.length - 1] ?? '';
          const list = Array.isArray(t[last]) ? (t[last] as TomlValue[]) : [];
          t[last] = list;
          const made: TomlTable = {};
          list.push(made);
          current = made;
        } else {
          let t = root;
          for (const k of keys) t = child(t, k);
          current = t;
        }
        p.skipLine();
        continue;
      }
      const keys = p.key();
      if (p.s[p.i] !== '=') throw new Error('bad line');
      p.i++;
      setPath(current, keys, p.value());
      p.skipLine();
    } catch {
      p.i = start;
      p.skipLine();
      if (p.i === start) p.i++;
    }
  }
  return root;
}

export const tomlTable = (v: TomlValue | undefined): TomlTable =>
  v !== undefined && typeof v === 'object' && !Array.isArray(v) ? v : {};

export const tomlList = (v: TomlValue | undefined): TomlValue[] => (Array.isArray(v) ? v : []);

export const tomlText = (v: TomlValue | undefined): string | undefined => (typeof v === 'string' ? v : undefined);
