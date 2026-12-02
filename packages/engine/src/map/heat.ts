// Live heat and the trail map (docs/10 §11, docs/18 §4–5). Every file call of the agent warms the
// map items of that file: the file and the items whose path it is (endpoints, tables, model calls…).
// A shell command names no file; its class warms a layer, faintly: tests the test layer, database
// work the data layer, a dev server the interface (or the API when the project has no interface, or
// the command is a known API server). Heat is 1 at a touch and fades over HEAT_WINDOW_MS; reads and
// writes are kept apart and a write shows over a read. Time comes from the clock port. When a session
// ends, where it went is kept as its trail, by root-relative path, in the store: it outlives a
// restart and goes with the session's events (the same retention period). A folder the root guard
// refuses gets neither heat nor a trail.
import {
  AgentKind,
  type Clock,
  HEAT_NODES_MAX,
  HEAT_WINDOW_MS,
  isShell,
  LAYER_GLOW,
  LAYER_IDS,
  type LayerHeat,
  type LayerId,
  type MapHeat,
  type MapNode,
  type NodeHeat,
  type SessionSummary,
  type SessionTrail,
  type SeyirEvent,
  shellClass,
  TRAIL_NODES_MAX,
  type TrailLayer,
  type TrailNode,
} from '@seyir/core';
import { z } from 'zod';
import type { Pipeline, Published } from '../pipeline/pipeline.ts';
import type { TaskLookup } from '../sessions/tasks.ts';
import type { Store } from '../store/store.ts';
import type { MapLocator } from './locate.ts';
import { isExcluded, relativeTo } from './paths.ts';
import type { MapTarget } from './service.ts';

/** What a shell command lights: tests, database work, a dev server (side decided with the map), a known API server. */
const GLOW_KINDS = ['test', 'data', 'serve', 'serve-api'] as const;
type GlowKind = (typeof GLOW_KINDS)[number];

const GLOW_OF: Readonly<Record<string, GlowKind>> = {
  'cmd.test': 'test',
  'cmd.db-migrate': 'data',
  'cmd.db-prepare': 'data',
  'cmd.db-query': 'data',
  'cmd.db-reset': 'data',
  'cmd.db-drop': 'data',
  'cmd.serve': 'serve',
};

/** Servers that serve an API, not an interface, named by the command's first word. */
const API_SERVER =
  /^(?:uvicorn|gunicorn|hypercorn|flask|fastapi|rails|php|(?:python[0-9.]{0,8}[ \t]{1,8})?[^ \t]{0,200}manage\.py)\b/;

/**
 * Heat of a touch `age` ms old, unrounded: 1 at the touch, a hundredth at the end of the window
 * (90 s, still shown), then 0 (docs/10 §11: "90 saniyede 0.01, sonra yok").
 */
export function heatDecay(age: number): number {
  if (age > HEAT_WINDOW_MS) return 0;
  return age <= 0 ? 1 : 0.01 ** (age / HEAT_WINDOW_MS);
}

const round = (x: number): number => Math.round(x * 100) / 100;

/** Paths one session keeps warm at once; the least recently touched goes first. */
const LIVE_PATHS_MAX = 2000;
/** Paths one trail keeps; the least recently touched goes first. */
const TRAIL_PATHS_MAX = 5000;
/** The project's latest sessions and kept trails looked through for the last writer of a file. */
const WRITER_SESSIONS = 50;

const count = z.number().int().nonnegative();

/** A trail as the store keeps it: root-relative paths and command kinds, mapped to items when read. */
const StoredTrail = z.object({
  v: z.literal(1),
  files: z.array(z.object({ path: z.string(), reads: count, writes: count, lastAt: count })),
  runs: z.array(z.object({ kind: z.enum(GLOW_KINDS), runs: count, lastAt: count })),
});
type StoredTrail = z.infer<typeof StoredTrail>;

export interface HeatServiceOptions {
  store: Store;
  clock: Clock;
  /** Session summaries and events (the tracker). */
  sessions: {
    subscribe(listener: (s: SessionSummary) => void): () => void;
    summary(sessionId: string): SessionSummary | undefined;
    eventsOf(sessionId: string): { events: SeyirEvent[] } | undefined;
  };
  maps: { target(projectId: string): MapTarget | undefined };
  /** Project task lookup for `npm run x` (docs/08 §3); left out, tasks are not looked into. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /** Sessions whose trail is not kept when they end (the demo's: they are not the person's work). */
  skip?: (sessionId: string) => boolean;
  onError?: (err: unknown) => void;
}

