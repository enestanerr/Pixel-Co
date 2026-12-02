// Live stream messages (docs/18 §5). The client's first message is the token; then it
// subscribes. Server messages that belong to later stages (feed, plan, alerts, map, tasks,
// questions) join this union together with the feature that produces them.
import { z } from 'zod';
import { LANGS } from '../i18n/index.ts';
import { MapDiff } from '../map-model/model.ts';
import { SessionSummary } from '../session/schema.ts';
import { Alert, AlertNotify } from './alerts.ts';
import { FeedTurn, NowCard } from './feed.ts';
import { MapHeat } from './heat.ts';
import { ScanProgress } from './map.ts';
import { ProjectPlanReport } from './plan.ts';
import { LimitWindow, Voice } from './schemas.ts';
import { AgentQuestion, QueuedTask } from './tasks.ts';

export const STREAM_PATH = '/api/v1/stream';

/** Close codes the server uses; 4xxx are this protocol's own. */
export const STREAM_CLOSE = {
  /** No token within the time limit, or a wrong one. */
  auth: 4401,
  /** Not JSON, not a known message, or binary. */
  badMessage: 4400,
  /** The client reads too slowly; it reconnects and reads the GET routes again. */
  slow: 1013,
  /** The engine is stopping. */
  goingAway: 1001,
} as const;

export const MAX_SUBSCRIBED_PROJECTS = 100;

/** Most node ids one map.changed message carries. */
export const MAP_DIFF_IDS_MAX = 2000;

export const StreamClientMessage = z.discriminatedUnion('type', [
  z.object({ type: z.literal('auth'), token: z.string().max(256) }),
  z.object({
    type: z.literal('subscribe'),
    /** Project ids; left out means every project. A new subscribe replaces the last one. */
    projects: z.array(z.string().min(1).max(64)).max(MAX_SUBSCRIBED_PROJECTS).optional(),
    /** The language and voice of the feed lines this client receives (the engine's default otherwise). */
    lang: z.enum(LANGS).optional(),
    voice: Voice.optional(),
  }),
]);
export type StreamClientMessage = z.infer<typeof StreamClientMessage>;

export const StreamServerMessage = z.discriminatedUnion('type', [
  /** Answer to `subscribe`: messages flow from here on. */
  z.object({ type: z.literal('subscribed'), projects: z.array(z.string()).optional() }),
  z.object({ type: z.literal('session.updated'), session: SessionSummary }),
  z.object({ type: z.literal('limits.updated'), windows: z.array(LimitWindow) }),
  /** A project's plan, progress and forecast: when a step changes; the forecast at most every 30 s. */
  z.object({ type: z.literal('plan.updated'), plan: ProjectPlanReport }),
  /** New or changed turns of a session's feed, in the client's language, and its "now" card. */
  z.object({
    type: z.literal('feed.appended'),
    sessionId: z.string(),
    projectId: z.string(),
    turns: z.array(FeedTurn),
    now: NowCard.optional(),
  }),
  /** An alert opened, or changed while open (docs/09 §8). */
  z.object({ type: z.literal('alert.raised'), alert: Alert, notify: AlertNotify }),
  /** An alert closed: its condition ended, the session ended or the user dismissed it. */
  z.object({
    type: z.literal('alert.cleared'),
    id: z.string(),
    projectId: z.string(),
    sessionId: z.string(),
    /** An alert of the whole account (U-04): it closes in every project. */
    account: z.literal(true).optional(),
  }),
  /**
   * The map changed: the ids that changed and the new version (docs/10 §9). A diff of more than
   * MAP_DIFF_IDS_MAX ids is sent empty with `truncated`; the client reads the map again.
   */
  z.object({
    type: z.literal('map.changed'),
    projectId: z.string(),
    diff: MapDiff,
    truncated: z.literal(true).optional(),
  }),
  /** How far a running scan is. */
  z.object({ type: z.literal('scan.progress'), projectId: z.string(), progress: ScanProgress }),
  /** A scan ended without a map (the folder is gone or cannot be read); the old map, if any, stands. */
  z.object({ type: z.literal('scan.failed'), projectId: z.string() }),
  /**
   * The findings and the scorecard were worked out again (after a scan, decision 0025). They come a
   * moment after `map.changed`, so the client reads them again on this.
   */
  z.object({ type: z.literal('findings.changed'), projectId: z.string() }),
  /** A queued task was added or changed state (docs/12 §5). */
  z.object({ type: z.literal('task.updated'), task: QueuedTask }),
  /** The agent asked with `ask_user`, or the question was answered or ran out of time. */
  z.object({ type: z.literal('question'), question: AgentQuestion }),
  /**
   * Where the agent works now: item and layer heat, at most twice a second per project while it
   * lasts; an empty one when the last heat has faded (docs/18 §5).
   */
  z.object({ type: z.literal('heat'), heat: MapHeat }),
]);
export type StreamServerMessage = z.infer<typeof StreamServerMessage>;
