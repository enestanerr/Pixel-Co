// group: ENT-BAGDASTIRICI
// Gemini CLI setup (decision 0032 items 4, 9, 11, 12): what level 1 and level 2 write into the user
// settings file, and what undo takes back. The plans are pure, so no file is written: the texts go
// in by hand and every expected file is written out here by hand. The home is a temporary path.
import os from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import type { SetupInput, SetupPlan } from '../adapter.ts';
import { geminiCliAdapter } from './adapter.ts';
import { inspectGeminiSettings, maskGeminiSettings, planGeminiSetup, planGeminiUndo } from './setup.ts';

const HOME = path.join(os.tmpdir(), 'adapter-gemini-setup');
const FILE = path.join(HOME, 'gh', '.gemini', 'settings.json');
const PORT = 47_831;
const TOKEN = 'tok-gemini-0123456789abcdef';
const POSIX = { node: '/opt/node/bin/node', cli: '/opt/tool/cli.js' };
const CMD = "'/opt/node/bin/node' '/opt/tool/cli.js' hook gemini-cli >/dev/null 2>&1; exit 0";
const EVENTS = ['SessionStart', 'BeforeTool', 'AfterTool', 'AfterAgent', 'Notification', 'PreCompress', 'SessionEnd'];

function input(
  text: string | undefined,
  over: Partial<SetupInput> & { vars?: Record<string, string> } = {},
): SetupInput {
  const { vars, ...rest } = over;
  return {
    env: { env: { GEMINI_CLI_HOME: path.join(HOME, 'gh'), ...vars }, home: HOME, platform: 'linux' },
    port: PORT,
    token: TOKEN,
    command: POSIX,
    texts: { [FILE]: text },
    ...rest,
  };
}

/** The text a plan writes into the settings file; undefined when it leaves the file as it is. */
const after = (plan: SetupPlan): string | undefined => {
  expect(plan.files).toHaveLength(1);
  expect(plan.files[0]?.file).toBe(FILE);
  const a = plan.files[0]?.after;
  return typeof a === 'string' ? a : undefined;
};
const json = (plan: SetupPlan): unknown => JSON.parse(after(plan) ?? 'null');

const ourGroup = (event: string, command = CMD) => ({
  matcher: '*',
  hooks: [{ type: 'command', name: `${brand.cli}-${event}`, command, timeout: 2000 }],
});
const ourHooks = (command = CMD) => Object.fromEntries(EVENTS.map((e) => [e, [ourGroup(e, command)]]));
const TELEMETRY = {
  enabled: true,
  target: 'local',
  otlpProtocol: 'http',
  otlpEndpoint: 'http://127.0.0.1:47831/ingest/gemini-cli/otlp',
  otlpHeaders: { Authorization: `Bearer ${TOKEN}` },
  logPrompts: false,
};
const MCP = { httpUrl: 'http://127.0.0.1:47831/mcp', headers: { Authorization: `Bearer ${TOKEN}` } };

const PERSON = `${JSON.stringify(
  {
    general: { vimMode: true },
    hooks: {
      BeforeTool: [{ matcher: 'run_shell_command', hooks: [{ type: 'command', name: 'audit', command: 'audit.sh' }] }],
    },
    mcpServers: { docs: { httpUrl: 'https://docs.example/mcp', headers: { 'X-Api-Key': 'person-key-1' } } },
  },
  null,
  2,
)}\n`;

