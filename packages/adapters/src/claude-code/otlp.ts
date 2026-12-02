// OTLP/HTTP JSON log records -> normalized events.
// Claude Code exports events as log records when CLAUDE_CODE_ENABLE_TELEMETRY=1 and
// OTEL_LOGS_EXPORTER=otlp with OTEL_EXPORTER_OTLP_PROTOCOL=http/json.
// Event and attribute names follow https://code.claude.com/docs/en/monitoring-usage.md
// (2026-11-20). Attribute *encoding* (string vs int) is not documented, so every
// number is read from whichever AnyValue field is present. See docs/06 §3.
import { type Draft, type FormatCheck, redactClip, safeName } from '@seyir/core';

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Json) : {});
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** OTLP AnyValue -> JS value. int64 is a string in canonical OTLP JSON. */
export function anyValue(v: unknown): string | number | boolean | undefined {
  const a = obj(v);
  if (typeof a.stringValue === 'string') return a.stringValue;
  if (typeof a.boolValue === 'boolean') return a.boolValue;
  if (a.intValue !== undefined) return Number(a.intValue);
  if (a.doubleValue !== undefined) return Number(a.doubleValue);
  return undefined;
}

function attrs(list: unknown): Map<string, string | number | boolean> {
  const out = new Map<string, string | number | boolean>();
  for (const kv of arr(list)) {
    const key = obj(kv).key;
    const value = anyValue(obj(kv).value);
    if (typeof key === 'string' && value !== undefined) out.set(key, value);
  }
  return out;
}

const n = (v: unknown): number | undefined => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  return Number.isFinite(x) ? x : undefined;
};
const s = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);

/** The agent's own service name. Another program the agent starts may inherit the exporter
 * variables and send its logs here too; those are not the agent's events (docs/16 §3). */
export const CLAUDE_CODE_SERVICE = 'claude-code';
const otherService = (resource: Map<string, string | number | boolean>) => {
  const name = s(resource.get('service.name'));
  return name !== undefined && name !== CLAUDE_CODE_SERVICE;
};

/** `ts` is absent when the record carries no timestamp; the pipeline then uses its clock. */
export interface OtlpEvent {
  draft: Draft;
  ts?: number;
}

/** Maps one `ExportLogsServiceRequest` body. Unknown events are skipped. */
export function mapOtlpLogs(body: unknown): OtlpEvent[] {
  const out: OtlpEvent[] = [];
  for (const rl of arr(obj(body).resourceLogs)) {
    const resource = attrs(obj(obj(rl).resource).attributes);
    if (otherService(resource)) continue;
    for (const sl of arr(obj(rl).scopeLogs)) {
      for (const rec of arr(obj(sl).logRecords)) {
        const a = new Map([...resource, ...attrs(obj(rec).attributes)]);
        const name = (s(a.get('event.name')) ?? s(anyValue(obj(rec).body)) ?? '').replace(/^claude_code\./, '');
        const sessionId = s(a.get('session.id'));
        if (!sessionId) continue;
        const nano = n(obj(rec).timeUnixNano) ?? n(obj(rec).observedTimeUnixNano);
        const ts = nano ? Math.floor(nano / 1e6) : undefined;
        const common = {
          sessionId,
          agent: 'claude-code' as const,
          channel: 'otel' as const,
          ...(s(a.get('prompt.id')) ? { promptId: s(a.get('prompt.id')) } : {}),
          ...(s(a.get('agent_id')) ? { agentId: s(a.get('agent_id')) } : {}),
          ...(s(a.get('agent_id')) && s(a.get('parent_agent_id'))
            ? { parentAgentId: s(a.get('parent_agent_id')) }
            : {}),
        };
        if (name === 'api_request') {
          const source = s(a.get('query_source'));
          const micros = n(a.get('cost_usd_micros'));
          const cost = micros !== undefined ? micros / 1e6 : n(a.get('cost_usd'));
          out.push({
            ...(ts !== undefined ? { ts } : {}),
            draft: {
              ...common,
              kind: 'usage.request',
              model: s(a.get('model')) ?? 'unknown',
              inputTokens: n(a.get('input_tokens')) ?? 0,
              outputTokens: n(a.get('output_tokens')) ?? 0,
              cacheReadTokens: n(a.get('cache_read_tokens')) ?? 0,
              cacheWriteTokens: n(a.get('cache_creation_tokens')) ?? 0,
              ...(s(a.get('request_id')) ? { requestId: s(a.get('request_id')) } : {}),
              ...(cost !== undefined ? { costUsd: cost } : {}),
              ...(n(a.get('duration_ms')) !== undefined ? { durationMs: n(a.get('duration_ms')) } : {}),
              ...(source === 'main' || source === 'subagent' || source === 'auxiliary' ? { querySource: source } : {}),
            },
          });
        } else if (name === 'api_error') {
          const details = s(a.get('error'));
          out.push({
            ...(ts !== undefined ? { ts } : {}),
            draft: {
              ...common,
              kind: 'turn.failed',
              error: String(a.get('status_code') ?? 'api_error'),
              ...(details ? { details: redactClip(details, 400) } : {}),
            },
          });
        }
        // tool_result, tool_decision and user_prompt duplicate what hooks deliver with more
        // detail; the engine uses them only when no hook channel is connected (docs/06 §3.3).
      }
    }
  }
  return out;
}

/** Event names Claude Code exports as log records (monitoring-usage, 2026-11-20). */
const KNOWN_EVENTS: ReadonlySet<string> = new Set([
  'user_prompt',
  'tool_result',
  'api_request',
  'api_error',
  'tool_decision',
]);
/** Attributes each event needs beyond `session.id`, as the mapper reads them. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  api_request: ['model', 'input_tokens', 'output_tokens'],
};

export interface OtlpLogsCheck {
  /** One check per log record (docs/06 §8). */
  checks: FormatCheck[];
  /** `service.version` of the exporting resource, when present. */
  version?: string;
}

/** The format guard's view of one `ExportLogsServiceRequest` body: names only, no values. */
export function checkOtlpLogs(body: unknown): OtlpLogsCheck {
  const checks: FormatCheck[] = [];
  let version: string | undefined;
  for (const rl of arr(obj(body).resourceLogs)) {
    const resource = attrs(obj(obj(rl).resource).attributes);
    if (otherService(resource)) continue;
    const v = s(resource.get('service.version'));
    if (v !== undefined && /^[0-9A-Za-z.+-]{1,32}$/.test(v)) version = v;
    for (const sl of arr(obj(rl).scopeLogs)) {
      for (const rec of arr(obj(sl).logRecords)) {
        const a = new Map([...resource, ...attrs(obj(rec).attributes)]);
        const raw = (s(a.get('event.name')) ?? s(anyValue(obj(rec).body)))?.replace(/^claude_code\./, '');
        if (!raw) {
          checks.push({ missing: 'event.name' });
          continue;
        }
        const name = safeName(raw);
        if (!KNOWN_EVENTS.has(raw)) {
          checks.push({ name, unknown: true });
          continue;
        }
        const missing = ['session.id', ...(REQUIRED[raw] ?? [])].find((k) => a.get(k) === undefined);
        checks.push(missing ? { name, missing } : { name });
      }
    }
  }
  return { checks, ...(version ? { version } : {}) };
}
