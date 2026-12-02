// D-08 · Prisma (docs/10 §6.3): the `model` blocks of `.prisma` files — fields, `@id`, `@unique`,
// `@map`, `@relation(fields: […], references: […])`, `@@map`, `@@id`, `@@unique`, `@@index`,
// `@@schema` — and the datasource's provider. A field whose type is another model is a relation,
// not a column; its `@relation` puts the foreign key on the fields it names. The schema may span
// files, so models are joined in `finalize`. Read line by line, each line cut at 4096 characters.
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile } from '../detector.ts';
import {
  carrier,
  clean,
  direct,
  excerptOf,
  joinTables,
  MAX_COLUMNS,
  MAX_INDEXES,
  naturalCompare,
  payloads,
  type TableColumn,
  type TableIndex,
  tableName,
  tableNode,
} from './model.ts';

const ID = 'D-08';
const MAX_LINE = 4096;
const MAX_LINES = 200_000;

interface PrField {
  name: string;
  type: string;
  optional: boolean;
  list: boolean;
  id: boolean;
  unique: boolean;
  map?: string;
  relation?: { fields: string[]; references: string[] };
}

interface PrModel {
  name: string;
  line: number;
  excerpt: string;
  fields: PrField[];
  map?: string;
  schema?: string;
  ids: string[];
  uniques: Array<{ fields: string[]; name?: string }>;
  indexes: Array<{ fields: string[]; name?: string }>;
}

interface PrFile {
  models: PrModel[];
  /** Enum and composite type names: field types that are not relations. */
  types: string[];
  providers: string[];
}

// --- A line as tokens ------------------------------------------------------------------------

interface PTok {
  /** `w` a word (letters, digits, `_`, `.` inside), `s` a string, `p` punctuation. */
  k: 'w' | 's' | 'p';
  t: string;
}

const isWord = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46;

/** The tokens of one line, its `//` comment left out. */
function tokens(line: string): PTok[] {
  const out: PTok[] = [];
  const n = Math.min(line.length, MAX_LINE);
  let i = 0;
  while (i < n && out.length < 512) {
    const c = line.charCodeAt(i);
    if (c === 47 && line.charCodeAt(i + 1) === 47) break;
    if (c <= 32) {
      i++;
    } else if (c === 34) {
      let k = i + 1;
      let s = '';
      while (k < n && line.charCodeAt(k) !== 34) {
        if (line.charCodeAt(k) === 92) k++;
        s += line.charAt(k);
        k++;
      }
      out.push({ k: 's', t: s });
      i = k + 1;
    } else if (isWord(c)) {
      let k = i + 1;
      while (k < n && isWord(line.charCodeAt(k))) k++;
      out.push({ k: 'w', t: line.slice(i, k) });
      i = k;
    } else if (c === 64 && line.charCodeAt(i + 1) === 64) {
      out.push({ k: 'p', t: '@@' });
      i += 2;
    } else {
      out.push({ k: 'p', t: line.charAt(i) });
      i++;
    }
  }
  return out;
}

const isP = (x: PTok | undefined, t: string): boolean => x?.k === 'p' && x.t === t;

/** The index after the group that opens at `i` (`(` or `[`). */
function skip(toks: readonly PTok[], i: number): number {
  let depth = 0;
  for (let j = i; j < toks.length; j++) {
    const x = toks[j];
    if (isP(x, '(') || isP(x, '[')) depth++;
    else if (isP(x, ')') || isP(x, ']')) {
      depth--;
      if (depth <= 0) return j + 1;
    }
  }
  return toks.length;
}

/** An attribute's arguments, `(…)` at `i`: positional values and `name: value` pairs, each as tokens. */
function attrArgs(
  toks: readonly PTok[],
  i: number,
): { positional: PTok[][]; named: Map<string, PTok[]>; next: number } {
  const positional: PTok[][] = [];
  const named = new Map<string, PTok[]>();
  if (!isP(toks[i], '(')) return { positional, named, next: i };
  const end = skip(toks, i) - 1;
  let depth = 0;
  let from = i + 1;
  const flush = (to: number): void => {
    const part = toks.slice(from, to);
    if (part.length === 0) return;
    const [a, b] = part;
    if (a?.k === 'w' && isP(b, ':')) named.set(a.t, part.slice(2));
    else positional.push(part);
  };
  for (let j = i + 1; j < end; j++) {
    const x = toks[j];
    if (isP(x, '(') || isP(x, '[')) depth++;
    else if (isP(x, ')') || isP(x, ']')) depth--;
    else if (isP(x, ',') && depth === 0) {
      flush(j);
      from = j + 1;
    }
  }
  flush(end);
  return { positional, named, next: end + 1 };
}

