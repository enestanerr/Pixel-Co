// D-07 · SQL schema and D-20 · Supabase (docs/10 §6.3). Each statement that creates, changes or
// drops a table, an index or a policy is read: node-sql-parser first, the tolerant reader for what
// it does not read. The files' statements are applied in the order of their names, so the map shows
// the schema the migrations leave. Functions, triggers, `DO` blocks and data are not read. A
// Supabase project's `supabase/functions/<name>/` is an endpoint at `/functions/v1/<name>`; its
// client calls (`createClient`) are the external-services detector's (D-14).
import type { MapNode } from '@seyir/core';
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile, ScanContext } from '../detector.ts';
import {
  carrier,
  clean,
  direct,
  excerptOf,
  lineReader,
  naturalCompare,
  type Place,
  payloads,
  type TableSource,
  tableNode,
} from './model.ts';
import { type Op, type ReadBy, type Step, schemaDrafts } from './schema.ts';
import { newBudget, offerable, parseStatement } from './sql-ast.ts';
import { splitStatements } from './sql-lex.ts';
import { kindOf, readStatement } from './sql-read.ts';

/** Steps kept of one file, and of all files together. */
const MAX_STEPS = 20_000;
const MAX_TOTAL_STEPS = 200_000;

export interface SqlRead {
  steps: Step[];
  /** The text uses row level security or policies: PostgreSQL. */
  pg: boolean;
}

/**
 * The steps of SQL `text`. Each is placed at its statement's first line, or at `fixed` (a SQL
 * string inside code, placed at the call that runs it).
 */
export function readSql(text: string, rel: string, source: TableSource, fixed?: Place): SqlRead {
  const lineOf = lineReader(text);
  const statements = splitStatements(text, {
    backslashEscapes: text.indexOf('`') >= 0,
    keep: (head) => kindOf(head) !== undefined,
  });
  const budget = newBudget();
  const steps: Step[] = [];
  let pg = false;
  for (const s of statements) {
    if (steps.length >= MAX_STEPS) break;
    const kind = kindOf(s.toks);
    if (!kind) continue;
    let ops: Op[] | undefined;
    let by: ReadBy = 'reader';
    if (offerable(s, kind, budget)) {
      ops = parseStatement(text.slice(s.start, s.end), kind, budget);
      if (ops) by = 'parser';
    }
    ops ??= readStatement(kind, s.toks, text);
    if (ops.length === 0) continue;
    const at: Place = fixed ?? { path: rel, line: s.line, source, excerpt: excerptOf(lineOf(s.line)) };
    for (const op of ops) {
      if (steps.length >= MAX_STEPS) break;
      steps.push({ op, at, by });
      if (op.k === 'rls' || op.k === 'policy' || op.k === 'alter-policy' || op.k === 'drop-policy') pg = true;
    }
  }
  return { steps, pg };
}

/** The tables the files' steps leave, files in the order of their paths. */
export function tablesOf(files: ReadonlyArray<{ rel: string; data: SqlRead }>, pg: boolean): Finding[] {
  const ordered = [...files].sort((a, b) => naturalCompare(a.rel, b.rel));
  const steps: Step[] = [];
  for (const f of ordered) {
    for (const s of Array.isArray(f.data.steps) ? f.data.steps : []) {
      if (steps.length >= MAX_TOTAL_STEPS) break;
      steps.push(s);
    }
  }
  const out: Finding[] = [];
  for (const d of schemaDrafts(steps, { pg: pg || ordered.some((f) => f.data.pg === true) })) {
    const node = tableNode(d);
    if (node) out.push({ type: 'node', node });
  }
  return out;
}

// --- D-07 -----------------------------------------------------------------------------------

const isSupabaseMigration = (rel: string): boolean => {
  const dir = dirOf(rel);
  return dir === 'supabase/migrations' || dir.endsWith('/supabase/migrations');
};

/** A migration that undoes another (`0001_init.down.sql`, `down.sql`, a sqitch `revert/` file): not applied. */
function undoes(rel: string): boolean {
  const name = baseOf(rel).toLowerCase();
  const stem = name.endsWith('.sql') ? name.slice(0, -4) : name;
  const folder = baseOf(dirOf(rel)).toLowerCase();
  if (folder === 'down' || folder === 'revert' || folder === 'rollback' || folder === 'undo') return true;
  if (stem === 'down' || stem === 'rollback' || stem === 'undo') return true;
  for (const end of ['.down', '_down', '-down', '.rollback', '_rollback', '-rollback', '.undo', '_undo'])
    if (stem.endsWith(end)) return true;
  return stem.startsWith('down_') || stem.startsWith('rollback_') || stem.startsWith('undo_');
}

