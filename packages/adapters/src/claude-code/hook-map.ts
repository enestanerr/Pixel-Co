// Claude Code settings-hook payload -> normalized events.
// Field names follow https://code.claude.com/docs/en/hooks.md as read on 2026-11-20.
// The mapper never throws on unknown events or missing fields: an unknown event
// yields no events, a missing field yields a poorer event. See docs/06 §2.
import {
  classifyCommand,
  type Draft,
  isSensitivePath,
  MAX_TEST_OUTPUT,
  mergePlan,
  type PlanStep,
  parsePlanText,
  readTestSummary,
  redactClip,
  type TestSummary,
  type ToolCategory,
} from '@seyir/core';

import { type Json, num, obj, str } from '../json.ts';

const safe = (s: string | undefined, max: number): string | undefined =>
  s === undefined ? undefined : redactClip(s, max);

/** Longest path an event carries (docs/05 §2); a longer one keeps its end, where the file name is. */
export const MAX_EVENT_PATH = 1024;

/** A path cut from the front to `max` characters: the file name, which tells what it is, stays. */
export function clipPath(p: string, max: number): string {
  return p.length <= max ? p : `…${p.slice(p.length - (max - 1))}`;
}

const FILE_TOOLS: Record<string, ToolCategory> = {
  Read: 'read',
  Write: 'create',
  Edit: 'edit',
  NotebookEdit: 'edit',
  Glob: 'search',
  Grep: 'search',
  LSP: 'read',
};

export interface ToolView {
  category: ToolCategory;
  target?: string;
  paths: string[];
  /** A shell command: `category` is its command class. */
  shell?: true;
}

/** What a tool call touches, reduced to what is safe to store and useful to narrate. */
export function describeTool(tool: string, input: Json): ToolView {
  if (tool === 'Bash' || tool === 'PowerShell' || tool === 'Monitor') {
    const command = str(input.command) ?? '';
    return { category: classifyCommand(command).category, target: safe(command, 300), paths: [], shell: true };
  }
  const fileCategory = FILE_TOOLS[tool];
  if (fileCategory) {
    const raw = str(input.file_path) ?? str(input.notebook_path) ?? str(input.path);
    const path = raw === undefined ? undefined : clipPath(raw, MAX_EVENT_PATH);
    const pattern = str(input.pattern);
    return { category: fileCategory, target: path ?? pattern, paths: path ? [path] : [] };
  }
  if (tool === 'WebFetch') {
    let host = str(input.url);
    try {
      host = new URL(str(input.url) ?? '').host;
    } catch {
      /* keep the raw value */
    }
    return { category: 'web', target: host, paths: [] };
  }
  if (tool === 'WebSearch') return { category: 'web', target: safe(str(input.query), 120), paths: [] };
  // `Task` with a subagent type or a prompt is the subagent tool under its earlier name (docs/06);
  // TaskCreate, TaskUpdate and the like are the to-do list.
  const legacyAgent = tool === 'Task' && (str(input.subagent_type) !== undefined || str(input.prompt) !== undefined);
  if (tool === 'Agent' || tool === 'Workflow' || legacyAgent)
    return { category: 'delegate', target: safe(str(input.description) ?? str(input.subagent_type), 120), paths: [] };
  if (tool === 'ExitPlanMode' || tool === 'EnterPlanMode' || tool.startsWith('Task') || tool === 'TodoWrite')
    return { category: 'plan', paths: [] };
  if (tool === 'AskUserQuestion') return { category: 'ask', paths: [] };
  if (tool.startsWith('mcp__')) return { category: 'mcp', target: tool.split('__').slice(1).join(' · '), paths: [] };
  return { category: 'other', paths: [] };
}

/** The tool.started fields of a call; the target is filtered unless it is only a sensitive path. */
export function toolStartFields(
  tool: string,
  input: Json,
): { category: ToolCategory; paths: string[]; target?: string; shell?: true } {
  const view = describeTool(tool, input);
  // A sensitive path stays as it is so that the alert can name it, only shortened to what the
  // event carries: a longer one would be refused and the alert would never come (G3).
  const target =
    view.paths.some(isSensitivePath) && view.target !== undefined ? clipPath(view.target, 300) : safe(view.target, 300);
  return {
    category: view.category,
    paths: view.paths,
    ...(target ? { target } : {}),
    ...(view.shell ? { shell: true as const } : {}),
  };
}

