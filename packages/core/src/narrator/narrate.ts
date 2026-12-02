// The narrator (docs/08): one plain sentence per event, in either language, without a model.
// The same event always gives the same sentence (İ-11); wording lives in the catalogs.
import type { Tone } from '../api/feed.ts';
import type { Voice } from '../api/schemas.ts';
import { type ClassifyOptions, type CommandClass, classifyCommand } from '../classify/classify.ts';
import type { EventOf, SeyirEvent } from '../events/schema.ts';
import { catalogs, format, type Lang, type MessageKey, type MessageParams } from '../i18n/index.ts';
import type { LayerId } from '../map-model/model.ts';
import { redactClip, withoutControls, withoutInvisibles } from '../redact/redact.ts';
import { baseName, type FileRole, roleOf } from './roles.ts';

export interface Line {
  key: MessageKey;
  /** What is shown: the sentence, in the expert voice followed by ` · ` and the detail. */
  text: string;
  /** The sentence alone. */
  sentence: string;
  /** A path, command or name: opened on demand in the simple voice. */
  detail?: string;
  tone: Tone;
}

export interface NarrateOptions {
  lang: Lang;
  voice?: Voice;
  /** Looks a project task up (`npm run x`), when the caller can read the project. */
  task?: ClassifyOptions['task'];
  /**
   * The map's layer of the file an event names (the agent's path, as it came), when the project has
   * a map: asked before the path pattern (`roleOf`). Left out, or undefined for a path, the pattern
   * alone tells the file's role.
   */
  layerOf?: (path: string) => LayerId | undefined;
  /**
   * The title of a plan step by its id, as the plan the agent or the plan file reported gives it; the
   * feed fills it from the session's own plan reports. Left out, a finished step is told without it.
   */
  stepTitle?: (stepId: string) => string | undefined;
}

/** Characters of the agent's own words (a step title, a note) a line shows. */
export const AGENT_TEXT_MAX = 120;

const BREAKS = /[\n\r\u0085\u2028\u2029]+/g;

/**
 * The agent's words as a line shows them: data, never read as anything else. On one line, without
 * controls or invisible characters, filtered for secrets and clipped.
 */
export function agentWords(text: string, max = AGENT_TEXT_MAX): string {
  return redactClip(withoutInvisibles(withoutControls(text.replace(BREAKS, ' '))).trim(), max);
}

/** The catalog key, when there is one. */
export function messageKey(name: string): MessageKey | undefined {
  return Object.hasOwn(catalogs.tr, name) ? (name as MessageKey) : undefined;
}

export function sentence(key: MessageKey, lang: Lang, params?: MessageParams): string {
  return format(catalogs[lang][key], params);
}

export function makeLine(
  key: MessageKey,
  opts: NarrateOptions,
  tone: Tone,
  detail?: string,
  params?: MessageParams,
): Line {
  const s = sentence(key, opts.lang, params);
  const shown = detail !== undefined && detail.length > 0 ? detail : undefined;
  return {
    key,
    text: opts.voice === 'expert' && shown ? `${s} · ${shown}` : s,
    sentence: s,
    tone,
    ...(shown ? { detail: shown } : {}),
  };
}

/** Whether a tool start ran a shell command. The adapter marks it; events stored before the mark are
 * told apart by their category: a read or edit without a path (`cat`, `mkdir`) or a command class. */
export function isShell(e: EventOf<'tool.started'>): boolean {
  if (e.shell !== undefined) return e.shell;
  switch (e.category) {
    case 'read':
    case 'edit':
      return e.paths.length === 0 && e.target !== undefined;
    case 'search':
    case 'create':
    case 'web':
    case 'delegate':
    case 'plan':
    case 'ask':
    case 'mcp':
    case 'other':
      return false;
    default:
      return true;
  }
}

