// What every lens view needs (docs/10 §12): facts read as unknown and checked before they are used,
// since a stored map may come from another version and a scanned project may be hostile; items as
// references; the edges a view looks up, gathered by kind in one pass over the map; and what a
// lens's detectors cannot read in the project (docs/10 §10).
import type { EdgeKind, LensNotRead, MapNode, NodeKind, NodeRef, ProjectMap } from '@seyir/core';

export const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** A fact that should be text: it, else `fallback`. */
export const text = (v: unknown, fallback = ''): string => (typeof v === 'string' ? v : fallback);

/** A fact that should be a list of texts: the texts in it; anything else is dropped. */
export const texts = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

/** A fact that should be a list: its elements, else none. */
export const list = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

/** A fact that should be an object: it, else undefined. */
export const record = (v: unknown): Record<string, unknown> | undefined =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;

/** A fact that should be a count: a whole number from 0, else 0. */
export const countOf = (v: unknown): number => (typeof v === 'number' && Number.isSafeInteger(v) && v >= 0 ? v : 0);

/** A fact that should be a line: a whole number from 1, else undefined. */
export const lineOf = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isSafeInteger(v) && v > 0 ? v : undefined;

export const refOf = (n: MapNode): NodeRef => ({
  id: n.id,
  kind: n.kind,
  layer: n.layer,
  title: n.title,
  ...(n.path !== undefined ? { path: n.path } : {}),
});

/** The items of one kind, in id order. */
export const nodesOf = (map: ProjectMap, kind: NodeKind): MapNode[] =>
  map.nodes.filter((n) => n.kind === kind).sort((a, b) => byText(a.id, b.id));

const FILE = 'file:';

/** The path of a file item's id; undefined for any other id. */
export const filePath = (id: string): string | undefined =>
  id.startsWith(FILE) && id.length > FILE.length ? id.slice(FILE.length) : undefined;

/** The paths of the file ids among `ids`, in path order, once each. */
export function pathsOf(ids: readonly string[]): string[] {
  const out = new Set<string>();
  for (const id of ids) {
    const p = filePath(id);
    if (p !== undefined) out.add(p);
  }
  return [...out].sort(byText);
}

const NONE: readonly string[] = [];

function add(m: Map<string, string[]>, key: string, value: string): void {
  const have = m.get(key);
  if (have) have.push(value);
  else m.set(key, [value]);
}

/** The edges of the kinds a view reads, by source and by target, and the items by id. */
export class EdgeIndex {
  readonly nodes: ReadonlyMap<string, MapNode>;
  private readonly out = new Map<EdgeKind, Map<string, string[]>>();
  private readonly into = new Map<EdgeKind, Map<string, string[]>>();
  /** Endpoints often share a file: its testers are listed once. */
  private readonly testersOf = new Map<string, string[]>();

  constructor(map: ProjectMap, kinds: readonly EdgeKind[]) {
    this.nodes = new Map(map.nodes.map((n) => [n.id, n]));
    for (const k of kinds) {
      this.out.set(k, new Map());
      this.into.set(k, new Map());
    }
    for (const e of map.edges) {
      const out = this.out.get(e.kind);
      const into = this.into.get(e.kind);
      if (!out || !into) continue;
      add(out, e.from, e.to);
      add(into, e.to, e.from);
    }
  }

  /** Where the `kind` edges from `id` go, as the map lists them (repeats kept). */
  targets(kind: EdgeKind, id: string): readonly string[] {
    return this.out.get(kind)?.get(id) ?? NONE;
  }

  /** Where the `kind` edges into `id` come from, as the map lists them (repeats kept). */
  sources(kind: EdgeKind, id: string): readonly string[] {
    return this.into.get(kind)?.get(id) ?? NONE;
  }

  /** The items among `ids` (of `kind` when given), in id order, once each; an id with no item is left out. */
  refs(ids: readonly string[], kind?: NodeKind): NodeRef[] {
    const out: NodeRef[] = [];
    for (const id of [...new Set(ids)].sort(byText)) {
      const n = this.nodes.get(id);
      if (n && (kind === undefined || n.kind === kind)) out.push(refOf(n));
    }
    return out;
  }

  /** The file that answers an endpoint: of its `handles` targets that are files, the first in path order. */
  handlerFile(endpointId: string): string | undefined {
    return pathsOf(this.targets('handles', endpointId))[0];
  }

  /** The test files a `tests` edge leads from into the file `path`, in path order, once each. */
  testers(path: string): string[] {
    let found = this.testersOf.get(path);
    if (!found) {
      found = pathsOf(this.sources('tests', `${FILE}${path}`));
      this.testersOf.set(path, found);
    }
    return [...found];
  }
}

// --- What a lens cannot read (docs/10 §10, İ-05) ---------------------------------------------

/**
 * What a lens's detectors read: the rule its `notRead` list follows. The list names each language
 * the coverage only counts (with its file count) whose code can hold what the lens shows while
 * none of its detectors reads it, then each stack and each library the map found that holds what
 * the lens shows while none of its detectors reads it. A language, a stack or a library on neither
 * side is not the lens's concern (SQL for the API lens, a container for the API lens). Names are
 * the map's own: `scan/languages.ts`, `scan/stacks.ts`, the library items.
 */
