// D-14 · External services (docs/10 §7.3): a package that talks to a hosted service (payments,
// sign-in, email, storage, monitoring…) becomes one `external-service` item, known by the table in
// `services.json`. Every file that imports or re-exports one gets a `calls` edge to it, at the
// first place it uses what it imported (`createClient(…)`, `new Stripe(…)`), or else at the import.
// A type-only import counts: the file is written against the service's SDK (a hook typed with
// Supabase's `Session`). A declarations file (`…/edge-runtime.d.ts`) types a runtime and does not.
import { createRequire } from 'node:module';
import type { Evidence, MapEdge, MapNode } from '@seyir/core';
import type { Detector, Finding } from '../detector.ts';
import {
  byPlace,
  byText,
  calleeOf,
  carried,
  carrier,
  IMPORT_TYPES,
  type ImportSite,
  importsIn,
  isCode,
  Lines,
  lineOf,
  mentions,
  nodesOf,
} from './common.ts';

const ID = 'D-14';

export interface Service {
  id: string;
  title: string;
  category: string;
  /** Package names; `@scope/*` takes the whole scope. */
  npm: string[];
  /** Python modules; their submodules count. */
  python: string[];
}

const texts = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);

/** The service table; a damaged file gives an empty table rather than a failed scan. */
function load(): Service[] {
  try {
    const raw = createRequire(import.meta.url)('../services.json') as { services?: unknown };
    if (!Array.isArray(raw.services)) return [];
    const out: Service[] = [];
    for (const s of raw.services as unknown[]) {
      if (!s || typeof s !== 'object') continue;
      const r = s as Record<string, unknown>;
      if (typeof r.id !== 'string' || typeof r.title !== 'string' || typeof r.category !== 'string') continue;
      out.push({
        id: r.id.toLowerCase(),
        title: r.title,
        category: r.category,
        npm: texts(r.npm),
        python: texts(r.python),
      });
    }
    return out;
  } catch {
    return [];
  }
}

export const SERVICES: readonly Service[] = load();

const NPM = new Map<string, Service>();
const PY = new Map<string, Service>();
for (const s of SERVICES) {
  for (const n of s.npm) if (!NPM.has(n)) NPM.set(n, s);
  for (const m of s.python) if (!PY.has(m)) PY.set(m, s);
}

/** The words a file must hold to import a service: each name once, a name inside another dropped. */
const NEEDLES: readonly string[] = (() => {
  const words = new Set<string>();
  for (const n of NPM.keys()) words.add(n.endsWith('/*') ? n.slice(0, -1) : n);
  for (const m of PY.keys()) words.add(m.split('.')[0] ?? m);
  const all = [...words];
  return all.filter((w) => !all.some((o) => o !== w && w.includes(o)));
})();

const MAX_PARTS = 8;

/** The service an npm module belongs to, and its package: the longest listed name wins, then the scope. */
export function npmService(spec: string): { service: Service; pkg: string } | undefined {
  if (spec === '' || spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('node:')) return undefined;
  if (spec.startsWith('@/') || spec.startsWith('~/')) return undefined;
  const parts = spec.split('/', MAX_PARTS);
  const scoped = spec.startsWith('@');
  const pkg = parts.slice(0, scoped ? 2 : 1).join('/');
  for (let k = parts.length; k >= (scoped ? 2 : 1); k--) {
    const service = NPM.get(parts.slice(0, k).join('/'));
    if (service) return { service, pkg };
  }
  const scope = scoped ? NPM.get(`${parts[0]}/*`) : undefined;
  return scope && parts.length > 1 ? { service: scope, pkg } : undefined;
}

/** The service a Python module belongs to, and the listed module that matched. */
export function pyService(module: string): { service: Service; pkg: string } | undefined {
  if (module === '' || module.startsWith('.')) return undefined;
  const parts = module.split('.', MAX_PARTS);
  for (let k = parts.length; k >= 1; k--) {
    const pkg = parts.slice(0, k).join('.');
    const service = PY.get(pkg);
    if (service) return { service, pkg };
  }
  return undefined;
}

/** `import 'jsr:@supabase/functions-js/edge-runtime.d.ts'` brings a runtime's types, not a client. */
function isDeclarations(module: string): boolean {
  const m = module.toLowerCase();
  return m.endsWith('.d.ts') || m.endsWith('.d.mts') || m.endsWith('.d.cts');
}

