// Replay files (docs/19 §6): one JSON object per line, as the recorder writes them: when a body
// arrived, the intake path it arrived on and the body itself. Reading a file, pacing it and
// moving its recorded times to a new start are pure; sending belongs to the engine.
import { z } from 'zod';

export const ReplayLine = z.object({
  ts: z.number().int().nonnegative(),
  /** Only intake paths; a replay file cannot reach the API. */
  endpoint: z.string().regex(/^\/ingest\/[a-z0-9/-]{1,64}$/),
  contentType: z.string().max(100).optional(),
  body: z.unknown(),
});
export type ReplayLine = z.infer<typeof ReplayLine>;

export interface ParsedReplay {
  lines: ReplayLine[];
  /** 1-based numbers of the non-empty lines that are not replay lines. */
  invalid: number[];
}

export function parseReplay(text: string): ParsedReplay {
  const lines: ReplayLine[] = [];
  const invalid: number[] = [];
  const raw = text.split(/\r?\n/);
  for (let i = 0; i < raw.length; i++) {
    const row = raw[i]?.trim() ?? '';
    if (row === '') continue;
    let value: unknown;
    try {
      value = JSON.parse(row);
    } catch {
      invalid.push(i + 1);
      continue;
    }
    const parsed = ReplayLine.safeParse(value);
    if (parsed.success && parsed.data.body !== undefined) lines.push(parsed.data);
    else invalid.push(i + 1);
  }
  return { lines, invalid };
}

/** A speed that is not a positive number plays at recorded speed. */
const validSpeed = (speed: number): number => (Number.isFinite(speed) && speed > 0 ? speed : 1);

/** The wait before each line: the recorded gap divided by the speed, never negative. */
export function replayDelays(lines: readonly ReplayLine[], speed: number): number[] {
  const s = validSpeed(speed);
  return lines.map((line, i) => Math.max(0, line.ts - (lines[i - 1]?.ts ?? line.ts)) / s);
}

/** Moving a flow in time: recorded time `from` becomes `to`, and gaps shrink with the speed. */
export interface Retime {
  from: number;
  to: number;
  speed: number;
}

/** Where a recorded time lands in the replay. */
export function retime(ms: number, r: Retime): number {
  return Math.max(0, Math.round(r.to + (ms - r.from) / validSpeed(r.speed)));
}

const NANO_KEYS = new Set(['timeUnixNano', 'observedTimeUnixNano', 'startTimeUnixNano']);
/** Status line reset times are epoch seconds; they belong to the account, not to the flow. */
const SECOND_KEYS = new Set(['resets_at']);

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function dropServiceVersion(resourceLogs: unknown): unknown {
  if (!isRecord(resourceLogs) || !isRecord(resourceLogs.resource)) return resourceLogs;
  const { attributes } = resourceLogs.resource;
  if (!Array.isArray(attributes)) return resourceLogs;
  const kept = attributes.filter((a) => !(isRecord(a) && a.key === 'service.version'));
  return { ...resourceLogs, resource: { ...resourceLogs.resource, attributes: kept } };
}

/**
 * A replay is not the agent the person runs: the recorded agent version (the status line's
 * `version`, the OTLP resource's `service.version`) is taken out so the engine does not take it
 * for the installed one.
 */
export function withoutAgentVersion(line: ReplayLine): ReplayLine {
  const { body } = line;
  if (!isRecord(body)) return line;
  if (line.endpoint.endsWith('/statusline') && 'version' in body) {
    return { ...line, body: Object.fromEntries(Object.entries(body).filter(([k]) => k !== 'version')) };
  }
  if (line.endpoint.startsWith('/ingest/otlp/') && Array.isArray(body.resourceLogs)) {
    return { ...line, body: { ...body, resourceLogs: body.resourceLogs.map(dropServiceVersion) } };
  }
  return line;
}

/**
 * The line moved in time: its own time and the event times in its body (OTLP record and data
 * point times) land where `retime` puts them, so they keep pace with the hooks, which the
 * engine stamps on arrival. Status line reset times move by the same offset without shrinking.
 */
export function retimeLine(line: ReplayLine, r: Retime): ReplayLine {
  if (!Number.isFinite(r.from) || !Number.isFinite(r.to)) return line;
  if (r.from === r.to && validSpeed(r.speed) === 1) return line;
  return { ...line, ts: retime(line.ts, r), body: retimeBody(line.body, r, undefined) };
}

function retimeBody(value: unknown, r: Retime, key: string | undefined): unknown {
  if (Array.isArray(value)) return value.map((v) => retimeBody(v, r, undefined));
  if (value !== null && typeof value === 'object') {
    // fromEntries defines own properties, so a `__proto__` key in the file stays a plain key.
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, retimeBody(v, r, k)]));
  }
  if (key !== undefined && NANO_KEYS.has(key)) {
    if (typeof value === 'string' && /^\d{1,25}$/.test(value)) {
      const nanos = BigInt(value);
      const ms = Number(nanos / 1_000_000n);
      return String(BigInt(retime(ms, r)) * 1_000_000n + (nanos % 1_000_000n));
    }
    if (typeof value === 'number' && Number.isFinite(value)) return retime(value / 1e6, r) * 1e6;
  }
  if (key !== undefined && SECOND_KEYS.has(key) && typeof value === 'number' && Number.isFinite(value)) {
    return Math.max(0, value + Math.round((r.to - r.from) / 1000));
  }
  return value;
}
