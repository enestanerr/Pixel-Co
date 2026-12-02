// One-off writer for fixtures/replays/*.jsonl. Every value below is chosen by hand; this file
// only spells the boilerplate (transcript path, OTLP envelope) the same way on every line.
import fs from 'node:fs';
import path from 'node:path';

const T0 = 1_795_176_000_000; // 2026-11-20T12:00:00Z
const OUT = process.argv[2];
const HOOKS = '/ingest/claude-code/hooks';
const STATUS = '/ingest/claude-code/statusline';
const LOGS = '/ingest/otlp/v1/logs';

function flow(sessionId, cwd, model) {
  const slug = cwd.replaceAll('/', '-');
  const transcript = `/Users/demo/.claude/projects/${slug}/${sessionId}.jsonl`;
  const lines = [];
  const at = (s) => T0 + Math.round(s * 1000);
  const base = (event, extra) => ({
    session_id: sessionId,
    transcript_path: transcript,
    cwd,
    ...(event === 'SessionStart' || event === 'SessionEnd' ? {} : { permission_mode: 'default' }),
    hook_event_name: event,
    ...extra,
  });
  return {
    lines,
    hook(s, event, extra = {}) {
      lines.push({ ts: at(s), endpoint: HOOKS, body: base(event, extra) });
    },
    api(s, promptId, r) {
      const nano = `${BigInt(at(s)) * 1_000_000n}`;
      const attr = (key, value) => ({ key, value });
      const str = (v) => ({ stringValue: v });
      const int = (v) => ({ intValue: String(v) });
      const attributes = [
        attr('event.name', str('api_request')),
        attr('event.timestamp', str(new Date(at(s)).toISOString())),
        attr('session.id', str(sessionId)),
        attr('prompt.id', str(promptId)),
        attr('model', str(r.model ?? model)),
        attr('cost_usd', { doubleValue: r.micros / 1e6 }),
        attr('cost_usd_micros', int(r.micros)),
        attr('duration_ms', int(r.ms)),
        attr('input_tokens', int(r.input)),
        attr('output_tokens', int(r.output)),
        attr('cache_read_tokens', int(r.cacheRead)),
        attr('cache_creation_tokens', int(r.cacheWrite)),
        attr('request_id', str(r.id)),
        attr('query_source', str(r.source ?? 'main')),
        ...(r.agentId ? [attr('agent_id', str(r.agentId))] : []),
      ];
      lines.push({
        ts: at(s),
        endpoint: LOGS,
        contentType: 'application/json',
        body: {
          resourceLogs: [
            {
              resource: {
                attributes: [attr('service.name', str('claude-code')), attr('service.version', str('2.1.329'))],
              },
              scopeLogs: [
                {
                  scope: { name: 'com.anthropic.claude_code.events', version: '2.1.329' },
                  logRecords: [
                    {
                      timeUnixNano: nano,
                      observedTimeUnixNano: nano,
                      severityNumber: 9,
                      severityText: 'INFO',
                      body: str('claude_code.api_request'),
                      attributes,
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
    },
    status(s, promptId, v) {
      lines.push({
        ts: at(s),
        endpoint: STATUS,
        body: {
          cwd,
          session_id: sessionId,
          prompt_id: promptId,
          transcript_path: transcript,
          model: { id: model, display_name: v.display },
          workspace: { current_dir: cwd, project_dir: cwd, added_dirs: [] },
          version: '2.1.329',
          output_style: { name: 'default' },
          cost: {
            total_cost_usd: v.cost,
            total_duration_ms: Math.round(s * 1000),
            total_api_duration_ms: v.apiMs,
            total_lines_added: v.added,
            total_lines_removed: v.removed,
          },
          context_window: {
            total_input_tokens: v.input,
            total_output_tokens: v.output,
            context_window_size: 200000,
            used_percentage: v.pct,
            remaining_percentage: 100 - v.pct,
            current_usage: v.current,
          },
          exceeds_200k_tokens: false,
          fast_mode: false,
          effort: { level: 'high' },
          thinking: { enabled: true },
          rate_limits: {
            five_hour: { used_percentage: v.fiveHour, resets_at: 1795190400 },
            seven_day: { used_percentage: v.sevenDay, resets_at: 1795622400 },
          },
        },
      });
    },
  };
}

// ---------------------------------------------------------------- 1. a short feature turn
{
  const S = '7d1e2f30-0001-4a5b-8c6d-000000000001';
  const P = '9b2c4d6e-0001-4f00-8a00-000000000001';
  const cwd = '/Users/demo/shop';
  const f = flow(S, cwd, 'claude-opus-5-5');
  const orders = `${cwd}/src/api/routes/orders.py`;
  const test = `${cwd}/tests/test_orders_filter.py`;
  f.hook(0, 'SessionStart', { source: 'startup', model: 'claude-opus-5-5' });
  f.hook(2, 'UserPromptSubmit', { prompt: 'Add a date filter to the orders list' });
  f.api(6, P, {
    id: 'req_demo_0101',
    micros: 21000,
    ms: 3800,
    input: 1500,
    output: 220,
    cacheRead: 12000,
    cacheWrite: 3000,
  });
  f.hook(6.5, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: orders }, tool_use_id: 'toolu_demo_0101' });
  f.hook(6.6, 'PostToolUse', {
    tool_name: 'Read',
    tool_input: { file_path: orders },
    tool_response: { type: 'text', file: { filePath: orders, numLines: 84 } },
    tool_use_id: 'toolu_demo_0101',
    duration_ms: 40,
  });
  const edit = {
    file_path: orders,
    old_string: 'def list_orders(db):',
    new_string: 'def list_orders(db, since=None):',
    replace_all: false,
  };
  f.hook(9, 'PreToolUse', { tool_name: 'Edit', tool_input: edit, tool_use_id: 'toolu_demo_0102' });
  f.hook(9.1, 'PostToolUse', {
    tool_name: 'Edit',
    tool_input: edit,
    tool_response: { filePath: orders, userModified: false },
    tool_use_id: 'toolu_demo_0102',
    duration_ms: 15,
  });
  f.api(14, P, {
    id: 'req_demo_0102',
    micros: 33500,
    ms: 4600,
    input: 900,
    output: 610,
    cacheRead: 18000,
    cacheWrite: 1200,
  });
  const write = {
    file_path: test,
    content: 'def test_since_filter(client):\n    assert client.get("/orders?since=2026-11-01").ok\n',
  };
  f.hook(15, 'PreToolUse', { tool_name: 'Write', tool_input: write, tool_use_id: 'toolu_demo_0103' });
  f.hook(15.1, 'PostToolUse', {
    tool_name: 'Write',
    tool_input: write,
    tool_response: { filePath: test, type: 'create' },
    tool_use_id: 'toolu_demo_0103',
    duration_ms: 9,
  });
  const bash = { command: 'pytest tests/test_orders_filter.py', description: 'Run the new tests' };
  f.hook(20, 'PreToolUse', { tool_name: 'Bash', tool_input: bash, tool_use_id: 'toolu_demo_0104' });
  f.hook(22.3, 'PostToolUse', {
    tool_name: 'Bash',
    tool_input: bash,
    tool_response: { stdout: '3 passed in 0.41s', stderr: '', interrupted: false },
    tool_use_id: 'toolu_demo_0104',
    duration_ms: 2300,
  });
  f.api(24, P, {
    id: 'req_demo_0103',
    micros: 19800,
    ms: 2100,
    input: 700,
    output: 380,
    cacheRead: 21000,
    cacheWrite: 0,
  });
  f.status(25, P, {
    display: 'Opus',
    cost: 0.0743,
    apiMs: 10500,
    added: 24,
    removed: 3,
    input: 3100,
    output: 1210,
    pct: 13,
    current: { input_tokens: 700, output_tokens: 380, cache_creation_input_tokens: 0, cache_read_input_tokens: 21000 },
    fiveHour: 18,
    sevenDay: 32.5,
  });
  f.hook(26, 'Stop', {
    stop_hook_active: false,
    last_assistant_message: 'Added a since filter to list_orders and a test for it; the tests pass.',
    background_tasks: [],
    session_crons: [],
  });
  f.hook(40, 'SessionEnd', { reason: 'prompt_input_exit' });
  write1('ozellik-ekleme.jsonl', f.lines);
}

// ---------------------------------------------------------------- 2. a failure and its fix
{
  const S = '7d1e2f30-0002-4a5b-8c6d-000000000002';
  const P = '9b2c4d6e-0002-4f00-8a00-000000000002';
  const cwd = '/Users/demo/notes';
  const f = flow(S, cwd, 'claude-sonnet-5-5');
  const note = `${cwd}/src/note.ts`;
  const build = { command: 'npm run build', description: 'Build the project' };
  f.hook(0, 'SessionStart', { source: 'startup', model: 'claude-sonnet-5-5' });
  f.hook(3, 'UserPromptSubmit', { prompt: 'The build fails, please fix it' });
  f.api(7, P, {
    id: 'req_demo_0201',
    micros: 15000,
    ms: 3000,
    input: 1100,
    output: 180,
    cacheRead: 9000,
    cacheWrite: 2500,
  });
  f.hook(7.5, 'PreToolUse', { tool_name: 'Bash', tool_input: build, tool_use_id: 'toolu_demo_0201' });
  f.hook(12.6, 'PostToolUseFailure', {
    tool_name: 'Bash',
    tool_input: build,
    tool_use_id: 'toolu_demo_0201',
    error: "Exit code 2\nsrc/note.ts(14,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    is_interrupt: false,
    duration_ms: 5100,
  });
  f.api(16, P, {
    id: 'req_demo_0202',
    micros: 24000,
    ms: 3500,
    input: 800,
    output: 420,
    cacheRead: 14000,
    cacheWrite: 900,
  });
  f.hook(16.5, 'PreToolUse', { tool_name: 'Read', tool_input: { file_path: note }, tool_use_id: 'toolu_demo_0202' });
  f.hook(16.6, 'PostToolUse', {
    tool_name: 'Read',
    tool_input: { file_path: note },
    tool_response: { type: 'text', file: { filePath: note, numLines: 31 } },
    tool_use_id: 'toolu_demo_0202',
    duration_ms: 30,
  });
  const edit = {
    file_path: note,
    old_string: 'const count: number = input.value;',
    new_string: 'const count: number = Number(input.value);',
    replace_all: false,
  };
  f.hook(19, 'PreToolUse', { tool_name: 'Edit', tool_input: edit, tool_use_id: 'toolu_demo_0203' });
  f.hook(19.1, 'PostToolUse', {
    tool_name: 'Edit',
    tool_input: edit,
    tool_response: { filePath: note, userModified: false },
    tool_use_id: 'toolu_demo_0203',
    duration_ms: 12,
  });
  f.hook(20, 'PreToolUse', { tool_name: 'Bash', tool_input: build, tool_use_id: 'toolu_demo_0204' });
  f.hook(24.8, 'PostToolUse', {
    tool_name: 'Bash',
    tool_input: build,
    tool_response: { stdout: 'built in 4.6s', stderr: '', interrupted: false },
    tool_use_id: 'toolu_demo_0204',
    duration_ms: 4800,
  });
  f.api(27, P, {
    id: 'req_demo_0203',
    micros: 12000,
    ms: 1900,
    input: 600,
    output: 150,
    cacheRead: 16000,
    cacheWrite: 0,
  });
  f.hook(28, 'Stop', {
    stop_hook_active: false,
    last_assistant_message: 'The build passes now: note.ts converts the value to a number.',
    background_tasks: [],
    session_crons: [],
  });
  f.status(28.5, P, {
    display: 'Sonnet',
    cost: 0.051,
    apiMs: 8400,
    added: 1,
    removed: 1,
    input: 2500,
    output: 750,
    pct: 9,
    current: { input_tokens: 600, output_tokens: 150, cache_creation_input_tokens: 0, cache_read_input_tokens: 16000 },
    fiveHour: 19.5,
    sevenDay: 33,
  });
  write1('hata-duzeltme.jsonl', f.lines);
}

// ---------------------------------------------------------------- 3. a subagent and a permission wait
{
  const S = '7d1e2f30-0003-4a5b-8c6d-000000000003';
  const P = '9b2c4d6e-0003-4f00-8a00-000000000003';
  const A = 'a7c3e9f1';
  const cwd = '/Users/demo/shop';
  const f = flow(S, cwd, 'claude-opus-5-5');
  const pkg = `${cwd}/package.json`;
  const task = {
    description: 'Find unused dependencies',
    prompt: 'List the dependencies in package.json that no source file imports.',
    subagent_type: 'Explore',
  };
  const sub = { agent_id: A, agent_type: 'Explore' };
  f.hook(0, 'SessionStart', { source: 'startup', model: 'claude-opus-5-5' });
  f.hook(2, 'UserPromptSubmit', { prompt: 'Find unused dependencies and remove them' });
  f.api(6, P, {
    id: 'req_demo_0301',
    micros: 18000,
    ms: 3300,
    input: 1300,
    output: 260,
    cacheRead: 10000,
    cacheWrite: 2800,
  });
  f.hook(6.5, 'PreToolUse', { tool_name: 'Task', tool_input: task, tool_use_id: 'toolu_demo_0301' });
  f.hook(6.7, 'SubagentStart', sub);
  f.hook(8, 'PreToolUse', {
    tool_name: 'Read',
    tool_input: { file_path: pkg },
    tool_use_id: 'toolu_demo_0302',
    ...sub,
  });
  f.hook(8.1, 'PostToolUse', {
    tool_name: 'Read',
    tool_input: { file_path: pkg },
    tool_response: { type: 'text', file: { filePath: pkg, numLines: 40 } },
    tool_use_id: 'toolu_demo_0302',
    duration_ms: 25,
    ...sub,
  });
  const grep = { pattern: 'left-pad', path: `${cwd}/src`, output_mode: 'files_with_matches' };
  f.hook(9, 'PreToolUse', { tool_name: 'Grep', tool_input: grep, tool_use_id: 'toolu_demo_0303', ...sub });
  f.hook(9.4, 'PostToolUse', {
    tool_name: 'Grep',
    tool_input: grep,
    tool_response: { mode: 'files_with_matches', filenames: [], numFiles: 0 },
    tool_use_id: 'toolu_demo_0303',
    duration_ms: 380,
    ...sub,
  });
  f.api(12, P, {
    id: 'req_demo_0302',
    micros: 9000,
    ms: 2600,
    input: 2000,
    output: 300,
    cacheRead: 0,
    cacheWrite: 4000,
    source: 'subagent',
    agentId: A,
  });
  f.hook(12.5, 'SubagentStop', {
    stop_hook_active: false,
    ...sub,
    agent_transcript_path: `/Users/demo/.claude/projects/-Users-demo-shop/${S}/subagents/agent-${A}.jsonl`,
    last_assistant_message: 'left-pad is listed in package.json but no file imports it.',
    background_tasks: [],
    session_crons: [],
  });
  f.hook(12.6, 'PostToolUse', {
    tool_name: 'Task',
    tool_input: task,
    tool_response: {
      status: 'completed',
      content: [{ type: 'text', text: 'left-pad is listed in package.json but no file imports it.' }],
    },
    tool_use_id: 'toolu_demo_0301',
    duration_ms: 6100,
  });
  f.api(15, P, {
    id: 'req_demo_0303',
    micros: 16000,
    ms: 2800,
    input: 900,
    output: 240,
    cacheRead: 16000,
    cacheWrite: 600,
  });
  const bash = { command: 'npm uninstall left-pad', description: 'Remove the unused dependency' };
  f.hook(15.5, 'PreToolUse', { tool_name: 'Bash', tool_input: bash, tool_use_id: 'toolu_demo_0304' });
  f.hook(15.6, 'PermissionRequest', {
    tool_name: 'Bash',
    tool_input: bash,
    permission_suggestions: [
      {
        type: 'addRules',
        rules: [{ toolName: 'Bash', ruleContent: 'npm uninstall:*' }],
        behavior: 'allow',
        destination: 'localSettings',
      },
    ],
  });
  f.hook(15.7, 'Notification', {
    message: 'Claude needs your permission to use Bash',
    title: 'Permission needed',
    notification_type: 'permission_prompt',
  });
  f.hook(23.7, 'PostToolUse', {
    tool_name: 'Bash',
    tool_input: bash,
    tool_response: { stdout: 'removed 1 package in 1s', stderr: '', interrupted: false },
    tool_use_id: 'toolu_demo_0304',
    duration_ms: 1900,
  });
  f.api(26, P, {
    id: 'req_demo_0304',
    micros: 11000,
    ms: 1700,
    input: 500,
    output: 160,
    cacheRead: 18000,
    cacheWrite: 0,
  });
  f.hook(27, 'Stop', {
    stop_hook_active: false,
    last_assistant_message: 'Removed left-pad; nothing imported it.',
    background_tasks: [],
    session_crons: [],
  });
  f.status(27.5, P, {
    display: 'Opus',
    cost: 0.054,
    apiMs: 10400,
    added: 0,
    removed: 1,
    input: 4700,
    output: 960,
    pct: 15,
    current: { input_tokens: 500, output_tokens: 160, cache_creation_input_tokens: 0, cache_read_input_tokens: 18000 },
    fiveHour: 21,
    sevenDay: 34,
  });
  f.hook(45, 'SessionEnd', { reason: 'prompt_input_exit' });
  write1('alt-ajan-izin.jsonl', f.lines);
}

function write1(name, lines) {
  fs.mkdirSync(OUT, { recursive: true });
  fs.writeFileSync(path.join(OUT, name), `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
  console.log(name, lines.length);
}