/** `from google.cloud import storage`: an imported name may be the module that matters. */
function serviceOfSite(site: ImportSite, python: boolean): { service: Service; pkg: string } | undefined {
  if (!python) return npmService(site.module);
  for (const n of site.names) {
    const sub = pyService(`${site.module}.${n}`);
    if (sub) return sub;
  }
  return pyService(site.module);
}

interface Use {
  service: string;
  packages: string[];
  importLine: number;
  importExcerpt: string;
  line: number;
  excerpt: string;
}

const PY_TYPES = new Set([...IMPORT_TYPES.python, 'call']);
const JS_TYPES = new Set([...IMPORT_TYPES.script, 'new_expression']);

export const externalServices: Detector = {
  id: ID,
  title: 'External services',
  applies: () => SERVICES.length > 0,
  files: (ctx) => ctx.files.filter((f) => isCode(f.lang)).map((f) => f.rel),
  detect(file) {
    if (!file.root || !mentions(file.text, NEEDLES)) return [];
    const python = file.lang === 'python';
    const nodes = nodesOf(file.root, python ? PY_TYPES : JS_TYPES);
    const lines = new Lines(file.text);
    const found = new Map<string, Use>();
    const owner = new Map<string, string>();
    for (const site of importsIn(nodes, python)) {
      if (!python && isDeclarations(site.module)) continue;
      const hit = serviceOfSite(site, python);
      if (!hit) continue;
      const id = hit.service.id;
      const use = found.get(id);
      if (use) {
        if (!use.packages.includes(hit.pkg)) use.packages.push(hit.pkg);
      } else {
        const ev = lines.evidence(file.rel, site.line);
        found.set(id, {
          service: id,
          packages: [hit.pkg],
          importLine: site.line,
          importExcerpt: ev.excerpt,
          line: site.line,
          excerpt: ev.excerpt,
        });
      }
      for (const l of site.locals) if (!owner.has(l.local)) owner.set(l.local, id);
    }
    if (found.size === 0) return [];
    // The first call or `new` that starts from an imported name is where the file uses the service.
    const used = new Set<string>();
    const callType = python ? 'call' : 'call_expression';
    for (const n of nodes) {
      if (n.type !== callType && n.type !== 'new_expression') continue;
      const c = calleeOf(n, python);
      const id = c?.root === undefined ? undefined : owner.get(c.root);
      const use = id === undefined ? undefined : found.get(id);
      if (!c || !use || used.has(use.service)) continue;
      used.add(use.service);
      const line = lineOf(c.last);
      use.line = line;
      use.excerpt = lines.evidence(file.rel, line).excerpt;
    }
    const uses = [...found.values()].map((u) => ({ ...u, packages: [...u.packages].sort(byText) }));
    return [carrier(ID, file.rel, 'external-service', { uses })];
  },
  finalize(all) {
    const byId = new Map(SERVICES.map((s) => [s.id, s]));
    const items = new Map<string, { packages: Set<string>; evidence: Evidence[] }>();
    const edges: MapEdge[] = [];
    for (const { rel, data } of carried<{ uses?: Use[] }>(all, ID)) {
      for (const u of data.uses ?? []) {
        if (!byId.has(u.service)) continue;
        const item = items.get(u.service) ?? { packages: new Set<string>(), evidence: [] };
        for (const p of u.packages) item.packages.add(p);
        item.evidence.push({ path: rel, line: u.importLine, excerpt: u.importExcerpt });
        items.set(u.service, item);
        edges.push({
          from: `file:${rel}`,
          to: `external-service:${u.service}`,
          kind: 'calls',
          evidence: { path: rel, line: u.line, excerpt: u.excerpt },
        });
      }
    }
    const out: Finding[] = [];
    for (const [id, item] of [...items].sort((a, b) => byText(a[0], b[0]))) {
      const s = byId.get(id);
      if (!s) continue;
      const node: MapNode = {
        id: `external-service:${id}`,
        kind: 'external-service',
        layer: 'external',
        title: s.title,
        facts: { service: id, category: s.category, packages: [...item.packages].sort(byText) },
        evidence: item.evidence.sort(byPlace).slice(0, 10),
        confidence: 'certain',
      };
      out.push({ type: 'node', node });
    }
    for (const edge of edges) out.push({ type: 'edge', edge });
    return out;
  },
};
