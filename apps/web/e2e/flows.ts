// Flows written by a test, in the replay format (docs/19 §6): one `{ts, endpoint, body}` line per
// request, hook bodies shaped like the recorded ones in fixtures/replays. Paths are under
// /Users/demo; nothing here comes from a real session.
import { writeFileSync } from 'node:fs';

const HOOKS = '/ingest/claude-code/hooks';
const STATUS_LINE = '/ingest/claude-code/statusline';

interface FlowLine {
  ts: number;
  endpoint: string;
  body: Record<string, unknown>;
}

export class FlowWriter {
  readonly sessionId: string;
  readonly cwd: string;
  private readonly lines: FlowLine[] = [];
  private ts: number;
  private tool = 0;

  /** `firstTool`: calls already written for this session, so a later flow's tool ids do not repeat. */
  constructor(sessionId: string, cwd: string, start = 1_795_176_000_000, firstTool = 0) {
    this.sessionId = sessionId;
    this.cwd = cwd;
    this.ts = start;
    this.tool = firstTool;
  }

  private hook(event: string, extra: Record<string, unknown>, stepMs: number): this {
    this.ts += stepMs;
    const folder = this.cwd.replace(/[^A-Za-z0-9]/g, '-');
    this.lines.push({
      ts: this.ts,
      endpoint: HOOKS,
      body: {
        session_id: this.sessionId,
        transcript_path: `/Users/demo/.claude/projects/${folder}/${this.sessionId}.jsonl`,
        cwd: this.cwd,
        permission_mode: 'default',
        hook_event_name: event,
        ...extra,
      },
    });
    return this;
  }

  start(): this {
    return this.hook('SessionStart', { source: 'startup', model: 'claude-sonnet-5-5' }, 0);
  }

  prompt(text: string, stepMs = 1000): this {
    return this.hook('UserPromptSubmit', { prompt: text }, stepMs);
  }

  /** A tool call that starts and finishes; `error` makes it fail. */
  call(
    name: string,
    input: Record<string, unknown>,
    opts: { response?: unknown; error?: string; stepMs?: number; tookMs?: number } = {},
  ): this {
    this.tool += 1;
    const id = `toolu_e2e_${String(this.tool).padStart(5, '0')}`;
    const took = opts.tookMs ?? 100;
    this.hook('PreToolUse', { tool_name: name, tool_input: input, tool_use_id: id }, opts.stepMs ?? 200);
    if (opts.error !== undefined) {
      return this.hook(
        'PostToolUseFailure',
        {
          tool_name: name,
          tool_input: input,
          tool_use_id: id,
          error: opts.error,
          is_interrupt: false,
          duration_ms: took,
        },
        took,
      );
    }
    return this.hook(
      'PostToolUse',
      { tool_name: name, tool_input: input, tool_response: opts.response ?? {}, tool_use_id: id, duration_ms: took },
      took,
    );
  }

  /** The agent asks the person to allow a tool call and waits for the answer. */
  permission(name: string, input: Record<string, unknown>, stepMs = 200): this {
    return this.hook('PermissionRequest', { tool_name: name, tool_input: input }, stepMs);
  }

  stop(message = 'Done.', stepMs = 500): this {
    return this.hook(
      'Stop',
      { stop_hook_active: false, last_assistant_message: message, background_tasks: [], session_crons: [] },
      stepMs,
    );
  }

  end(stepMs = 500): this {
    return this.hook('SessionEnd', { reason: 'prompt_input_exit' }, stepMs);
  }

  /** The agent puts an item on its to-do list: the `tasks` plan source (docs/09 §3). */
  task(id: string, subject: string, stepMs = 200): this {
    return this.hook('TaskCreated', { task_id: id, task_subject: subject }, stepMs);
  }

  /** …and marks it done. */
  taskDone(id: string, subject: string, stepMs = 200): this {
    return this.hook('TaskCompleted', { task_id: id, task_subject: subject }, stepMs);
  }

  /**
   * A status line reading with the account's limit windows: how full each is and when it resets,
   * in epoch seconds as the agent sends it (the replay moves it along with the flow).
   */
  statusLine(limits: Record<string, { usedPct: number; resetsAt: number }>, stepMs = 200): this {
    this.ts += stepMs;
    this.lines.push({
      ts: this.ts,
      endpoint: STATUS_LINE,
      body: {
        session_id: this.sessionId,
        cwd: this.cwd,
        model: { id: 'claude-sonnet-5-5', display_name: 'Sonnet' },
        context_window: { context_window_size: 200_000, used_percentage: 12 },
        rate_limits: Object.fromEntries(
          Object.entries(limits).map(([kind, w]) => [kind, { used_percentage: w.usedPct, resets_at: w.resetsAt }]),
        ),
      },
    });
    return this;
  }

  write(file: string): string {
    writeFileSync(file, `${this.lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
    return file;
  }
}
