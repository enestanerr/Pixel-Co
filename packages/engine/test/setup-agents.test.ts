// group: ENT-KURULUM, ENT-BAGDASTIRICI, GUV-SIR
// Setup of Codex CLI and Gemini CLI through their adapters (decision 0032 items 9–12, annex 11): the
// plan with its difference, apply with a backup, the status, undo by name, the plan that may not
// write and gives the part to add by hand, and the routes. Everything happens in a temporary folder:
// CODEX_HOME, GEMINI_CLI_HOME, CLAUDE_CONFIG_DIR and the engine home point there, never at the real
// ones. The expected files are written by hand from the hooks pages the adapters cite (R-42, K1).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, FixedClock, SeqSource, SetupPlan, SetupStatus } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TOKEN_FILE } from '../src/files.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { renderSetupPlan } from '../src/server/setup.ts';
import { SetupService, type SetupServiceOptions, temporaryInstall } from '../src/setup/service.ts';
import { SqliteStore } from '../src/store/index.ts';

const T0 = 1_795_176_000_000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);
const POSIX = process.platform !== 'win32';
const NODE = '/opt/node/bin/node';
const CLI = '/opt/app/cli.js';
const CODEX_CMD = `'${NODE}' '${CLI}' hook codex >/dev/null 2>&1; exit 0`;
const GEMINI_CMD = `'${NODE}' '${CLI}' hook gemini-cli >/dev/null 2>&1; exit 0`;
// The events each agent's hooks page lists, in the order setup installs them.
const CODEX_EVENTS = [
  'SessionStart',
  'PreToolUse',
  'PostToolUse',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'SessionEnd',
];
const GEMINI_EVENTS = [
  'SessionStart',
  'BeforeTool',
  'AfterTool',
  'AfterAgent',
  'Notification',
  'PreCompress',
  'SessionEnd',
];

let tmp: string;
let home: string;
let codexHome: string;
let hooksFile: string;
let configFile: string;
let geminiFile: string;
let store: SqliteStore;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum-ajan-'));
  home = path.join(tmp, 'engine-home');
  codexHome = path.join(tmp, 'codex');
  hooksFile = path.join(codexHome, 'hooks.json');
  configFile = path.join(codexHome, 'config.toml');
  geminiFile = path.join(tmp, 'gemini-home', '.gemini', 'settings.json');
  store = SqliteStore.open(':memory:', { clock: new FixedClock(T0) });
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function service(over: Partial<SetupServiceOptions> = {}): SetupService {
  return new SetupService({
    store,
    clock: new FixedClock(T0),
    ids: new SeqSource('C'),
    token: TOKEN,
    port: () => PORT,
    home,
    env: {
      CLAUDE_CONFIG_DIR: path.join(tmp, 'claude'),
      CODEX_HOME: codexHome,
      GEMINI_CLI_HOME: path.join(tmp, 'gemini-home'),
      PATH: path.join(tmp, 'bin'),
    },
    userHome: path.join(tmp, 'user'),
    managedPaths: [],
    platform: 'linux',
    hookCommand: { node: NODE, cli: CLI },
    ...over,
  });
}

