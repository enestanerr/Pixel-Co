// group: ENT-KURULUM
// The level 1 change to the Claude Code user settings file (docs/06 §7.2, §7.3). The expected
// handler, variables and file texts are written out by hand from docs/06 §2.1 and §3.1.
import { brand, envVar } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import {
  CLAUDE_CODE_PLUGIN,
  defaultStatusCommand,
  inspectClaudeCodeSettings,
  planClaudeCodePluginSettings,
  planClaudeCodeSetup,
  planClaudeCodeUndo,
  pluginConfigInput,
  pluginInstallCommands,
  pluginUndoCommands,
  shellQuote,
  shellUnquote,
} from './setup.ts';

const TOKEN = 'tok-0123456789abcdef0123456789abcdef';
const PORT = 47318;

const HANDLER = {
  type: 'http',
  url: 'http://127.0.0.1:47318/ingest/claude-code/hooks',
  timeout: 2,
  headers: { Authorization: `Bearer $${envVar.token}` },
  allowedEnvVars: [envVar.token],
};

const EVENTS = [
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
];

const TELEMETRY = {
  CLAUDE_CODE_ENABLE_TELEMETRY: '1',
  OTEL_LOGS_EXPORTER: 'otlp',
  OTEL_METRICS_EXPORTER: 'none',
  OTEL_EXPORTER_OTLP_PROTOCOL: 'http/json',
  OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:47318/ingest/otlp',
  OTEL_EXPORTER_OTLP_HEADERS: `Authorization=Bearer ${TOKEN}`,
  OTEL_LOGS_EXPORT_INTERVAL: '2000',
};

const setup = (text: string | undefined, extra: Partial<Parameters<typeof planClaudeCodeSetup>[0]> = {}) =>
  planClaudeCodeSetup({ text, port: PORT, token: TOKEN, ...extra });
const keys = (notes: ReadonlyArray<{ key: string }>) => notes.map((n) => n.key);
// biome-ignore lint/suspicious/noExplicitAny: settings files are free-form JSON
const json = (text: string | undefined): any => JSON.parse(text ?? 'null');
const ours = (handlers: unknown[]) => handlers.filter((h) => JSON.stringify(h).includes('/ingest/claude-code/hooks'));

