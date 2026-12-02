// Pure parts of tools/record.ts (docs/19 §6): cleaning a recording (`--scrub`) and reducing
// it to field names and value types (`--shape`), plus comparing a recording's shape with the
// handmade fixtures. Values never appear in a shape.
import { redact } from '@seyir/core';

export interface RecordLine {
  ts: number;
  endpoint: string;
  contentType?: string;
  body: unknown;
}

// ---------------------------------------------------------------- scrub

export interface ScrubContext {
  /** Login name to replace with `demo`. */
  user?: string;
  /** Project folder names (from `cwd` values) to replace with `proje1`, `proje2`, … */
  projects: string[];
}

/** OTLP attribute keys whose values identify a person, an account or a machine. */
const PERSONAL_ATTRS = /^(user\.(email|id|account_uuid|account_id)|organization\.id|host\.(name|id)|os\.user)$/;
const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function lastSegment(p: string): string {
  const parts = p.split(/[\\/]+/).filter(Boolean);
  return parts.at(-1) ?? '';
}

/** Finds the project folders a recording mentions, so their names can be hidden. */
export function scrubContext(lines: readonly RecordLine[], user?: string): ScrubContext {
  const projects: string[] = [];
  const visit = (v: unknown, key?: string): void => {
    if (typeof v === 'string') {
      if ((key === 'cwd' || key === 'current_dir' || key === 'project_dir') && v.length > 0) {
        const name = lastSegment(v);
        if (name.length >= 3 && !projects.includes(name)) projects.push(name);
      }
      return;
    }
    if (Array.isArray(v)) for (const x of v) visit(x);
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) visit(x, k);
  };
  for (const l of lines) visit(l.body);
  return { ...(user ? { user } : {}), projects };
}