function put(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
const read = (file: string) => fs.readFileSync(file, 'utf8');
// biome-ignore lint/suspicious/noExplicitAny: settings files are free-form JSON
const json = (file: string): any => JSON.parse(read(file));
const mode = (file: string) => fs.statSync(file).mode & 0o777;

const codexHooks = () =>
  Object.fromEntries(CODEX_EVENTS.map((e) => [e, [{ hooks: [{ type: 'command', command: CODEX_CMD, timeout: 2 }] }]]));
const geminiHooks = () =>
  Object.fromEntries(
    GEMINI_EVENTS.map((e) => [
      e,
      [{ matcher: '*', hooks: [{ type: 'command', name: `${brand.cli}-${e}`, command: GEMINI_CMD, timeout: 2000 }] }],
    ]),
  );
const bearer = `Bearer ${TOKEN}`;

/** The plan's id; a plan without one would make every later step meaningless. */
function idOf(plan: { planId?: string } | undefined): string {
  if (plan?.planId === undefined) throw new Error('the plan has no id');
  return plan.planId;
}

describe('[ENT-KURULUM] Codex CLI through its adapter', () => {
  it('level 1 writes one forwarder entry per event into a new hooks.json and says to approve them', () => {
    const svc = service();
    const plan = svc.planAgent('codex', 1);
    expect(plan).toMatchObject({
      agent: 'codex',
      kind: 'setup',
      file: hooksFile,
      created: true,
      summary: [{ key: 'setup.plan.hooks.add', params: { events: 7 } }, { key: 'setup.plan.restart' }],
      warnings: [],
      after: [{ key: 'setup.plan.approveHooks' }],
    });
    expect(plan?.files.map((f) => f.file)).toEqual([hooksFile]);
    expect(fs.existsSync(hooksFile)).toBe(false);

    const out = svc.apply(idOf(plan));
    expect(out).toMatchObject({ ok: true, agent: 'codex', kind: 'setup', file: hooksFile });
    // A new file has nothing to back up.
    expect(out.ok ? out.backup : 'failed').toBeUndefined();
    expect(json(hooksFile)).toEqual({ hooks: codexHooks() });
    if (POSIX) expect(mode(hooksFile)).toBe(0o600);
    const rows = store.setupChanges();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ file: hooksFile });
    expect(JSON.parse(rows[0]?.summary ?? '{}')).toMatchObject({ agent: 'codex', kind: 'setup' });

    const codex = svc.agentStatuses().find((a) => a.agent === 'codex');
    expect(codex).toEqual({
      agent: 'codex',
      installed: true,
      configDir: codexHome,
      settingsFile: hooksFile,
      file: 'ok',
      level: 1,
      channels: { hooks: 'on', mcp: 'off' },
      warnings: [],
    });
    // A second plan finds nothing to do.
    const again = svc.planAgent('codex', 1);
    expect(again?.planId).toBeUndefined();
    expect(again?.summary).toEqual([{ key: 'setup.plan.nothing' }]);
  });

  it("level 2 adds the MCP table to the person's config.toml, keeps what they wrote, backs it up and hides the key", () => {
    put(configFile, 'model = "o4"\n');
    const svc = service();
    const plan = svc.planAgent('codex', 2);
    expect(plan?.files.map((f) => [f.file, f.created])).toEqual([
      [hooksFile, true],
      [configFile, false],
    ]);
    expect(plan?.summary).toEqual([
      { key: 'setup.plan.hooks.add', params: { events: 7 } },
      { key: 'setup.plan.mcp.add', params: { file: configFile } },
      { key: 'setup.plan.restart' },
    ]);
    for (const f of plan?.files ?? []) expect(f.diff).not.toContain(TOKEN);
    // The person's own value is hidden in the difference too.
    expect(plan?.files[1]?.diff).not.toContain('o4');

    const out = svc.apply(idOf(plan));
    expect(out.ok).toBe(true);
    const files = out.ok ? (out.files ?? []) : [];
    expect(files.map((f) => [f.file, f.backup !== undefined])).toEqual([
      [hooksFile, false],
      [configFile, true],
    ]);
    expect(read(files[1]?.backup ?? '')).toBe('model = "o4"\n');
    expect(read(configFile)).toBe(
      [
        'model = "o4"',
        '',
        `[mcp_servers.${brand.mcpServerName}]`,
        `url = "http://127.0.0.1:${PORT}/mcp"`,
        `http_headers = { Authorization = "${bearer}" }`,
        '',
      ].join('\n'),
    );
    expect(svc.agentStatuses().find((a) => a.agent === 'codex')).toMatchObject({
      level: 2,
      channels: { hooks: 'on', mcp: 'on' },
    });
  });

  it('undo takes out only its entries and its table; the person keeps theirs', () => {
    const own = { type: 'command', command: 'echo mine', timeout: 5 };
    put(hooksFile, JSON.stringify({ hooks: { Stop: [{ hooks: [own] }] } }, null, 2));
    put(configFile, 'model = "o4"\n');
    const svc = service();
    expect(svc.apply(idOf(svc.planAgent('codex', 2))).ok).toBe(true);

    const undo = svc.undoAgent('codex');
    expect(undo?.summary).toEqual([
      { key: 'setup.undo.hooks', params: { count: 7 } },
      { key: 'setup.undo.mcp', params: { file: configFile } },
      { key: 'setup.plan.restart' },
    ]);
    expect(svc.apply(idOf(undo)).ok).toBe(true);
    expect(json(hooksFile)).toEqual({ hooks: { Stop: [{ hooks: [own] }] } });
    expect(read(configFile)).toBe('model = "o4"\n');
    expect(svc.agentStatuses().find((a) => a.agent === 'codex')).toMatchObject({ level: 0 });
    // The setup rows of both files are marked undone.
    const setupRows = store.setupChanges().filter((c) => JSON.parse(c.summary).kind === 'setup');
    expect(setupRows).toHaveLength(2);
    expect(setupRows.every((c) => c.undoneAt === T0)).toBe(true);
  });

  it('hooks written inline in config.toml stop level 1, and hooks turned off are a warning in the status', () => {
    put(configFile, '[features]\nhooks = false\n');
    const svc = service();
    expect(svc.agentStatuses().find((a) => a.agent === 'codex')?.warnings).toEqual([{ key: 'setup.warn.hooksOff' }]);
    put(configFile, '[hooks]\nSessionStart = []\n');
    const plan = svc.planAgent('codex', 1);
    expect(plan).toMatchObject({ blocked: { key: 'setup.blocked.inlineHooks', params: { file: configFile } } });
    expect(plan?.planId).toBeUndefined();
    expect(fs.existsSync(hooksFile)).toBe(false);
  });
});

