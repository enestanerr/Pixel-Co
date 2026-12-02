// The text of a task drafted from findings as the agent gets it through `next_task` (docs/12 §7): the
// same frame as the person's draft (`findings/task.ts`), but every value the project wrote (a route, a
// table, a path, an evidence line) sits inside the data markers, so the agent reads the quotes as
// data. The person's draft keeps its backticks; this one is never shown in the workshop.
import {
  brand,
  catalogs,
  type Finding,
  format,
  type Lang,
  type MessageKey,
  TASK_FINDINGS_MAX,
  TASK_TEXT_MAX,
  t,
} from '@seyir/core';
import { clean, data } from '../mcp/data.ts';

/** A catalog sentence of the finding, its values inside the markers; undefined when the catalog lacks the key. */
function lookup(lang: Lang, key: string, f: Finding): string | undefined {
  const cat: Readonly<Record<string, string>> = catalogs[lang];
  const template = cat[key];
  if (template === undefined) return undefined;
  const params: Record<string, string | number> = { app: brand.name };
  for (const [name, value] of Object.entries(f.params ?? {}))
    params[name] = typeof value === 'string' ? data(value, 120) : value;
  return format(template, params);
}

const goalOf = (f: Finding, lang: Lang): string =>
  (f.fix ? lookup(lang, `${f.fix.taskTemplate}.goal`, f) : undefined) ?? lookup(lang, f.title, f) ?? f.rule;

const expectedOf = (f: Finding, lang: Lang): string =>
  (f.fix ? lookup(lang, `${f.fix.taskTemplate}.expected`, f) : undefined) ?? lookup(lang, f.title, f) ?? f.rule;

const frame = (lang: Lang, key: MessageKey, params?: Record<string, string | number>) => t(lang, key, params);

function evidenceLines(f: Finding, lang: Lang, max: number): string[] {
  if (f.evidence.length === 0) return [frame(lang, 'task.noEvidence')];
  const lines = [frame(lang, 'task.evidence')];
  for (const e of f.evidence.slice(0, max)) {
    const excerpt = clean(e.excerpt);
    lines.push(`- ${data(e.path)}:${e.line}${excerpt === '' ? '' : `  ${data(e.excerpt)}`}`);
  }
  if (f.evidence.length > max) lines.push(frame(lang, 'task.moreEvidence', { count: f.evidence.length - max }));
  return lines;
}

function build(list: readonly Finding[], lang: Lang, max: number): string {
  const out: string[] = [];
  if (list.length === 1) {
    const f = list[0] as Finding;
    out.push(frame(lang, 'task.goal', { goal: goalOf(f, lang) }), '');
    out.push(...evidenceLines(f, lang, max), '');
    out.push(frame(lang, 'task.expected', { expected: expectedOf(f, lang) }));
  } else {
    out.push(frame(lang, 'task.many', { count: list.length }));
    list.forEach((f, i) => {
      out.push('', frame(lang, 'task.item', { n: i + 1, goal: goalOf(f, lang) }));
      out.push(...evidenceLines(f, lang, max));
      out.push(frame(lang, 'task.expected', { expected: expectedOf(f, lang) }));
    });
    out.push('');
  }
  out.push(frame(lang, 'task.closing'));
  return out.join('\n');
}

/** The agent's text of these findings' task, at most `TASK_TEXT_MAX` characters: fewer evidence lines first. */
export function agentTaskText(findings: readonly Finding[], lang: Lang): string {
  const list = findings.slice(0, TASK_FINDINGS_MAX);
  if (list.length === 0) return '';
  for (let max = 10; max >= 0; max--) {
    const text = build(list, lang, max);
    if (text.length <= TASK_TEXT_MAX) return text;
  }
  // Each line is short; cutting at a line end keeps every marker closed.
  const text = build(list, lang, 0);
  return text.slice(0, text.lastIndexOf('\n', TASK_TEXT_MAX));
}
