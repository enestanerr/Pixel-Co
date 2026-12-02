// Live heat and the trail map (docs/10 §11, docs/18 §4–5): where on the map the agent works now,
// and where one session went. A touch makes an item hot (1); the heat fades exponentially and is
// gone 90 seconds later. Reads and writes are counted apart and a write shows over a read. A shell
// command names no file: its class lights a whole layer, faintly. The engine works the values out;
// the page only draws them.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';
import { LAYER_IDS } from '../map-model/model.ts';
import { CommonQuery } from './schemas.ts';

const layerId = z.enum(LAYER_IDS);
const count = z.number().int().nonnegative();
const heat = z.number().min(0).max(1);

/**
 * How long a touch stays warm. The heat of a touch `t` ms old is `0.01 ** (t / 90 000)`: 1 at the
 * touch, 0.1 after 45 s, 0.01 at 90 s and nothing after (a time constant of about 19.5 s, a half-life
 * of about 13.5 s), rounded to two decimals.
 */
export const HEAT_WINDOW_MS = 90_000;
/** The heat a shell command gives its layer as it starts: a light glow, half a touch. */
export const LAYER_GLOW = 0.5;
/** Most items one heat message or answer carries, the hottest first. */
export const HEAT_NODES_MAX = 500;
/** Most items one trail answer carries, the most touched first. */
export const TRAIL_NODES_MAX = 2000;

/** `GET /projects/:id/map/heat?session=`: heat now, or with `session` that session's trail. */
export const HeatQuery = CommonQuery.extend({ session: z.string().min(1).max(128).optional() });
export type HeatQuery = z.infer<typeof HeatQuery>;

export const NodeHeat = z.object({
  id: z.string(),
  layer: layerId,
  /** The larger of `read` and `write`. */
  heat,
  /** From reads and searches that named the item's file. */
  read: heat.optional(),
  /** From writes; an item written within the window is drawn as written (the write dominates). */
  write: heat.optional(),
  /**
   * The agents whose touches warm the item now, in the order of the agent kinds; given only while more
   * than one agent warms the project, so each shows with its own mark (docs/16 §6, A12 gate).
   */
  agents: z.array(AgentKind).min(1).optional(),
});
export type NodeHeat = z.infer<typeof NodeHeat>;

export const LayerHeat = z.object({
  layer: layerId,
  /** The largest of the hottest item's heat and the command glow. */
  heat,
  read: heat.optional(),
  write: heat.optional(),
  /** The glow of a shell command of this layer's kind: tests, database work, a dev server. */
  run: heat.optional(),
});
export type LayerHeat = z.infer<typeof LayerHeat>;

/**
 * `GET /projects/:id/map/heat` and the `heat` stream message: the heat at `at`, hottest first. Items
 * and layers without heat are left out; an empty message says the last heat has faded. More than
 * `HEAT_NODES_MAX` items: the hottest are sent, marked `truncated`.
 */
export const MapHeat = z.object({
  projectId: z.string(),
  at: count,
  nodes: z.array(NodeHeat),
  layers: z.array(LayerHeat),
  truncated: z.literal(true).optional(),
});
export type MapHeat = z.infer<typeof MapHeat>;

/** An item a session touched: how often it was read and written, and when last. */
export const TrailNode = z.object({ id: z.string(), layer: layerId, reads: count, writes: count, lastAt: count });
export type TrailNode = z.infer<typeof TrailNode>;

export const TrailLayer = z.object({
  layer: layerId,
  /** Touches of the layer's items: a file touched once counts once, however many items it holds. */
  reads: count,
  writes: count,
  /** Shell commands of this layer's kind. */
  runs: count,
  lastAt: count,
});
export type TrailLayer = z.infer<typeof TrailLayer>;

/**
 * `GET /projects/:id/map/heat?session=`: where the session went ("bu oturum projenin nerelerine
 * dokundu"), kept when it ends; for a session still running, its trail so far. Items come from
 * today's map: a file the map no longer holds (deleted, ignored, not scanned yet) is counted in
 * `unmapped`.
 */
export const SessionTrail = z.object({
  projectId: z.string(),
  sessionId: z.string(),
  /** When the session ended; absent while it runs. */
  endedAt: count.optional(),
  nodes: z.array(TrailNode),
  layers: z.array(TrailLayer),
  unmapped: count,
  truncated: z.literal(true).optional(),
});
export type SessionTrail = z.infer<typeof SessionTrail>;
