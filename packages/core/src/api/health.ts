// `GET /api/v1/health` (docs/18 §3, docs/04 §11): the engine's own state: version, uptime, the
// last event on each channel, the queue, the store size and the format guard (docs/06 §8).
import { z } from 'zod';
import { AgentKind, Channel } from '../events/schema.ts';

const count = z.number().int().nonnegative();
const ms = z.number().int().nonnegative();

export const NameCount = z.object({ name: z.string(), count });
export type NameCount = z.infer<typeof NameCount>;

export const FormatChannel = z.object({
  channel: Channel,
  /** The agent, for any agent but Claude Code (decision 0032 annex 4); absent for Claude Code. */
  agent: AgentKind.optional(),
  /** Records since the engine started. */
  received: count,
  recognized: count,
  /** Records in the window the rate is taken over (the last 200). */
  window: count,
  /** Share of recognised records in the window; absent while the window is empty. */
  rate: z.number().min(0).max(1).optional(),
  /** The rate is under the threshold over a window large enough to judge. */
  low: z.boolean(),
  /** Event names the adapter did not know, most frequent first. */
  unknownNames: z.array(NameCount),
  /** Required fields found missing, as `event.field`, most frequent first. */
  missingFields: z.array(NameCount),
  /** Bodies that could not be read: `json`, `content-type`, `size`. */
  invalid: z.array(NameCount),
  lastRecordAt: ms.optional(),
});
export type FormatChannel = z.infer<typeof FormatChannel>;

export const AgentVersion = z.object({
  agent: AgentKind,
  version: z.string(),
  /** Where it was read: the status line `version` or the telemetry resource. */
  channel: Channel,
  seenAt: ms,
});
export type AgentVersion = z.infer<typeof AgentVersion>;

export const Health = z.object({
  version: z.string(),
  startedAt: ms,
  uptimeMs: ms,
  /** The newest event time per channel. */
  lastEventAt: z.record(z.string(), ms),
  queue: count,
  /** Events the queue had to drop since start (docs/05 §6); zero in normal use. */
  dropped: count,
  storeBytes: count,
  format: z.array(FormatChannel),
  agents: z.array(AgentVersion),
});
export type Health = z.infer<typeof Health>;