describe('[ENT-BAGDASTIRICI] Gemini CLI setup in an empty home', () => {
  it('level 1 writes the seven hooks and the telemetry block, and says so', () => {
    const plan = planGeminiSetup(1, input(undefined), FILE);
    expect(plan.blocked).toBeUndefined();
    expect(json(plan)).toEqual({ hooks: ourHooks(), telemetry: TELEMETRY });
    expect(plan.summary).toEqual([
      { key: 'setup.plan.hooks.add', params: { events: 7 } },
      { key: 'setup.plan.telemetry.add' },
      { key: 'setup.plan.restart' },
    ]);
    expect(plan.warnings).toEqual([]);
  });

  it('level 2 writes only the MCP entry, with its header and without trust', () => {
    const plan = planGeminiSetup(2, input(undefined), FILE);
    expect(json(plan)).toEqual({ mcpServers: { [brand.mcpServerName]: MCP } });
    expect(after(plan)).not.toContain('trust');
    expect(plan.summary).toEqual([
      { key: 'setup.plan.mcp.add', params: { file: FILE } },
      { key: 'setup.plan.restart' },
    ]);
  });

  it('on Windows the hook command is the PowerShell wrapper', () => {
    const win = { node: 'C:\\Program Files\\nodejs\\node.exe', cli: "C:\\Users\\demo\\it's\\cli.js" };
    const base = input(undefined, { command: win });
    const plan = planGeminiSetup(1, { ...base, env: { ...base.env, platform: 'win32' } }, FILE);
    const hooks = (json(plan) as { hooks: Record<string, { hooks: { command: string }[] }[]> }).hooks;
    expect(hooks.BeforeTool?.[0]?.hooks[0]?.command).toBe(
      "try { & 'C:\\Program Files\\nodejs\\node.exe' 'C:\\Users\\demo\\it''s\\cli.js' hook gemini-cli *> $null } catch {}; exit 0",
    );
  });

  it('a path no shell can quote blocks level 1 and writes nothing', () => {
    const plan = planGeminiSetup(1, input(undefined, { command: { node: '/bin/node', cli: '/a\nb/cli.js' } }), FILE);
    expect(plan.blocked).toEqual({ key: 'setup.blocked.hookCommand', params: { root: '/a\nb/cli.js' } });
    expect(after(plan)).toBeUndefined();
  });

  it('setup and undo give back an empty object, never a deleted file', () => {
    let text = after(planGeminiSetup(1, input(undefined), FILE));
    text = after(planGeminiSetup(2, input(text), FILE));
    expect(after(planGeminiUndo(input(text), FILE))).toBe('{}\n');
  });
});

