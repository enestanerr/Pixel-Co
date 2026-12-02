// Alerts as the API and the stream carry them (docs/09 §8, docs/18 §3, §5). The rules that raise
// and clear them live in `alerts/`; the workshop reads only this shape and the catalog.
import { z } from 'zod';
import { STUCK_KINDS } from '../forecast/stuck.ts';
import type { MessageKey } from '../i18n/index.ts';
import { BUDGET_WINDOWS, BudgetAction, BudgetKind, GuardRule } from './guard.ts';

const ms = z.number().int().nonnegative();

export const ALERT_RULES = [
  'U-01',
  'U-02',
  'U-03',
  'U-04',
  'U-05',
  'U-06',
  'U-07',
  'U-08',
  'U-09',
  'U-10',
  'U-11',
  'U-12',
] as const;
export const AlertRule = z.enum(ALERT_RULES);
export type AlertRule = z.infer<typeof AlertRule>;

export const AlertLevel = z.enum(['urgent', 'attention', 'info']);
export type AlertLevel = z.infer<typeof AlertLevel>;

/** Lower comes first in the attention strip. */
export const LEVEL_ORDER: Readonly<Record<AlertLevel, number>> = { urgent: 0, attention: 1, info: 2 };

export const Alert = z.object({
  /** Session, rule and episode: a new episode of the same rule gets a new id. */
  id: z.string().min(1),
  rule: AlertRule,
  level: AlertLevel,
  /** Empty for an alert of the whole account (U-04): it shows in every project. */
  projectId: z.string(),
  sessionId: z.string(),
  /** The alert belongs to the account, not to one session: the usage limit (docs/09 §5). */
  account: z.literal(true).optional(),
  /** When the condition began (the wait, the silence, the first risky command). */
  since: ms,
  raisedAt: ms,
  /** How many times the reason happened while the alert was open (risky commands, sensitive files). */
  count: z.number().int().positive(),
  /** The narrator key of what happened, for a risky command. */
  subject: z.custom<MessageKey>((v) => typeof v === 'string' && v.length > 0).optional(),
  /** A command or file name, filtered like every stored text. */
  detail: z.string().max(300).optional(),
  /**
   * U-08 only: the safety belt rule the last risky call matched (decision 0031). With it, `detail` is
   * that call's filtered target, the exact string `POST /api/v1/guard/allow` compares.
   */
  guardRule: GuardRule.optional(),
  /**
   * U-08 only: the call's target was cut to fit (`GuardHit.clipped`). An allowance names a whole target,
   * so none is offered for it: the engine would not apply it (decision 0031).
   */
  guardClipped: z.literal(true).optional(),
  /**
   * U-12 only: what the budget alert is about, so its sentence can name it: the threshold's kind (and
   * window), its action, and the share it reached (80 or 100). The 100 % alert of a `stop` threshold
   * is the one whose next request is stopped; only it offers "continue this once".
   */
  budget: z
    .object({
      kind: BudgetKind,
      action: BudgetAction,
      share: z.number().int().positive(),
      window: z.enum(BUDGET_WINDOWS).optional(),
    })
    .optional(),
  /** The channel that went quiet (U-11). */
  channel: z.enum(['hook', 'otel', 'statusline', 'mod', 'mcp']).optional(),
  /** The limit window (U-04, U-05): how full, and when it runs out at this pace. */
  limit: z
    .object({ kind: z.string().min(1), usedPct: z.number().min(0), hitsAt: ms.optional(), resetsAt: ms.optional() })
    .optional(),
  /** How full the context is, in percent (U-06). */
  contextPct: z.number().min(0).optional(),
  /** Which sign of being stuck, and how many times it came round (U-07); `detail` names the command or file. */
  stuck: z.object({ kind: z.enum(STUCK_KINDS), times: z.number().int().positive() }).optional(),
});
export type Alert = z.infer<typeof Alert>;

export const AlertList = z.object({ items: z.array(Alert) });
export type AlertList = z.infer<typeof AlertList>;

/**
 * How the operating system notification goes out: `loud` the first time, `silent` for a repeat
 * of the same reason (docs/09 §8: a repeat is never urgent twice), `none` for a quiet update.
 */
export const AlertNotify = z.enum(['loud', 'silent', 'none']);
export type AlertNotify = z.infer<typeof AlertNotify>;

/** Body of `POST /api/v1/demo`: nothing to choose yet. */
export const DemoRequest = z.object({}).strict();

/** Answer to `POST /api/v1/demo`: the session the recorded demo plays into. */
export const DemoStarted = z.object({ sessionId: z.string().min(1), projectId: z.string().min(1) });
export type DemoStarted = z.infer<typeof DemoStarted>;