export function scrubText(text: string, ctx: ScrubContext): string {
  let out = text;
  ctx.projects.forEach((name, i) => {
    out = out.replace(new RegExp(escapeRegExp(name), 'g'), `proje${i + 1}`);
  });
  if (ctx.user && ctx.user.length >= 2) {
    // at the start of a word, with any letters after it: "Kerem'in", "Kerembe", "KEREM-PC"
    out = out.replace(new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRegExp(ctx.user)}\\p{L}*`, 'giu'), '$1demo');
  }
  out = out.replace(EMAIL, 'demo@example.com');
  return redact(out).text;
}

/**
 * Fields that carry what was typed, written or printed: a prompt, file text, tool output.
 * A cleaned recording keeps only their length; shapes need the type, never the text.
 */
const CONTENT_FIELDS = new Set([
  'prompt',
  'content',
  'old_string',
  'new_string',
  'new_source',
  'last_assistant_message',
  'compact_summary',
  'custom_instructions',
  'task_description',
  'stdout',
  'stderr',
  'output',
  'result',
  'text',
]);

export function scrubValue(value: unknown, ctx: ScrubContext, key?: string): unknown {
  if (typeof value === 'string') {
    return key !== undefined && CONTENT_FIELDS.has(key) ? `<${value.length} karakter>` : scrubText(value, ctx);
  }
  if (Array.isArray(value)) return value.map((v) => scrubValue(v, ctx, key));
  if (value && typeof value === 'object') {
    const o = value as Record<string, unknown>;
    // OTLP attribute: { key, value: { stringValue } }
    if (typeof o.key === 'string' && PERSONAL_ATTRS.test(o.key) && o.value && typeof o.value === 'object') {
      return { ...o, value: { stringValue: `demo-${o.key}` } };
    }
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) out[scrubText(k, ctx)] = scrubValue(v, ctx, k);
    return out;
  }
  return value;
}

export function scrubLines(lines: readonly RecordLine[], ctx: ScrubContext): RecordLine[] {
  return lines.map((l) => ({ ...l, body: scrubValue(l.body, ctx) }));
}

// ---------------------------------------------------------------- shape

export type Shape = string | { [key: string]: Shape } | { '[]': Shape };

/**
 * Names that look like field names. Anything else (a question used as a key, a free-form
 * map from an MCP tool, a log line) is data, and a shape shows it as `<anahtar>`.
 */
const SAFE_KEY = /^[A-Za-z_][A-Za-z0-9_.-]{0,48}$/;
export const safeKey = (k: string): string => (SAFE_KEY.test(k) ? k : '<anahtar>');
const SAFE_PATH = /^\/[A-Za-z0-9_./-]{0,64}$/;

export function shapeOf(v: unknown): Shape {
  if (v === null) return 'null';
  if (typeof v === 'string') return 'string';
  if (typeof v === 'boolean') return 'boolean';
  if (typeof v === 'number') return Number.isInteger(v) ? 'integer' : 'number';
  if (Array.isArray(v)) {
    const items = v.map(shapeOf);
    return { '[]': items.length === 0 ? 'empty' : items.reduce(mergeShapes) };
  }
  if (typeof v === 'object') {
    const out: Record<string, Shape> = {};
    for (const k of Object.keys(v as object).sort()) {
      const name = safeKey(k);
      const shape = shapeOf((v as Record<string, unknown>)[k]);
      const prev = out[name];
      out[name] = prev === undefined ? shape : mergeShapes(prev, shape);
    }
    return out;
  }
  return typeof v;
}

export function mergeShapes(a: Shape, b: Shape): Shape {
  if (typeof a === 'string' || typeof b === 'string') {
    if (a === b) return a;
    if (a === 'empty') return b;
    if (b === 'empty') return a;
    const parts = new Set([...flatTypes(a), ...flatTypes(b)]);
    return [...parts].sort().join('|');
  }
  const out: Record<string, Shape> = {};
  for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
    const x = (a as Record<string, Shape>)[k];
    const y = (b as Record<string, Shape>)[k];
    out[k] = x === undefined ? (y as Shape) : y === undefined ? x : mergeShapes(x, y);
  }
  return out;
}

function flatTypes(s: Shape): string[] {
  return typeof s === 'string' ? s.split('|') : ['object'];
}

interface OtlpAttr {
  key?: unknown;
  value?: unknown;
}

function attrKinds(attrs: unknown): Record<string, Shape> {
  const out: Record<string, Shape> = {};
  if (!Array.isArray(attrs)) return out;
  for (const a of attrs as OtlpAttr[]) {
    if (typeof a?.key !== 'string' || !a.value || typeof a.value !== 'object') continue;
    const kind =
      Object.keys(a.value as object)
        .sort()
        .join('|') || 'empty';
    const name = safeKey(a.key);
    const prev = out[name];
    out[name] = prev === undefined ? kind : mergeShapes(prev, kind);
  }
  return out;
}

/** The record's `event.name`; never its body, which may be any log line. */
function eventName(record: Record<string, unknown>): string {
  for (const a of (Array.isArray(record.attributes) ? record.attributes : []) as OtlpAttr[]) {
    const sv = (a?.value as { stringValue?: unknown } | undefined)?.stringValue;
    if (a?.key === 'event.name' && typeof sv === 'string') return safeKey(sv);
  }
  return '(unnamed)';
}

/** Groups: `hooks:<event>`, `otlp:<event>` (attribute name → value kind), `otlp:resource`, `statusline`. */
export function shapeLines(lines: readonly RecordLine[]): Record<string, Shape> {
  const groups: Record<string, Shape> = {};
  const add = (group: string, shape: Shape) => {
    const prev = groups[group];
    groups[group] = prev === undefined ? shape : mergeShapes(prev, shape);
  };
  for (const l of lines) {
    const body = l.body;
    if (l.endpoint.endsWith('/hooks') && body && typeof body === 'object') {
      const name = (body as { hook_event_name?: unknown }).hook_event_name;
      add(`hooks:${typeof name === 'string' ? safeKey(name) : '(unnamed)'}`, shapeOf(body));
    } else if (l.endpoint.endsWith('/v1/logs') && body && typeof body === 'object') {
      for (const rl of arrayAt(body, 'resourceLogs')) {
        add('otlp:resource', attrKinds((rl as { resource?: { attributes?: unknown } }).resource?.attributes));
        for (const sl of arrayAt(rl, 'scopeLogs')) {
          for (const rec of arrayAt(sl, 'logRecords')) {
            const r = rec as Record<string, unknown>;
            const { attributes, ...rest } = r;
            add(`otlp:${eventName(r)}`, { attributes: attrKinds(attributes), record: shapeOf(rest) });
          }
        }
      }
    } else if (l.endpoint.endsWith('/statusline')) {
      add('statusline', shapeOf(body));
    } else {
      add(`other:${SAFE_PATH.test(l.endpoint) ? l.endpoint : '<yol>'}`, shapeOf(body));
    }
  }
  const sorted: Record<string, Shape> = {};
  for (const k of Object.keys(groups).sort()) sorted[k] = groups[k] as Shape;
  return sorted;
}

function arrayAt(v: unknown, key: string): unknown[] {
  const x = v && typeof v === 'object' ? (v as Record<string, unknown>)[key] : undefined;
  return Array.isArray(x) ? x : [];
}

/** `group.path.to.field` → type, for comparing two shapes line by line. */
export function flatten(shapes: Record<string, Shape>): Map<string, string> {
  const out = new Map<string, string>();
  const walk = (prefix: string, s: Shape) => {
    if (typeof s === 'string') {
      out.set(prefix, s);
      return;
    }
    const entries = Object.entries(s);
    if (entries.length === 0) out.set(prefix, 'object');
    for (const [k, v] of entries) walk(`${prefix}.${k}`, v);
  };
  for (const [group, s] of Object.entries(shapes)) walk(group, s);
  return out;
}

export interface ShapeDiff {
  /** Only in the recording: the fixtures miss a field the agent sends. */
  added: string[];
  /** Only in the fixtures: a field the agent did not send (renamed or optional). */
  missing: string[];
  changed: string[];
  /** Groups (events) present on one side only. */
  groupsOnlyRecorded: string[];
  groupsOnlyFixtures: string[];
}

export function compareShapes(recorded: Record<string, Shape>, fixtures: Record<string, Shape>): ShapeDiff {
  const common = Object.keys(recorded).filter((g) => g in fixtures);
  const pick = (s: Record<string, Shape>) => Object.fromEntries(common.map((g) => [g, s[g] as Shape]));
  const a = flatten(pick(recorded));
  const b = flatten(pick(fixtures));
  const diff: ShapeDiff = {
    added: [],
    missing: [],
    changed: [],
    groupsOnlyRecorded: Object.keys(recorded).filter((g) => !(g in fixtures)),
    groupsOnlyFixtures: Object.keys(fixtures).filter((g) => !(g in recorded)),
  };
  for (const [k, t] of a) {
    const u = b.get(k);
    if (u === undefined) diff.added.push(`${k}: ${t}`);
    else if (u !== t) diff.changed.push(`${k}: ${u} -> ${t}`);
  }
  for (const [k, t] of b) if (!a.has(k)) diff.missing.push(`${k}: ${t}`);
  return diff;
}

// ---------------------------------------------------------------- settings to paste

/** Hook events the engine listens to (docs/06 §2.3). */
export const LISTENED_HOOKS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'TaskCreated',
  'TaskCompleted',
  'Stop',
  'StopFailure',
  'PreCompact',
  'PostCompact',
  'PostModelSwitch',
] as const;

/** Events whose matcher is the tool name; `*` takes every tool. */
const TOOL_HOOKS: ReadonlySet<string> = new Set([
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
]);

/** ASCII on purpose: Windows PowerShell 5.1 pipes decode native output with the console code page. */
export const TOKEN_PLACEHOLDER = '<belirtec>';

/**
 * The `env` and `hooks` blocks a person adds to their own user settings for a recording
 * session (docs/06 §2.1 and §3.1). The token is pasted by hand in place of the placeholder.
 */
export function recordingSettings(port: number, envPrefix: string): Record<string, unknown> {
  const tokenVar = `${envPrefix}TOKEN`;
  const handler = {
    type: 'http',
    url: `http://127.0.0.1:${port}/ingest/claude-code/hooks`,
    timeout: 2,
    headers: { Authorization: `Bearer $${tokenVar}` },
    allowedEnvVars: [tokenVar],
  };
  const hooks: Record<string, unknown> = {};
  for (const name of LISTENED_HOOKS) {
    hooks[name] = [{ ...(TOOL_HOOKS.has(name) ? { matcher: '*' } : {}), hooks: [handler] }];
  }
  return {
    env: {
      [tokenVar]: TOKEN_PLACEHOLDER,
      CLAUDE_CODE_ENABLE_TELEMETRY: '1',
      OTEL_LOGS_EXPORTER: 'otlp',
      OTEL_METRICS_EXPORTER: 'none',
      OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
      OTEL_EXPORTER_OTLP_ENDPOINT: `http://127.0.0.1:${port}/ingest/otlp`,
      OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer ${TOKEN_PLACEHOLDER}`,
      OTEL_LOGS_EXPORT_INTERVAL: '2000',
    },
    hooks,
  };
}

/** Valid JSON with one line per variable and per event, so each can be copied on its own. */
export function formatSettings(settings: Record<string, unknown>): string {
  const sections = Object.entries(settings).map(([key, value]) => {
    const rows = Object.entries(value as Record<string, unknown>).map(
      ([k, v]) => `    ${JSON.stringify(k)}: ${JSON.stringify(v)}`,
    );
    return `  ${JSON.stringify(key)}: {\n${rows.join(',\n')}\n  }`;
  });
  return `{\n${sections.join(',\n')}\n}`;
}