export interface LensReads {
  /** What the lens's detectors read, by the map's names: the other side of the rule, for the reader. */
  reads: readonly string[];
  /**
   * Counted-only languages whose code can hold what the lens shows and that none of its detectors
   * reads. A data-definition language (`sql`, `prisma`) holds no route, call, page or test, and a
   * language a detector reads all the same (SQL for the data lens) is on the other side.
   */
  unreadLanguages: readonly string[];
  /** Stacks that hold what the lens shows and that none of its detectors read. */
  unreadStacks?: readonly string[];
  /** An unread stack that a stack the lens reads covers when both are in one folder (`svelte` under `sveltekit`). */
  coveredBy?: Readonly<Record<string, string>>;
  /**
   * Libraries likewise, as `<ecosystem>:<name>` in lower case (a Python name as PEP 503 writes it,
   * a Go module without its major version: `go:github.com/go-chi/chi` for `…/chi/v5`).
   */
  unreadLibraries?: readonly string[];
}

/**
 * The counted-only languages of `scan/languages.ts` whose code can hold anything an application
 * does (a route, a query, a model call, a page, a test, an environment read). Every lens but the
 * architecture one names them; each adds the narrower languages that can hold what it shows.
 */
export const GENERAL_PURPOSE_LANGUAGES: readonly string[] = [
  'go',
  'rust',
  'java',
  'kotlin',
  'csharp',
  'ruby',
  'php',
  'swift',
  'c',
  'cpp',
  'scala',
  'dart',
  'elixir',
  'lua',
];

/** The longest name a `notRead` entry holds (`LensNotRead.what`). */
export const NOT_READ_NAME_MAX = 200;
/** The most entries a `notRead` list holds: far more than the rules name, so only a hostile map reaches it. */
export const NOT_READ_MAX = 100;

/** A Go module's path without its major version (`/v5`): the same module line. */
function goModule(name: string): string {
  const at = name.lastIndexOf('/v');
  if (at <= 0 || at + 2 >= name.length) return name;
  for (let i = at + 2; i < name.length; i++) {
    const c = name.charCodeAt(i);
    if (c < 48 || c > 57) return name;
  }
  return name.slice(0, at);
}

/** How `LensReads.unreadLibraries` names a library item. */
export const libraryKey = (ecosystem: string, name: string): string =>
  `${ecosystem}:${ecosystem === 'go' ? goModule(name) : name}`.toLowerCase();

/**
 * What the lens `reads` describes cannot read in `map`: its unread counted-only languages in the
 * coverage's order (most files first), then the stacks in the map's order, then the libraries in
 * id order, a library the rule names once by the first of its names (`…/chi/v4` and `…/chi/v5`);
 * each name once, at most `NOT_READ_MAX`. Empty when the lens's detectors read all the map found.
 */
export function notReadOf(map: ProjectMap, reads: LensReads): LensNotRead[] {
  const out: LensNotRead[] = [];
  const seen = new Set<string>();
  const add = (what: string, files?: number): void => {
    if (out.length >= NOT_READ_MAX || what === '' || what.length > NOT_READ_NAME_MAX || seen.has(what)) return;
    seen.add(what);
    out.push(files === undefined ? { what } : { what, files });
  };

  const unreadLanguages = new Set(reads.unreadLanguages);
  for (const l of map.coverage.languages) {
    if (l.support === 'inventory-only' && typeof l.lang === 'string' && unreadLanguages.has(l.lang))
      add(l.lang, countOf(l.files));
  }

  const unreadStacks = new Set(reads.unreadStacks ?? []);
  if (unreadStacks.size > 0) {
    const covers = new Map(Object.entries(reads.coveredBy ?? {}));
    const found = new Set(map.stacks.map((s) => `${s.name}\n${s.path}`));
    for (const s of map.stacks) {
      if (!unreadStacks.has(s.name)) continue;
      const cover = covers.get(s.name);
      if (cover !== undefined && found.has(`${cover}\n${s.path}`)) continue;
      add(s.name);
    }
  }

  const unreadLibraries = new Set(reads.unreadLibraries ?? []);
  if (unreadLibraries.size > 0) {
    const named = new Set<string>();
    for (const n of nodesOf(map, 'library')) {
      const name = text(n.facts.name, n.title);
      const key = libraryKey(text(n.facts.ecosystem), name);
      if (!unreadLibraries.has(key) || named.has(key)) continue;
      named.add(key);
      // A name past the bound (a hostile Go module's major version) is named as the rule names it.
      add(name.length <= NOT_READ_NAME_MAX ? name : key.slice(key.indexOf(':') + 1));
    }
  }
  return out;
}

/** `notRead` on a view: present only when the lens cannot read something (absent means nothing). */
export const withNotRead = (notRead: LensNotRead[]): { notRead?: LensNotRead[] } =>
  notRead.length > 0 ? { notRead } : {};