interface Touch {
  readAt: number;
  writeAt: number;
}

interface Live {
  /** The agent of the session (decision 0032 annex 4); each session is one agent's. */
  agent: AgentKind;
  projectId: string | undefined;
  cwd: string | undefined;
  /** By the path as the agent gave it, the most recently touched last. */
  files: Map<string, Touch>;
  runs: Map<GlowKind, number>;
  /** Touched before the session's project was known: told once it is. */
  untold: boolean;
}

/** What the stream needs of heat: who changed, the heat now, and which projects still have some. */
export interface HeatSource {
  subscribe(listener: (projectId: string) => void): () => void;
  snapshot(projectId: string): MapHeat;
  active(): string[];
}

export class HeatService implements HeatSource {
  private readonly opts: HeatServiceOptions;
  private readonly live = new Map<string, Live>();
  private readonly listeners = new Set<(projectId: string) => void>();
  private readonly onError: (err: unknown) => void;

  constructor(opts: HeatServiceOptions) {
    this.opts = opts;
    this.onError = opts.onError ?? (() => {});
  }

  /** Follows session summaries, to keep the trail of each session that ends; call before the tracker resumes. */
  follow(): () => void {
    return this.opts.sessions.subscribe((s) => this.onSummary(s));
  }

  /** Follows stored events: each new tool start is a touch. */
  attach(pipeline: Pipeline): () => void {
    return pipeline.subscribe((p) => this.accept(p));
  }

