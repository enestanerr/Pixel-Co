// Receivers (docs/18 §2). They answer at once and leave the body to the pipeline (İ-06):
// hooks and the status line always get 204, OTLP always gets 200 `{}`, whatever the body.
// Only a wrong token (401) or a foreign Host/Origin (403) is refused, before this point.
import {
  ADAPTERS,
  type AgentAdapter,
  checkClaudeCodeStatusLine,
  type HookChannel,
  mapClaudeCodeStatusLine,
  type OtlpChannel,
} from '@seyir/adapters';
import type { Draft, FormatCheck } from '@seyir/core';
import type { Context, Hono } from 'hono';
import type { FormatGuard } from '../health/guard.ts';
import type { Pipeline } from '../pipeline/pipeline.ts';
import { type PluginRoute, VIA_PLUGIN } from '../setup/heard.ts';
import { type BodyLimits, type BoundedBody, DEFAULT_LIMITS, readBounded, scalarFields } from './body.ts';
import { isJson } from './http.ts';

export interface IngestStats {
  hooks: number;
  otlpLogs: number;
  otlpMetrics: number;
  statusline: number;
  /** Body was not valid JSON. */
  badJson: number;
  /** Content-Type was not application/json; the body was ignored. */
  wrongType: number;
  /** Over the body limit: hooks are summarised, other bodies dropped. */
  tooLarge: number;
  /** Parsed but produced no event (unknown hook, empty export). */
  unmapped: number;
  errors: number;
}

export function emptyIngestStats(): IngestStats {
  return {
    hooks: 0,
    otlpLogs: 0,
    otlpMetrics: 0,
    statusline: 0,
    badJson: 0,
    wrongType: 0,
    tooLarge: 0,
    unmapped: 0,
    errors: 0,
  };
}

export interface IngestDeps {
  pipeline: Pipeline;
  stats: IngestStats;
  limits?: BodyLimits;
  /** The format guard (docs/06 §8); left out by tests that only exercise the receivers. */
  guard?: FormatGuard;
  /** Told when the plugin's own hooks (`?via=plugin`) reached the hook receiver (A9, setup level 3). */
  heard?: (route: PluginRoute) => void;
  /** Told of every mapped hook body, after its drafts went to the pipeline (Codex's live file, decision 0032 item 1). */
  hookSeen?: (adapter: AgentAdapter, payload: unknown) => void;
}

/** The request came from one of the plugin's own entries: `?via=plugin` (it passed the token already). */
export function viaPlugin(c: Context): boolean {
  return c.req.query('via') === VIA_PLUGIN;
}

/** Top-level hook fields kept when an oversized body is summarised (docs/04 §10). */
const HOOK_FIELDS = new Set([
  'hook_event_name',
  'session_id',
  'cwd',
  'permission_mode',
  'tool_name',
  'tool_use_id',
  'agent_id',
  'agent_type',
  'prompt_id',
  'duration_ms',
  'source',
  'reason',
  'model',
  'to_model',
  'task_id',
  'task_subject',
  'trigger',
  'notification_type',
  'transcript_path',
  'turn_id',
]);
/** Short tool input fields worth keeping in the summary; never the content or the command. */
const INPUT_FIELDS = new Set(['file_path', 'path', 'notebook_path', 'pattern', 'url']);

export function summarizeHook(body: BoundedBody): Record<string, unknown> {
  return { ...scalarFields([body.head, body.tail], HOOK_FIELDS), tool_input: scalarFields([body.head], INPUT_FIELDS) };
}

type Outcome = { json: unknown } | { skip: NonNullable<FormatCheck['invalid']> };

async function take(c: Context, deps: IngestDeps, summarize?: (b: BoundedBody) => unknown): Promise<Outcome> {
  const body = await readBounded(c.req.raw.body, deps.limits ?? DEFAULT_LIMITS);
  if (!isJson(c)) {
    deps.stats.wrongType++;
    return { skip: 'content-type' };
  }
  if (body.truncated) {
    deps.stats.tooLarge++;
    return summarize ? { json: summarize(body) } : { skip: 'size' };
  }
  try {
    return { json: JSON.parse(body.head) as unknown };
  } catch {
    deps.stats.badJson++;
    return { skip: 'json' };
  }
}

function submit(deps: IngestDeps, items: ReadonlyArray<{ draft: Draft; ts?: number }>): void {
  if (items.length === 0) deps.stats.unmapped++;
  else deps.pipeline.submit(items);
}

/** Runs a receiver and never lets an error reach the agent. */
function safely(deps: IngestDeps, run: (c: Context) => Promise<void>, answer: (c: Context) => Response) {
  return async (c: Context) => {
    try {
      await run(c);
    } catch {
      deps.stats.errors++;
    }
    return answer(c);
  };
}

