// D-10 · Alembic (docs/10 §6.3): the `upgrade()` of each revision in `versions/` — `op.create_table`,
// `op.add_column`, `op.drop_table` and the other operations, `op.batch_alter_table` blocks, and SQL
// run by `op.execute('…')` — applied in the order of the revision chain (`down_revision`), not of
// the file names; `downgrade()` is not read. Branches and broken chains are ordered by path.
import type { Node } from 'web-tree-sitter';
import { named } from '../../grammar/parsers.ts';
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile } from '../detector.ts';
import {
  type ColumnRef,
  carrier,
  clean,
  direct,
  excerptOf,
  lineReader,
  naturalCompare,
  type Place,
  payloads,
  splitDotted,
  tableName,
} from './model.ts';
import { argsOf, assignmentOf, bool, calleeOf, lastPart, pyType, statements, str, strings } from './py.ts';
import type { ColDef, Constraint, Op, Step, TableRef } from './schema.ts';
import { readSql, tablesOf } from './sql.ts';

const ID = 'D-10';
/** Calls read in one `upgrade()`. */
const MAX_CALLS = 20_000;

interface AlFile {
  revision?: string;
  down: string[];
  steps: Step[];
  pg: boolean;
}

const isVersion = (rel: string, lang: string): boolean => lang === 'python' && baseOf(dirOf(rel)) === 'versions';

/** `'users.id'` → the table `users` and the column `id`. */
function target(s: string | undefined): ColumnRef | undefined {
  if (s === undefined) return undefined;
  const parts = splitDotted(s);
  const column = parts[parts.length - 1];
  const table = parts.length >= 2 ? tableName(parts.slice(0, -1)) : undefined;
  return table && column ? { table: table.key, column: clean(column) } : undefined;
}

/** A name argument: a string, or `op.f('ix_users_email')`. */
function nameOf(n: Node | undefined): string | undefined {
  if (n?.type === 'call' && lastPart(calleeOf(n)) === 'f') return str(argsOf(n).positional[0]);
  return str(n);
}

/** `sa.Column('id', sa.Integer(), sa.ForeignKey('users.id'), nullable=False)` as a column. */
function columnDef(call: Node | undefined): ColDef | undefined {
  if (!call || lastPart(calleeOf(call)) !== 'Column') return undefined;
  const { positional, keywords } = argsOf(call);
  const name = str(positional[0]) ?? str(keywords.get('name'));
  if (!name) return undefined;
  let type = pyType(keywords.get('type_'));
  let references: ColumnRef | undefined;
  for (const p of positional.slice(1)) {
    if (lastPart(calleeOf(p)) === 'ForeignKey') references ??= target(str(argsOf(p).positional[0], 256));
    else if (type === '') type = pyType(p);
  }
  const primaryKey = bool(keywords.get('primary_key')) === true;
  const col: ColDef = {
    name,
    type,
    nullable: primaryKey ? false : (bool(keywords.get('nullable')) ?? true),
    primaryKey,
    unique: bool(keywords.get('unique')) === true,
  };
  if (references) col.references = references;
  return col;
}

/** `sa.PrimaryKeyConstraint('id')`, `sa.ForeignKeyConstraint(['a'], ['t.id'])`, `sa.UniqueConstraint('a')`. */
function constraintOf(call: Node): Constraint | undefined {
  const kind = lastPart(calleeOf(call));
  const { positional, keywords } = argsOf(call);
  const name = str(keywords.get('name'));
  const named = name ? { name } : {};
  const cols = (): string[] => positional.map((p) => str(p)).filter((s): s is string => s !== undefined);
  if (kind === 'PrimaryKeyConstraint') return { kind: 'pk', ...named, columns: cols() };
  if (kind === 'UniqueConstraint') return { kind: 'unique', ...named, columns: cols() };
  if (kind === 'ForeignKeyConstraint') {
    const local = strings(positional[0]);
    const remote = strings(positional[1]);
    const first = target(remote?.[0]);
    if (!local || !remote || !first) return undefined;
    return {
      kind: 'fk',
      ...named,
      columns: local,
      table: first.table,
      refColumns: remote.map((r) => clean(lastPart(r))),
    };
  }
  return undefined;
}