/** The text a tool printed: Bash answers with stdout and stderr, other tools with a string. */
function outputOf(response: unknown): string | undefined {
  if (typeof response === 'string') return response;
  const r = obj(response);
  const parts = [str(r.stdout), str(r.stderr), str(r.output)].filter((x): x is string => x !== undefined);
  return parts.length > 0 ? parts.join('\n') : undefined;
}

const TEST_CLASSES = new Set(['cmd.test', 'cmd.run-script', 'cmd.run-task']);

// --- Test summaries (docs/10 §8.4) ---------------------------------------------------------------
// The summary lines of pytest, Jest, Vitest, Mocha, node:test, go test (verbose and gotestsum),
// cargo test and Playwright, read in one pass over the end of the output. Only the counts leave;
// a line is looked at only up to a bounded length, and no pattern can backtrack on it.

/** Colour and cursor codes some runners print even when piped. */
const ANSI = new RegExp(`${String.fromCharCode(27)}\\[[0-9;?]{0,16}[A-Za-z]`, 'g');
const MAX_SUMMARY_LINE = 400;
const MAX_COUNT_DIGITS = 9;

/** The `N word` items of `text` split by `sep`, summed by word; undefined when an item is anything else. */
function countItems(text: string, sep: string, skip?: (item: string) => boolean): Map<string, number> | undefined {
  const out = new Map<string, number>();
  for (const raw of text.split(sep)) {
    const item = raw.trim();
    if (item === '' || skip?.(item)) continue;
    let d = 0;
    while (d < item.length && d <= MAX_COUNT_DIGITS && item.charCodeAt(d) >= 48 && item.charCodeAt(d) <= 57) d++;
    if (d === 0 || d > MAX_COUNT_DIGITS || item[d] !== ' ') return undefined;
    const word = item.slice(d + 1).trim();
    if (word === '' || word.length > 24) return undefined;
    out.set(word, (out.get(word) ?? 0) + Number(item.slice(0, d)));
  }
  return out.size > 0 ? out : undefined;
}

const sum = (m: ReadonlyMap<string, number>, ...words: string[]): number =>
  words.reduce((s, w) => s + (m.get(w) ?? 0), 0);
const only = (m: ReadonlyMap<string, number>, words: ReadonlySet<string>): boolean =>
  [...m.keys()].every((w) => words.has(w));

const DURATION = /^\d{1,9}(?:\.\d{1,9})?s(?: \(\d{1,3}:\d{2}:\d{2}\))?$/;
const PYTEST_WORDS = new Set([
  'passed',
  'failed',
  'error',
  'errors',
  'skipped',
  'xfailed',
  'xpassed',
  'deselected',
  'warning',
  'warnings',
  'rerun',
]);
const PYTEST_RAN = ['passed', 'failed', 'error', 'errors', 'skipped', 'xfailed', 'xpassed'];

/** pytest: `==== 1 failed, 2 passed, 1 skipped in 0.31s ====`; errors count as failures. */
function pytestLine(line: string): TestSummary | undefined {
  let a = 0;
  let b = line.length;
  while (a < b && (line[a] === '=' || line[a] === ' ')) a++;
  while (b > a && (line[b - 1] === '=' || line[b - 1] === ' ')) b--;
  const body = line.slice(a, b);
  const at = body.lastIndexOf(' in ');
  if (at < 0 || !DURATION.test(body.slice(at + 4))) return undefined;
  const head = body.slice(0, at);
  if (head === 'no tests ran') return { passed: 0, failed: 0, total: 0 };
  const m = countItems(head, ',');
  if (!m || !only(m, PYTEST_WORDS) || !PYTEST_RAN.some((w) => m.has(w))) return undefined;
  const passed = sum(m, 'passed', 'xpassed');
  const failed = sum(m, 'failed', 'error', 'errors');
  return { passed, failed, total: passed + failed + sum(m, 'skipped', 'xfailed') };
}

const JEST_WORDS = new Set(['passed', 'failed', 'skipped', 'todo', 'pending', 'total']);

