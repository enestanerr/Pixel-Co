// Engine control routes the command line uses (docs/04 §5, decision 0009): stopping the running
// engine, and importing session logs inside it so the live session state sees them too.
import { z } from 'zod';
import { AgentKind } from '../events/schema.ts';

const count = z.number().int().nonnegative();

/** An absolute local path: `/…` or `C:\…`. A network or device path (`\\server\…`, `//server/…`,
 * `//?/UNC/…`, the NT form `/??/…`) is refused: reading it would open a connection to that server (İ-01). */
const absolute = z
  .string()
  .min(1)
  .max(4096)
  .regex(/^(\/(?![\\/]|\?\?[\\/])|[A-Za-z]:[\\/])/);

export const ImportRequest = z.object({ dir: absolute.optional() });
export type ImportRequest = z.infer<typeof ImportRequest>;

export const ImportUsage = z.object({
  model: z.string(),
  requests: count,
  inputTokens: count,
  outputTokens: count,
  cacheReadTokens: count,
  cacheWriteTokens: count,
});
export type ImportUsage = z.infer<typeof ImportUsage>;

export const ImportResult = z.object({
  /** The folder that was read. */
  dir: z.string(),
  files: count,
  unchanged: count,
  lines: count,
  recognized: count,
  /** Recognised share of the lines read; absent when no line was read. */
  rate: z.number().min(0).max(1).optional(),
  events: count,
  sessions: count,
  usage: z.array(ImportUsage),
  /** Files read whole that changed lately, files left out, files that could not be read (decision 0032 annex 10). */
  waiting: count.optional(),
  skipped: count.optional(),
  unreadable: count.optional(),
  /** Per agent that had files: how many, and the lines read and recognised. */
  agents: z
    .array(z.object({ agent: AgentKind, files: count, lines: count, recognized: count }))
    .max(16)
    .optional(),
});
export type ImportResult = z.infer<typeof ImportResult>;

export const EngineStopping = z.object({ stopping: z.literal(true) });
export type EngineStopping = z.infer<typeof EngineStopping>;