/** The ops of one `op.<method>(…)` call; `batch` is the table of a `batch_alter_table` block. */
function opsOf(method: string, call: Node, batch: TableRef | undefined): Op[] {
  const { positional: p, keywords: kw } = argsOf(call);
  const schema = str(kw.get('schema'));
  const table = (n: Node | undefined, s = schema): TableRef | undefined => {
    const v = str(n);
    return v ? tableName(s ? [s, v] : [v]) : undefined;
  };
  // In a batch block the table is the block's; the other arguments move one place forward.
  const own = batch ?? table(p[0]);
  const rest = batch ? p : p.slice(1);
  switch (method) {
    case 'create_table': {
      const t = table(p[0]);
      if (!t) return [];
      const columns: ColDef[] = [];
      const constraints: Constraint[] = [];
      for (const x of p.slice(1)) {
        const col = columnDef(x);
        if (col) columns.push(col);
        else {
          const c = x.type === 'call' ? constraintOf(x) : undefined;
          if (c) constraints.push(c);
        }
      }
      return [{ k: 'create', table: t, columns, constraints, ifNotExists: bool(kw.get('if_not_exists')) === true }];
    }
    case 'drop_table': {
      const t = table(p[0]);
      return t ? [{ k: 'drop-table', table: t }] : [];
    }
    case 'rename_table': {
      const from = table(p[0]);
      const to = table(p[1]);
      return from && to ? [{ k: 'rename-table', table: from, to }] : [];
    }
    case 'add_column': {
      const col = columnDef(rest[0]);
      return own && col ? [{ k: 'add-column', table: own, column: col }] : [];
    }
    case 'drop_column': {
      const column = str(rest[0]);
      return own && column ? [{ k: 'drop-column', table: own, column }] : [];
    }
    case 'alter_column': {
      const column = str(rest[0]);
      if (!own || !column) return [];
      const ops: Op[] = [];
      const nullable = bool(kw.get('nullable'));
      const type = pyType(kw.get('type_'));
      if (nullable !== undefined || type !== '') {
        const op: Extract<Op, { k: 'alter-column' }> = { k: 'alter-column', table: own, column };
        if (nullable !== undefined) op.nullable = nullable;
        if (type !== '') op.type = type;
        ops.push(op);
      }
      const to = str(kw.get('new_column_name'));
      if (to) ops.push({ k: 'rename-column', table: own, from: column, to });
      return ops;
    }
    case 'create_index': {
      const name = nameOf(p[0]);
      const t = batch ?? table(p[1]);
      const columns = strings(batch ? p[1] : p[2]) ?? strings(kw.get('columns')) ?? [];
      if (!t) return [];
      const unique = bool(kw.get('unique')) === true;
      return [{ k: 'index', table: t, index: name ? { name, columns, unique } : { columns, unique } }];
    }
    case 'drop_index': {
      const name = nameOf(p[0]);
      const t = batch ?? table(kw.get('table_name')) ?? table(p[1]);
      if (!name) return [];
      return [t ? { k: 'drop-index', name, table: t } : { k: 'drop-index', name }];
    }
    case 'create_unique_constraint':
    case 'create_primary_key': {
      const name = nameOf(p[0]);
      const t = batch ?? table(p[1]);
      const columns = strings(batch ? p[1] : p[2]) ?? [];
      if (!t) return [];
      const n = name ? { name } : {};
      const c: Constraint =
        method === 'create_primary_key' ? { kind: 'pk', ...n, columns } : { kind: 'unique', ...n, columns };
      return [{ k: 'constraint', table: t, c }];
    }
    case 'create_foreign_key': {
      const name = nameOf(p[0]);
      const source = batch ?? table(p[1], str(kw.get('source_schema')));
      const referent = table(batch ? p[1] : p[2], str(kw.get('referent_schema')));
      const local = strings(batch ? p[2] : p[3]);
      const remote = strings(batch ? p[3] : p[4]);
      if (!source || !referent || !local || !remote) return [];
      const c: Constraint = {
        kind: 'fk',
        ...(name ? { name } : {}),
        columns: local,
        table: referent.key,
        refColumns: remote,
      };
      return [{ k: 'constraint', table: source, c }];
    }
    case 'drop_constraint': {
      const name = nameOf(p[0]);
      const t = batch ?? table(p[1]);
      return name && t ? [{ k: 'drop-constraint', table: t, name }] : [];
    }
  }
  return [];
}

function readFile(root: Node, text: string, rel: string): AlFile {
  const out: AlFile = { down: [], steps: [], pg: false };
  const lineOf = lineReader(text);
  let upgrade: Node | null = null;
  for (const s of statements(root)) {
    const a = assignmentOf(s);
    if (a?.name === 'revision') {
      const v = str(a.value);
      if (v) out.revision = v;
    } else if (a?.name === 'down_revision') {
      const v = str(a.value);
      out.down = v ? [v] : (strings(a.value) ?? []);
    } else if (s.type === 'function_definition' && s.childForFieldName('name')?.text === 'upgrade')
      upgrade = s.childForFieldName('body');
  }
  if (!upgrade) return out;
  const batches = new Map<string, TableRef>();
  let calls = 0;
  for (const n of named(upgrade)) {
    // `with op.batch_alter_table('t') as batch_op:` comes before the calls of its block.
    if (n.type === 'as_pattern') {
      const call = n.namedChildren[0];
      const alias = n.childForFieldName('alias')?.text;
      if (call && alias && lastPart(calleeOf(call)) === 'batch_alter_table') {
        const { positional, keywords } = argsOf(call);
        const t = str(positional[0]) ?? str(keywords.get('table_name'));
        const schema = str(keywords.get('schema'));
        const ref = t ? tableName(schema ? [schema, t] : [t]) : undefined;
        if (ref) batches.set(alias, ref);
      }
      continue;
    }
    if (n.type !== 'call') continue;
    if (++calls > MAX_CALLS) break;
    const callee = calleeOf(n);
    if (!callee) continue;
    const dot = callee.lastIndexOf('.');
    const object = callee.slice(0, dot);
    const method = callee.slice(dot + 1);
    const batch = batches.get(object);
    if (object !== 'op' && !batch) continue;
    const line = n.startPosition.row + 1;
    const at: Place = { path: rel, line, source: 'alembic', excerpt: excerptOf(lineOf(line)) };
    if (method === 'execute' && !batch) {
      const sql = str(argsOf(n).positional[0], 100_000);
      if (sql) {
        const read = readSql(sql, rel, 'alembic', at);
        out.steps.push(...read.steps);
        out.pg ||= read.pg;
      }
      continue;
    }
    for (const op of opsOf(method, n, batch)) out.steps.push({ op, at, by: 'code' });
  }
  return out;
}