describe('[ENT-KURULUM] Gemini CLI through its adapter', () => {
  const theirs = '{\n  "theme": "dark"\n}\n';

  it('level 2 writes the hooks, the telemetry and the MCP entry in one write and keeps the person’s keys', () => {
    put(geminiFile, theirs);
    const svc = service();
    const plan = svc.planAgent('gemini-cli', 2);
    expect(plan?.files.map((f) => f.file)).toEqual([geminiFile]);
    expect(plan?.summary).toEqual([
      { key: 'setup.plan.hooks.add', params: { events: 7 } },
      { key: 'setup.plan.telemetry.add' },
      { key: 'setup.plan.mcp.add', params: { file: geminiFile } },
      { key: 'setup.plan.restart' },
    ]);
    expect(plan?.diff).not.toContain(TOKEN);

    const out = svc.apply(idOf(plan));
    expect(out).toMatchObject({ ok: true, agent: 'gemini-cli', file: geminiFile });
    expect(json(geminiFile)).toEqual({
      theme: 'dark',
      hooks: geminiHooks(),
      telemetry: {
        enabled: true,
        target: 'local',
        otlpProtocol: 'http',
        otlpEndpoint: `http://127.0.0.1:${PORT}/ingest/gemini-cli/otlp`,
        otlpHeaders: { Authorization: bearer },
        logPrompts: false,
      },
      mcpServers: {
        [brand.mcpServerName]: { httpUrl: `http://127.0.0.1:${PORT}/mcp`, headers: { Authorization: bearer } },
      },
    });
    expect(out.ok && out.backup !== undefined && read(out.backup)).toBe(theirs);
    expect(svc.agentStatuses().find((a) => a.agent === 'gemini-cli')).toMatchObject({
      file: 'ok',
      level: 2,
      channels: { hooks: 'on', telemetry: 'on', mcp: 'on' },
    });
  });

  it('undo brings the file back to what the person had', () => {
    put(geminiFile, theirs);
    const svc = service();
    expect(svc.apply(idOf(svc.planAgent('gemini-cli', 2))).ok).toBe(true);
    const undo = svc.undoAgent('gemini-cli');
    expect(undo?.summary).toEqual([
      { key: 'setup.undo.hooks', params: { count: 7 } },
      { key: 'setup.undo.telemetry' },
      { key: 'setup.undo.mcp', params: { file: geminiFile } },
      { key: 'setup.plan.restart' },
    ]);
    expect(svc.apply(idOf(undo)).ok).toBe(true);
    expect(json(geminiFile)).toEqual({ theme: 'dark' });
    expect(svc.agentStatuses().find((a) => a.agent === 'gemini-cli')).toMatchObject({ level: 0 });
  });

  it('a file with comments is not written; the plan gives the part to add, with a placeholder for the key', () => {
    const commented = '{\n  // mine\n  "theme": "dark"\n}\n';
    put(geminiFile, commented);
    const svc = service();
    const plan = svc.planAgent('gemini-cli', 1);
    expect(plan?.blocked).toMatchObject({ key: 'setup.blocked.invalidJson' });
    expect(plan?.planId).toBeUndefined();
    expect(plan?.files).toEqual([]);
    const part = plan?.after?.[0];
    expect(part?.key).toBe('setup.manual.part');
    expect(part?.params).toMatchObject({ file: geminiFile, tokenFile: path.join(home, TOKEN_FILE) });
    expect(String(part?.params?.text)).toContain('<token>');
    expect(JSON.stringify(plan)).not.toContain(TOKEN);
    // The rendered line names the file that holds the key, never the key.
    const shown = renderSetupPlan('en', plan as NonNullable<typeof plan>);
    expect(shown.after?.[0]?.text).toContain(path.join(home, TOKEN_FILE));
    expect(shown.after?.[0]?.text).not.toContain(TOKEN);
    expect(read(geminiFile)).toBe(commented);
  });

  it('a file changed after the plan is not written', () => {
    put(geminiFile, theirs);
    const svc = service();
    const plan = svc.planAgent('gemini-cli', 1);
    put(geminiFile, '{\n  "theme": "light"\n}\n');
    expect(svc.apply(idOf(plan))).toEqual({ ok: false, reason: 'changed' });
    expect(read(geminiFile)).toBe('{\n  "theme": "light"\n}\n');
  });
});

