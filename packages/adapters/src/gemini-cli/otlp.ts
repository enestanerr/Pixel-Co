// Gemini CLI telemetry over OTLP http/json (decision 0032 items 3, 4). Event and attribute names
// follow docs/cli/telemetry.md of google-gemini/gemini-cli (main, read on 2026-11-22, R-43); with
// `otlpProtocol: "http"` the exporter is OpenTelemetry JS's http/json one, which adds `/v1/logs`.
// Only `gemini_cli.api_response` is read, and from it only the model, the token counts, the
// duration and the prompt's id. Records that carry the prompt (`gemini_cli.user_prompt`, the
// `prompt` attribute, the GenAI details event) are skipped whole: no value of theirs is read.
// The event name is looked for in the `event.name` attribute, then in the record's `eventName`,
// then in the body when the body is only a name; int64 values may come as text.
import { type Draft, type FormatCheck, safeName } from '@seyir/core';
import { anyValue } from '../claude-code/otlp.ts';
import { arr, obj } from '../json.ts';
import { geminiUsage, tokenCount } from './tokens.ts';

export const GEMINI_OTLP_PATH = '/ingest/gemini-cli/otlp';

const API_RESPONSE = 'gemini_cli.api_response';

/** Log events the telemetry page lists (R-43); any other name lowers the recognition rate only. */
const KNOWN_EVENTS: ReadonlySet<string> = new Set([
  'gemini_cli.config',
  'gemini_cli.user_prompt',
  'gemini_cli.tool_call',
  'gemini_cli.api_request',
  API_RESPONSE,
  'gemini_cli.api_error',
  'gemini_cli.hook_call',
  'gemini_cli.file_operation',
  'gemini_cli.conversation_finished',
  'gemini_cli.agent.start',
  'gemini_cli.agent.finish',
  'gen_ai.client.inference.operation.details',
]);

/** Attributes each event needs beyond `session.id`, as the mapper reads them. */
const REQUIRED: Readonly<Record<string, readonly string[]>> = {
  [API_RESPONSE]: ['model', 'input_token_count', 'output_token_count'],
};

type Attrs = Map<string, string | number | boolean>;

function attrs(list: unknown): Attrs {
  const out: Attrs = new Map();
  for (const kv of arr(list)) {
    const key = obj(kv).key;
    const value = anyValue(obj(kv).value);
    if (typeof key === 'string' && value !== undefined) out.set(key, value);
  }
  return out;
}

const s = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const n = (v: unknown): number | undefined => {
  const x = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : Number.NaN;
  return Number.isFinite(x) ? x : undefined;
};

/** A name, not a sentence: the body is read as the event name only when it looks like one. */
const EVENT_NAME = /^[a-z][a-z0-9_]*(\.[a-z0-9_]+)+$/;

function eventName(a: Attrs, rec: Record<string, unknown>): string | undefined {
  const fromBody = s(anyValue(rec.body));
  return (
    s(a.get('event.name')) ??
    s(rec.eventName) ??
    (fromBody !== undefined && EVENT_NAME.test(fromBody) ? fromBody : undefined)
  );
}

/** Ids and model names are short identifiers; anything else is not kept. */
const ID = /^[A-Za-z0-9_.:#@/+-]{1,160}$/;
const idOf = (v: unknown): string | undefined => {
  const x = s(v);
  return x !== undefined && ID.test(x) ? x : undefined;
};

function timeOf(a: Attrs, rec: Record<string, unknown>): number | undefined {
  const nano = n(rec.timeUnixNano) ?? n(rec.observedTimeUnixNano);
  if (nano) return Math.floor(nano / 1e6);
  const iso = s(a.get('event.timestamp'));
  const ms = iso === undefined ? Number.NaN : Date.parse(iso);
  return Number.isFinite(ms) && ms > 0 ? ms : undefined;
}

/** Each log record of an `ExportLogsServiceRequest` with the merged resource and record attributes. */
function* records(body: unknown): Generator<{ a: Attrs; rec: Record<string, unknown> }> {
  for (const rl of arr(obj(body).resourceLogs)) {
    const resource = attrs(obj(obj(rl).resource).attributes);
    for (const sl of arr(obj(rl).scopeLogs)) {
      for (const raw of arr(obj(sl).logRecords)) {
        const rec = obj(raw);
        yield { a: new Map([...resource, ...attrs(rec.attributes)]), rec };
      }
    }
  }
}

/** Maps one `ExportLogsServiceRequest` body: one `usage.request` per API response. */
export function mapGeminiLogs(body: unknown): { draft: Draft; ts?: number }[] {
  const out: { draft: Draft; ts?: number }[] = [];
  for (const { a, rec } of records(body)) {
    if (eventName(a, rec) !== API_RESPONSE) continue;
    const sessionId = idOf(a.get('session.id'));
    if (!sessionId) continue;
    const usage = geminiUsage({
      input: a.get('input_token_count'),
      output: a.get('output_token_count'),
      cached: a.get('cached_content_token_count'),
      thoughts: a.get('thoughts_token_count'),
      tool: a.get('tool_token_count'),
      total: a.get('total_token_count'),
    });
    if (!usage) continue;
    const ts = timeOf(a, rec);
    const duration = tokenCount(a.get('duration_ms'));
    const promptId = idOf(a.get('prompt_id'));
    out.push({
      ...(ts !== undefined ? { ts } : {}),
      draft: {
        sessionId,
        agent: 'gemini-cli',
        channel: 'otel',
        ...(promptId ? { promptId } : {}),
        kind: 'usage.request',
        model: idOf(a.get('model')) ?? 'unknown',
        ...usage,
        cacheWriteTokens: 0,
        ...(duration !== undefined ? { durationMs: duration } : {}),
      },
    });
  }
  return out;
}

/**
 * The format guard's view of one logs body: names only, no values. No version is given: the
 * resource's `service.version` is not documented as the agent's version.
 */
export function checkGeminiLogs(body: unknown): { checks: FormatCheck[]; version?: string } {
  const checks: FormatCheck[] = [];
  for (const { a, rec } of records(body)) {
    const raw = eventName(a, rec);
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
  return { checks };
}