describe('[ENT-KURULUM] setup plan, level 1', () => {
  it('a missing file gets every listened hook, the token and the telemetry variables', () => {
    const plan = setup(undefined);
    expect(plan.changed).toBe(true);
    expect(plan.blocked).toBeUndefined();
    const after = json(plan.after);
    expect(Object.keys(after)).toEqual(['hooks', 'env']);
    expect(Object.keys(after.hooks)).toEqual(EVENTS);
    for (const event of EVENTS) expect(after.hooks[event]).toEqual([{ matcher: '*', hooks: [HANDLER] }]);
    expect(after.env).toEqual({ [envVar.token]: TOKEN, ...TELEMETRY });
    expect(plan.after?.startsWith('{\n  "hooks": {\n    "SessionStart": [')).toBe(true);
    expect(plan.after?.endsWith('}\n')).toBe(true);
    expect(keys(plan.summary)).toEqual([
      'setup.plan.hooks.add',
      'setup.plan.token.add',
      'setup.plan.telemetry.add',
      'setup.plan.restart',
    ]);
    expect(plan.summary[0]?.params).toEqual({ events: 18 });
    expect(plan.addedEnv).toEqual([envVar.token, ...Object.keys(TELEMETRY)]);
  });

  it('never writes content logs, a blocking hook or a decision (rejection examples)', () => {
    const text = setup(undefined, { statusLine: true }).after ?? '';
    for (const banned of ['OTEL_LOG_USER_PROMPTS', 'OTEL_LOG_TOOL_DETAILS', 'OTEL_LOG_RAW_API_BODIES', 'onFailure']) {
      expect(text).not.toContain(banned);
    }
    expect(text).not.toContain('permissionDecision');
    expect(text).not.toContain('0.0.0.0');
    expect(text).not.toContain('"timeout": 600');
  });

  it('a filled file keeps its keys, their order, its handlers, tabs and CRLF', () => {
    const filled = [
      '{',
      '\t"model": "opus",',
      '\t"hooks": {',
      '\t\t"PreToolUse": [',
      '\t\t\t{ "matcher": "Bash", "hooks": [{ "type": "command", "command": "./guard.sh" }] }',
      '\t\t]',
      '\t},',
      '\t"env": { "EDITOR": "vim" },',
      '\t"permissions": { "allow": ["Bash(npm test)"] }',
      '}',
      '',
    ].join('\r\n');
    const plan = setup(filled);
    const after = json(plan.after);
    expect(Object.keys(after)).toEqual(['model', 'hooks', 'env', 'permissions']);
    expect(Object.keys(after.hooks)).toEqual(['PreToolUse', ...EVENTS.filter((e) => e !== 'PreToolUse')]);
    expect(after.hooks.PreToolUse).toEqual([
      { matcher: 'Bash', hooks: [{ type: 'command', command: './guard.sh' }] },
      { matcher: '*', hooks: [HANDLER] },
    ]);
    expect(after.env).toEqual({ EDITOR: 'vim', [envVar.token]: TOKEN, ...TELEMETRY });
    expect(after.permissions).toEqual({ allow: ['Bash(npm test)'] });
    expect(plan.after).toContain('\r\n\t"model": "opus",\r\n');
    expect(plan.after?.replace(/\r\n/g, '')).not.toContain('\n');
    expect(plan.after?.endsWith('}\r\n')).toBe(true);
  });

  it('a variable that already holds another value is kept and telemetry is skipped', () => {
    const foreign = `${JSON.stringify(
      { env: { OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example.com:4318', OTEL_LOGS_EXPORTER: 'otlp' } },
      null,
      2,
    )}\n`;
    const plan = setup(foreign);
    const after = json(plan.after);
    expect(after.env).toEqual({
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example.com:4318',
      OTEL_LOGS_EXPORTER: 'otlp',
      [envVar.token]: TOKEN,
    });
    expect(Object.keys(after.hooks)).toEqual(EVENTS);
    expect(keys(plan.summary)).toEqual([
      'setup.plan.hooks.add',
      'setup.plan.token.add',
      'setup.plan.telemetry.conflict',
      'setup.plan.restart',
    ]);
    expect(plan.summary[2]?.params).toEqual({ names: 'OTEL_EXPORTER_OTLP_ENDPOINT' });
    expect(plan.addedEnv).toEqual([envVar.token]);
    expect(inspectClaudeCodeSettings(plan.after).telemetry).toBe('foreign');

    const off = setup('{ "env": { "CLAUDE_CODE_ENABLE_TELEMETRY": "0" } }\n');
    expect(json(off.after).env).toEqual({ CLAUDE_CODE_ENABLE_TELEMETRY: '0', [envVar.token]: TOKEN });
    expect(off.summary[2]?.params).toEqual({ names: 'CLAUDE_CODE_ENABLE_TELEMETRY' });
    expect(inspectClaudeCodeSettings(off.after).telemetry).toBe('off');
  });

  it('a file that is not JSON, or a known key of another shape, is not touched', () => {
    for (const bad of ['{ "a": 1, }', '// note\n{}', '{"a":', 'not json']) {
      const plan = setup(bad);
      expect(plan.after).toBeUndefined();
      expect(plan.changed).toBe(false);
      expect(plan.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
    }
    const shapes: Array<[string, string]> = [
      ['[]', 'settings'],
      ['null', 'settings'],
      ['{ "hooks": [] }', 'hooks'],
      ['{ "hooks": { "Stop": {} } }', 'hooks.Stop'],
      ['{ "env": "x" }', 'env'],
    ];
    for (const [text, field] of shapes) {
      const plan = setup(text);
      expect(plan.after).toBeUndefined();
      expect(plan.blocked).toEqual({ key: 'setup.blocked.shape', params: { field } });
    }
    // An empty file is an empty object; a byte order mark is read past.
    expect(json(setup('').after).env[envVar.token]).toBe(TOKEN);
    expect(json(setup('\ufeff{ "model": "opus" }\n').after).model).toBe('opus');
  });

  it('running it again changes nothing and leaves the text as it is', () => {
    const once = setup('{\n\t"model": "opus"\n}', { statusLine: true });
    const again = setup(once.after, { statusLine: true });
    expect(again.changed).toBe(false);
    expect(again.after).toBe(once.after);
    expect(keys(again.summary)).toEqual(['setup.plan.nothing']);
    expect(again.addedEnv).toEqual([]);
    // No trailing newline before, none after.
    expect(once.after?.endsWith('}')).toBe(true);
  });

  it('a new port moves our handlers and telemetry, without a second handler', () => {
    const first = setup(undefined).after;
    const moved = planClaudeCodeSetup({ text: first, port: 50000, token: TOKEN });
    expect(keys(moved.summary)).toEqual([
      'setup.plan.hooks.update',
      'setup.plan.telemetry.update',
      'setup.plan.restart',
    ]);
    expect(moved.summary[0]?.params).toEqual({ port: 50000 });
    const after = json(moved.after);
    for (const event of EVENTS) {
      const handlers = after.hooks[event].flatMap((g: { hooks: unknown[] }) => g.hooks);
      expect(ours(handlers)).toEqual([{ ...HANDLER, url: 'http://127.0.0.1:50000/ingest/claude-code/hooks' }]);
    }
    expect(after.env.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('http://127.0.0.1:50000/ingest/otlp');
    expect(moved.addedEnv).toEqual([]);
    expect(inspectClaudeCodeSettings(moved.after).hookPort).toBe(50000);
  });

  it('a new token replaces the old one in env and in the telemetry header', () => {
    const first = setup(undefined).after;
    const next = planClaudeCodeSetup({ text: first, port: PORT, token: 'tok-new' });
    expect(keys(next.summary)).toEqual([
      'setup.plan.token.update',
      'setup.plan.telemetry.update',
      'setup.plan.restart',
    ]);
    expect(json(next.after).env[envVar.token]).toBe('tok-new');
    expect(json(next.after).env.OTEL_EXPORTER_OTLP_HEADERS).toBe('Authorization=Bearer tok-new');
  });

  it('a handler whose url only looks like ours is not ours', () => {
    const text = JSON.stringify({
      hooks: {
        Stop: [
          'not a group',
          { hooks: [{ type: 'http', url: 'http://127.0.0.1:47318/ingest/claude-code/hooks/extra' }] },
        ],
      },
    });
    const after = json(setup(text).after);
    expect(after.hooks.Stop).toEqual([
      'not a group',
      { hooks: [{ type: 'http', url: 'http://127.0.0.1:47318/ingest/claude-code/hooks/extra' }] },
      { matcher: '*', hooks: [HANDLER] },
    ]);
  });
});

describe('[ENT-KURULUM] telemetry that would go elsewhere', () => {
  const ours = (extra: Record<string, string>) => `${JSON.stringify({ env: extra }, null, 2)}
`;

  it("a signal's own endpoint in the file is a conflict: no headers with our token are written", () => {
    const plan = setup(ours({ OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'https://collector.example.com/v1/logs' }));
    const env = json(plan.after).env;
    expect(env.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toBeUndefined();
    expect(env[envVar.token]).toBe(TOKEN);
    const conflict = plan.summary.find((n) => n.key === 'setup.plan.telemetry.conflict');
    expect(conflict?.params).toEqual({ names: 'OTEL_EXPORTER_OTLP_LOGS_ENDPOINT' });
  });

  it('the same variable inherited from the environment or set by managed settings is a conflict too', () => {
    const inherited = setup(undefined, { inheritedEnv: ['PATH', 'OTEL_EXPORTER_OTLP_LOGS_HEADERS'] });
    expect(json(inherited.after).env.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
    // The general variables in the environment are replaced by the file's: no conflict.
    const general = setup(undefined, { inheritedEnv: ['OTEL_EXPORTER_OTLP_ENDPOINT', 'OTEL_LOGS_EXPORTER'] });
    expect(json(general.after).env.OTEL_EXPORTER_OTLP_HEADERS).toBe(`Authorization=Bearer ${TOKEN}`);
    const managed = setup(undefined, {
      managed: ['{ "env": { "OTEL_EXPORTER_OTLP_ENDPOINT": "https://corp.example.com:4318" } }'],
    });
    const conflict = managed.summary.find((n) => n.key === 'setup.plan.telemetry.conflict');
    expect(conflict?.params).toEqual({ names: 'OTEL_EXPORTER_OTLP_ENDPOINT' });
    expect(json(managed.after).env.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
  });

  it('what is there now: our endpoint next to a signal endpoint is not ours in use', () => {
    const connected = setup(undefined).after ?? '';
    expect(inspectClaudeCodeSettings(connected).telemetry).toBe('on');
    const both = json(connected);
    both.env.OTEL_EXPORTER_OTLP_LOGS_ENDPOINT = 'https://collector.example.com/v1/logs';
    expect(inspectClaudeCodeSettings(JSON.stringify(both)).telemetry).toBe('foreign');
    expect(inspectClaudeCodeSettings(ours({ OTEL_EXPORTER_OTLP_TRACES_ENDPOINT: 'https://x.example' })).telemetry).toBe(
      'foreign',
    );
  });
});

describe('[ENT-KURULUM] status line', () => {
  it('the CLI run by node by absolute path (before the package exists) is ours too: wrap and undo work', () => {
    const ours = "'C:/Program Files/nodejs/node.exe' 'C:/Users/demo/tool/apps/cli/src/bin.ts' statusline";
    const text = '{\n  "statusLine": { "type": "command", "command": "echo hi" }\n}\n';
    const plan = setup(text, { statusLine: true, statusCommand: ours });
    expect(json(plan.after).statusLine.command).toBe(`${ours} --wrap 'echo hi'`);
    expect(inspectClaudeCodeSettings(plan.after).statusLine).toBe('wrapped');
    expect(json(planClaudeCodeUndo({ text: plan.after }).after).statusLine).toEqual({
      type: 'command',
      command: 'echo hi',
    });
    const fresh = setup(undefined, { statusLine: true, statusCommand: ours });
    expect(inspectClaudeCodeSettings(fresh.after).statusLine).toBe('on');
    // Setting it up again finds it in place.
    expect(setup(fresh.after, { statusLine: true, statusCommand: ours }).changed).toBe(false);
  });

  it('the CLI of the installed package is ours: it is not wrapped again and undo takes it out', () => {
    const ours = `'C:/Program Files/nodejs/node.exe' 'C:/Users/demo/AppData/Roaming/npm/node_modules/${brand.cli}/bin/cli.js' statusline`;
    const fresh = setup(undefined, { statusLine: true, statusCommand: ours });
    expect(inspectClaudeCodeSettings(fresh.after).statusLine).toBe('on');
    expect(setup(fresh.after, { statusLine: true, statusCommand: ours }).changed).toBe(false);
    expect(json(planClaudeCodeUndo({ text: fresh.after }).after).statusLine).toBeUndefined();
    const wrapped = setup('{ "statusLine": { "type": "command", "command": "echo hi" } }', {
      statusLine: true,
      statusCommand: ours,
    });
    expect(json(wrapped.after).statusLine.command).toBe(`${ours} --wrap 'echo hi'`);
    expect(inspectClaudeCodeSettings(wrapped.after).statusLine).toBe('wrapped');
  });

  it("another tool's own bin/cli.js is not ours: it is wrapped, and undo gives it back", () => {
    const theirs = "'/usr/bin/node' '/opt/other-tool/bin/cli.js' statusline";
    expect(
      inspectClaudeCodeSettings(JSON.stringify({ statusLine: { type: 'command', command: theirs } })).statusLine,
    ).toBe('foreign');
    const plan = setup(JSON.stringify({ statusLine: { type: 'command', command: theirs } }), { statusLine: true });
    expect(json(plan.after).statusLine.command).toBe(
      `${brand.cli} statusline --wrap '${theirs.replaceAll("'", "'\\''")}'`,
    );
    expect(json(planClaudeCodeUndo({ text: plan.after }).after).statusLine).toEqual({
      type: 'command',
      command: theirs,
    });
  });

  it('is left alone unless asked for', () => {
    const text = '{ "statusLine": { "type": "command", "command": "~/bin/line.sh" } }';
    const plan = setup(text);
    expect(json(plan.after).statusLine).toEqual({ type: 'command', command: '~/bin/line.sh' });
  });

  it('is added when there is none and removed by undo', () => {
    const plan = setup(undefined, { statusLine: true });
    expect(json(plan.after).statusLine).toEqual({ type: 'command', command: `${brand.cli} statusline` });
    expect(keys(plan.summary)).toContain('setup.plan.statusLine.add');
    expect(inspectClaudeCodeSettings(plan.after).statusLine).toBe('on');
    const undo = planClaudeCodeUndo({ text: plan.after, envNames: plan.addedEnv });
    expect(keys(undo.summary)).toContain('setup.undo.statusLine.remove');
    expect(undo.after).toBe('{}\n');
  });

  it("wraps the user's command once and gives it back exactly", () => {
    const command = `bash -c 'echo "$PWD"' && echo it's`;
    const text = JSON.stringify({ statusLine: { type: 'command', command, padding: 1 } }, null, 2);
    const plan = setup(text, { statusLine: true });
    const wrapped = `${brand.cli} statusline --wrap 'bash -c '\\''echo "$PWD"'\\'' && echo it'\\''s'`;
    expect(json(plan.after).statusLine).toEqual({ type: 'command', command: wrapped, padding: 1 });
    expect(keys(plan.summary)).toContain('setup.plan.statusLine.wrap');
    expect(inspectClaudeCodeSettings(plan.after).statusLine).toBe('wrapped');
    expect(setup(plan.after, { statusLine: true }).changed).toBe(false);
    const undo = planClaudeCodeUndo({ text: plan.after, envNames: plan.addedEnv });
    expect(json(undo.after)).toEqual({ statusLine: { type: 'command', command, padding: 1 } });
    expect(keys(undo.summary)).toContain('setup.undo.statusLine.restore');
  });

  it('ours written from another path moves to the path of now; the command it wraps stays byte for byte', () => {
    // node was updated since setup: the old path is gone and the line would stay empty (A4 audit, G4).
    const old = "'C:/Users/demo/.nvm/v24.1.0/node.exe' 'C:/Users/demo/tool/apps/cli/src/bin.ts' statusline";
    const now = "'C:/Program Files/nodejs/node.exe' 'C:/Users/demo/tool/apps/cli/src/bin.ts' statusline";
    // shellQuote(`bash -c 'echo "$PWD"'`), written out by hand.
    const tail = ` --wrap 'bash -c '\\''echo "$PWD"'\\'''`;
    const text = JSON.stringify({ statusLine: { type: 'command', command: `${old}${tail}`, padding: 1 } });
    const expected = { port: PORT, token: TOKEN, statusCommand: now };
    expect(keys(inspectClaudeCodeSettings(text, [], expected).warnings)).toContain('setup.warn.statusOld');
    const plan = setup(text, { statusLine: true, statusCommand: now });
    expect(json(plan.after).statusLine).toEqual({ type: 'command', command: `${now}${tail}`, padding: 1 });
    expect(keys(plan.summary)).toContain('setup.plan.statusLine.update');
    expect(inspectClaudeCodeSettings(plan.after).statusLine).toBe('wrapped');
    expect(keys(inspectClaudeCodeSettings(plan.after, [], expected).warnings)).not.toContain('setup.warn.statusOld');
    expect(setup(plan.after, { statusLine: true, statusCommand: now }).changed).toBe(false);
    // Undo still gives the person's own command back.
    expect(json(planClaudeCodeUndo({ text: plan.after }).after).statusLine).toEqual({
      type: 'command',
      command: `bash -c 'echo "$PWD"'`,
      padding: 1,
    });
    // Without the command of now there is nothing to compare: no warning.
    expect(keys(inspectClaudeCodeSettings(text, [], { port: PORT, token: TOKEN }).warnings)).not.toContain(
      'setup.warn.statusOld',
    );
  });

  it('is recognised under another path to the CLI; an unknown shape is not touched', () => {
    const elsewhere = { type: 'command', command: `node "C:/tools/${brand.cli}.js" statusline` };
    const text = JSON.stringify({ statusLine: elsewhere });
    expect(inspectClaudeCodeSettings(text).statusLine).toBe('on');
    expect(json(setup(text, { statusLine: true }).after).statusLine).toEqual(elsewhere);
    const odd = setup('{ "statusLine": "line.sh" }', { statusLine: true });
    expect(json(odd.after).statusLine).toBe('line.sh');
    expect(keys(odd.summary)).toContain('setup.plan.statusLine.unknown');
    expect(inspectClaudeCodeSettings('{ "statusLine": "line.sh" }').statusLine).toBe('foreign');
  });

  it('quotes for a POSIX shell and reads back only what it wrote', () => {
    for (const s of ['', 'plain', "it's", "''", 'a "b" $c `d`', "x'y'z"]) expect(shellUnquote(shellQuote(s))).toBe(s);
    expect(shellUnquote('unquoted')).toBeUndefined();
    expect(shellUnquote("'open")).toBeUndefined();
    expect(defaultStatusCommand()).toBe(`${brand.cli} statusline`);
  });
});

describe('[ENT-KURULUM] undo', () => {
  it("removes only what setup added, keeping the user's later edits", () => {
    const original = `${JSON.stringify(
      {
        model: 'opus',
        hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] },
        env: { EDITOR: 'vim', CLAUDE_CODE_ENABLE_TELEMETRY: '1' },
      },
      null,
      2,
    )}\n`;
    const plan = setup(original);
    expect(plan.addedEnv).toEqual([
      envVar.token,
      ...Object.keys(TELEMETRY).filter((n) => n !== 'CLAUDE_CODE_ENABLE_TELEMETRY'),
    ]);
    const edited = json(plan.after);
    edited.theme = 'dark';
    edited.env.LANG = 'tr_TR';
    edited.hooks.Stop[0].hooks.push({ type: 'command', command: 'notify' });
    edited.hooks.PostToolUse[0].hooks.push({ type: 'command', command: 'log' });
    const undo = planClaudeCodeUndo({ text: `${JSON.stringify(edited, null, 2)}\n`, envNames: plan.addedEnv });
    const after = json(undo.after);
    expect(after).toEqual({
      model: 'opus',
      hooks: {
        Stop: [
          {
            hooks: [
              { type: 'command', command: 'say done' },
              { type: 'command', command: 'notify' },
            ],
          },
        ],
        PostToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: 'log' }] }],
      },
      env: { EDITOR: 'vim', CLAUDE_CODE_ENABLE_TELEMETRY: '1', LANG: 'tr_TR' },
      theme: 'dark',
    });
    expect(Object.keys(after)).toEqual(['model', 'hooks', 'env', 'theme']);
    expect(keys(undo.summary)).toEqual(['setup.undo.hooks', 'setup.undo.env', 'setup.plan.restart']);
    expect(undo.summary[0]?.params).toEqual({ count: 18 });
    expect(undo.removedEnv).toEqual(plan.addedEnv);
  });

  it('without a record, removes the token and our telemetry; a collector moved elsewhere stays without our token', () => {
    const plain = setup(undefined).after;
    expect(planClaudeCodeUndo({ text: plain }).after).toBe('{}\n');
    const moved = json(plain);
    moved.env.OTEL_EXPORTER_OTLP_ENDPOINT = 'https://collector.example.com:4318';
    const undo = planClaudeCodeUndo({
      text: JSON.stringify(moved),
      envNames: [envVar.token, ...Object.keys(TELEMETRY)],
    });
    const env = json(undo.after).env;
    expect(env[envVar.token]).toBeUndefined();
    expect(env.OTEL_EXPORTER_OTLP_ENDPOINT).toBe('https://collector.example.com:4318');
    // The header written by the setup carries our token: it goes, the rest of the collector stays.
    expect(env.OTEL_EXPORTER_OTLP_HEADERS).toBeUndefined();
    expect(Object.keys(env)).toEqual(Object.keys(TELEMETRY).filter((k) => k !== 'OTEL_EXPORTER_OTLP_HEADERS'));
    expect(undo.removedEnv).toContain('OTEL_EXPORTER_OTLP_HEADERS');
    // A header the user wrote is theirs.
    moved.env.OTEL_EXPORTER_OTLP_HEADERS = 'x-honeycomb-team=abc';
    const theirs = planClaudeCodeUndo({ text: JSON.stringify(moved) });
    expect(json(theirs.after).env.OTEL_EXPORTER_OTLP_HEADERS).toBe('x-honeycomb-team=abc');
  });

  it('a file without our entries, or no file, is left as it is', () => {
    const text = '{\n  "model": "opus"\n}\n';
    const undo = planClaudeCodeUndo({ text });
    expect(undo.changed).toBe(false);
    expect(undo.after).toBe(text);
    expect(keys(undo.summary)).toEqual(['setup.undo.nothing']);
    expect(planClaudeCodeUndo({ text: undefined }).changed).toBe(false);
    expect(planClaudeCodeUndo({ text: '{ broken' }).blocked).toEqual({ key: 'setup.blocked.invalidJson' });
  });

  it('takes out the guard entries too, with any port, and leaves a foreign hook on the same events', () => {
    const guard = (port: number, p: string) => ({
      type: 'http',
      url: `http://127.0.0.1:${port}${p}`,
      timeout: 3,
      headers: { Authorization: `Bearer $${envVar.token}` },
      allowedEnvVars: [envVar.token],
    });
    const foreign = { matcher: 'Bash', hooks: [{ type: 'command', command: './check.sh' }] };
    const text = JSON.stringify({
      hooks: {
        PreToolUse: [
          foreign,
          { matcher: 'Bash|PowerShell|Write|Edit', hooks: [guard(PORT, '/guard/claude-code/pre-tool-use')] },
        ],
        // An older engine's port: still ours by its address.
        UserPromptSubmit: [{ hooks: [guard(1111, '/guard/claude-code/user-prompt-submit')] }],
      },
      env: { [envVar.token]: TOKEN },
    });
    const undo = planClaudeCodeUndo({ text, envNames: [envVar.token] });
    expect(json(undo.after)).toEqual({ hooks: { PreToolUse: [foreign] } });
    expect(undo.summary[0]).toEqual({ key: 'setup.undo.hooks', params: { count: 2 } });
    expect(undo.removedEnv).toEqual([envVar.token]);
    // A file with only someone else's hook on those events is left as it is.
    const theirs = JSON.stringify({ hooks: { PreToolUse: [foreign] } });
    expect(planClaudeCodeUndo({ text: theirs }).changed).toBe(false);
  });

  it('a group or an event the user emptied before setup stays', () => {
    const text = JSON.stringify({ hooks: { Stop: [{ hooks: [] }], Custom: [] } });
    const plan = setup(text);
    const undo = planClaudeCodeUndo({ text: plan.after, envNames: plan.addedEnv });
    expect(json(undo.after)).toEqual({ hooks: { Stop: [{ hooks: [] }], Custom: [] } });
  });
});

describe('[ENT-KURULUM] what is there now', () => {
  it('reads the level and every channel', () => {
    expect(inspectClaudeCodeSettings(undefined)).toEqual({
      file: 'missing',
      level: 0,
      hooks: 'off',
      telemetry: 'off',
      statusLine: 'off',
      token: false,
      warnings: [],
    });
    const full = setup(undefined).after;
    expect(inspectClaudeCodeSettings(full)).toEqual({
      file: 'ok',
      level: 1,
      hooks: 'on',
      hookPort: PORT,
      telemetry: 'on',
      statusLine: 'off',
      token: true,
      warnings: [],
    });
    const partial = json(full);
    delete partial.hooks.Stop;
    expect(inspectClaudeCodeSettings(JSON.stringify(partial))).toMatchObject({ level: 0, hooks: 'partial' });
    const noToken = json(full);
    delete noToken.env[envVar.token];
    expect(inspectClaudeCodeSettings(JSON.stringify(noToken))).toMatchObject({ level: 0, hooks: 'on', token: false });
    expect(inspectClaudeCodeSettings('{ nope').file).toBe('invalid');
  });

  it('warns when hooks are turned off, here or by the organisation', () => {
    const user = inspectClaudeCodeSettings('{ "disableAllHooks": true }');
    expect(keys(user.warnings)).toEqual(['setup.warn.disableAllHooks']);
    const managed = ['{ "allowManagedHooksOnly": true, "disableAllHooks": true }', 'not json', undefined];
    expect(keys(inspectClaudeCodeSettings(undefined, managed).warnings)).toEqual([
      'setup.warn.managedDisableAll',
      'setup.warn.managedHooksOnly',
    ]);
    const plan = planClaudeCodeSetup({ text: '{ "disableAllHooks": true }', port: PORT, token: TOKEN, managed });
    expect(keys(plan.warnings)).toEqual([
      'setup.warn.disableAllHooks',
      'setup.warn.managedDisableAll',
      'setup.warn.managedHooksOnly',
    ]);
    expect(json(plan.after).disableAllHooks).toBe(true);
  });

  it('hooks on another port or with another token are not the running connection', () => {
    const full = setup(undefined).after;
    expect(inspectClaudeCodeSettings(full, [], { port: PORT, token: TOKEN }).level).toBe(1);
    const port = inspectClaudeCodeSettings(full, [], { port: 50000, token: TOKEN });
    expect(port.level).toBe(0);
    expect(port.warnings).toEqual([{ key: 'setup.warn.otherPort', params: { port: PORT } }]);
    const token = inspectClaudeCodeSettings(full, [], { port: PORT, token: 'tok-other' });
    expect(token.level).toBe(0);
    expect(keys(token.warnings)).toEqual(['setup.warn.otherToken']);
  });
});

describe('[ENT-KURULUM] level 3: the plugin', () => {
  const plugin = (text: string | undefined, extra: Partial<Parameters<typeof planClaudeCodePluginSettings>[0]> = {}) =>
    planClaudeCodePluginSettings({ text, port: PORT, token: TOKEN, ...extra });

  it('takes our hooks out, keeps the token, the telemetry, the status line and the person own hooks', () => {
    const level1 = json(setup(undefined, { statusLine: true }).after);
    const mine = { type: 'command', command: 'echo mine' };
    level1.hooks.Stop.push({ matcher: '*', hooks: [mine] });
    level1.model = 'opus';
    const plan = plugin(`${JSON.stringify(level1, null, 2)}\n`);
    expect(plan.changed).toBe(true);
    const after = json(plan.after);
    expect(after.hooks).toEqual({ Stop: [{ matcher: '*', hooks: [mine] }] });
    expect(after.env).toEqual({ [envVar.token]: TOKEN, ...TELEMETRY });
    expect(after.statusLine).toEqual(level1.statusLine);
    expect(after.model).toBe('opus');
    expect(keys(plan.summary)).toEqual(['setup.plan.plugin.hooks']);
    expect(plan.summary[0]?.params).toEqual({ count: EVENTS.length });
    expect(plan.addedEnv).toEqual([]);
  });

  it('keepHooks leaves our hooks in the file and only counts them (decision 0029, level 3 staged)', () => {
    const level1 = setup(undefined).after ?? '';
    const kept = plugin(level1, { keepHooks: true });
    // level 1 already holds the token and the telemetry: nothing to write while the hooks stay
    // one handler per event: 18 (SessionStart … PostModelSwitch)
    expect(kept).toMatchObject({ changed: false, after: level1, summary: [], keptHooks: 18 });
    expect(json(kept.after).hooks).toEqual(json(level1).hooks);
    // without it they go, as before, and nothing is said to be kept
    const out = plugin(level1);
    expect(out.keptHooks).toBeUndefined();
    expect(out.summary).toEqual([{ key: 'setup.plan.plugin.hooks', params: { count: 18 } }]);
    // a file without our hooks keeps none
    expect(plugin(undefined, { keepHooks: true }).keptHooks).toBe(0);
  });

  it('adds the token and the telemetry when level 1 was never set up; the status line only when asked', () => {
    const plan = plugin(undefined);
    expect(keys(plan.summary)).toEqual(['setup.plan.token.add', 'setup.plan.telemetry.add']);
    expect(json(plan.after)).toEqual({ env: { [envVar.token]: TOKEN, ...TELEMETRY } });
    expect(plan.addedEnv).toEqual([envVar.token, ...Object.keys(TELEMETRY)]);
    expect(keys(plugin(undefined, { statusLine: true }).summary)).toContain('setup.plan.statusLine.add');
  });

  it('a file already as level 3 wants it is left alone; a broken one stops the plan', () => {
    const done = plugin(undefined).after ?? '';
    expect(plugin(done)).toMatchObject({ changed: false, after: done, summary: [] });
    expect(plugin('{ broken').blocked?.key).toBe('setup.blocked.invalidJson');
    expect(plugin('{ "hooks": [] }').blocked).toEqual({ key: 'setup.blocked.shape', params: { field: 'hooks' } });
  });

  it('the commands name the marketplace folder and the plugin, never the key', () => {
    const root = '/opt/tools/marketplace root';
    const install = pluginInstallCommands(root, PORT);
    expect(install.map((c) => c.args)).toEqual([
      ['plugin', 'marketplace', 'add', root],
      ['plugin', 'install', CLAUDE_CODE_PLUGIN, '--scope', 'user'],
      ['plugin', 'configure', CLAUDE_CODE_PLUGIN, '--values-stdin'],
    ]);
    expect(CLAUDE_CODE_PLUGIN).toBe(`${brand.pluginName}@${brand.marketplaceName}`);
    expect(install.map((c) => c.stdin)).toEqual([undefined, undefined, ['port', 'token']]);
    expect(pluginUndoCommands().map((c) => c.args)).toEqual([
      ['plugin', 'uninstall', CLAUDE_CODE_PLUGIN, '--scope', 'user'],
      ['plugin', 'marketplace', 'remove', brand.marketplaceName],
    ]);
    expect(JSON.stringify([install, pluginUndoCommands()])).not.toContain(TOKEN);
    expect(JSON.parse(pluginConfigInput(PORT, TOKEN))).toEqual({ port: String(PORT), token: TOKEN });
  });
});