/** Jest: `Tests:       1 failed, 3 passed, 4 total`. */
function jestLine(line: string): TestSummary | undefined {
  const t = line.trim();
  if (!t.startsWith('Tests:')) return undefined;
  const m = countItems(t.slice(6), ',');
  if (!m?.has('total') || !only(m, JEST_WORDS)) return undefined;
  return { passed: sum(m, 'passed'), failed: sum(m, 'failed'), total: sum(m, 'total') };
}

const VITEST_WORDS = new Set(['passed', 'failed', 'skipped', 'todo', 'expected fail']);

/** Vitest: `Tests  2 failed | 370 passed (372)`. */
function vitestLine(line: string): TestSummary | undefined {
  const t = line.trim();
  if (!t.startsWith('Tests ') || !t.endsWith(')')) return undefined;
  const open = t.lastIndexOf('(');
  const total = open < 0 ? '' : t.slice(open + 1, -1);
  if (!/^\d{1,9}$/.test(total)) return undefined;
  const m = countItems(t.slice(6, open), '|');
  if (!m || !only(m, VITEST_WORDS)) return undefined;
  return { passed: sum(m, 'passed'), failed: sum(m, 'failed'), total: Number(total) };
}

const CARGO_WORDS = new Set(['passed', 'failed', 'ignored', 'measured', 'filtered out']);

/** cargo: `test result: ok. 3 passed; 0 failed; 1 ignored; 0 measured; 0 filtered out; finished in 0.00s`. */
function cargoLine(line: string): Map<string, number> | undefined {
  const t = line.trim();
  if (!t.startsWith('test result: ')) return undefined;
  const dot = t.indexOf('. ', 13);
  if (dot < 0 || dot > 24) return undefined;
  const m = countItems(t.slice(dot + 2), ';', (item) => item.startsWith('finished in '));
  return m && only(m, CARGO_WORDS) ? m : undefined;
}

const GOTESTSUM_WORDS = new Set(['tests', 'skipped', 'failure', 'failures', 'error', 'errors']);

/** gotestsum: `DONE 12 tests, 1 skipped, 2 failures in 0.512s`. */
function gotestsumLine(line: string): TestSummary | undefined {
  const t = line.trim();
  if (!t.startsWith('DONE ')) return undefined;
  const at = t.lastIndexOf(' in ');
  if (at < 0 || !DURATION.test(t.slice(at + 4))) return undefined;
  const m = countItems(t.slice(5, at), ',');
  if (!m?.has('tests') || !only(m, GOTESTSUM_WORDS)) return undefined;
  const failed = sum(m, 'failure', 'failures', 'error', 'errors');
  const passed = sum(m, 'tests') - failed - sum(m, 'skipped');
  return passed < 0 ? undefined : { passed, failed, total: sum(m, 'tests') };
}

const NODE_WORDS = new Set(['tests', 'suites', 'pass', 'fail', 'cancelled', 'skipped', 'todo', 'duration_ms']);

/** One field of node:test's closing lines: `ℹ tests 5` (spec reporter) or `# tests 5` (TAP). */
function nodeField(line: string): [string, number] | undefined {
  const t = line.trim();
  if (!t.startsWith('ℹ ') && !t.startsWith('# ')) return undefined;
  const rest = t.slice(2);
  const sp = rest.indexOf(' ');
  const word = sp < 0 ? '' : rest.slice(0, sp);
  const value = sp < 0 ? '' : rest.slice(sp + 1);
  if (!NODE_WORDS.has(word) || !/^\d{1,9}(?:\.\d{1,9})?$/.test(value)) return undefined;
  return [word, Number(value)];
}