describe('[GUV-SIR] the difference of an agent file shows neither the key nor the person’s values', () => {
  it('Codex config.toml and Gemini settings.json: our key and theirs are hidden, wherever they sit', () => {
    put(configFile, '[mcp_servers.docs]\nurl = "https://h.example/k/pathkey9"\nenv = { DD_APP_KEY = "0123dd" }\n');
    put(
      geminiFile,
      `${JSON.stringify({ mcpServers: { docs: { httpUrl: 'https://h.example/q', args: ['--key', 'BSAargkey'] } } }, null, 2)}\n`,
    );
    const svc = service();
    for (const plan of [svc.planAgent('codex', 2), svc.planAgent('gemini-cli', 2)]) {
      const text = JSON.stringify(plan);
      for (const secret of [TOKEN, 'pathkey9', '0123dd', 'BSAargkey']) expect(text, secret).not.toContain(secret);
      expect(plan?.files.some((f) => f.diff.includes('«gizli»'))).toBe(true);
      expect(plan?.planId).toBeDefined();
    }
  });
});

describe('[ENT-BAGDASTIRICI] setup through an adapter, refusals', () => {
  it('without the paths the hooks would start with, nothing is planned', () => {
    for (const hookCommand of [undefined, { node: 'node', cli: CLI }, { node: NODE, cli: 'cli.js' }]) {
      const svc = service(hookCommand ? { hookCommand } : { hookCommand: undefined });
      const plan = svc.planAgent('codex', 1);
      expect(plan?.blocked?.key).toBe('setup.blocked.hookCommand');
      expect(plan?.planId).toBeUndefined();
    }
    expect(fs.existsSync(hooksFile)).toBe(false);
  });

  it('with no Node to run the CLI (the desktop app), the forwarder hooks and the status line say so; level 1 of Claude Code still plans', () => {
    const svc = service({ noCli: true });
    for (const agent of ['codex', 'gemini-cli']) {
      const plan = svc.planAgent(agent, 1);
      expect(plan?.blocked?.key).toBe('setup.blocked.noNode');
      expect(plan?.planId).toBeUndefined();
    }
    const status = svc.plan({ level: 1, statusLine: true });
    expect(status.blocked?.key).toBe('setup.blocked.noNode');
    expect(status.planId).toBeUndefined();
    // HTTP hooks and telemetry need no CLI.
    const hooks = svc.plan({ level: 1 });
    expect(hooks.blocked).toBeUndefined();
    expect(hooks.planId).toBeDefined();
    expect(fs.existsSync(hooksFile)).toBe(false);
    expect(fs.existsSync(geminiFile)).toBe(false);
  });

  it("from npx's cache, the forwarder hooks and the status line say so; level 1 of Claude Code still plans", () => {
    const svc = service({ hookCommand: { node: NODE, cli: '/home/u/.npm/_npx/3f2a9c/node_modules/acme/bin/cli.js' } });
    for (const agent of ['codex', 'gemini-cli']) {
      const plan = svc.planAgent(agent, 1);
      expect(plan?.blocked?.key).toBe('setup.blocked.temporary');
      expect(plan?.planId).toBeUndefined();
    }
    for (const level of [1, 3] as const) {
      const status = svc.plan({ level, statusLine: true });
      expect(status.blocked?.key).toBe('setup.blocked.temporary');
      expect(status.planId).toBeUndefined();
    }
    // HTTP hooks and telemetry name no path.
    const hooks = svc.plan({ level: 1 });
    expect(hooks.blocked).toBeUndefined();
    expect(hooks.planId).toBeDefined();
    expect(fs.existsSync(hooksFile)).toBe(false);
    expect(fs.existsSync(geminiFile)).toBe(false);
  });

  it("a path is npx's cache only with a folder named _npx", () => {
    expect(temporaryInstall('/home/u/.npm/_npx/3f2a9c/node_modules/acme/bin/cli.js')).toBe(true);
    expect(
      temporaryInstall('C:\\Users\\u\\AppData\\Local\\npm-cache\\_npx\\3f2a9c\\node_modules\\acme\\bin\\cli.js'),
    ).toBe(true);
    expect(temporaryInstall('C:\\Users\\u\\AppData\\Local\\npm-cache\\_NPX\\3f2a9c\\cli.js')).toBe(true);
    // Rejections: a lasting install, and names that only contain the word.
    expect(temporaryInstall('/usr/lib/node_modules/acme/bin/cli.js')).toBe(false);
    expect(temporaryInstall('/opt/my_npx/cli.js')).toBe(false);
    expect(temporaryInstall('/opt/_npx_tools/cli.js')).toBe(false);
    expect(temporaryInstall('C:\\Users\\u\\AppData\\Roaming\\npm\\node_modules\\acme\\bin\\cli.js')).toBe(false);
  });

  it('Claude Code and an agent without an adapter are not planned here', () => {
    const svc = service();
    expect(svc.planAgent('claude-code', 1)).toBeUndefined();
    expect(svc.planAgent('unknown', 1)).toBeUndefined();
    expect(svc.undoAgent('claude-code')).toBeUndefined();
  });

  it('a hooks, config or settings file that is a link is not replaced: the plan stops and both names stay (A12 gate)', () => {
    for (const [agent, level, file, text] of [
      ['codex', 1, hooksFile, '{}\n'],
      ['codex', 2, configFile, 'model = "o3"\n'],
      ['gemini-cli', 1, geminiFile, '{\n  "theme": "dark"\n}\n'],
    ] as const) {
      // A dotfiles folder linked in: a hard link needs no rights on Windows.
      const target = path.join(tmp, `dotfiles-${path.basename(file)}`);
      put(target, text);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.linkSync(target, file);
      const plan = service().planAgent(agent, level);
      expect(plan?.blocked, file).toEqual({ key: 'setup.blocked.linkFile', params: { file, kind: 'hardlink' } });
      expect(plan?.planId, file).toBeUndefined();
      expect(read(target), file).toBe(text);
      expect(fs.statSync(file).nlink, file).toBe(2);
      fs.rmSync(file);
      fs.rmSync(target);
    }
  });

  it('a file that became a link after the plan is not written, for Codex and for Gemini', () => {
    for (const [agent, file, text] of [
      ['codex', hooksFile, '{}\n'],
      ['gemini-cli', geminiFile, '{}\n'],
    ] as const) {
      put(file, text);
      const svc = service();
      const plan = svc.planAgent(agent, 1);
      const other = path.join(tmp, `moved-${path.basename(file)}`);
      fs.renameSync(file, other);
      fs.linkSync(other, file);
      expect(svc.apply(idOf(plan)), file).toEqual({ ok: false, reason: 'changed' });
      expect(read(other), file).toBe(text);
      fs.rmSync(file);
      fs.rmSync(other);
    }
  });

  it('a file bigger than setup reads blocks the plan and is never read further', () => {
    put(geminiFile, `{"a": "${'x'.repeat(8 * 1024 * 1024)}"}`);
    const plan = service().planAgent('gemini-cli', 1);
    expect(plan?.blocked).toMatchObject({
      key: 'setup.blocked.tooBigFile',
      params: { file: geminiFile, max: '8 MiB' },
    });
  });
});