/** `[a, b(sort: Desc)]` → `a`, `b`. */
function fieldList(part: readonly PTok[] | undefined): string[] {
  if (!part || !isP(part[0], '[')) return [];
  const out: string[] = [];
  let depth = 0;
  for (const x of part) {
    if (isP(x, '[') || isP(x, '(')) depth++;
    else if (isP(x, ']') || isP(x, ')')) depth--;
    else if (x.k === 'w' && depth === 1) out.push(clean(x.t));
  }
  return out.filter((s) => s !== '');
}

const stringOf = (part: readonly PTok[] | undefined): string | undefined =>
  part?.[0]?.k === 's' && part.length === 1 ? clean(part[0].t) || undefined : undefined;

// --- Blocks ----------------------------------------------------------------------------------

function fieldOf(toks: readonly PTok[]): PrField | undefined {
  const [name, type] = toks;
  if (name?.k !== 'w' || type?.k !== 'w') return undefined;
  let i = 2;
  // `Unsupported("circle")` is a type with arguments.
  if (isP(toks[i], '(')) i = skip(toks, i);
  const f: PrField = {
    name: clean(name.t),
    type: clean(type.t),
    optional: false,
    list: false,
    id: false,
    unique: false,
  };
  if (isP(toks[i], '[') && isP(toks[i + 1], ']')) {
    f.list = true;
    i += 2;
  }
  if (isP(toks[i], '?')) {
    f.optional = true;
    i++;
  }
  while (i < toks.length) {
    if (!isP(toks[i], '@') || toks[i + 1]?.k !== 'w') {
      i++;
      continue;
    }
    const attr = toks[i + 1]?.t ?? '';
    const args = attrArgs(toks, i + 2);
    i = Math.max(args.next, i + 2);
    if (attr === 'id') f.id = true;
    else if (attr === 'unique') f.unique = true;
    else if (attr === 'map') {
      const m = stringOf(args.positional[0]) ?? stringOf(args.named.get('name'));
      if (m) f.map = m;
    } else if (attr === 'relation') {
      const fields = fieldList(args.named.get('fields'));
      if (fields.length > 0) f.relation = { fields, references: fieldList(args.named.get('references')) };
    }
  }
  return f;
}

function blockAttribute(toks: readonly PTok[], m: PrModel): void {
  const attr = toks[1]?.k === 'w' ? toks[1].t : '';
  const args = attrArgs(toks, 2);
  const fields = fieldList(args.positional[0] ?? args.named.get('fields'));
  // The database's name of an index is `map:`; `name:` of `@@unique` names the client's compound key.
  const map = stringOf(args.named.get('map'));
  if (attr === 'map') {
    const v = stringOf(args.positional[0]) ?? stringOf(args.named.get('name'));
    if (v) m.map = v;
  } else if (attr === 'schema') {
    const v = stringOf(args.positional[0]);
    if (v) m.schema = v;
  } else if (attr === 'id') m.ids = fields;
  else if (attr === 'unique') m.uniques.push(map ? { fields, name: map } : { fields });
  else if (attr === 'index') {
    // Prisma 2 named an index with `name:`.
    const name = map ?? stringOf(args.named.get('name'));
    m.indexes.push(name ? { fields, name } : { fields });
  }
}

function readFile(text: string): PrFile {
  const out: PrFile = { models: [], types: [], providers: [] };
  let block: { kind: string; model?: PrModel; names: Set<string> } | undefined;
  let from = 0;
  for (let n = 1; n <= MAX_LINES && from <= text.length; n++) {
    const nl = text.indexOf('\n', from);
    const line = text.slice(from, Math.min(nl < 0 ? text.length : nl, from + MAX_LINE));
    const toks = tokens(line);
    const [a, b, c] = toks;
    if (!block) {
      // `model User {`, `enum Role {`, `datasource db {`
      if (a?.k === 'w' && b?.k === 'w' && isP(c, '{') && out.models.length < 5000) {
        block = { kind: a.t, names: new Set() };
        if (a.t === 'model') {
          block.model = {
            name: clean(b.t),
            line: n,
            excerpt: excerptOf(line),
            fields: [],
            ids: [],
            uniques: [],
            indexes: [],
          };
          out.models.push(block.model);
        } else if (a.t === 'enum' || a.t === 'type') out.types.push(clean(b.t));
        if (isP(toks[toks.length - 1], '}') && toks.length > 3) block = undefined;
      }
    } else if (isP(a, '}')) block = undefined;
    else if (block.model) {
      const m = block.model;
      if (isP(a, '@@')) {
        if (m.uniques.length + m.indexes.length < MAX_INDEXES) blockAttribute(toks, m);
      } else {
        const f = m.fields.length < MAX_COLUMNS ? fieldOf(toks) : undefined;
        if (f && !block.names.has(f.name)) {
          block.names.add(f.name);
          m.fields.push(f);
        }
      }
    } else if (block.kind === 'datasource' && a?.k === 'w' && a.t === 'provider' && isP(b, '=')) {
      const v = c?.k === 's' ? clean(c.t) : '';
      if (v) out.providers.push(v);
    }
    if (nl < 0) break;
    from = nl + 1;
  }
  return out;
}