/** A tool start that went through a shell: its command, classified. */
export function shellClass(
  e: EventOf<'tool.started'>,
  opts: Pick<NarrateOptions, 'task'> = {},
): CommandClass | undefined {
  return isShell(e) ? classifyCommand(e.target ?? '', opts.task ? { task: opts.task } : {}) : undefined;
}

/** Why a turn stopped (StopFailure `error`, docs/06 §2): the cause a person can act on. */
const TURN_FAILURES: Readonly<Record<string, MessageKey>> = {
  rate_limit: 'narrator.turn.failed.rate_limit',
  authentication_failed: 'narrator.turn.failed.auth',
  billing_error: 'narrator.turn.failed.billing',
  max_output_tokens: 'narrator.turn.failed.too-long',
  overloaded: 'narrator.turn.failed.service',
  server_error: 'narrator.turn.failed.service',
};

const fileKey = (prefix: 'read' | 'edit', role: FileRole | undefined): MessageKey =>
  messageKey(`narrator.${prefix}.${role ?? 'default'}`) ??
  (prefix === 'read' ? 'narrator.read.default' : 'narrator.edit.default');

function toolLine(e: EventOf<'tool.started'>, opts: NarrateOptions): Line {
  const cmd = shellClass(e, opts);
  if (cmd) {
    if ((cmd.key === 'cmd.install' || cmd.key === 'cmd.install-app') && cmd.subject !== undefined) {
      const key = cmd.key === 'cmd.install' ? 'narrator.cmd.install.named' : 'narrator.cmd.install-app.named';
      return makeLine(key, opts, 'work', e.target, { subject: cmd.subject });
    }
    return makeLine(
      messageKey(`narrator.${cmd.key}`) ?? 'narrator.cmd.other',
      opts,
      cmd.risky ? 'risk' : 'work',
      e.target,
    );
  }
  const path = e.paths[0];
  const role = path === undefined ? undefined : roleOf(path, opts.layerOf?.(path));
  const name = path === undefined ? undefined : baseName(path);
  switch (e.category) {
    case 'search':
      return makeLine('narrator.search', opts, 'work', e.target);
    case 'edit':
      return makeLine(fileKey('edit', role), opts, role === 'env' ? 'risk' : 'work', name);
    case 'create': {
      const key = fileKey('edit', role);
      return makeLine(
        key === 'narrator.edit.default' ? 'narrator.create.default' : key,
        opts,
        role === 'env' ? 'risk' : 'work',
        name,
      );
    }
    case 'web':
      return makeLine(e.tool === 'WebSearch' ? 'narrator.web.search' : 'narrator.web.fetch', opts, 'work', e.target);
    case 'delegate':
      return makeLine('narrator.delegate', opts, 'work', e.target);
    case 'plan':
      return makeLine('narrator.plan', opts, 'work');
    case 'ask':
      return makeLine('narrator.ask', opts, 'wait');
    case 'mcp':
      return makeLine('narrator.mcp', opts, 'work', e.target);
    case 'other':
      return makeLine('narrator.other', opts, 'work', e.tool);
    default:
      // A file read, or a command class marked as no shell: told by the file it names.
      return makeLine(fileKey('read', role), opts, 'work', name ?? e.target);
  }
}

/** The failure line of a finished call, or nothing when it went well. */
export function failureLine(e: EventOf<'tool.finished'>, opts: NarrateOptions): Line | undefined {
  if (e.testSummary && e.testSummary.failed > 0) {
    const { passed, failed, total } = e.testSummary;
    const skipped = Math.max(0, total - passed - failed);
    const base = skipped > 0 ? 'narrator.tests.failed.skipped' : 'narrator.tests.failed';
    const key = (failed === 1 ? messageKey(`${base}.one`) : undefined) ?? base;
    return makeLine(key, opts, 'bad', e.errorPreview, { passed, failed, skipped });
  }
  if (e.ok) return undefined;
  if (e.interrupted) return makeLine('narrator.failed.interrupted', opts, 'bad');
  return e.exitCode === undefined
    ? makeLine('narrator.failed.default', opts, 'bad', e.errorPreview)
    : makeLine('narrator.failed.exit', opts, 'bad', e.errorPreview, { n: e.exitCode });
}