  subscribe(listener: (projectId: string) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Takes one stored event; a touch past the window (imported history) warms nothing. */
  accept(p: Published): void {
    const e = p.event;
    if (p.outcome !== 'inserted' || e.kind !== 'tool.started') return;
    const now = this.opts.clock.now();
    const at = Math.min(e.ts, now);
    if (heatDecay(now - at) === 0) return;
    try {
      let live = this.live.get(e.sessionId);
      if (!live) {
        const s = this.opts.sessions.summary(e.sessionId);
        live = {
          agent: e.agent,
          projectId: s?.projectId,
          cwd: s?.cwd || undefined,
          files: new Map(),
          runs: new Map(),
          untold: false,
        };
        this.live.set(e.sessionId, live);
      }
      if (isShell(e)) {
        const kind = this.runKind(e, live.cwd);
        if (kind === undefined) return;
        live.runs.set(kind, Math.max(live.runs.get(kind) ?? Number.NEGATIVE_INFINITY, at));
      } else {
        if (e.paths.length === 0) return;
        const write = e.category === 'edit' || e.category === 'create';
        for (const raw of e.paths) {
          const t = live.files.get(raw) ?? { readAt: Number.NEGATIVE_INFINITY, writeAt: Number.NEGATIVE_INFINITY };
          if (write) t.writeAt = Math.max(t.writeAt, at);
          else t.readAt = Math.max(t.readAt, at);
          live.files.delete(raw);
          live.files.set(raw, t);
        }
        while (live.files.size > LIVE_PATHS_MAX) {
          const oldest = live.files.keys().next().value;
          if (oldest === undefined) break;
          live.files.delete(oldest);
        }
      }
      if (live.projectId) this.tell(live.projectId);
      else live.untold = true;
    } catch (err) {
      this.onError(err);
    }
  }

  /** The project's heat now, the hottest items first; empty for a refused folder or a project without a map. */
  snapshot(projectId: string): MapHeat {
    const now = this.opts.clock.now();
    try {
      return this.heatOf(projectId, now);
    } catch (err) {
      this.onError(err);
      return { projectId, at: now, nodes: [], layers: [] };
    }
  }

  /** One item's heat now; undefined while it is cold. */
  nodeHeat(projectId: string, nodeId: string): NodeHeat | undefined {
    const now = this.opts.clock.now();
    try {
      return this.heatOf(projectId, now, true).nodes.find((n) => n.id === nodeId);
    } catch (err) {
      this.onError(err);
      return undefined;
    }
  }

  private heatOf(projectId: string, now: number, whole = false): MapHeat {
    this.prune(now);
    const target = this.opts.maps.target(projectId);
    const loc = target?.locator;
    if (!target || !loc) return { projectId, at: now, nodes: [], layers: [] };
    const nodes = new Map<string, { node: MapNode; read: number; write: number; agents: Set<AgentKind> }>();
    const glow = new Map<LayerId, number>();
    const working = new Set<AgentKind>();
    for (const live of this.live.values()) {
      if (live.projectId !== projectId) continue;
      for (const [raw, t] of live.files) {
        const read = round(heatDecay(now - t.readAt));
        const write = round(heatDecay(now - t.writeAt));
        if (read === 0 && write === 0) continue;
        const rel = loc.rel(raw, live.cwd);
        if (rel === undefined || isExcluded(target.excluded, rel)) continue;
        for (const node of loc.nodesOf(rel)) {
          const h = nodes.get(node.id) ?? { node, read: 0, write: 0, agents: new Set<AgentKind>() };
          h.read = Math.max(h.read, read);
          h.write = Math.max(h.write, write);
          h.agents.add(live.agent);
          working.add(live.agent);
          nodes.set(node.id, h);
        }
      }
      for (const [kind, at] of live.runs) {
        const g = round(LAYER_GLOW * heatDecay(now - at));
        if (g === 0) continue;
        working.add(live.agent);
        for (const layer of runLayers(kind, loc)) glow.set(layer, Math.max(glow.get(layer) ?? 0, g));
      }
    }
    // Two agents at work in the project: each item says whose touch warms it (docs/16 §6).
    const ordered = (set: Set<AgentKind>) => AgentKind.options.filter((a) => set.has(a));
    const all: NodeHeat[] = [...nodes.values()]
      .map(({ node, read, write, agents }) => ({
        id: node.id,
        layer: node.layer,
        heat: Math.max(read, write),
        ...(read > 0 ? { read } : {}),
        ...(write > 0 ? { write } : {}),
        ...(working.size > 1 ? { agents: ordered(agents) } : {}),
      }))
      .sort((a, b) => b.heat - a.heat || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const touched = new Map<LayerId, { read: number; write: number }>();
    for (const n of all) {
      const t = touched.get(n.layer) ?? { read: 0, write: 0 };
      t.read = Math.max(t.read, n.read ?? 0);
      t.write = Math.max(t.write, n.write ?? 0);
      touched.set(n.layer, t);
    }
    const layers: LayerHeat[] = [];
    for (const layer of LAYER_IDS) {
      const read = touched.get(layer)?.read ?? 0;
      const write = touched.get(layer)?.write ?? 0;
      const run = glow.get(layer) ?? 0;
      const heat = Math.max(read, write, run);
      if (heat === 0) continue;
      layers.push({
        layer,
        heat,
        ...(read > 0 ? { read } : {}),
        ...(write > 0 ? { write } : {}),
        ...(run > 0 ? { run } : {}),
      });
    }
    return {
      projectId,
      at: now,
      nodes: whole ? all : all.slice(0, HEAT_NODES_MAX),
      layers,
      ...(!whole && all.length > HEAT_NODES_MAX ? { truncated: true as const } : {}),
    };
  }

  /** Projects some session still keeps warm. */
  active(): string[] {
    this.prune(this.opts.clock.now());
    const out = new Set<string>();
    for (const live of this.live.values()) if (live.projectId) out.add(live.projectId);
    return [...out];
  }

  /** Forgets touches that have gone cold (the engine's sweep calls this). */
  sweep(): void {
    this.prune(this.opts.clock.now());
  }

  /**
   * Where the session went in the project: kept when it ended, else worked out from its events (a
   * session still running, or one that ended before trails were kept). Undefined when the session
   * is unknown or not of this project.
   */
  trail(projectId: string, sessionId: string): SessionTrail | undefined {
    const s = this.opts.sessions.summary(sessionId);
    if (!s || s.projectId !== projectId) return undefined;
    const target = this.opts.maps.target(projectId);
    if (!target) return undefined;
    let data: StoredTrail | undefined;
    let endedAt: number | undefined;
    if (s.state === 'ended') {
      const row = this.opts.store.trail(sessionId);
      const parsed = row ? StoredTrail.safeParse(row.trail) : undefined;
      if (row && parsed?.success) {
        data = parsed.data;
        endedAt = row.endedAt;
      } else {
        endedAt = s.endedAt ?? s.lastEventAt;
      }
    }
    data ??= this.trailOf(s, target);
    return present(projectId, sessionId, endedAt, data, target.locator);
  }

  /**
   * The session that last wrote one of these root-relative files (decision 0025: the session that
   * closed a finding): from the live touches, the running sessions' events and the kept trails of
   * the project's sessions. Undefined when none of them wrote one, or the folder is refused.
   */
  lastWriter(projectId: string, rels: readonly string[]): string | undefined {
    if (rels.length === 0) return undefined;
    try {
      const target = this.opts.maps.target(projectId);
      if (!target) return undefined;
      const key = (p: string) => (target.fold ? p.toLowerCase() : p);
      const wanted = new Set(rels.map(key));
      let best: { id: string; at: number } | undefined;
      const consider = (id: string, at: number) => {
        if (!best || at > best.at || (at === best.at && id < best.id)) best = { id, at };
      };
      for (const [sessionId, live] of this.live) {
        if (live.projectId !== projectId) continue;
        for (const [raw, t] of live.files) {
          if (!Number.isFinite(t.writeAt)) continue;
          const rel = relativeTo(target.root, raw, live.cwd, target.fold);
          if (rel !== undefined && wanted.has(key(rel))) consider(sessionId, t.writeAt);
        }
      }
      const seen = (data: StoredTrail, sessionId: string) => {
        for (const f of data.files) if (f.writes > 0 && wanted.has(key(f.path))) consider(sessionId, f.lastAt);
      };
      for (const row of this.opts.store.sessions({ projectId, limit: WRITER_SESSIONS })) {
        if (row.state === 'ended') continue;
        const s = this.opts.sessions.summary(row.id);
        if (s && s.state !== 'ended') seen(this.trailOf(s, target), row.id);
      }
      for (const row of this.opts.store.trailsOf(projectId, WRITER_SESSIONS)) {
        const parsed = StoredTrail.safeParse(row.trail);
        if (parsed.success) seen(parsed.data, row.sessionId);
      }
      return (best as { id: string; at: number } | undefined)?.id;
    } catch (err) {
      this.onError(err);
      return undefined;
    }
  }

  private onSummary(s: SessionSummary): void {
    const live = this.live.get(s.id);
    if (live) {
      live.cwd = s.cwd || undefined;
      if (s.projectId) live.projectId = s.projectId;
      if (live.untold && live.projectId) {
        live.untold = false;
        this.tell(live.projectId);
      }
    }
    if (s.state !== 'ended' || !s.projectId) return;
    try {
      if (this.opts.skip?.(s.id)) return;
      const target = this.opts.maps.target(s.projectId);
      if (!target) return;
      this.opts.store.saveTrail({
        sessionId: s.id,
        projectId: s.projectId,
        endedAt: s.endedAt ?? s.lastEventAt,
        trail: this.trailOf(s, target),
      });
    } catch (err) {
      this.onError(err);
    }
  }

  /** The trail from the session's tool starts: paths inside the root, and command kinds. */
  private trailOf(s: SessionSummary, target: MapTarget): StoredTrail {
    const files = new Map<string, { path: string; reads: number; writes: number; lastAt: number }>();
    const runs = new Map<GlowKind, { kind: GlowKind; runs: number; lastAt: number }>();
    const cwd = s.cwd || undefined;
    for (const e of this.opts.sessions.eventsOf(s.id)?.events ?? []) {
      if (e.kind !== 'tool.started') continue;
      if (isShell(e)) {
        const kind = this.runKind(e, cwd);
        if (kind === undefined) continue;
        const r = runs.get(kind) ?? { kind, runs: 0, lastAt: 0 };
        r.runs++;
        r.lastAt = Math.max(r.lastAt, e.ts);
        runs.set(kind, r);
        continue;
      }
      const write = e.category === 'edit' || e.category === 'create';
      for (const raw of e.paths) {
        const rel = relativeTo(target.root, raw, cwd, target.fold);
        if (rel === undefined || isExcluded(target.excluded, rel)) continue;
        const key = target.fold ? rel.toLowerCase() : rel;
        const f = files.get(key) ?? { path: rel, reads: 0, writes: 0, lastAt: 0 };
        if (write) f.writes++;
        else f.reads++;
        f.lastAt = Math.max(f.lastAt, e.ts);
        files.delete(key);
        files.set(key, f);
      }
    }
    const kept = [...files.values()].slice(-TRAIL_PATHS_MAX);
    return { v: 1, files: kept, runs: [...runs.values()] };
  }

  private runKind(e: Extract<SeyirEvent, { kind: 'tool.started' }>, cwd: string | undefined): GlowKind | undefined {
    const task = cwd === undefined ? undefined : this.opts.tasks?.(cwd);
    const c = shellClass(e, task ? { task } : {});
    const kind = c === undefined ? undefined : GLOW_OF[c.key];
    if (kind !== 'serve') return kind;
    return API_SERVER.test((e.target ?? '').slice(0, 300)) ? 'serve-api' : 'serve';
  }

  private prune(now: number): void {
    for (const [id, live] of this.live) {
      for (const [raw, t] of live.files)
        if (heatDecay(now - t.readAt) === 0 && heatDecay(now - t.writeAt) === 0) live.files.delete(raw);
      for (const [kind, at] of live.runs) if (heatDecay(now - at) === 0) live.runs.delete(kind);
      if (live.files.size === 0 && live.runs.size === 0) this.live.delete(id);
    }
  }

  private tell(projectId: string): void {
    for (const l of this.listeners) {
      try {
        l(projectId);
      } catch (err) {
        this.onError(err);
      }
    }
  }
}

/** The layers a command kind lights; a dev server lights the interface when the map has one, else the API. */
function runLayers(kind: GlowKind, loc: MapLocator | undefined): LayerId[] {
  switch (kind) {
    case 'test':
      return ['test'];
    case 'data':
      return ['data'];
    case 'serve-api':
      return ['api'];
    case 'serve':
      return loc?.hasLayer('frontend') ? ['frontend'] : ['api'];
  }
}

/** A trail as the answer gives it: paths turned into today's map items and layers. */
function present(
  projectId: string,
  sessionId: string,
  endedAt: number | undefined,
  data: StoredTrail,
  loc: MapLocator | undefined,
): SessionTrail {
  const nodes = new Map<string, TrailNode>();
  const layers = new Map<LayerId, TrailLayer>();
  const layerOf = (layer: LayerId): TrailLayer => {
    let l = layers.get(layer);
    if (!l) {
      l = { layer, reads: 0, writes: 0, runs: 0, lastAt: 0 };
      layers.set(layer, l);
    }
    return l;
  };
  let unmapped = 0;
  for (const f of data.files) {
    const items = loc?.nodesOf(f.path) ?? [];
    const first = items[0];
    if (!first) {
      unmapped++;
      continue;
    }
    for (const n of items) {
      const t = nodes.get(n.id) ?? { id: n.id, layer: n.layer, reads: 0, writes: 0, lastAt: 0 };
      t.reads += f.reads;
      t.writes += f.writes;
      t.lastAt = Math.max(t.lastAt, f.lastAt);
      nodes.set(n.id, t);
    }
    // A file counts once in its layer, however many items it holds.
    const l = layerOf(first.layer);
    l.reads += f.reads;
    l.writes += f.writes;
    l.lastAt = Math.max(l.lastAt, f.lastAt);
  }
  for (const r of data.runs) {
    for (const layer of runLayers(r.kind, loc)) {
      const l = layerOf(layer);
      l.runs += r.runs;
      l.lastAt = Math.max(l.lastAt, r.lastAt);
    }
  }
  const all = [...nodes.values()].sort(
    (a, b) =>
      b.reads + b.writes - (a.reads + a.writes) || b.lastAt - a.lastAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  return {
    projectId,
    sessionId,
    ...(endedAt !== undefined ? { endedAt } : {}),
    nodes: all.slice(0, TRAIL_NODES_MAX),
    layers: LAYER_IDS.flatMap((id) => {
      const l = layers.get(id);
      return l ? [l] : [];
    }),
    unmapped,
    ...(all.length > TRAIL_NODES_MAX ? { truncated: true as const } : {}),
  };
}