/** A min-heap of indexes: the ready revision first by path. */
class IndexHeap {
  private readonly a: number[] = [];
  get size(): number {
    return this.a.length;
  }
  push(v: number): void {
    const a = this.a;
    a.push(v);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      const pv = a[p] ?? 0;
      if (pv <= v) break;
      a[i] = pv;
      i = p;
    }
    a[i] = v;
  }
  pop(): number | undefined {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length === 0 || last === undefined) return top;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      if (l >= a.length) break;
      const r = l + 1;
      const c = r < a.length && (a[r] ?? 0) < (a[l] ?? 0) ? r : l;
      const cv = a[c] ?? 0;
      if (cv >= last) break;
      a[i] = cv;
      i = c;
    }
    a[i] = last;
    return top;
  }
}

/**
 * Revisions in chain order: each after the ones it revises; ties and breaks of the chain by path.
 * At each step the first file by path whose parents are in goes next; when a cycle leaves none, the
 * first one left. Worked out with a count of missing parents and a heap, so a long chain or a wide
 * merge costs `n log n`, not a scan of every file per step.
 */
export function chainOrder<T extends { rel: string; data: { revision?: string; down: string[] } }>(
  files: readonly T[],
): T[] {
  const sorted = [...files].sort((a, b) => naturalCompare(a.rel, b.rel));
  const byRevision = new Map<string, number>();
  sorted.forEach((f, i) => {
    if (f.data.revision && !byRevision.has(f.data.revision)) byRevision.set(f.data.revision, i);
  });
  // The files each one waits for (each once; itself and revisions not in the project do not count).
  const waits = new Array<number>(sorted.length).fill(0);
  const children: number[][] = sorted.map(() => []);
  sorted.forEach((f, i) => {
    const parents = new Set<number>();
    for (const d of Array.isArray(f.data.down) ? f.data.down : []) {
      const p = typeof d === 'string' ? byRevision.get(d) : undefined;
      if (p !== undefined && p !== i) parents.add(p);
    }
    waits[i] = parents.size;
    for (const p of parents) children[p]?.push(i);
  });
  const ready = new IndexHeap();
  waits.forEach((w, i) => {
    if (w === 0) ready.push(i);
  });
  const done = new Array<boolean>(sorted.length).fill(false);
  const out: T[] = [];
  let first = 0;
  while (out.length < sorted.length) {
    let next = ready.pop();
    while (next !== undefined && done[next]) next = ready.pop();
    if (next === undefined) {
      // A cycle: none is ready, so the first file left by path.
      while (first < sorted.length && done[first]) first++;
      next = first;
    }
    const f = sorted[next];
    if (!f) break;
    done[next] = true;
    out.push(f);
    for (const c of children[next] ?? []) {
      const w = (waits[c] ?? 0) - 1;
      waits[c] = w;
      if (w === 0 && !done[c]) ready.push(c);
    }
  }
  return out;
}

export const alembic: Detector = {
  id: ID,
  title: 'Alembic',
  applies: (ctx) => ctx.stacks.some((s) => s.name === 'alembic') || ctx.files.some((f) => isVersion(f.rel, f.lang)),
  files: (ctx) => ctx.files.filter((f) => isVersion(f.rel, f.lang)).map((f) => f.rel),
  detect(file: ParsedFile): Finding[] {
    if (!file.root || !file.text.includes('revision')) return [];
    const data = readFile(file.root, file.text, file.rel);
    return data.steps.length > 0 || data.revision ? [carrier(ID, file.rel, { ...data })] : [];
  },
  finalize(all) {
    const files = chainOrder(payloads<AlFile>(all, ID));
    // `tablesOf` orders files by path, so the steps go to it in chain order as one list.
    const steps = files.flatMap((f) => (Array.isArray(f.data.steps) ? f.data.steps : []));
    const pg = files.some((f) => f.data.pg === true);
    return [...direct(all), ...tablesOf([{ rel: '', data: { steps, pg } }], pg)];
  },
};