/** The agent's note by its level (docs/08 §4): its words are the line's, as data. */
const NOTE_KEYS = {
  note: 'narrator.note.note',
  decision: 'narrator.note.decision',
  risk: 'narrator.note.risk',
} as const satisfies Record<EventOf<'note.logged'>['level'], MessageKey>;
const NOTE_TONES = { note: 'info', decision: 'info', risk: 'risk' } as const satisfies Record<
  EventOf<'note.logged'>['level'],
  Tone
>;

/**
 * What the guard did (docs/08 §4, decision 0031 item 7): asked first, stopped a call, or stopped a
 * prompt at the budget. An event from before A11 carries no decision and was a stop.
 */
const GUARD_KEYS = {
  ask: 'narrator.guard.ask',
  deny: 'narrator.guard.deny',
  block: 'narrator.guard.block',
} as const satisfies Record<NonNullable<EventOf<'guard.blocked'>['decision']>, MessageKey>;

/** A step the agent reported done (docs/08 §4), by its title; its note, if any, is the detail. */
function stepLine(e: EventOf<'plan.step'>, opts: NarrateOptions): Line | undefined {
  if (e.status !== 'done') return undefined;
  const title = agentWords(opts.stepTitle?.(e.stepId) ?? '');
  const note = e.note === undefined ? '' : agentWords(e.note);
  if (title !== '') return makeLine('narrator.plan.step.done', opts, 'good', note || undefined, { title });
  return makeLine('narrator.plan.step.done.untitled', opts, 'good', note || agentWords(e.stepId));
}

/** One sentence for one event, or nothing for events that are not worth a line (docs/08 §4). */
export function narrate(e: SeyirEvent, opts: NarrateOptions): Line | undefined {
  switch (e.kind) {
    case 'tool.started':
      return toolLine(e, opts);
    case 'tool.finished':
      return failureLine(e, opts);
    case 'permission.requested':
      return makeLine('narrator.permission', opts, 'wait', e.target);
    case 'permission.denied':
      return makeLine('narrator.permission.denied', opts, 'info');
    case 'notification':
      return e.type === 'permission_prompt' ? makeLine('narrator.permission', opts, 'wait') : undefined;
    case 'turn.completed':
      return e.backgroundTasks > 0
        ? makeLine('narrator.turn.background', opts, 'wait')
        : makeLine('narrator.turn.completed', opts, 'good');
    case 'turn.failed':
      return makeLine(TURN_FAILURES[e.error] ?? 'narrator.turn.failed.default', opts, 'bad', e.details);
    case 'compact.started':
      return makeLine('narrator.compact', opts, 'info');
    case 'subagent.started':
      return makeLine('narrator.subagent.started', opts, 'work', e.subagentType);
    case 'subagent.stopped':
      return makeLine('narrator.subagent.stopped', opts, 'good', e.subagentType);
    case 'session.started':
      return makeLine('narrator.session.started', opts, 'info', e.model);
    case 'session.ended':
      return makeLine('narrator.session.ended', opts, 'info');
    case 'file.changed':
      // A connected tool's session (docs/16 §5): what the project's watcher saw, told by the file.
      return makeLine('narrator.fs.changed', opts, 'work', e.path);
    case 'plan.step':
      return stepLine(e, opts);
    case 'note.logged': {
      const text = agentWords(e.text);
      return text === '' ? undefined : makeLine(NOTE_KEYS[e.level], opts, NOTE_TONES[e.level], undefined, { text });
    }
    case 'guard.blocked':
      return makeLine(GUARD_KEYS[e.decision ?? 'deny'], opts, 'risk', e.target);
    default:
      return undefined;
  }
}
