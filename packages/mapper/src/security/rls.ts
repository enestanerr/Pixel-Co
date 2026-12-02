// G-06 · Row level security (docs/11 §3.1, decision 0025). The tables the project's SQL creates,
// read the way D-07 and D-20 read them: a table whose row level security is off, or on with no
// policy, is a risk. In a Supabase project (a `supabase` folder, or its client among the
// dependencies) the browser reaches the tables directly: `high`. With PostgreSQL and no Supabase
// the app is often the only way in, so the same table is `low` and `unsure`. Without PostgreSQL
// there is no row level security to ask for. A table with security on and a policy is a safeguard.
import type { MapNode } from '@seyir/core';
import { carried, carrier } from '../detectors/app/common.ts';
import { readSql, type SqlRead, tablesOf } from '../detectors/database/sql.ts';
import type { Detector, Finding, ScanContext } from '../detectors/detector.ts';
import { baseOf, dirOf } from '../scan/manifests.ts';
import { issue } from './common.ts';

const MANIFESTS = new Set(['package.json', 'requirements.txt', 'pyproject.toml', 'pipfile', 'setup.cfg']);
/** Dependencies that talk to PostgreSQL, as they appear in a manifest's text. */
const PG_DEPS = ['"pg"', '"postgres"', 'psycopg', 'asyncpg', '@neondatabase', '@vercel/postgres', 'pg-promise'];
/** What only PostgreSQL's SQL says. */
const PG_SQL = [
  'jsonb',
  'timestamptz',
  'bigserial',
  ' serial',
  'gen_random_uuid',
  'uuid_generate_v4',
  'plpgsql',
  'create extension',
];

interface Hints {
  supabase?: true;
  pg?: true;
}

/** A migration that undoes another: not applied (as D-07 reads them). */
function undoes(rel: string): boolean {
  const name = baseOf(rel).toLowerCase();
  const stem = name.endsWith('.sql') ? name.slice(0, -4) : name;
  const folder = baseOf(dirOf(rel)).toLowerCase();
  if (['down', 'revert', 'rollback', 'undo'].includes(folder) || ['down', 'rollback', 'undo'].includes(stem))
    return true;
  return ['.down', '_down', '-down', '.rollback', '_rollback', '-rollback', '.undo', '_undo'].some((e) =>
    stem.endsWith(e),
  );
}

const isManifest = (rel: string): boolean => {
  const name = baseOf(rel).toLowerCase();
  return MANIFESTS.has(name) || (name.startsWith('requirements') && name.endsWith('.txt'));
};

function files(ctx: ScanContext): string[] {
  return ctx.files.filter((f) => (f.lang === 'sql' && !undoes(f.rel)) || isManifest(f.rel)).map((f) => f.rel);
}

export const rowSecurity: Detector = {
  id: 'G-06',
  title: 'Row level security',
  applies: (ctx) => ctx.files.some((f) => f.lang === 'sql'),
  files,
  detect(file) {
    const low = file.text.length > 1_000_000 ? '' : file.text.toLowerCase();
    if (file.lang !== 'sql') {
      const hints: Hints = {};
      if (low.includes('supabase')) hints.supabase = true;
      if (PG_DEPS.some((d) => low.includes(d))) hints.pg = true;
      return hints.supabase || hints.pg ? [carrier('G-06h', file.rel, 'file', hints)] : [];
    }
    const read = readSql(file.text, file.rel, 'sql');
    const out: Finding[] = [];
    if (read.steps.length > 0) out.push(carrier('G-06', file.rel, 'file', { ...read }));
    if (PG_SQL.some((w) => low.includes(w))) out.push(carrier('G-06h', file.rel, 'file', { pg: true }));
    return out;
  },
  finalize(all, ctx) {
    const reads = carried<SqlRead>(all, 'G-06');
    if (reads.length === 0) return [];
    const hints = carried<Hints>(all, 'G-06h');
    const supabase =
      ctx.stacks.some((s) => s.name === 'supabase') ||
      reads.some((r) => r.rel.startsWith('supabase/migrations/') || r.rel.includes('/supabase/migrations/')) ||
      hints.some((h) => h.data.supabase === true);
    const pg = supabase || reads.some((r) => r.data.pg === true) || hints.some((h) => h.data.pg === true);
    if (!pg) return [];
    const out: Finding[] = [];
    for (const f of tablesOf(reads, true)) {
      if (f.type !== 'node') continue;
      const n: MapNode = f.node;
      const facts = n.facts as { rls?: string; policies?: unknown[] };
      const ev = n.evidence.slice(0, 1);
      if (ev.length === 0) continue;
      const policies = Array.isArray(facts.policies) ? facts.policies.length : 0;
      if (facts.rls === 'enabled' && policies > 0) {
        out.push(issue({ rule: 'G-06', kind: 'safeguard', confidence: 'certain', evidence: ev, nodes: [n.id] }));
        continue;
      }
      if (facts.rls !== 'enabled' && facts.rls !== 'disabled') continue;
      out.push(
        issue({
          rule: 'G-06',
          kind: 'risk',
          severity: supabase ? 'high' : 'low',
          confidence: supabase ? 'likely' : 'unsure',
          evidence: ev,
          nodes: [n.id],
          params: { table: n.title },
          effort: 'medium',
        }),
      );
    }
    return out;
  },
};