/** OTLP signals an exporter posts under its base path; only logs are read. */
const OTLP_SIGNALS = ['logs', 'metrics', 'traces'] as const;

/** The base OTLP path of an adapter's telemetry: Claude Code keeps `/ingest/otlp` (decision 0032 item 3). */
const otlpRoutes = (a: AgentAdapter) =>
  a.otlp
    ? OTLP_SIGNALS.map((s) => `${a.otlp?.path}/v1/${s}`).filter(
        (p) => a.kind !== 'claude-code' || !p.endsWith('/traces'),
      )
    : [];

/** The intake paths (docs/18 §2); a replay sends only to these. */
export const INGEST_PATHS: ReadonlySet<string> = new Set([
  ...ADAPTERS.flatMap((a) => (a.hooks ? [a.hooks.path] : [])),
  '/ingest/claude-code/statusline',
  ...ADAPTERS.flatMap(otlpRoutes),
]);

const noContent = (c: Context) => c.body(null, 204);
const otlpOk = (c: Context) => c.json({}, 200);

/** The hook event a body names, for the installed-events filter; never logged. */
const eventOf = (json: unknown): unknown =>
  typeof json === 'object' && json !== null ? (json as { hook_event_name?: unknown }).hook_event_name : undefined;

function mountHooks(app: Hono, deps: IngestDeps, adapter: AgentAdapter, hooks: HookChannel): void {
  // Claude Code maps every event it knows, as before; any other agent only the events its setup
  // installs, so a prompt-carrying event that reaches the receiver anyway is dropped (decision 0032 item 5).
  const installed: ReadonlySet<unknown> | undefined =
    adapter.kind === 'claude-code' ? undefined : new Set(hooks.events);
  app.post(
    hooks.path,
    safely(
      deps,
      async (c) => {
        deps.stats.hooks++;
        if (adapter.kind === 'claude-code' && viaPlugin(c)) deps.heard?.('hooks');
        const got = await take(c, deps, summarizeHook);
        if (!('json' in got)) {
          deps.guard?.note('hook', { invalid: got.skip }, adapter.kind);
          return;
        }
        if (installed && !installed.has(eventOf(got.json))) {
          deps.stats.unmapped++;
          return;
        }
        deps.guard?.note('hook', hooks.check(got.json), adapter.kind);
        submit(
          deps,
          hooks.map(got.json).map((draft) => ({ draft })),
        );
        deps.hookSeen?.(adapter, got.json);
      },
      noContent,
    ),
  );
}

function mountOtlp(app: Hono, deps: IngestDeps, adapter: AgentAdapter, otlp: OtlpChannel): void {
  app.post(
    `${otlp.path}/v1/logs`,
    safely(
      deps,
      async (c) => {
        deps.stats.otlpLogs++;
        const got = await take(c, deps);
        if (!('json' in got)) {
          deps.guard?.note('otel', { invalid: got.skip }, adapter.kind);
          return;
        }
        const seen = otlp.checkLogs(got.json);
        deps.guard?.noteMany('otel', seen.checks, adapter.kind);
        if (seen.version) deps.guard?.seeVersion(adapter.kind, seen.version, 'otel');
        submit(deps, otlp.mapLogs(got.json));
      },
      otlpOk,
    ),
  );
  // Metrics and traces are not read (Claude Code's setup leaves metrics off, docs/06 §3.1; Gemini's
  // usage comes from its logs, decision 0032 item 3); a misconfigured exporter still gets success.
  for (const route of otlpRoutes(adapter).filter((r) => !r.endsWith('/v1/logs'))) {
    app.post(
      route,
      safely(
        deps,
        async (c) => {
          deps.stats.otlpMetrics++;
          await readBounded(c.req.raw.body, deps.limits ?? DEFAULT_LIMITS);
        },
        otlpOk,
      ),
    );
  }
}

export function mountIngest(app: Hono, deps: IngestDeps): void {
  for (const adapter of ADAPTERS) if (adapter.hooks) mountHooks(app, deps, adapter, adapter.hooks);

  app.post(
    '/ingest/claude-code/statusline',
    safely(
      deps,
      async (c) => {
        deps.stats.statusline++;
        const got = await take(c, deps);
        if (!('json' in got)) {
          deps.guard?.note('statusline', { invalid: got.skip });
          return;
        }
        const { version, ...check } = checkClaudeCodeStatusLine(got.json);
        deps.guard?.note('statusline', check);
        if (version) deps.guard?.seeVersion('claude-code', version, 'statusline');
        submit(
          deps,
          mapClaudeCodeStatusLine(got.json).map((draft) => ({ draft })),
        );
      },
      noContent,
    ),
  );

  for (const adapter of ADAPTERS) if (adapter.otlp) mountOtlp(app, deps, adapter, adapter.otlp);
}
