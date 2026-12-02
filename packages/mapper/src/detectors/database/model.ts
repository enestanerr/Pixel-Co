// Table nodes (docs/10 §6.3): the shape every database detector writes, the rule that names a
// table, and how one table found by several detectors becomes one node. A table is named as the
// database knows it, in lower case: `table:users`, `table:auth.users`; PostgreSQL's default
// `public` schema is not part of the name. The title keeps the name as its first definition wrote it.
import type { Confidence, Evidence, MapNode } from '@seyir/core';
import { redactClip, withoutControls } from '@seyir/core';
import type { Finding } from '../detector.ts';

export type TableSource = 'sql' | 'prisma' | 'sqlalchemy' | 'alembic' | 'django' | 'drizzle';
export type RlsState = 'enabled' | 'disabled' | 'unknown';

/** A foreign key: the target table's name as in its id (`table:` + `table`), and its column when known. */
export interface ColumnRef {
  table: string;
  column?: string;
}

export interface TableColumn {
  name: string;
  type: string;
  nullable: boolean;
  primaryKey: boolean;
  references?: ColumnRef;
}

export interface TableIndex {
  name?: string;
  columns: string[];
  unique: boolean;
}

export interface TablePolicy {
  name: string;
  /** `ALL`, `SELECT`, `INSERT`, `UPDATE` or `DELETE`. */
  command: string;
  /** The roles named after `TO`; empty when none is named (PostgreSQL then applies it to every role). */
  roles: string[];
  using?: string;
  check?: string;
  restrictive?: true;
  path: string;
  line: number;
}

export interface DefinedIn {
  path: string;
  line: number;
  source: TableSource;
}

/** A column some of the table's sources define and others do not ("model ile göç uyuşmuyor"). */
export interface Mismatch {
  column: string;
  in: TableSource[];
  missingIn: TableSource[];
}

export type TableFacts = {
  columns: TableColumn[];
  indexes: TableIndex[];
  rls: RlsState;
  policies: TablePolicy[];
  source: TableSource;
  /** Where the table is created or declared; empty for a table no file creates (it is only changed). */
  definedIn: DefinedIn[];
  /** The code names that stand for the table: model classes, a Prisma model, a Drizzle variable. */
  models: string[];
  mismatches: Mismatch[];
  /** The database a Prisma datasource or a Drizzle table function names. */
  provider?: string;
};

/** A place with its line's text, for the evidence. */
export interface Place extends DefinedIn {
  excerpt: string;
}

/** A table as a detector's `finalize` knows it, before it becomes a node. */
export interface TableDraft {
  /** The name in the id: lower case. */
  key: string;
  title: string;
  columns: TableColumn[];
  indexes: TableIndex[];
  rls: RlsState;
  policies: TablePolicy[];
  definedIn: Place[];
  /** Statements that change a table no file creates: its evidence when `definedIn` is empty. */
  mentions?: Place[];
  models: string[];
  provider?: string;
  confidence: Confidence;
}

/** At most this many evidence lines on one table. */
export const MAX_EVIDENCE = 10;
/** At most this many places in `definedIn` and names in `models`: a hostile project may define one table in every file. */
export const MAX_PLACES = 100;
/** Columns kept of one table: PostgreSQL allows 1600; past these a hostile file adds nothing. */
export const MAX_COLUMNS = 2000;
export const MAX_INDEXES = 500;
export const MAX_POLICIES = 200;
/** Names longer than this are not names. */
export const MAX_NAME = 128;

// --- Text -----------------------------------------------------------------------------------

/** Project text that reaches the map: control characters dropped, secrets hidden, clipped. */
export const clean = (s: string, max = MAX_NAME): string =>
  redactClip(withoutControls(s.slice(0, max + 4096)).trim(), max);

/** A line as evidence: filtered and clipped the way every excerpt is (İ-12). */
export function excerptOf(line: string | undefined): string {
  if (!line) return '';
  let i = 0;
  while (i < line.length && i < 1_000_000 && (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9)) i++;
  return redactClip(withoutControls(line.slice(i, i + 4400)).trim(), 160);
}