function finalize(all: Finding[]): Finding[] {
  const files = payloads<PrFile>(all, ID).sort((a, b) => naturalCompare(a.rel, b.rel));
  const models = new Map<string, { m: PrModel; rel: string }>();
  const types = new Set<string>();
  for (const f of files) {
    for (const m of Array.isArray(f.data.models) ? f.data.models : [])
      if (!models.has(m.name)) models.set(m.name, { m, rel: f.rel });
    for (const t of Array.isArray(f.data.types) ? f.data.types : []) types.add(t);
  }
  // A model's provider: its folder's datasource, else the project's only one.
  const providerByDir = new Map<string, string>();
  const allProviders = new Set<string>();
  for (const f of files)
    for (const p of Array.isArray(f.data.providers) ? f.data.providers : []) {
      if (!providerByDir.has(dirOf(f.rel))) providerByDir.set(dirOf(f.rel), p);
      allProviders.add(p);
    }
  const only = allProviders.size === 1 ? [...allProviders][0] : undefined;

  const tableOf = (m: PrModel): { key: string; title: string } | undefined =>
    tableName(m.schema ? [m.schema, m.map ?? m.name] : [m.map ?? m.name]);
  const columnNames = new Map<PrModel, Map<string, string>>();
  /** A field's column: its `@map`, else its name. */
  const columnName = (m: PrModel, field: string): string => {
    let names = columnNames.get(m);
    if (!names) {
      names = new Map();
      for (const f of m.fields) if (!names.has(f.name)) names.set(f.name, f.map ?? f.name);
      columnNames.set(m, names);
    }
    return names.get(field) ?? field;
  };

  const out: Finding[] = [];
  for (const { m, rel } of models.values()) {
    const name = tableOf(m);
    if (!name) continue;
    const ids = new Set(m.ids);
    const columns: TableColumn[] = [];
    const indexes: TableIndex[] = [];
    for (const f of m.fields) {
      if (models.has(f.type) && !types.has(f.type)) continue;
      const column = f.map ?? f.name;
      const primaryKey = f.id || ids.has(f.name);
      columns.push({
        name: column,
        type: f.list ? `${f.type}[]` : f.type,
        nullable: f.optional && !primaryKey,
        primaryKey,
      });
      if (f.unique) indexes.push({ columns: [column], unique: true });
    }
    // `author User @relation(fields: [authorId], references: [id])` puts the key on `authorId`.
    const byName = new Map<string, TableColumn>();
    for (const c of columns) if (!byName.has(c.name)) byName.set(c.name, c);
    for (const f of m.fields) {
      const target = models.get(f.type)?.m;
      if (!f.relation || !target) continue;
      const t = tableOf(target);
      if (!t) continue;
      f.relation.fields.forEach((local, i) => {
        const col = byName.get(columnName(m, local));
        const ref = f.relation?.references[i];
        if (col && !col.references)
          col.references = ref === undefined ? { table: t.key } : { table: t.key, column: columnName(target, ref) };
      });
    }
    for (const u of m.uniques) {
      const ix: TableIndex = { columns: u.fields.map((x) => columnName(m, x)), unique: true };
      if (u.name) ix.name = u.name;
      indexes.push(ix);
    }
    for (const u of m.indexes) {
      const ix: TableIndex = { columns: u.fields.map((x) => columnName(m, x)), unique: false };
      if (u.name) ix.name = u.name;
      indexes.push(ix);
    }
    const provider = providerByDir.get(dirOf(rel)) ?? only;
    const node = tableNode({
      key: name.key,
      title: name.title,
      columns,
      indexes,
      rls: 'unknown',
      policies: [],
      definedIn: [{ path: rel, line: m.line, source: 'prisma', excerpt: m.excerpt }],
      models: [m.name],
      ...(provider ? { provider } : {}),
      confidence: 'certain',
    });
    if (node) out.push({ type: 'node', node });
  }
  return [...direct(all), ...joinTables(out)];
}

const isPrisma = (rel: string, lang: string): boolean => lang === 'prisma' || baseOf(rel).endsWith('.prisma');

export const prisma: Detector = {
  id: ID,
  title: 'Prisma',
  applies: (ctx) => ctx.files.some((f) => isPrisma(f.rel, f.lang)),
  files: (ctx) => ctx.files.filter((f) => isPrisma(f.rel, f.lang)).map((f) => f.rel),
  detect(file: ParsedFile): Finding[] {
    const data = readFile(file.text);
    return data.models.length > 0 || data.providers.length > 0 || data.types.length > 0
      ? [carrier(ID, file.rel, { ...data })]
      : [];
  },
  finalize,
};
