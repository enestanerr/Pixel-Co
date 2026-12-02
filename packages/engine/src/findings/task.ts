// The task text of up to five findings (docs/11 §5, decision 0025): the goal, the evidence lines
// `- <path>:<line>  <excerpt>`, the expected result and the closing request, in the language asked
// for. The frame is the `task.*` catalog; each finding's goal and expected result are
// `<fix.taskTemplate>.goal` and `.expected`, or its title when its catalog has no such key. The
// text says what to do, not how, and is shown to the person to edit; nothing is sent from here.
// Everything the project wrote is quoted: the evidence lines, and each value a sentence names (a
// route, a table, a path, variable names) in backticks it cannot close, on the line of its sentence.
import {
  type AgentKind,
  brand,
  catalogs,
  type Finding,
  format,
  type Lang,
  type MessageKey,
  TASK_FINDINGS_MAX,
  TASK_TEXT_MAX,
  type TaskTarget,
  t,
  withoutControls,
} from '@seyir/core';
import { shown } from './checks.ts';

/** Line ends of every kind (with NEL and the Unicode line and paragraph separators) become a space. */
const BREAKS = /[\n\r\u0085\u2028\u2029]/g;

/** `text` on one line, without the characters a terminal or a text direction obeys. */
const one = (text: string): string => withoutControls(text.replace(BREAKS, ' ')).trim();

/** A method word before the route (`GET /notes`), as the endpoint items are named. */
const METHOD = /^[A-Z]{1,10} /;
/** What a route may show: letters, digits and the characters routes are written with. */
const NOT_ROUTE = /[^\p{L}\p{N}/_.:{}[\]*~%-]/gu;

/** An endpoint's name reduced to its method word and the route's own characters: no blank, no sentence. */
export function routeShown(value: string): string {
  const method = METHOD.exec(value)?.[0] ?? '';
  return method + value.slice(method.length).replace(NOT_ROUTE, '');
}

/** A value from the project as a sentence names it: on one line, in backticks it holds none of. */
export function quotedValue(key: string, value: string): string {
  const text = key === 'endpoint' ? routeShown(value) : value;
  return `\`${one(text.replaceAll('`', ''))}\``;
}

/** The finding's values as the task text shows them; numbers are the checks' own counts and stay bare. */
function shownParams(f: Finding): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const [key, value] of Object.entries(f.params ?? {}))
    out[key] = typeof value === 'string' ? quotedValue(key, value) : value;
  return out;
}

/** Whether a sentence of the finding names a value of the project. */
const namesValues = (f: Finding): boolean => Object.values(f.params ?? {}).some((v) => typeof v === 'string');

/** A catalog text, if the catalog has the key, filled with the finding's values. */
function lookup(lang: Lang, key: string, f: Finding): string | undefined {
  const cat: Readonly<Record<string, string>> = catalogs[lang];
  const template = cat[key];
  return template === undefined ? undefined : format(template, { ...shownParams(f), app: brand.name });
}

/** The finding's goal sentence; its title when its task has none. */
export function goalOf(f: Finding, lang: Lang): string {
  const own = f.fix ? lookup(lang, `${f.fix.taskTemplate}.goal`, f) : undefined;
  return own ?? lookup(lang, f.title, f) ?? f.title;
}

/** The finding's expected result; its title when its task has none. */
export function expectedOf(f: Finding, lang: Lang): string {
  const own = f.fix ? lookup(lang, `${f.fix.taskTemplate}.expected`, f) : undefined;
  return own ?? lookup(lang, f.title, f) ?? f.title;
}

const frame = (lang: Lang, key: MessageKey, params?: Record<string, string | number>) => t(lang, key, params);

/** The evidence lines of one finding, the first `max` of them. */
function evidenceLines(f: Finding, lang: Lang, max: number): string[] {
  if (f.evidence.length === 0) return [frame(lang, 'task.noEvidence')];
  const lines = [frame(lang, 'task.evidence')];
  for (const e of f.evidence.slice(0, max)) {
    const excerpt = shown(one(e.excerpt));
    lines.push(`- ${one(e.path)}:${e.line}${excerpt === '' ? '' : `  ${excerpt}`}`);
  }
  if (f.evidence.length > max) lines.push(frame(lang, 'task.moreEvidence', { count: f.evidence.length - max }));
  return lines;
}

function build(list: readonly Finding[], lang: Lang, max: number): string {
  const quoted = list.some((f) => f.evidence.length > 0 || namesValues(f));
  const out: string[] = [];
  if (list.length === 1) {
    const f = list[0] as Finding;
    out.push(frame(lang, 'task.goal', { goal: one(goalOf(f, lang)) }), '');
    out.push(...evidenceLines(f, lang, max), '');
    out.push(frame(lang, 'task.expected', { expected: one(expectedOf(f, lang)) }));
  } else {
    out.push(frame(lang, 'task.many', { count: list.length }));
    list.forEach((f, i) => {
      out.push('', frame(lang, 'task.item', { n: i + 1, goal: one(goalOf(f, lang)) }));
      out.push(...evidenceLines(f, lang, max));
      out.push(frame(lang, 'task.expected', { expected: one(expectedOf(f, lang)) }));
    });
    out.push('');
  }
  if (quoted) out.push(frame(lang, 'task.quoted'));
  out.push(frame(lang, 'task.closing'));
  return withoutControls(out.join('\n'));
}

/**
 * The task text of these findings (at most `TASK_FINDINGS_MAX`, in the order given), at most
 * `TASK_TEXT_MAX` characters: past it, fewer evidence lines per finding, then the text is clipped.
 */
export function taskText(findings: readonly Finding[], lang: Lang): string {
  const list = findings.slice(0, TASK_FINDINGS_MAX);
  if (list.length === 0) return '';
  for (let max = 10; max >= 0; max--) {
    const text = build(list, lang, max);
    if (text.length <= TASK_TEXT_MAX) return text;
  }
  const text = build(list, lang, 0);
  return `${text.slice(0, TASK_TEXT_MAX - 1)}…`;
}

/** Where a task text can be written for the person to send: each agent's prompt box, from its adapter. */
export type PromptLinks = Partial<Record<AgentKind, { prefix: string; maxLength: number }>>;

/** The prompt boxes of the agents seen in the project, in the order given. */
export function targetsFor(agents: readonly AgentKind[], links: PromptLinks): TaskTarget[] {
  const out: TaskTarget[] = [];
  for (const agent of new Set(agents)) {
    const link = links[agent];
    if (link) out.push({ agent, kind: 'vscode-prompt', prefix: link.prefix, maxLength: link.maxLength });
  }
  return out;
}