/** Line `n` (1-based) of `text`, found without splitting the whole text again for each place. */
export function lineReader(text: string): (n: number) => string {
  let starts: number[] | undefined;
  return (n) => {
    if (!starts) {
      starts = [0];
      for (let i = text.indexOf('\n'); i >= 0; i = text.indexOf('\n', i + 1)) starts.push(i + 1);
    }
    const from = starts[n - 1];
    if (from === undefined) return '';
    const next = starts[n];
    return text.slice(from, Math.min(next === undefined ? text.length : next - 1, from + 8192));
  };
}

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** Text order where digit runs compare as numbers: `2_x.sql` before `10_y.sql`. */
export function naturalCompare(a: string, b: string): number {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const ca = a.charCodeAt(i);
    const cb = b.charCodeAt(j);
    const da = ca >= 48 && ca <= 57;
    const db = cb >= 48 && cb <= 57;
    if (da && db) {
      let ea = i;
      while (ea < a.length && a.charCodeAt(ea) >= 48 && a.charCodeAt(ea) <= 57) ea++;
      let eb = j;
      while (eb < b.length && b.charCodeAt(eb) >= 48 && b.charCodeAt(eb) <= 57) eb++;
      let sa = i;
      while (sa < ea - 1 && a.charCodeAt(sa) === 48) sa++;
      let sb = j;
      while (sb < eb - 1 && b.charCodeAt(sb) === 48) sb++;
      const la = ea - sa;
      const lb = eb - sb;
      if (la !== lb) return la - lb;
      const c = byText(a.slice(sa, ea), b.slice(sb, eb));
      if (c !== 0) return c;
      i = ea;
      j = eb;
      continue;
    }
    if (ca !== cb) return ca - cb;
    i++;
    j++;
  }
  return a.length - i - (b.length - j) || byText(a, b);
}

// --- Names ----------------------------------------------------------------------------------

/**
 * A table's name from the parts of a qualified name (`public.users`, `"auth"."users"`): the last
 * two parts, the `public` schema dropped. `key` is the id's lower-case form, `title` as written.
 */
export function tableName(parts: readonly string[]): { key: string; title: string } | undefined {
  const kept = parts.slice(-2).map((p) => clean(p));
  if (kept.length === 0 || kept.some((p) => p === '')) return undefined;
  if (kept.length === 2 && kept[0]?.toLowerCase() === 'public') kept.shift();
  const title = kept.join('.');
  return { key: title.toLowerCase(), title };
}

/** `schema.table` or `table` as written in a string (`ForeignKey("users.id")` has the column too). */
export const splitDotted = (s: string): string[] => s.split('.').slice(0, 4);

// --- Nodes ----------------------------------------------------------------------------------

/** Model sources first: the code a developer edits is the definition a reader looks for. */
const RANK: Readonly<Record<TableSource, number>> = {
  prisma: 0,
  drizzle: 1,
  sqlalchemy: 2,
  django: 3,
  sql: 4,
  alembic: 5,
};

export const byPlace = (a: DefinedIn, b: DefinedIn): number =>
  RANK[a.source] - RANK[b.source] || naturalCompare(a.path, b.path) || a.line - b.line;

const bySource = (a: TableSource, b: TableSource): number => RANK[a] - RANK[b];

