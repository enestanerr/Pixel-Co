// A session's feed, "now" card and summary text (docs/08 §5, docs/07 §6), built by the narrator
// from the session's events in the language and voice asked for. The last few builds are kept
// until the session's events change, so the stream and the API do not narrate twice.
import {
  buildFeed,
  type Clock,
  type FeedTurn,
  type Lang,
  type LayerId,
  type NarrateOptions,
  type NowCard,
  nowCard,
  type SessionReport,
  type SessionSummary,
  summarizeSession,
  type Voice,
} from '@seyir/core';
import type { MapLocator } from '../map/locate.ts';
import type { TaskLookup } from './tasks.ts';
import type { SessionTracker } from './tracker.ts';

export interface FeedServiceOptions {
  tracker: SessionTracker;
  clock: Clock;
  /** Project task lookup for a session's folder (docs/08 §3); left out, tasks are not looked into. */
  tasks?: (cwd: string) => TaskLookup | undefined;
  /**
   * The map layers of a session's project, so the narrator tells a file by its layer before its
   * path pattern (docs/08 §3); left out or undefined (no map yet), the path pattern tells.
   */
  layers?: (s: SessionSummary) => LayerLookup | undefined;
  /** Builds kept (64). */
  cacheSize?: number;
}

/** A project's layers by an agent's path; `version` changes with the map, and the feed is told again. */
export interface LayerLookup {
  version: string;
  layerOf(path: string): LayerId | undefined;
}

/** The layers of a session's project from its current map (the map service), as the engine gives them. */
export function mapLayers(maps: {
  target(projectId: string): { locator: MapLocator | undefined } | undefined;
}): (s: SessionSummary) => LayerLookup | undefined {
  return (s) => {
    const loc = s.projectId ? maps.target(s.projectId)?.locator : undefined;
    if (!loc) return undefined;
    const cwd = s.cwd || undefined;
    return { version: String(loc.version), layerOf: (p) => loc.layerOf(p, cwd) };
  };
}

interface Build {
  version: string;
  turns: FeedTurn[];
}

export class FeedService {
  private readonly opts: FeedServiceOptions;
  private readonly cache = new Map<string, Build>();
  private readonly size: number;

  constructor(opts: FeedServiceOptions) {
    this.opts = opts;
    this.size = opts.cacheSize ?? 64;
  }

  /** The session's turns, oldest first; undefined for an unknown session. */
  turns(sessionId: string, lang: Lang, voice: Voice): FeedTurn[] | undefined {
    const summary = this.opts.tracker.summary(sessionId);
    return summary ? this.build(sessionId, summary, lang, voice) : undefined;
  }

  /** What the session is doing or waiting for (docs/08 §5); the summary is read fresh, as the sweep moves it. */
  now(sessionId: string, lang: Lang, voice: Voice): NowCard | undefined {
    const summary = this.opts.tracker.summary(sessionId);
    if (!summary) return undefined;
    const turns = this.build(sessionId, summary, lang, voice);
    return nowCard(turns, summary, this.opts.clock.now(), this.narrateOptions(summary, lang, voice));
  }

  /** The summary text (docs/07 §6). */
  report(sessionId: string, lang: Lang, voice: Voice = 'simple'): SessionReport | undefined {
    const summary = this.opts.tracker.summary(sessionId);
    if (!summary) return undefined;
    const events = this.opts.tracker.eventsOf(sessionId)?.events ?? [];
    return summarizeSession(events, summary, this.narrateOptions(summary, lang, voice));
  }

  private narrateOptions(
    s: SessionSummary,
    lang: Lang,
    voice: Voice,
    layers: LayerLookup | undefined = this.opts.layers?.(s),
  ): NarrateOptions {
    const task = this.opts.tasks?.(s.cwd);
    return { lang, voice, ...(task ? { task } : {}), ...(layers ? { layerOf: layers.layerOf } : {}) };
  }

  /** The turns; a session whose events are gone (retention) has none. */
  private build(sessionId: string, summary: SessionSummary, lang: Lang, voice: Voice): FeedTurn[] {
    const key = `${sessionId}|${lang}|${voice}`;
    const source = this.opts.tracker.eventsOf(sessionId);
    if (!source || source.events.length === 0) return [];
    const layers = this.opts.layers?.(summary);
    const version = `${source.version}|${layers?.version ?? ''}`;
    const known = this.cache.get(key);
    if (known && known.version === version) return known.turns;
    const turns = buildFeed(source.events, this.narrateOptions(summary, lang, voice, layers));
    this.cache.delete(key);
    if (this.cache.size >= this.size) {
      const oldest = this.cache.keys().next().value;
      if (oldest !== undefined) this.cache.delete(oldest);
    }
    this.cache.set(key, { version, turns });
    return turns;
  }
}