/** Playwright's closing block: `  1 failed`, the failed tests' names under it, `  5 passed (3.2s)`. */
const PLAYWRIGHT_LINE = /^ {2}(\d{1,9}) (failed|flaky|skipped|did not run|interrupted|passed)( \([^()]{1,24}\))?$/;
const MOCHA_PASSING = /^ {0,8}(\d{1,9}) passing \(/;
const MOCHA_MORE = /^ {0,8}(\d{1,9}) (pending|failing) {0,8}$/;

const valid = (s: TestSummary): boolean =>
  [s.passed, s.failed, s.total].every((n) => Number.isInteger(n) && n >= 0 && n <= 999_999_999) &&
  s.total >= s.passed + s.failed;

/**
 * The counts of the last test summary in a test command's output, or undefined. Summaries that
 * take several lines (Mocha, node:test, go test -v, cargo's one line per test binary, Playwright's
 * block) are put together as the lines come; the one that ends last wins.
 */
export function readRunnerSummary(output: string): TestSummary | undefined {
  const text = output.length > MAX_TEST_OUTPUT ? output.slice(-MAX_TEST_OUTPUT) : output;
  const lines = text.split(/\r?\n/);
  let best: { summary: TestSummary; at: number } | undefined;
  const found = (summary: TestSummary | undefined, at: number): void => {
    if (summary && valid(summary) && (!best || at >= best.at)) best = { summary, at };
  };
  let mocha: { passed: number; failed: number; pending: number; until: number } | undefined;
  let node: Map<string, number> | undefined;
  let goVerbose = false;
  const go = { passed: 0, failed: 0, skipped: 0 };
  const cargo = { passed: 0, failed: 0, ignored: 0, seen: false };
  let pw: { counts: Map<string, number>; timed: boolean; named: boolean } | undefined;
  const closePlaywright = (at: number): void => {
    if (!pw) return;
    const c = pw.counts;
    if (pw.timed || (pw.named && sum(c, 'failed', 'flaky', 'interrupted') > 0)) {
      const passed = sum(c, 'passed', 'flaky');
      const failed = sum(c, 'failed', 'interrupted');
      found({ passed, failed, total: passed + failed + sum(c, 'skipped', 'did not run') }, at);
    }
    pw = undefined;
  };
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i] ?? '';
    if (line.length > MAX_SUMMARY_LINE * 4) line = '';
    const cr = line.lastIndexOf('\r');
    if (cr >= 0) line = line.slice(cr + 1);
    if (line.includes('\u001b')) line = line.replace(ANSI, '');
    if (line.length > MAX_SUMMARY_LINE) line = '';

    // Playwright: count lines and the indented names of failed tests between them.
    const p = PLAYWRIGHT_LINE.exec(line);
    if (p) {
      pw ??= { counts: new Map(), timed: false, named: false };
      pw.counts.set(p[2] ?? '', (pw.counts.get(p[2] ?? '') ?? 0) + Number(p[1]));
      if (p[2] === 'passed' && p[3]) pw.timed = true;
      if (pw.timed) closePlaywright(i);
      continue;
    }
    if (pw) {
      if (line.startsWith('    ')) {
        if (line.includes(' › ')) pw.named = true;
        continue;
      }
      if (line.trim() !== '') closePlaywright(i - 1);
    }

    found(pytestLine(line), i);
    found(jestLine(line), i);
    found(vitestLine(line), i);
    found(gotestsumLine(line), i);

    // Mocha: `  3 passing (12ms)`, then `  1 pending` and `  1 failing` on the next lines.
    const m = MOCHA_PASSING.exec(line);
    const more = m ? null : mocha && i <= mocha.until ? MOCHA_MORE.exec(line) : null;
    if (m) mocha = { passed: Number(m[1]), failed: 0, pending: 0, until: i + 3 };
    else if (mocha && more) {
      if (more[2] === 'pending') mocha.pending = Number(more[1]);
      else mocha.failed = Number(more[1]);
    }
    if (mocha && (m || more)) {
      const { passed, failed, pending } = mocha;
      found({ passed, failed, total: passed + failed + pending }, i);
    }

    const field = nodeField(line);
    if (field) {
      if (field[0] === 'tests') node = new Map();
      if (node) {
        node.set(field[0], field[1]);
        if (node.has('tests') && node.has('pass') && node.has('fail')) {
          const failed = sum(node, 'fail', 'cancelled');
          found({ passed: sum(node, 'pass'), failed, total: sum(node, 'tests') }, i);
        }
      }
    }

    if (line.startsWith('=== RUN ')) goVerbose = true;
    else if (goVerbose && line.startsWith('--- ')) {
      if (line.startsWith('--- PASS: ')) go.passed++;
      else if (line.startsWith('--- FAIL: ')) go.failed++;
      else if (line.startsWith('--- SKIP: ')) go.skipped++;
      const { passed, failed, skipped } = go;
      found({ passed, failed, total: passed + failed + skipped }, i);
    }

    const c = cargoLine(line);
    if (c) {
      cargo.passed += sum(c, 'passed');
      cargo.failed += sum(c, 'failed');
      cargo.ignored += sum(c, 'ignored');
      found({ passed: cargo.passed, failed: cargo.failed, total: cargo.passed + cargo.failed + cargo.ignored }, i);
    }
  }
  closePlaywright(lines.length - 1);
  return best?.summary;
}

