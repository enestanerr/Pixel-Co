// The feed, the "now" card and the session summary as the API and the stream carry them
// (docs/18 §3, §5). The narrator builds exactly these types, so what the engine sends and what
// the workshop reads have one definition.
import { z } from 'zod';
import type { MessageKey } from '../i18n/index.ts';
import { Phase } from '../session/schema.ts';
import { PageQuery } from './schemas.ts';

const ms = z.number().int().nonnegative();
const count = z.number().int().nonnegative();
/** A catalog key; the workshop only reads it (for icons and tests), the text comes with it. */
const key = z.custom<MessageKey>((v) => typeof v === 'string' && v.length > 0);

export const Tone = z.enum(['info', 'work', 'wait', 'good', 'bad', 'risk']);
export type Tone = z.infer<typeof Tone>;

export const FeedLine = z.object({
  /** Id of the event that opened the line. */
  id: z.string(),
  key,
  text: z.string(),
  /** A path, command or name: opened on demand in the simple voice. */
  detail: z.string().optional(),
  tone: Tone,
  /** When the first call or event of the line happened. */
  at: ms,
  /** When the most recent merged call started. */
  lastAt: ms,
  /** When the last call finished, once none is open. */
  endAt: ms.optional(),
  /** Tool calls merged into the line (1 for a single call or event). */
  count,
  /** Calls not finished yet. */
  open: count,
  failed: count,
  /** Counts read from a test runner's summary line. */
  tests: z.object({ passed: count, failed: count, total: count }).optional(),
  /** The subagent the line belongs to; absent for the main agent. */
  agentId: z.string().optional(),
});
export type FeedLine = z.infer<typeof FeedLine>;

export const FeedTurn = z.object({
  /** Id of the prompt that opened the turn, or of the session's first event. */
  id: z.string(),
  at: ms,
  /** The request's preview; absent for the part before the first prompt. */
  prompt: z.string().optional(),
  lines: z.array(FeedLine),
});
export type FeedTurn = z.infer<typeof FeedTurn>;

/** Levels of the subagent tree the card draws; deeper subagents are only counted (docs/07 §3). */
export const SUBAGENT_TREE_LEVELS = 3;

export const NowAgent = z.object({
  id: z.string(),
  key,
  text: z.string(),
  actor: z.string(),
  since: ms,
  /** Level in the tree: 0 under the main agent, 1 under a subagent at work, and so on. */
  depth: z
    .number()
    .int()
    .min(0)
    .max(SUBAGENT_TREE_LEVELS - 1),
});
export type NowAgent = z.infer<typeof NowAgent>;

export const NowCard = z.object({
  key,
  text: z.string(),
  detail: z.string().optional(),
  tone: Tone,
  /** When the step or the wait began. */
  since: ms,
  phase: Phase,
  phaseText: z.string(),
  /** Who does it: the main agent. */
  actor: z.string(),
  /** Subagents at work, each with its own current sentence, parents before their children. */
  subagents: z.array(NowAgent),
  /** Subagents at work deeper than the tree is drawn. */
  moreSubagents: count.optional(),
});
export type NowCard = z.infer<typeof NowCard>;

/** `GET /api/v1/sessions/:id/feed`: turns, oldest first; `now` comes with the newest page. */
export const FeedPage = z.object({
  items: z.array(FeedTurn),
  next: z.string().optional(),
  now: NowCard.optional(),
});
export type FeedPage = z.infer<typeof FeedPage>;

/** Turns per page unless `?limit=` says otherwise. */
export const DEFAULT_FEED_TURNS = 20;
export const FeedQuery = PageQuery.extend({
  limit: z.coerce.number().int().min(1).max(200).default(DEFAULT_FEED_TURNS),
});
export type FeedQuery = z.infer<typeof FeedQuery>;

/** `GET /api/v1/sessions/:id/summary` (docs/07 §6). */
export const SessionReport = z.object({
  /** "In this session (1 h 12 min of active work, 9 turns):" */
  header: z.string(),
  /** One sentence per line, without bullets. */
  lines: z.array(z.string()),
  /** "Attention: …", when something deserves a look. */
  attention: z.string().optional(),
});
export type SessionReport = z.infer<typeof SessionReport>;