const sqlFiles = (ctx: ScanContext): string[] =>
  ctx.files.filter((f) => f.lang === 'sql' && !isSupabaseMigration(f.rel) && !undoes(f.rel)).map((f) => f.rel);

export const sqlSchema: Detector = {
  id: 'D-07',
  title: 'SQL schema',
  applies: (ctx) => sqlFiles(ctx).length > 0,
  files: sqlFiles,
  detect(file: ParsedFile): Finding[] {
    const read = readSql(file.text, file.rel, 'sql');
    return read.steps.length > 0 ? [carrier('D-07', file.rel, { ...read })] : [];
  },
  finalize(all) {
    // The DDL says all a schema says of row level security: a table it creates and never puts under
    // it has none. PostgreSQL leaves it off; the other dialects do not have it (decision 0024).
    return [...direct(all), ...tablesOf(payloads<SqlRead>(all, 'D-07'), true)];
  },
};

// --- D-20 -----------------------------------------------------------------------------------

const ENTRY = new Set(['index.ts', 'index.js', 'index.tsx', 'index.jsx', 'index.mjs']);

/** `supabase/functions/<name>/index.ts`: the function's name, or undefined. Shared code (`_shared`) is not a function. */
function functionName(rel: string): string | undefined {
  if (!ENTRY.has(baseOf(rel))) return undefined;
  const dir = dirOf(rel);
  const parent = dirOf(dir);
  if (parent !== 'supabase/functions' && !parent.endsWith('/supabase/functions')) return undefined;
  const name = baseOf(dir);
  return name === '' || name.startsWith('_') || name.startsWith('.') ? undefined : name;
}

const identChar = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 36 || c === 46;

/** The line that starts serving (`Deno.serve(`, else a plain `serve(`), else the first. */
function serveLine(text: string): number {
  let plain = 0;
  let from = 0;
  for (let n = 1; n <= 100_000; n++) {
    const nl = text.indexOf('\n', from);
    const line = text.slice(from, Math.min(nl < 0 ? text.length : nl, from + 4096));
    if (line.includes('Deno.serve(')) return n;
    if (plain === 0) {
      const i = line.indexOf('serve(');
      if (i === 0 || (i > 0 && !identChar(line.charCodeAt(i - 1)))) plain = n;
    }
    if (nl < 0) break;
    from = nl + 1;
  }
  return plain || 1;
}

function functionEndpoint(file: ParsedFile, name: string): Finding[] {
  const rel = file.rel;
  const fn = clean(name);
  if (fn === '') return [];
  const line = serveLine(file.text);
  const excerpt = excerptOf(lineReader(file.text)(line));
  const path = `/functions/v1/${fn}`;
  const id = `endpoint:${rel}#ANY ${path}`;
  const node: MapNode = {
    id,
    kind: 'endpoint',
    layer: 'api',
    title: `ANY ${path}`,
    path: rel,
    line,
    // D-19: a function's caller check (its JWT setting, a check in its code) is not read: `unsure`.
    facts: { method: 'ANY', path, handler: rel, framework: 'supabase', params: [], auth: 'unsure' },
    evidence: [{ path: rel, line, excerpt }],
    confidence: 'certain',
  };
  return [
    { type: 'node', node },
    { type: 'edge', edge: { from: id, to: `file:${rel}`, kind: 'handles', evidence: { path: rel, line, excerpt } } },
  ];
}

const supabaseFiles = (ctx: ScanContext): string[] =>
  ctx.files
    .filter((f) => (f.lang === 'sql' && isSupabaseMigration(f.rel)) || functionName(f.rel) !== undefined)
    .map((f) => f.rel);

export const supabase: Detector = {
  id: 'D-20',
  title: 'Supabase',
  applies: (ctx) => ctx.stacks.some((s) => s.name === 'supabase'),
  files: supabaseFiles,
  detect(file: ParsedFile): Finding[] {
    const name = functionName(file.rel);
    if (name !== undefined) return functionEndpoint(file, name);
    const read = readSql(file.text, file.rel, 'sql');
    return read.steps.length > 0 ? [carrier('D-20', file.rel, { ...read })] : [];
  },
  finalize(all) {
    // Supabase is PostgreSQL: a table whose row level security is never enabled has it off.
    return [...direct(all), ...tablesOf(payloads<SqlRead>(all, 'D-20'), true)];
  },
};