/** A test run the command classes miss: `node --test`, `tsx --test`, `gotestsum`. */
function namesTestRun(command: string): boolean {
  let runtime = false;
  for (const w of command.slice(0, 2000).split(/\s+/)) {
    const base = w.slice(Math.max(w.lastIndexOf('/'), w.lastIndexOf('\\')) + 1).toLowerCase();
    if (base === 'gotestsum' || base === 'gotestsum.exe') return true;
    if (base === 'node' || base === 'node.exe' || base === 'tsx') runtime = true;
    else if (runtime && w === '--test') return true;
  }
  return false;
}

/** Test counts from a test command's output (docs/10 §8.4); the output itself is not kept. */
function testSummaryOf(tool: string, input: Json, output: string | undefined) {
  if (output === undefined || !describeTool(tool, input).shell) return undefined;
  const command = str(input.command) ?? '';
  if (!TEST_CLASSES.has(classifyCommand(command).key) && !namesTestRun(command)) return undefined;
  const summary = readRunnerSummary(output) ?? readTestSummary(output);
  return summary ? { testSummary: summary } : undefined;
}

/**
 * The steps of the plan plan mode had accepted (docs/09 §3.1): `ExitPlanMode` finishing means the
 * person said yes; a refused plan finishes with a failure and lists nothing. The text itself is
 * not kept, only the step titles read from it.
 */
function planModeSteps(tool: string, input: Json): PlanStep[] {
  if (tool !== 'ExitPlanMode') return [];
  const text = str(input.plan);
  return text ? mergePlan(parsePlanText(text)).steps : [];
}

function exitCodeOf(error: string | undefined): number | undefined {
  const m = /^Exit code (\d+)/.exec(error ?? '');
  return m ? Number(m[1]) : undefined;
}

