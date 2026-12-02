// Local API shapes (docs/18 §1, §3). The engine parses query strings with these schemas and
// the tests check every response against them; the interface derives its types from the
// same definitions, so there is no second, hand-written set.
import { z } from 'zod';
import { AgentKind, Channel, SeyirEvent } from '../events/schema.ts';
import { LANGS } from '../i18n/index.ts';
import { SessionSummary } from '../session/schema.ts';
import { Provenance } from '../usage/schema.ts';
import { LimitForecastReport } from './forecast.ts';
import { PlanBrief } from './plan.ts';

export const MAX_PAGE = 500;
export const DEFAULT_PAGE = 100;

export const EVENT_KINDS: readonly string[] = SeyirEvent.options.map((o) => o.shape.kind.value);

const ms = z.number().int().nonnegative();
const count = z.number().int().nonnegative();

export const Voice = z.enum(['simple', 'expert']);
export type Voice = z.infer<typeof Voice>;

/** `?lang=` and `?voice=`, accepted on every API route (docs/18 §1). */
export const CommonQuery = z.object({
  lang: z.enum(LANGS).optional(),
  voice: Voice.optional(),
});

/** `?limit=` (1–500) and `?before=<id>`: the page after the item with that id. */
export const PageQuery = CommonQuery.extend({
  limit: z.coerce.number().int().min(1).max(MAX_PAGE).default(DEFAULT_PAGE),
  before: z.string().min(1).max(256).optional(),
});
export type PageQuery = z.infer<typeof PageQuery>;

/** `next` is present when another page may follow; pass it back as `before`. */
export const page = <T extends z.ZodType>(item: T) => z.object({ items: z.array(item), next: z.string().optional() });

export const EventsQuery = PageQuery.extend({
  /** Comma-separated event kinds. */
  kind: z
    .string()
    .max(1024)
    .transform((s) => s.split(',').map((k) => k.trim()))
    .refine((kinds) => kinds.every((k) => EVENT_KINDS.includes(k)), 'unknown event kind')
    .optional(),
});
export type EventsQuery = z.infer<typeof EventsQuery>;

export const EventPage = page(SeyirEvent);
export type EventPage = z.infer<typeof EventPage>;

export const SessionPage = page(SessionSummary);
export type SessionPage = z.infer<typeof SessionPage>;

export const ProjectItem = z.object({
  id: z.string().min(1),
  name: z.string(),
  root: z.string(),
  firstSeen: ms,
  /** Last activity. */
  lastSeen: ms,
  openSessions: count,
});
export type ProjectItem = z.infer<typeof ProjectItem>;

export const ProjectList = z.object({ items: z.array(ProjectItem) });
export type ProjectList = z.infer<typeof ProjectList>;

export const ProjectDetail = ProjectItem.extend({
  /** Every session seen in this project, ended ones included. */
  sessions: count,
  agents: z.array(AgentKind),
  /**
   * The connection level of each of those agents (docs/03 §6). The level belongs to the agent's
   * settings file, not to the project, so every project of one agent shows the same level.
   */
  connection: z.array(z.object({ agent: AgentKind, level: z.number().int().min(0).max(3) })),
  /** The active plan in short; absent when the project has none (docs/18 §3). */
  plan: PlanBrief.optional(),
});
export type ProjectDetail = z.infer<typeof ProjectDetail>;

/** A calendar day, `YYYY-MM-DD`. */
export const Day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/);

/** gent: each agent's usage apart, the total over them (docs/16 §6). */
export const UsageBy = z.enum(['day', 'model', 'session', 'agent']);
export type UsageBy = z.infer<typeof UsageBy>;

export const UsageQuery = CommonQuery.extend({
  from: Day.optional(),
  to: Day.optional(),
  by: UsageBy.default('day'),
}).refine((q) => q.from === undefined || q.to === undefined || q.from <= q.to, {
  path: ['from'],
  message: 'from is after to',
});
export type UsageQuery = z.infer<typeof UsageQuery>;

export const UsageAmount = z.object({
  input: count,
  output: count,
  cacheRead: count,
  cacheWrite: count,
  /** input + output + cache write (docs/07 §4 rule 2). */
  totalTokens: count,
  /** Absent when a price is unknown; never a made-up zero. */
  costUsd: z.number().nonnegative().optional(),
  /** measured: every row from telemetry · estimated: some from the session log. */
  provenance: Provenance,
  /** measured: every cost came with its request · estimated: some from the price table · unknown: no cost. */
  costProvenance: Provenance,
});
export type UsageAmount = z.infer<typeof UsageAmount>;

export const UsageRow = UsageAmount.extend({
  /** The day, the model, the session id or the agent kind, after `by`. */
  key: z.string(),
});
export type UsageRow = z.infer<typeof UsageRow>;

export const UsageReport = z.object({
  projectId: z.string(),
  by: UsageBy,
  from: Day.optional(),
  to: Day.optional(),
  rows: z.array(UsageRow),
  total: UsageAmount,
});
export type UsageReport = z.infer<typeof UsageReport>;

export const LimitWindow = z.object({
  /** e.g. `five_hour`, `seven_day`. */
  kind: z.string(),
  usedPct: z.number().min(0),
  resetsAt: ms.optional(),
  measuredAt: ms,
  agent: AgentKind,
  /** The channel that measured it; absent for samples stored before it was recorded. */
  source: Channel.optional(),
  /** When the window runs out at the current pace (docs/09 §5). */
  forecast: LimitForecastReport,
});
export type LimitWindow = z.infer<typeof LimitWindow>;

export const LimitsReport = z.object({ windows: z.array(LimitWindow) });
export type LimitsReport = z.infer<typeof LimitsReport>;

export const ApiErrorCode = z.enum([
  'unauthorized',
  'forbidden-origin',
  'not-found',
  'invalid-request',
  'conflict',
  'outside-project',
  'file-hidden',
  'too-large',
  'unavailable',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCode>;

/** `application/problem+json` body (docs/04 §9). */
export const Problem = z.object({ code: ApiErrorCode, title: z.string(), detail: z.string().optional() });
export type Problem = z.infer<typeof Problem>;

/** `POST /api/v1/auth/code` (with the token): a one-time code for the browser's address. */
export const AuthCode = z.object({ code: z.string().min(1), expiresAt: ms });
export type AuthCode = z.infer<typeof AuthCode>;

/** `POST /api/v1/auth/exchange` (no token): the code, once, for the token. */
export const AuthExchange = z.object({ code: z.string().min(1).max(128) });
export type AuthExchange = z.infer<typeof AuthExchange>;

export const AuthToken = z.object({ token: z.string().min(1) });
export type AuthToken = z.infer<typeof AuthToken>;