describe('[ENT-BAGDASTIRICI] Gemini CLI setup on the person’s own file', () => {
  it('keeps their keys, their hook and their MCP server, and adds ours after them', () => {
    const plan = planGeminiSetup(1, input(PERSON), FILE);
    const hooks: Record<string, unknown[]> = ourHooks();
    hooks.BeforeTool = [
      { matcher: 'run_shell_command', hooks: [{ type: 'command', name: 'audit', command: 'audit.sh' }] },
      ourGroup('BeforeTool'),
    ];
    const got = json(plan);
    expect(got).toEqual({
      general: { vimMode: true },
      hooks,
      mcpServers: { docs: { httpUrl: 'https://docs.example/mcp', headers: { 'X-Api-Key': 'person-key-1' } } },
      telemetry: TELEMETRY,
    });
    expect(Object.keys(got as object)).toEqual(['general', 'hooks', 'mcpServers', 'telemetry']);
  });

  it('their own telemetry block is left alone: hooks still go in, the channel is foreign', () => {
    const theirs = '{\n  "telemetry": { "enabled": true, "target": "gcp" }\n}\n';
    const plan = planGeminiSetup(1, input(theirs), FILE);
    expect(json(plan)).toEqual({ telemetry: { enabled: true, target: 'gcp' }, hooks: ourHooks() });
    expect(plan.summary).toEqual([
      { key: 'setup.plan.hooks.add', params: { events: 7 } },
      { key: 'setup.plan.restart' },
    ]);
    expect(plan.warnings).toEqual([{ key: 'setup.plan.telemetry.own' }]);
    const text = after(plan);
    expect(inspectGeminiSettings(input(text), FILE)).toEqual({ hooks: 'on', telemetry: 'foreign', mcp: 'off' });
    expect(JSON.parse(after(planGeminiUndo(input(text), FILE)) ?? '')).toEqual({
      telemetry: { enabled: true, target: 'gcp' },
    });
  });

  it('telemetry settings in the environment block the telemetry block, named', () => {
    const plan = planGeminiSetup(
      1,
      input(undefined, {
        vars: { GEMINI_TELEMETRY_OTLP_ENDPOINT: 'http://collector:4318', GEMINI_TELEMETRY_ENABLED: 'true' },
      }),
      FILE,
    );
    expect(json(plan)).toEqual({ hooks: ourHooks() });
    expect(plan.warnings).toEqual([
      {
        key: 'setup.plan.telemetry.conflict',
        params: { names: 'GEMINI_TELEMETRY_ENABLED, GEMINI_TELEMETRY_OTLP_ENDPOINT' },
      },
    ]);
  });

  it('a file with a comment or a trailing comma is refused, at every level and for undo', () => {
    for (const text of ['{\n  // mine\n  "general": {}\n}\n', '{\n  "general": {},\n}\n']) {
      for (const plan of [
        planGeminiSetup(1, input(text), FILE),
        planGeminiSetup(2, input(text), FILE),
        planGeminiUndo(input(text), FILE),
      ]) {
        expect(plan.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
        expect(after(plan)).toBeUndefined();
      }
    }
  });

  it('a key the tool edits that holds another shape is refused and named', () => {
    const cases: [unknown, string][] = [
      [{ hooks: [] }, 'hooks'],
      [{ hooks: { AfterTool: {} } }, 'hooks.AfterTool'],
      [{ telemetry: 'on' }, 'telemetry'],
      [{ mcpServers: [] }, 'mcpServers'],
      [{ mcpServers: { [brand.mcpServerName]: 'x' } }, `mcpServers.${brand.mcpServerName}`],
      [[1], 'settings'],
    ];
    for (const [root, field] of cases) {
      const plan = planGeminiSetup(1, input(JSON.stringify(root)), FILE);
      expect(plan.blocked).toEqual({ key: 'setup.blocked.shape', params: { field } });
    }
    // A key the tool does not edit may hold anything.
    expect(planGeminiSetup(1, input('{"hooks":{"disabled":["x"],"enabled":true}}'), FILE).blocked).toBeUndefined();
  });

  it('an MCP entry of the same name pointing elsewhere blocks level 2 and stays', () => {
    const theirs = JSON.stringify({ mcpServers: { [brand.mcpServerName]: { command: 'their-server' } } });
    const plan = planGeminiSetup(2, input(theirs), FILE);
    expect(plan.blocked).toEqual({ key: 'setup.plan.mcp.conflict', params: { name: brand.mcpServerName } });
    expect(after(plan)).toBeUndefined();
    expect(inspectGeminiSettings(input(theirs), FILE).mcp).toBe('foreign');
    expect(after(planGeminiUndo(input(theirs), FILE))).toBeUndefined();
  });

  it('the hooks are switched off in the settings: a warning says the hooks will not run', () => {
    for (const config of [{ enabled: false }, { disabled: [`${brand.cli}-BeforeTool`] }]) {
      const plan = planGeminiSetup(1, input(JSON.stringify({ hooksConfig: config })), FILE);
      expect(plan.warnings).toEqual([{ key: 'setup.warn.hooksOff' }]);
    }
    expect(planGeminiSetup(1, input('{"hooksConfig":{"disabled":["audit"]}}'), FILE).warnings).toEqual([]);
  });

  it('keeps the file’s line endings and indentation', () => {
    const text = '{\r\n    "general": {\r\n        "vimMode": true\r\n    }\r\n}\r\n';
    const written = after(planGeminiSetup(2, input(text), FILE)) ?? '';
    expect(written.startsWith('{\r\n    "general": {\r\n        "vimMode": true\r\n    },\r\n    "mcpServers"')).toBe(
      true,
    );
    expect(written.endsWith('}\r\n')).toBe(true);
  });
});

describe('[ENT-BAGDASTIRICI] Gemini CLI setup made again', () => {
  const level1 = after(planGeminiSetup(1, input(PERSON), FILE));
  const level2 = after(planGeminiSetup(2, input(level1), FILE));

  it('changes nothing the second time', () => {
    for (const level of [1, 2] as const) {
      const plan = planGeminiSetup(level, input(level2), FILE);
      expect(after(plan)).toBeUndefined();
      expect(plan.summary).toEqual([{ key: 'setup.plan.nothing' }]);
    }
  });

  it('a new port and token update our telemetry and MCP entry in place', () => {
    const t1 = planGeminiSetup(1, input(level2, { port: 50_000, token: 'tok-new-000000000000' }), FILE);
    expect(t1.summary).toEqual([{ key: 'setup.plan.telemetry.update' }, { key: 'setup.plan.restart' }]);
    const telemetry = (json(t1) as { telemetry: unknown }).telemetry;
    expect(telemetry).toEqual({
      ...TELEMETRY,
      otlpEndpoint: 'http://127.0.0.1:50000/ingest/gemini-cli/otlp',
      otlpHeaders: { Authorization: 'Bearer tok-new-000000000000' },
    });
    const withTimeout = JSON.stringify({ mcpServers: { [brand.mcpServerName]: { ...MCP, timeout: 30_000 } } });
    const t2 = planGeminiSetup(2, input(withTimeout, { port: 50_000, token: 'tok-new-000000000000' }), FILE);
    expect(t2.summary).toEqual([{ key: 'setup.plan.mcp.update' }, { key: 'setup.plan.restart' }]);
    expect(json(t2)).toEqual({
      mcpServers: {
        [brand.mcpServerName]: {
          httpUrl: 'http://127.0.0.1:50000/mcp',
          headers: { Authorization: 'Bearer tok-new-000000000000' },
          timeout: 30_000,
        },
      },
    });
  });

  it('a CLI that moved rewrites our hook commands instead of adding a second set', () => {
    const moved = planGeminiSetup(
      1,
      input(level2, { command: { node: '/usr/bin/node', cli: '/srv/tool/cli.js' } }),
      FILE,
    );
    const cmd = "'/usr/bin/node' '/srv/tool/cli.js' hook gemini-cli >/dev/null 2>&1; exit 0";
    expect(moved.summary).toEqual([{ key: 'setup.plan.hooks.command' }, { key: 'setup.plan.restart' }]);
    const hooks = (json(moved) as { hooks: Record<string, unknown[]> }).hooks;
    expect(hooks.SessionEnd).toEqual([ourGroup('SessionEnd', cmd)]);
    expect(hooks.BeforeTool).toHaveLength(2);
  });

  it('undo removes only what the tool wrote and gives back a file equal to the person’s', () => {
    const undo = planGeminiUndo(input(level2), FILE);
    expect(undo.summary).toEqual([
      { key: 'setup.undo.hooks', params: { count: 7 } },
      { key: 'setup.undo.telemetry' },
      { key: 'setup.undo.mcp', params: { file: FILE } },
      { key: 'setup.plan.restart' },
    ]);
    const text = after(undo);
    expect(JSON.stringify(JSON.parse(text ?? ''))).toBe(JSON.stringify(JSON.parse(PERSON)));
    const again = planGeminiUndo(input(text), FILE);
    expect(after(again)).toBeUndefined();
    expect(again.summary).toEqual([{ key: 'setup.undo.nothing' }]);
  });

  it('undo keeps what the person added to our telemetry block', () => {
    const root = JSON.parse(level2 ?? '') as { telemetry: Record<string, unknown> };
    root.telemetry.traces = true;
    const text = after(planGeminiUndo(input(JSON.stringify(root)), FILE));
    expect((JSON.parse(text ?? '') as { telemetry: unknown }).telemetry).toEqual({ traces: true });
  });

  it('inspect says what is connected and what is stale', () => {
    expect(inspectGeminiSettings(input(undefined), FILE)).toEqual({ hooks: 'off', telemetry: 'off', mcp: 'off' });
    expect(inspectGeminiSettings(input(level2), FILE)).toEqual({ hooks: 'on', telemetry: 'on', mcp: 'on' });
    expect(inspectGeminiSettings(input(level2, { port: 50_000 }), FILE)).toEqual({
      hooks: 'on',
      telemetry: 'partial',
      mcp: 'partial',
    });
    const root = JSON.parse(level2 ?? '') as { hooks: Record<string, unknown> };
    delete root.hooks.SessionEnd;
    expect(inspectGeminiSettings(input(JSON.stringify(root)), FILE).hooks).toBe('partial');
    expect(inspectGeminiSettings(input('{ nope'), FILE)).toEqual({ hooks: 'off', telemetry: 'off', mcp: 'off' });
  });
});

describe('[ENT-BAGDASTIRICI] a Gemini CLI file that may not be written gets the part to add by hand', () => {
  const COMMENT = '{\n  // mine\n  "general": {}\n}\n';
  const TRAILING = '{\n  "general": {},\n}\n';
  /** Level 1's part, by hand: our seven hook groups and the telemetry block, `<token>` for the token. */
  const PART1 = JSON.stringify(
    { hooks: ourHooks(), telemetry: { ...TELEMETRY, otlpHeaders: { Authorization: 'Bearer <token>' } } },
    null,
    2,
  );
  /** Level 2's part, written out character by character. */
  const PART2 = [
    '{',
    '  "mcpServers": {',
    `    "${brand.mcpServerName}": {`,
    '      "httpUrl": "http://127.0.0.1:47831/mcp",',
    '      "headers": {',
    '        "Authorization": "Bearer <token>"',
    '      }',
    '    }',
    '  }',
    '}',
  ].join('\n');
  const part = (text: string) => [{ key: 'setup.manual.part', params: { file: FILE, text } }];
  /** Every note a plan carries, as one text. */
  const notes = (plan: SetupPlan) => JSON.stringify([plan.blocked, plan.summary, plan.warnings, plan.after]);

  it('a comment or a trailing comma: level 1 gives the hooks and telemetry, level 2 the MCP entry', () => {
    for (const text of [COMMENT, TRAILING]) {
      const one = planGeminiSetup(1, input(text), FILE);
      expect(one.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
      expect(after(one)).toBeUndefined();
      expect(one.after).toEqual(part(PART1));
      const two = planGeminiSetup(2, input(text), FILE);
      expect(two.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
      expect(after(two)).toBeUndefined();
      expect(two.after).toEqual(part(PART2));
    }
    const text = planGeminiSetup(1, input(COMMENT), FILE).after?.[0]?.params?.text;
    expect(
      String(text).endsWith(
        '"otlpHeaders": {\n      "Authorization": "Bearer <token>"\n    },\n    "logPrompts": false\n  }\n}',
      ),
    ).toBe(true);
  });

  it('a key of another shape gets the same part, next to the shape note and the hooks warning', () => {
    const plan = planGeminiSetup(
      1,
      input(JSON.stringify({ hooks: { AfterTool: {} }, hooksConfig: { enabled: false } })),
      FILE,
    );
    expect(plan.blocked).toEqual({ key: 'setup.blocked.shape', params: { field: 'hooks.AfterTool' } });
    expect(plan.warnings).toEqual([{ key: 'setup.warn.hooksOff' }]);
    expect(plan.after).toEqual(part(PART1));
    for (const root of [{ mcpServers: [] }, { mcpServers: { [brand.mcpServerName]: 'x' } }, [1]]) {
      const two = planGeminiSetup(2, input(JSON.stringify(root)), FILE);
      expect(two.blocked?.key).toBe('setup.blocked.shape');
      expect(two.after).toEqual(part(PART2));
    }
  });

  it('telemetry settings in the environment leave the block out of the part, with the warning', () => {
    const vars = { GEMINI_TELEMETRY_OTLP_ENDPOINT: 'http://collector:4318' };
    const plan = planGeminiSetup(1, input(COMMENT, { vars }), FILE);
    expect(plan.after).toEqual(part(JSON.stringify({ hooks: ourHooks() }, null, 2)));
    expect(plan.warnings).toEqual([
      { key: 'setup.plan.telemetry.conflict', params: { names: 'GEMINI_TELEMETRY_OTLP_ENDPOINT' } },
    ]);
  });

  it('a general OTLP address or exporter in the environment also leaves the block out: written or by hand', () => {
    const vars = {
      OTEL_EXPORTER_OTLP_ENDPOINT: 'https://collector.example',
      OTEL_EXPORTER_OTLP_LOGS_HEADERS: 'x=1',
      OTEL_LOGS_EXPORTER: 'otlp',
    };
    const names = 'OTEL_EXPORTER_OTLP_ENDPOINT, OTEL_EXPORTER_OTLP_LOGS_HEADERS, OTEL_LOGS_EXPORTER';
    const written = planGeminiSetup(1, input(undefined, { vars }), FILE);
    expect(json(written)).toEqual({ hooks: ourHooks() });
    expect(written.warnings).toEqual([{ key: 'setup.plan.telemetry.conflict', params: { names } }]);
    const byHand = planGeminiSetup(1, input(COMMENT, { vars }), FILE);
    expect(byHand.after).toEqual(part(JSON.stringify({ hooks: ourHooks() }, null, 2)));
    expect(byHand.warnings).toEqual([{ key: 'setup.plan.telemetry.conflict', params: { names } }]);
    // Names that only look alike are not telemetry settings.
    const alike: Record<string, string>[] = [
      { OTEL_SERVICE_NAME: 'x' },
      { MY_OTEL_EXPORTER_OTLP_ENDPOINT: 'x' },
      { OTEL_LOGS_EXPORTER_X: 'x' },
    ];
    for (const other of alike) {
      const plan = planGeminiSetup(1, input(undefined, { vars: other }), FILE);
      expect(plan.warnings, JSON.stringify(other)).toEqual([]);
      expect(json(plan), JSON.stringify(other)).toEqual({ hooks: ourHooks(), telemetry: TELEMETRY });
    }
  });

  it('no part where the file can be written, nor for a conflict, a path no shell can quote or undo', () => {
    expect(planGeminiSetup(1, input(undefined), FILE).after).toBeUndefined();
    expect(planGeminiSetup(2, input(PERSON), FILE).after).toBeUndefined();
    const theirs = JSON.stringify({ mcpServers: { [brand.mcpServerName]: { command: 'their-server' } } });
    expect(planGeminiSetup(2, input(theirs), FILE).after).toBeUndefined();
    const unquotable = planGeminiSetup(
      1,
      input(COMMENT, { command: { node: '/bin/node', cli: '/a\nb/cli.js' } }),
      FILE,
    );
    expect(unquotable.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
    expect(unquotable.after).toBeUndefined();
    expect(planGeminiUndo(input(COMMENT), FILE).after).toBeUndefined();
  });

  it('the real token never shows in any note, even when the refused file holds it', () => {
    const withToken = `{\n  // ours, edited by hand\n  "telemetry": ${JSON.stringify(TELEMETRY)},\n  "mcpServers": { "${brand.mcpServerName}": ${JSON.stringify(MCP)} }\n}\n`;
    const shaped = JSON.stringify({ telemetry: TELEMETRY, hooks: [] });
    for (const text of [withToken, shaped]) {
      for (const level of [1, 2] as const) {
        const plan = planGeminiSetup(level, input(text), FILE);
        expect(plan.blocked).toBeDefined();
        expect(plan.after).toHaveLength(1);
        expect(notes(plan)).not.toContain(TOKEN);
        expect(notes(plan)).toContain('Bearer <token>');
      }
    }
    // A token that the hook command would carry (here a part of the program path): no part at all.
    const plan = planGeminiSetup(1, input(COMMENT, { token: 'tool' }), FILE);
    expect(plan.after).toBeUndefined();
    expect(notes(plan)).not.toContain('tool');
  });
});

describe('[ENT-BAGDASTIRICI] the difference shown for a Gemini CLI settings file', () => {
  it('hides the token and every value of the person’s, whatever its key is called; keys and our own values stay', () => {
    const text = after(planGeminiSetup(2, input(after(planGeminiSetup(1, input(PERSON), FILE))), FILE)) ?? '';
    const withEnv = text.replace(
      '"general": {',
      '"env": { "GITHUB_TOKEN": "person-token-2", "DD_APP_KEY": "0123dd" },\n  "extra": { "args": ["--key", "BSAargkey"], "url": "https://h.example/k/pathkey9" },\n  "general": {',
    );
    const masked = maskGeminiSettings(withEnv, TOKEN);
    for (const secret of [TOKEN, 'person-key-1', 'person-token-2', '0123dd', 'BSAargkey', 'pathkey9', 'docs.example']) {
      expect(masked, secret).not.toContain(secret);
    }
    expect(masked).toContain('"httpUrl": "«gizli»"');
    expect(masked).toContain('"X-Api-Key": "«gizli»"');
    expect(masked).toContain('"DD_APP_KEY": "«gizli»"');
    expect(masked).toContain('"args": ["«gizli»", "«gizli»"]');
    // What Seyir writes is shown as it is: the address, the hook names and the forwarder command.
    expect(masked).toContain('"otlpEndpoint": "http://127.0.0.1:47831/ingest/gemini-cli/otlp"');
    expect(masked).toContain(`"name": "${brand.cli}-SessionStart"`);
    expect(masked).toContain('"target": "local"');
    expect(masked).toContain(`"command": ${JSON.stringify(CMD)}`);
    expect(masked).toContain(`"httpUrl": "http://127.0.0.1:${PORT}/mcp"`);
    expect(geminiCliAdapter.setup?.mask('no secret here', '')).toBe('no secret here');
  });
});