describe('[ENT-KURULUM] routes for every agent', () => {
  type Fetch = (req: Request) => Response | Promise<Response>;
  const build = (svc: SetupService): Fetch => {
    const pipeline = new Pipeline({ store, clock: new FixedClock(T0), ids: new SeqSource('E'), schedule: () => {} });
    return createApp({ token: TOKEN, port: () => PORT, pipeline, setup: svc }).fetch;
  };
  async function call(app: Fetch, method: string, p: string, body?: unknown) {
    const res = await app(
      new Request(`http://127.0.0.1:${PORT}${p}`, {
        method,
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    return { status: res.status, body: (await res.json()) as unknown };
  }

  it('the status lists Claude Code, then Codex CLI and Gemini CLI, each warning in its own name', async () => {
    put(configFile, '[features]\nhooks = false\n');
    const r = await call(build(service()), 'GET', '/api/v1/setup?lang=en');
    expect(r.status).toBe(200);
    const status = SetupStatus.parse(r.body);
    expect(status.agents.map((a) => a.agent)).toEqual(['claude-code', 'codex', 'gemini-cli']);
    const codex = status.agents[1];
    expect(codex?.channels).toEqual({ hooks: 'off', mcp: 'off' });
    expect(codex?.warnings.map((w) => w.text)).toEqual([
      `Hooks, or the ${brand.name} hooks, are turned off in the Codex CLI settings; no live feed until you remove that setting.`,
    ]);
    expect(status.agents[2]).toMatchObject({ installed: false, file: 'missing', level: 0 });
  });

  it('plan, apply and undo go to the agent named in the body', async () => {
    const app = build(service());
    const plan = SetupPlan.parse(
      (await call(app, 'POST', '/api/v1/setup/plan?lang=en', { agent: 'codex', level: 1 })).body,
    );
    expect(plan).toMatchObject({ agent: 'codex', kind: 'setup' });
    expect(plan.changes.map((c) => c.file)).toEqual([hooksFile]);
    expect(plan.after?.map((n) => n.key)).toEqual(['setup.plan.approveHooks']);
    expect((await call(app, 'POST', '/api/v1/setup/apply', { planId: plan.planId })).body).toMatchObject({
      agent: 'codex',
      file: hooksFile,
    });
    const undo = SetupPlan.parse((await call(app, 'POST', '/api/v1/setup/undo', { agent: 'codex' })).body);
    expect(undo).toMatchObject({ agent: 'codex', kind: 'undo' });
    expect(undo.changes.map((c) => c.file)).toEqual([hooksFile]);
    // Claude Code's files were never touched.
    expect(fs.existsSync(path.join(tmp, 'claude', 'settings.json'))).toBe(false);
  });
});
