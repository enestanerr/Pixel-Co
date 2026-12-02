// The mod's route (docs/13 §4, docs/18 §6, decision 0029): `POST /api/v1/mod/tick` takes what the
// mod in Claude Code measured and answers the band's summary for that session, and the pane's
// rows when the pane is open. The mod receives data only, never code or a tree to draw, and every
// text in the answer is already in the engine's language and voice.
import { z } from 'zod';
import { PlanStep } from '../events/schema.ts';
import { LANGS } from '../i18n/index.ts';
import { Tone } from './feed.ts';

/** The largest tick body the route reads. */
export const MOD_TICK_BODY_MAX = 16 * 1024;
/** How long the mod waits for an answer; the route answers well inside it (ENT-API). */
export const MOD_TICK_WAIT_MS = 2000;
/** How long the mod waits before asking again after the engine did not answer. */
export const MOD_RETRY_MS = 30_000;
/** Time-bound words (time left) are asked for again this often, with no event in between. */
export const MOD_REFRESH_MS = 30_000;
/** Lines of the Now tab: the latest narration lines. */
export const MOD_PANE_LINES = 8;

const count = z.number().int().nonnegative();

/**
 * `$.session.usage()` and the `session.measure` event as Claude Code 2.1.329 declares them:
 * the context window, the rate-limit windows (`five_hour`, `seven_day`, a gateway's
 * `spend_limit`; `resetsAt` an ISO 8601 time) and the session's cost estimate.
 */
export const ModUsage = z.object({
  context: z.object({
    tokens: count.optional(),
    window: z.number().int().positive(),
    percent: z.number().min(0).max(100).optional(),
  }),
  rateLimits: z
    .array(
      z.object({
        kind: z.string().min(1).max(64),
        percentUsed: z.number().min(0).max(1000),
        resetsAt: z.string().max(64).optional(),
      }),
    )
    .max(8),
  cost: z.object({ usd: z.number().nonnegative() }).optional(),
});
export type ModUsage = z.infer<typeof ModUsage>;

export const ModTickBody = z.object({
  /** `$.session.id()`: the session id the hooks carry too. */
  sessionId: z.string().min(1).max(200),
  /** `$.session.cwd()`, absolute. */
  cwd: z.string().min(1).max(4096),
  /** Present when the mod has a measurement to hand on; written as a `usage.snapshot` event. */
  usage: ModUsage.optional(),
  /** The plugin's version (`plugin.json`), compared with the engine's (docs/13 §8). */
  version: z.string().min(1).max(64).optional(),
  /** The pane is open: answer its rows too. */
  pane: z.boolean().optional(),
});
export type ModTickBody = z.infer<typeof ModTickBody>;

/** The band's mark: ● working, ◐ waiting, ✓ done, ✕ failed (docs/13 §3). */
export const BAND_STATES = ['working', 'waiting', 'done', 'failed'] as const;
export type BandState = (typeof BAND_STATES)[number];

export const BandSummary = z.object({
  /** The engine's version; the mod says the two differ when its own does not match. */
  version: z.string().min(1),
  lang: z.enum(LANGS),
  /** The engine has seen an event of this session; otherwise `sentence` says it has not. */
  known: z.boolean(),
  state: z.enum(BAND_STATES),
  /** The current step in a sentence (the Now card's), in the engine's voice. */
  sentence: z.string().min(1).max(400),
  tone: Tone,
  /** What the agent has mostly been doing lately, in a word or two. */
  phase: z.string().max(80).optional(),
  /** Plan progress, when the project has a plan (docs/09 §4). */
  progress: z
    .object({
      done: count,
      total: z.number().int().positive(),
      /** The time left in words (`band.remaining`), when the forecast has one. */
      remaining: z.string().max(80).optional(),
    })
    .optional(),
  /** The nearest rate-limit window in words (`band.limit` or `band.limitRunsOut`). */
  limit: z.object({ percent: z.number().min(0), text: z.string().min(1).max(80) }).optional(),
  /** Open alerts. */
  alerts: count,
  /** One of them is urgent: the mod may open its pane by itself, once, unless the person turned that off. */
  urgent: z.boolean(),
  /** Tasks queued for this project. */
  tasks: count,
  /** The project the Workshop shows for this session (`/#/p/<projectId>`). */
  projectId: z.string().min(1).optional(),
});
export type BandSummary = z.infer<typeof BandSummary>;

export const ModPaneLine = z.object({
  text: z.string().min(1).max(400),
  tone: Tone,
  depth: z.number().int().min(0).max(3),
});
export type ModPaneLine = z.infer<typeof ModPaneLine>;

export const ModPaneTask = z.object({
  id: z.string().min(1),
  /** The task in one line, for the Attention tab. */
  text: z.string().min(1).max(400),
  /** The whole text the agent reads, framed by `band.taskFrom` (docs/13 §5). */
  prompt: z.string().min(1).max(8000),
});
export type ModPaneTask = z.infer<typeof ModPaneTask>;

/** The pane's four tabs (docs/13 §5), every text ready to draw. */
export const ModPane = z.object({
  /** Now: the latest narration lines and the subagents at work. */
  now: z.array(ModPaneLine).max(MOD_PANE_LINES * 2),
  plan: z.array(z.object({ text: z.string().min(1).max(400), status: PlanStep.shape.status })).max(60),
  /** Fuel: tokens, context and each limit window, as words with an optional share. */
  fuel: z
    .array(
      z.object({
        label: z.string().min(1).max(80),
        percent: z.number().min(0).optional(),
        text: z.string().min(1).max(120),
      }),
    )
    .max(10),
  alerts: z.array(z.object({ text: z.string().min(1).max(400), tone: Tone })).max(20),
  tasks: z.array(ModPaneTask).max(50),
});
export type ModPane = z.infer<typeof ModPane>;

export const ModTickReply = z.object({ band: BandSummary, pane: ModPane.optional() });
export type ModTickReply = z.infer<typeof ModTickReply>;
