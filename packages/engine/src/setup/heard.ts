// Whether the plugin's own hooks and MCP entry reach the engine. Claude Code fills their address and
// key from `${user_config.*}`, which is not verified (decision 0029 item 9), so level 3 keeps our
// level 1 hooks and level 2 MCP entry until the plugin's are heard: its hooks call
// `/ingest/claude-code/hooks?via=plugin`, its MCP entry `/mcp?via=plugin`. Each request that got past
// the token, Host and Origin checks there is noted per agent and route. Kept in memory, and in the
// store at most once a minute per route, so an engine restart does not forget an MCP entry that
// is heard only when a session starts.
import type { AgentKind, Clock } from '@seyir/core';

/** The query value the plugin's entries send: `?via=plugin`. */
export const VIA_PLUGIN = 'plugin';
export const PLUGIN_ROUTES = ['hooks', 'mcp'] as const;
export type PluginRoute = (typeof PLUGIN_ROUTES)[number];
/** How often a route's time is written to the store while requests keep coming. */
export const HEARD_SAVE_MS = 60_000;

export interface HeardStore {
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): void;
}

type Heard = Partial<Record<PluginRoute, number>>;

const keyOf = (agent: AgentKind) => `plugin.heard.${agent}`;

/** A stored record as it may have been left: only finite times are taken. */
function parse(value: unknown): Heard {
  const out: Heard = {};
  if (typeof value !== 'object' || value === null) return out;
  const v = value as Record<string, unknown>;
  for (const route of PLUGIN_ROUTES) {
    const at = v[route];
    if (typeof at === 'number' && Number.isFinite(at)) out[route] = at;
  }
  return out;
}

export class PluginHeard {
  private readonly clock: Clock;
  private readonly store: HeardStore | undefined;
  private readonly onError: ((err: unknown) => void) | undefined;
  private readonly memory = new Map<AgentKind, Heard>();
  /** What the store holds, as last written or read. */
  private readonly saved = new Map<AgentKind, Heard>();

  constructor(opts: { clock: Clock; store?: HeardStore; onError?: (err: unknown) => void }) {
    this.clock = opts.clock;
    this.store = opts.store;
    this.onError = opts.onError;
  }

  private stored(agent: AgentKind): Heard {
    let saved = this.saved.get(agent);
    if (saved === undefined) {
      saved = {};
      try {
        saved = parse(this.store?.getSetting(keyOf(agent)));
      } catch (err) {
        this.onError?.(err);
      }
      this.saved.set(agent, saved);
    }
    return saved;
  }

  /** A request with `?via=plugin` reached `route`. Never throws: it runs inside the receivers. */
  note(agent: AgentKind, route: PluginRoute): void {
    const now = this.clock.now();
    const heard: Heard = { ...this.stored(agent), ...this.memory.get(agent), [route]: now };
    this.memory.set(agent, heard);
    const saved = this.stored(agent);
    const at = saved[route];
    if (this.store === undefined || (at !== undefined && now - at < HEARD_SAVE_MS && now >= at)) return;
    try {
      this.store.setSetting(keyOf(agent), heard);
      this.saved.set(agent, { ...heard });
    } catch (err) {
      this.onError?.(err);
    }
  }

  /** When `route` was last heard from the plugin of `agent`. */
  last(agent: AgentKind, route: PluginRoute): number | undefined {
    return this.memory.get(agent)?.[route] ?? this.stored(agent)[route];
  }
}