export function mapClaudeCodeHook(payload: unknown): Draft[] {
  const p = obj(payload);
  const sessionId = str(p.session_id);
  const name = str(p.hook_event_name);
  if (!sessionId || !name) return [];
  const common = {
    sessionId,
    agent: 'claude-code' as const,
    channel: 'hook' as const,
    ...(str(p.agent_id) ? { agentId: str(p.agent_id) } : {}),
    ...(str(p.prompt_id) ? { promptId: str(p.prompt_id) } : {}),
  };
  const tool = str(p.tool_name) ?? 'unknown';
  const input = obj(p.tool_input);
  const toolUseId = str(p.tool_use_id);

  const subagentId = str(p.agent_id);
  const taskId = str(p.task_id);
  const toModel = str(p.to_model);

  switch (name) {
    case 'SessionStart': {
      const source = str(p.source);
      const known = ['startup', 'resume', 'clear', 'compact', 'fork'] as const;
      return [
        {
          ...common,
          kind: 'session.started',
          source: known.find((k) => k === source) ?? 'startup',
          cwd: str(p.cwd) ?? '',
          ...(str(p.model) ? { model: str(p.model) } : {}),
          ...(str(p.session_title) ? { title: str(p.session_title) } : {}),
          ...(str(p.transcript_path) ? { transcriptPath: str(p.transcript_path) } : {}),
        },
      ];
    }
    case 'SessionEnd':
      return [{ ...common, kind: 'session.ended', reason: str(p.reason) ?? 'other' }];
    case 'UserPromptSubmit': {
      const prompt = str(p.prompt) ?? '';
      return [{ ...common, kind: 'prompt.submitted', length: prompt.length, preview: safe(prompt, 200) ?? '' }];
    }
    case 'PreToolUse': {
      if (!toolUseId) return [];
      return [{ ...common, kind: 'tool.started', toolUseId, tool, ...toolStartFields(tool, input) }];
    }
    case 'PostToolUse': {
      if (!toolUseId) return [];
      const steps = planModeSteps(tool, input);
      return [
        {
          ...common,
          kind: 'tool.finished',
          toolUseId,
          tool,
          ok: true,
          interrupted: false,
          ...(num(p.duration_ms) !== undefined ? { durationMs: num(p.duration_ms) } : {}),
          ...testSummaryOf(tool, input, outputOf(p.tool_response)),
        },
        ...(steps.length > 0
          ? [{ ...common, kind: 'plan.reported' as const, source: 'plan-mode' as const, steps }]
          : []),
      ];
    }
    case 'PostToolUseFailure': {
      if (!toolUseId) return [];
      const error = str(p.error);
      const exitCode = exitCodeOf(error);
      return [
        {
          ...common,
          kind: 'tool.finished',
          toolUseId,
          tool,
          ok: false,
          interrupted: p.is_interrupt === true,
          ...(num(p.duration_ms) !== undefined ? { durationMs: num(p.duration_ms) } : {}),
          ...(exitCode !== undefined ? { exitCode } : {}),
          ...(error ? { errorPreview: safe(error, 400) } : {}),
          ...testSummaryOf(tool, input, error),
        },
      ];
    }
    case 'PermissionRequest': {
      const view = describeTool(tool, input);
      return [
        { ...common, kind: 'permission.requested', tool, ...(view.target ? { target: safe(view.target, 300) } : {}) },
      ];
    }
    case 'PermissionDenied':
      return [
        { ...common, kind: 'permission.denied', tool, ...(str(p.reason) ? { reason: safe(str(p.reason), 400) } : {}) },
      ];
    case 'Notification':
      return [
        {
          ...common,
          kind: 'notification',
          type: str(p.notification_type) ?? 'unknown',
          message: safe(str(p.message), 400) ?? '',
        },
      ];
    case 'SubagentStart':
      return subagentId
        ? [
            {
              ...common,
              kind: 'subagent.started',
              subagentId,
              ...(str(p.agent_type) ? { subagentType: str(p.agent_type) } : {}),
            },
          ]
        : [];
    case 'SubagentStop':
      return subagentId
        ? [
            {
              ...common,
              kind: 'subagent.stopped',
              subagentId,
              ...(str(p.agent_type) ? { subagentType: str(p.agent_type) } : {}),
              ...(str(p.last_assistant_message)
                ? { lastMessagePreview: safe(str(p.last_assistant_message), 400) }
                : {}),
            },
          ]
        : [];
    case 'TaskCreated':
    case 'TaskCompleted':
      return taskId
        ? [
            {
              ...common,
              kind: name === 'TaskCreated' ? 'task.created' : 'task.completed',
              taskId,
              subject: safe(str(p.task_subject), 200) ?? '',
            },
          ]
        : [];
    case 'Stop':
      return [
        {
          ...common,
          kind: 'turn.completed',
          backgroundTasks: Array.isArray(p.background_tasks) ? p.background_tasks.length : 0,
          ...(str(p.last_assistant_message) ? { lastMessagePreview: safe(str(p.last_assistant_message), 400) } : {}),
        },
      ];
    case 'StopFailure':
      return [
        {
          ...common,
          kind: 'turn.failed',
          error: str(p.error) ?? 'unknown',
          ...(str(p.error_details) ? { details: safe(str(p.error_details), 400) } : {}),
        },
      ];
    case 'PreCompact':
    case 'PostCompact':
      return [
        {
          ...common,
          kind: name === 'PreCompact' ? 'compact.started' : 'compact.finished',
          trigger: p.trigger === 'manual' ? 'manual' : 'auto',
        },
      ];
    case 'PostModelSwitch':
      return toModel
        ? [
            {
              ...common,
              kind: 'model.switched',
              to: toModel,
              ...(str(p.from_model) ? { from: str(p.from_model) } : {}),
            },
          ]
        : [];
    default:
      return [];
  }
}