/** Places in order, without repeats, at most `MAX_PLACES`. */
function uniquePlaces<T extends DefinedIn>(list: readonly T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const p of [...list].sort(byPlace)) {
    if (out.length >= MAX_PLACES) break;
    const k = `${p.source}\u0000${p.path}\u0000${p.line}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** The identity of an index when names differ: its columns and whether it is unique. */
const signature = (i: TableIndex): string =>
  `${i.unique ? 'u' : 'i'}:${i.columns.map((c) => c.toLowerCase()).join(',')}`;

/** Indexes without repeats: one per name, and one per column list (a named one wins). At most `MAX_INDEXES`. */
export function uniqueIndexes(list: readonly TableIndex[]): TableIndex[] {
  const out: TableIndex[] = [];
  const byName = new Map<string, number>();
  const bySignature = new Map<string, number>();
  for (const ix of list.slice(0, MAX_INDEXES * 2)) {
    if (ix.columns.length === 0) continue;
    const name = ix.name?.toLowerCase();
    const sig = signature(ix);
    const same = (name === undefined ? undefined : byName.get(name)) ?? bySignature.get(sig);
    const have = same === undefined ? undefined : out[same];
    if (same !== undefined && have) {
      if (have.name === undefined && ix.name !== undefined && name !== undefined) {
        out[same] = { ...have, name: ix.name };
        byName.set(name, same);
      }
      continue;
    }
    if (out.length >= MAX_INDEXES) continue;
    if (name !== undefined) byName.set(name, out.length);
    if (!bySignature.has(sig)) bySignature.set(sig, out.length);
    out.push({ ...ix, columns: [...ix.columns] });
  }
  return out;
}

/** The node of a table; undefined when nothing places it (every node needs evidence, İ-12). */
export function tableNode(d: TableDraft): MapNode | undefined {
  const places = uniquePlaces(d.definedIn);
  const shown = places.length > 0 ? places : uniquePlaces(d.mentions ?? []);
  const first = shown[0];
  if (!first) return undefined;
  const facts: TableFacts = {
    columns: d.columns,
    indexes: uniqueIndexes(d.indexes),
    rls: d.rls,
    policies: d.policies,
    source: first.source,
    definedIn: places.map(({ path, line, source }) => ({ path, line, source })),
    models: [...new Set(d.models)].sort(byText),
    mismatches: [],
    ...(d.provider ? { provider: d.provider } : {}),
  };
  return {
    id: `table:${d.key}`,
    kind: 'table',
    layer: 'data',
    title: d.title,
    path: first.path,
    line: first.line,
    facts,
    evidence: shown.slice(0, MAX_EVIDENCE).map((p) => ({ path: p.path, line: p.line, excerpt: p.excerpt })),
    confidence: d.confidence,
  };
}

function factsOf(n: MapNode): TableFacts {
  const f = n.facts as Partial<TableFacts>;
  return {
    columns: Array.isArray(f.columns) ? f.columns : [],
    indexes: Array.isArray(f.indexes) ? f.indexes : [],
    rls: f.rls === 'enabled' || f.rls === 'disabled' ? f.rls : 'unknown',
    policies: Array.isArray(f.policies) ? f.policies : [],
    source: f.source ?? 'sql',
    definedIn: Array.isArray(f.definedIn) ? f.definedIn : [],
    models: Array.isArray(f.models) ? f.models : [],
    mismatches: Array.isArray(f.mismatches) ? f.mismatches : [],
    ...(f.provider ? { provider: f.provider } : {}),
  };
}

const CONFIDENCE_RANK: Readonly<Record<Confidence, number>> = { certain: 2, likely: 1, unsure: 0 };

interface Part {
  n: MapNode;
  f: TableFacts;
}

/** The order tables are joined in: the one a definition places first, else the one whose evidence comes first. */
function byFirst(a: Part, b: Part): number {
  const pa = a.f.definedIn[0];
  const pb = b.f.definedIn[0];
  if (pa && pb) return byPlace(pa, pb);
  if (pa || pb) return pa ? -1 : 1;
  const ea = a.n.evidence[0];
  const eb = b.n.evidence[0];
  if (!ea || !eb) return 0;
  return naturalCompare(ea.path, eb.path) || ea.line - eb.line;
}

/**
 * Table nodes of one id as one (docs/10 §6.3): columns are joined by name, the first definition's
 * columns first (model code before SQL, SQL before Alembic, then by path and line); a column some
 * sources define and others do not is a mismatch. The result does not depend on the nodes' order.
 */
export function mergeTables(nodes: readonly MapNode[]): MapNode | undefined {
  const parts: Part[] = nodes.map((n) => ({ n, f: factsOf(n) })).sort(byFirst);
  const x = parts[0];
  if (!x) return undefined;

  // Which sources define each column: a source that defines the table defines every column it
  // lists, unless an earlier join already recorded fewer.
  const columns: TableColumn[] = [];
  const at = new Map<string, number>();
  const presence = new Map<string, Set<TableSource>>();
  const all = new Set<TableSource>();
  for (const { f } of parts) {
    const own = new Set(f.definedIn.map((d) => d.source));
    for (const s of own) all.add(s);
    const listed = new Map(f.mismatches.map((m) => [m.column.toLowerCase(), m.in] as const));
    for (const c of f.columns) {
      const k = c.name.toLowerCase();
      const i = at.get(k);
      const have = i === undefined ? undefined : columns[i];
      if (have) {
        if (!have.references && c.references) have.references = { ...c.references };
      } else if (columns.length < MAX_COLUMNS) {
        at.set(k, columns.length);
        columns.push({ ...c });
      } else continue;
      let set = presence.get(k);
      if (!set) {
        set = new Set();
        presence.set(k, set);
      }
      for (const s of listed.get(k) ?? own) set.add(s);
    }
  }
  const mismatches: Mismatch[] = [];
  for (const c of columns) {
    const has = presence.get(c.name.toLowerCase()) ?? new Set<TableSource>();
    const missingIn = [...all].filter((s) => !has.has(s)).sort(bySource);
    if (missingIn.length > 0 && has.size > 0)
      mismatches.push({ column: c.name, in: [...has].sort(bySource), missingIn });
  }

  const policies: TablePolicy[] = [];
  const named = new Set<string>();
  const indexes: TableIndex[] = [];
  const places: DefinedIn[] = [];
  const models = new Set<string>();
  const excerpts = new Map<string, Evidence>();
  let rls: RlsState = 'unknown';
  let provider: string | undefined;
  let confidence: Confidence = 'unsure';
  for (const { n, f } of parts) {
    for (const p of f.policies) {
      if (policies.length >= MAX_POLICIES) break;
      if (named.has(p.name)) continue;
      named.add(p.name);
      policies.push(p);
    }
    for (const ix of f.indexes) if (indexes.length < MAX_INDEXES * 2) indexes.push(ix);
    for (const d of f.definedIn.slice(0, MAX_PLACES)) places.push(d);
    for (const m of f.models) if (models.size < MAX_PLACES) models.add(m);
    for (const e of n.evidence.slice(0, MAX_EVIDENCE)) {
      const k = `${e.path}\u0000${e.line}`;
      if (!excerpts.has(k)) excerpts.set(k, e);
    }
    if (f.rls === 'enabled' || (f.rls === 'disabled' && rls === 'unknown')) rls = f.rls;
    provider ??= f.provider;
    if (CONFIDENCE_RANK[n.confidence] > CONFIDENCE_RANK[confidence]) confidence = n.confidence;
  }

  const definedIn = uniquePlaces(places);
  // The definitions' lines first, in their order; then the other lines the tables showed.
  const evidence: Evidence[] = [];
  const used = new Set<string>();
  for (const d of definedIn) {
    if (evidence.length >= MAX_EVIDENCE) break;
    const k = `${d.path}\u0000${d.line}`;
    const e = excerpts.get(k);
    if (e && !used.has(k)) {
      used.add(k);
      evidence.push(e);
    }
  }
  for (const [k, e] of excerpts) {
    if (evidence.length >= MAX_EVIDENCE) break;
    if (used.has(k)) continue;
    used.add(k);
    evidence.push(e);
  }

  const facts: TableFacts = {
    columns,
    indexes: uniqueIndexes(indexes),
    rls,
    policies,
    source: definedIn[0]?.source ?? x.f.source,
    definedIn,
    models: [...models].sort(byText),
    mismatches,
    ...(provider ? { provider } : {}),
  };
  const path = definedIn[0]?.path ?? x.n.path;
  const line = definedIn[0]?.line ?? x.n.line;
  return {
    id: x.n.id,
    kind: 'table',
    layer: 'data',
    title: x.n.title,
    ...(path !== undefined ? { path } : {}),
    ...(line !== undefined ? { line } : {}),
    facts,
    evidence,
    confidence,
  };
}

/** Two table nodes of one id as one; see `mergeTables`. Either may come first. */
export const mergeTable = (a: MapNode, b: MapNode): MapNode => mergeTables([a, b]) ?? a;

/** Joins the table nodes that share an id, at the first one's place; other findings pass through in their order. */
export function joinTables(found: readonly Finding[]): Finding[] {
  const groups = new Map<string, MapNode[]>();
  for (const f of found) {
    if (f.type !== 'node' || f.node.kind !== 'table') continue;
    const list = groups.get(f.node.id);
    if (list) list.push(f.node);
    else groups.set(f.node.id, [f.node]);
  }
  const out: Finding[] = [];
  for (const f of found) {
    if (f.type !== 'node' || f.node.kind !== 'table') {
      out.push(f);
      continue;
    }
    const list = groups.get(f.node.id);
    if (!list) continue;
    groups.delete(f.node.id);
    const node = list.length === 1 ? list[0] : mergeTables(list);
    if (node) out.push({ type: 'node', node });
  }
  return out;
}

// --- What `detect` hands to `finalize` ------------------------------------------------------

/**
 * A file's raw findings travel to `finalize` inside one node of this id prefix: plain data, so it
 * crosses threads and the file index. `finalize` replaces it; it never reaches the map.
 */
const RAW = 'raw:';

export function carrier(detector: string, rel: string, payload: Record<string, unknown>): Finding {
  return {
    type: 'node',
    node: {
      id: `${RAW}${detector}:${rel}`,
      kind: 'table',
      layer: 'data',
      title: rel,
      path: rel,
      facts: payload,
      evidence: [{ path: rel, line: 1, excerpt: '' }],
      confidence: 'unsure',
    },
  };
}

/** The payloads of `detector`'s carriers, with their file, in the order they came. */
export function payloads<T>(all: readonly Finding[], detector: string): Array<{ rel: string; data: T }> {
  const prefix = `${RAW}${detector}:`;
  const out: Array<{ rel: string; data: T }> = [];
  for (const f of all) {
    if (f.type === 'node' && f.node.id.startsWith(prefix))
      out.push({ rel: f.node.id.slice(prefix.length), data: f.node.facts as unknown as T });
  }
  return out;
}

/** Findings that are not carriers: what a detector wrote for the map directly. */
export const direct = (all: readonly Finding[]): Finding[] =>
  all.filter((f) => !(f.type === 'node' && f.node.id.startsWith(RAW)));
