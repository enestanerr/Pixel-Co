// group: ENT-KURULUM, GUV-YEREL, GUV-SIR
// Setup level 3 (decision 0029 items 26–29): the plugin's commands and the files they leave. The
// agent's command is never run: a fake runner stands in for it and writes what the agent would
// write. Everything happens in a temporary folder; CLAUDE_CONFIG_DIR and the engine home point there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { brand, envVar, FixedClock, Problem, SeqSource, SetupApplied, SetupPlan, SetupStatus } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { LogEntry } from '../src/runtime/log.ts';
import { createApp } from '../src/server/app.ts';
import { findOnPath, pathFolders } from '../src/setup/detect.ts';
import { HEARD_SAVE_MS, PluginHeard, type PluginRoute } from '../src/setup/heard.ts';
import {
  type CommandRun,
  type CommandRunner,
  commandRunnable,
  execFileRunner,
  findPluginRoot,
  installRoot,
  isPluginRoot,
  MARKETPLACE_FILE,
  PLUGIN_MANIFEST,
} from '../src/setup/plugin.ts';
import { SetupService, type SetupServiceOptions, shellUnsafe } from '../src/setup/service.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const MIN = 60_000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);
const PLUGIN = `${brand.pluginName}@${brand.marketplaceName}`;
/** One handler per hook event level 1 adds: 18 events (adapters, CLAUDE_CODE_HOOK_EVENTS). */
const OUR_HANDLERS = 18;
const MARKETPLACE = { name: brand.marketplaceName, plugins: [{ name: brand.pluginName, source: './plugin' }] };

let tmp: string;
let cfg: string;
let home: string;
let bin: string;
let root: string;
let settings: string;
let claudeJson: string;
let store: SqliteStore;
let clock: FixedClock;
let logs: LogEntry[];
// One id source for every service of a test: the rows they write share one table.
let ids: SeqSource;

/** A folder the plugin installs from: our marketplace file and the plugin's manifest under `plugin/`. */
function pluginTree(dir: string, marketplace: unknown = MARKETPLACE, manifest: unknown = { name: brand.pluginName }) {
  fs.mkdirSync(path.join(dir, '.claude-plugin'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'plugin', '.claude-plugin'), { recursive: true });
  fs.writeFileSync(path.join(dir, MARKETPLACE_FILE), JSON.stringify(marketplace));
  fs.writeFileSync(path.join(dir, PLUGIN_MANIFEST), JSON.stringify(manifest));
}

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum3-'));
  cfg = path.join(tmp, 'agent-config');
  home = path.join(tmp, 'engine-home');
  bin = path.join(tmp, 'bin');
  root = path.join(tmp, 'plugin root');
  fs.mkdirSync(bin);
  pluginTree(root);
  settings = path.join(cfg, 'settings.json');
  claudeJson = path.join(cfg, '.claude.json');
  clock = new FixedClock(T0);
  store = SqliteStore.open(':memory:', { clock });
  logs = [];
  ids = new SeqSource('C');
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

interface Call {
  file: string;
  args: string[];
  input?: string;
  cwd: string;
  noCurrentDir: string | undefined;
}

/** Stands in for the agent's command: records each call, and does what `act` says it does. */
function fakeRunner(act: (args: readonly string[], i: number) => CommandRun | undefined = () => undefined): {
  runner: CommandRunner;
  calls: Call[];
} {
  const calls: Call[] = [];
  return {
    calls,
    runner: {
      run: async (file, args, opts) => {
        calls.push({
          file,
          args: [...args],
          ...(opts.input !== undefined ? { input: opts.input } : {}),
          cwd: opts.cwd,
          noCurrentDir: opts.env.NoDefaultCurrentDirectoryInExePath,
        });
        return act(args, calls.length - 1) ?? { ok: true, code: 0 };
      },
    },
  };
}

/** The agent's command on PATH: a program (`claude.exe`) or an npm wrapper (`claude.cmd`). */
function onPath(kind: 'exe' | 'cmd'): string {
  const file = path.join(bin, `claude.${kind}`);
  fs.writeFileSync(file, '');
  return file;
}

/** When the plugin's own hooks and MCP entry were last heard (`?via=plugin`). */
const heardAt =
  (at: Partial<Record<PluginRoute, number>>) =>
  (route: PluginRoute): number | undefined =>
    at[route];

function service(over: Partial<SetupServiceOptions> = {}): SetupService {
  return new SetupService({
    store,
    clock,
    ids,
    token: TOKEN,
    port: () => PORT,
    home,
    env: { CLAUDE_CONFIG_DIR: cfg, PATH: bin },
    userHome: path.join(tmp, 'user'),
    // PATH is looked at as Windows does, so `.exe` and `.cmd` mean the same on every machine.
    platform: 'win32',
    managedPaths: [],
    pluginRoot: root,
    log: (e) => logs.push(e),
    ...over,
  });
}

const read = (file: string) => fs.readFileSync(file, 'utf8');
// biome-ignore lint/suspicious/noExplicitAny: settings files are free-form JSON
const json = (file: string): any => JSON.parse(read(file));
const keys = (notes: readonly { key: string }[]) => notes.map((n) => n.key);
const kinds = () => store.setupChanges().map((c) => (JSON.parse(c.summary) as { kind: string }).kind);

/** Levels 1 and 2 applied: our hooks and env in the settings file, our MCP entry in `.claude.json`. */
function level2(svc = service()): void {
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(claudeJson, '{\n  "numStartups": 3\n}\n');
  const plan = svc.plan({ level: 2 });
  expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
  expect(Object.keys(json(settings).hooks).length).toBeGreaterThan(0);
  expect(json(claudeJson).mcpServers[brand.mcpServerName]).toBeDefined();
}

/** What `claude plugin install` writes in the user settings: the plugin, switched on. */
function agentEnables(): void {
  const s = json(settings);
  s.enabledPlugins = { [PLUGIN]: true };
  fs.writeFileSync(settings, `${JSON.stringify(s, null, 2)}\n`);
}

describe('[ENT-KURULUM] level 3: the first plan', () => {
  it('holds the commands by the program path and keeps the level 1 hooks and the MCP entry; writes nothing', () => {
    const exe = onPath('exe');
    level2();
    const beforeSettings = read(settings);
    const beforeJson = read(claudeJson);
    const plan = service().plan({ level: 3 });
    expect(plan.blocked).toBeUndefined();
    expect(plan.commandsBy).toBe('engine');
    // TH-17: the plan shows the very program apply starts
    expect(plan.commands?.map((c) => c.argv)).toEqual([
      [exe, 'plugin', 'marketplace', 'add', root],
      [exe, 'plugin', 'install', PLUGIN, '--scope', 'user'],
      [exe, 'plugin', 'configure', PLUGIN, '--values-stdin'],
    ]);
    expect(plan.commands?.map((c) => c.stdin)).toEqual([undefined, undefined, ['port', 'token']]);
    expect(plan.commands?.map((c) => c.note.key)).toEqual([
      'setup.command.marketplaceAdd',
      'setup.command.install',
      'setup.command.configure',
    ]);
    // nothing of the files changes yet: the hooks and the MCP entry stay until the plugin's are heard
    expect(plan.files).toEqual([]);
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.install',
      'setup.plan.plugin.stay',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.summary[1]?.params).toEqual({ file: claudeJson });
    expect(plan.planId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(JSON.stringify(plan)).not.toContain(TOKEN);
    expect(read(settings)).toBe(beforeSettings);
    expect(read(claudeJson)).toBe(beforeJson);
  });

  it('with nothing to take out, the commands and the token and telemetry make the plan', () => {
    onPath('exe');
    const plan = service().plan({ level: 3 });
    // level 3 holds the one below: the token and the telemetry are added like level 1 adds them
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.install',
      'setup.plan.token.add',
      'setup.plan.telemetry.add',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.commands).toHaveLength(3);
    expect(plan.files.map((f) => f.file)).toEqual([settings]);
    expect(plan.planId).toBeDefined();
  });

  it('is blocked without our marketplace file; another marketplace of that folder is not ours', () => {
    onPath('exe');
    const elsewhere = path.join(tmp, 'elsewhere');
    fs.mkdirSync(path.join(elsewhere, '.claude-plugin'), { recursive: true });
    const blocked = service({ pluginRoot: elsewhere }).plan({ level: 3 });
    expect(blocked.blocked).toEqual({ key: 'setup.blocked.pluginRoot', params: { file: MARKETPLACE_FILE } });
    expect(blocked.planId).toBeUndefined();
    expect(blocked.commands).toBeUndefined();
    fs.writeFileSync(path.join(elsewhere, MARKETPLACE_FILE), JSON.stringify({ name: 'another' }));
    expect(service({ pluginRoot: elsewhere }).plan({ level: 3 }).blocked?.key).toBe('setup.blocked.pluginRoot');
  });

  it('a settings file that is not JSON stops the plan before any command', () => {
    onPath('exe');
    fs.mkdirSync(cfg, { recursive: true });
    fs.writeFileSync(settings, '{ broken');
    const plan = service().plan({ level: 3 });
    expect(plan.blocked?.key).toBe('setup.blocked.invalidJson');
    expect(plan.commands).toBeUndefined();
    expect(plan.planId).toBeUndefined();
  });
});

describe('[ENT-KURULUM] level 3: the later stages', () => {
  it('the plugin hooks heard in the last ten minutes: our hooks are offered out, the MCP entry stays', () => {
    onPath('exe');
    level2();
    const svc = service({ plugin: () => ({ at: T0 - MIN }), heard: heardAt({ hooks: T0 - 2 * MIN }) });
    const plan = svc.plan({ level: 3 });
    expect(plan.commands).toBeUndefined();
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.running',
      'setup.plan.plugin.hooks',
      'setup.plan.plugin.mcpStays',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.summary[1]?.params).toEqual({ count: OUR_HANDLERS });
    expect(plan.summary[2]?.params).toEqual({ file: claudeJson });
    expect(plan.files.map((f) => f.file)).toEqual([settings]);
    const beforeJson = read(claudeJson);
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
    expect(json(settings).hooks).toBeUndefined();
    expect(json(settings).env[envVar.token]).toBe(TOKEN);
    expect(read(claudeJson)).toBe(beforeJson);
  });

  it('heard eleven minutes ago is not heard: the hooks stay', () => {
    onPath('exe');
    level2();
    const plan = service({ plugin: () => ({ at: T0 - MIN }), heard: heardAt({ hooks: T0 - 11 * MIN }) }).plan({
      level: 3,
    });
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.running',
      'setup.plan.plugin.stay',
      'setup.plan.plugin.keep',
      'setup.plan.nothing',
    ]);
    expect(plan.planId).toBeUndefined();
  });

  it('the plugin MCP entry heard too: our MCP entry is offered out as well', () => {
    onPath('exe');
    level2();
    // the MCP entry is called when a session starts: heard once, long ago, while the plugin is alive now
    const heard = heardAt({ hooks: T0 - MIN, mcp: T0 - 300 * MIN });
    const svc = service({ plugin: () => ({ at: T0 - MIN }), heard });
    const plan = svc.plan({ level: 3 });
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.running',
      'setup.plan.plugin.hooks',
      'setup.plan.plugin.mcp',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.files.map((f) => f.file)).toEqual([settings, claudeJson]);
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
    expect(json(settings).hooks).toBeUndefined();
    expect(json(claudeJson)).toEqual({ numStartups: 3, mcpServers: {} });
  });

  it('the MCP entry heard but not the hooks: the MCP entry goes, the hooks stay', () => {
    onPath('exe');
    level2();
    const svc = service({ plugin: () => ({ at: T0 - MIN }), heard: heardAt({ mcp: T0 - MIN }) });
    const plan = svc.plan({ level: 3 });
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.running',
      'setup.plan.plugin.mcp',
      'setup.plan.plugin.hooksStay',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.summary[2]?.params).toEqual({ count: OUR_HANDLERS });
    expect(plan.files.map((f) => f.file)).toEqual([claudeJson]);
  });

  it('an MCP entry heard while the plugin is silent does not count: both stay', () => {
    onPath('exe');
    level2();
    const plan = service({ heard: heardAt({ mcp: T0 - MIN }) }).plan({ level: 3 });
    expect(plan.commands).toHaveLength(3);
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.install',
      'setup.plan.plugin.stay',
      'setup.plan.plugin.keep',
      'setup.plan.restart',
    ]);
    expect(plan.files).toEqual([]);
  });

  it('the plugin hooks heard without a band: level 3 needs the band (channels.plugin on)', () => {
    onPath('exe');
    level2();
    const svc = service({ heard: heardAt({ hooks: T0, mcp: T0 }) });
    expect(svc.status()).toMatchObject({ level: 2, channels: { plugin: 'off' } });
  });
});

describe('[ENT-KURULUM] level 3: apply', () => {
  it('copies the agent files first, runs the commands from the home folder without the key, keeps what they left', async () => {
    const exe = onPath('exe');
    level2();
    const beforeSettings = read(settings);
    const beforeJson = read(claudeJson);
    const folders = () => fs.readdirSync(path.join(home, 'backups')).length;
    const foldersBefore = folders();
    let copiedFirst: number | undefined;
    const fake = fakeRunner((args, i) => {
      // the copies are there before the first command runs
      if (i === 0) copiedFirst = folders() - foldersBefore;
      if (args[1] === 'install') agentEnables();
      return undefined;
    });
    const svc = service({ runner: fake.runner });
    const plan = svc.plan({ level: 3 });
    const out = await svc.applyPlan(plan.planId ?? '');
    expect(copiedFirst).toBe(1);
    expect(out).toMatchObject({ ok: true, kind: 'setup', file: path.join(root, MARKETPLACE_FILE) });
    if (!out.ok) return;
    expect(out.commands).toEqual(plan.commands?.map((c) => ({ argv: c.argv, ok: true })));
    expect(fake.calls.map((c) => c.file)).toEqual([exe, exe, exe]);
    expect(fake.calls.map((c) => c.args)).toEqual(plan.commands?.map((c) => c.argv.slice(1)));
    // TH-17: from the person's home folder, and on Windows without the current folder in the lookup
    expect(fake.calls.map((c) => c.cwd)).toEqual([0, 1, 2].map(() => path.join(tmp, 'user')));
    expect(fake.calls.map((c) => c.noCurrentDir)).toEqual(['1', '1', '1']);
    // the key goes through standard input only, to the one command that reads it
    expect(fake.calls.map((c) => c.input)).toEqual([
      undefined,
      undefined,
      JSON.stringify({ port: '47318', token: TOKEN }),
    ]);
    for (const c of fake.calls) expect(c.args.join(' ')).not.toContain(TOKEN);

    // İ-03: both files as they were before the commands
    expect(out.backups?.map((b) => b.file)).toEqual([settings, claudeJson]);
    expect(out.backups?.map((b) => read(b.backup))).toEqual([beforeSettings, beforeJson]);
    // the agent's own entry is in; our hooks, MCP entry, token and telemetry stay
    const s = json(settings);
    expect(s.enabledPlugins).toEqual({ [PLUGIN]: true });
    expect(Object.keys(s.hooks).length).toBe(OUR_HANDLERS);
    expect(s.env[envVar.token]).toBe(TOKEN);
    expect(read(claudeJson)).toBe(beforeJson);
    // no file was written: an empty list, so nothing is reported as written
    expect(out.files).toEqual([]);
    // one row per copy, then the row of the commands on the marketplace file
    expect(kinds()).toEqual(['setup', 'setup', 'plugin', 'plugin', 'plugin']);
    expect(
      store
        .setupChanges()
        .slice(-3)
        .map((c) => [c.file, c.backupPath]),
    ).toEqual([
      [settings, out.backups?.[0]?.backup],
      [claudeJson, out.backups?.[1]?.backup],
      [path.join(root, MARKETPLACE_FILE), undefined],
    ]);

    // the log names each step, never an argument, the key or a file's text
    expect(logs.filter((l) => l.msg === 'setup.command').map((l) => [l.step, l.code])).toEqual([
      ['marketplace-add', 'ok'],
      ['install', 'ok'],
      ['configure', 'ok'],
    ]);
    expect(JSON.stringify(logs)).not.toContain(TOKEN);
    expect(JSON.stringify(logs)).not.toContain('enabledPlugins');
  });

  it('a failed command stops the rest and every write; the run so far and the copies are kept', async () => {
    const exe = onPath('exe');
    level2();
    const beforeSettings = read(settings);
    const beforeJson = read(claudeJson);
    const rows = store.setupChanges().length;
    const fake = fakeRunner((args) => (args[1] === 'install' ? { ok: false, code: 1, reason: 'exit' } : undefined));
    const svc = service({ runner: fake.runner });
    const out = await svc.applyPlan(svc.plan({ level: 3 }).planId ?? '');
    expect(out).toMatchObject({
      ok: false,
      reason: 'command',
      index: 1,
      commands: [
        { argv: [exe, 'plugin', 'marketplace', 'add', root], ok: true },
        { argv: [exe, 'plugin', 'install', PLUGIN, '--scope', 'user'], ok: false },
      ],
    });
    if (out.ok || out.reason !== 'command') return;
    expect(out.backups?.map((b) => [b.file, read(b.backup)])).toEqual([
      [settings, beforeSettings],
      [claudeJson, beforeJson],
    ]);
    expect(fake.calls).toHaveLength(2);
    expect(read(settings)).toBe(beforeSettings);
    expect(read(claudeJson)).toBe(beforeJson);
    // İ-03: a partial run is a change too: the copies and the commands, as kind `plugin`
    expect(store.setupChanges()).toHaveLength(rows + 3);
    expect(kinds().slice(rows)).toEqual(['plugin', 'plugin', 'plugin']);
    expect(store.setupChanges()[rows]?.backupPath).toBe(out.backups?.[0]?.backup);
    expect(logs.find((l) => l.step === 'install')).toMatchObject({ level: 'error', code: 'exit-1' });

    // While the mod is silent every step is planned again: the record says what this engine did,
    // not what is installed now (decision 0029 item 30).
    const again = service({ runner: fake.runner }).plan({ level: 3 });
    expect(again.commands?.map((c) => c.argv[2])).toEqual(['marketplace', 'install', 'configure']);
  });

  it('the first command failing leaves no row: nothing ran', async () => {
    onPath('exe');
    level2();
    const rows = store.setupChanges().length;
    const fake = fakeRunner(() => ({ ok: false, code: 1, reason: 'exit' }));
    const svc = service({ runner: fake.runner });
    const out = await svc.applyPlan(svc.plan({ level: 3 }).planId ?? '');
    expect(out).toMatchObject({ ok: false, reason: 'command', index: 0 });
    expect(store.setupChanges()).toHaveLength(rows);
  });

  it('a copy that cannot be made stops the run before any command', async () => {
    onPath('exe');
    level2();
    // the backups folder is a file: no copy can go in
    fs.rmSync(path.join(home, 'backups'), { recursive: true, force: true });
    fs.writeFileSync(path.join(home, 'backups'), '');
    const fake = fakeRunner();
    const svc = service({ runner: fake.runner });
    expect(await svc.applyPlan(svc.plan({ level: 3 }).planId ?? '')).toEqual({ ok: false, reason: 'write' });
    expect(fake.calls).toEqual([]);
    expect(logs.find((l) => l.msg === 'setup.backup')).toMatchObject({ level: 'error' });
  });

  it('a step this engine already did may fail as done and the run goes on; any other failure stops it', async () => {
    onPath('exe');
    level2();
    // The first run adds the marketplace, then the install fails.
    const first = fakeRunner((args) => (args[1] === 'install' ? { ok: false, code: 1, reason: 'exit' } : undefined));
    const one = service({ runner: first.runner });
    await one.applyPlan(one.plan({ level: 3 }).planId ?? '');

    // The second run: adding the marketplace again fails ("already there"); install and configure run.
    const second = fakeRunner((args) =>
      args[1] === 'marketplace' ? { ok: false, code: 1, reason: 'exit' } : undefined,
    );
    const two = service({ runner: second.runner });
    const out = await two.applyPlan(two.plan({ level: 3 }).planId ?? '');
    expect(out.ok).toBe(true);
    expect(out.ok && out.commands?.map((c) => [c.argv[2], c.ok])).toEqual([
      ['marketplace', false],
      ['install', true],
      ['configure', true],
    ]);
    expect(second.calls).toHaveLength(3);

    // A step that did not start (or timed out) is no "already done": it stops the run.
    const third = fakeRunner((args) => (args[1] === 'install' ? { ok: false, reason: 'timeout' } : undefined));
    const three = service({ runner: third.runner });
    const stopped = await three.applyPlan(three.plan({ level: 3 }).planId ?? '');
    expect(stopped).toMatchObject({ ok: false, reason: 'command', index: 1 });
    expect(third.calls).toHaveLength(2);
  });

  it('a file the plan writes, changed after the plan, stops it before any command runs', async () => {
    onPath('exe');
    level2();
    const fake = fakeRunner();
    // heard hooks with a silent band: the commands again, and our hooks out of the settings file
    const svc = service({ runner: fake.runner, heard: heardAt({ hooks: T0 - MIN }) });
    const plan = svc.plan({ level: 3 });
    expect(plan.files.map((f) => f.file)).toEqual([settings]);
    const edited = read(settings).replace('{', '{\n  "model": "opus",');
    fs.writeFileSync(settings, edited);
    expect(await svc.applyPlan(plan.planId ?? '')).toEqual({ ok: false, reason: 'changed' });
    expect(fake.calls).toEqual([]);
    expect(read(settings)).toBe(edited);
  });

  it('when the commands leave a file that cannot be changed any more, it stays as they left it', async () => {
    onPath('exe');
    level2();
    const beforeJson = read(claudeJson);
    const fake = fakeRunner((args) => {
      if (args[1] === 'install') fs.writeFileSync(settings, '{ broken');
      return undefined;
    });
    const svc = service({ runner: fake.runner, heard: heardAt({ hooks: T0 - MIN }) });
    const out = await svc.applyPlan(svc.plan({ level: 3 }).planId ?? '');
    expect(out).toMatchObject({ ok: false, reason: 'changed' });
    if (out.ok || out.reason === 'command') return;
    expect(out.commands?.every((c) => c.ok)).toBe(true);
    expect(out.commands).toHaveLength(3);
    expect(out.backups).toHaveLength(2);
    expect(read(settings)).toBe('{ broken');
    expect(read(claudeJson)).toBe(beforeJson);
    // the commands ran: that is kept, so undo can take the plugin back
    expect(kinds().at(-1)).toBe('plugin');
  });

  it('the synchronous apply never runs commands', () => {
    onPath('exe');
    const fake = fakeRunner();
    const svc = service({ runner: fake.runner });
    expect(svc.apply(svc.plan({ level: 3 }).planId ?? '')).toEqual({ ok: false, reason: 'plan' });
    expect(fake.calls).toEqual([]);
  });
});

describe('[ENT-KURULUM] level 3: a wrapper or no command on PATH', () => {
  it('a .cmd wrapper: the plan shows the commands for the person and offers nothing to apply', () => {
    const cmd = onPath('cmd');
    level2();
    const before = read(settings);
    const fake = fakeRunner();
    const plan = service({ runner: fake.runner }).plan({ level: 3 });
    expect(plan.blocked).toBeUndefined();
    expect(plan.commandsBy).toBe('person');
    // the person types the command's name in their own terminal
    expect(plan.commands?.map((c) => c.argv[0])).toEqual(['claude', 'claude', 'claude']);
    expect(plan.commands?.[2]?.note).toEqual({
      key: 'setup.command.configure.byPerson',
      params: { port: PORT, tokenFile: path.join(home, 'token') },
    });
    expect(plan.planId).toBeUndefined();
    expect(plan.files).toEqual([]);
    expect(keys(plan.summary)).toEqual([
      'setup.plan.plugin.install',
      'setup.plan.plugin.byPerson.wrapper',
      'setup.plan.plugin.again',
    ]);
    expect(plan.summary[1]?.params).toEqual({ file: cmd });
    expect(fake.calls).toEqual([]);
    expect(read(settings)).toBe(before);
  });

  it('no command on PATH: the same, with the note that says so', () => {
    const plan = service().plan({ level: 3 });
    expect(plan.commandsBy).toBe('person');
    expect(keys(plan.summary)[1]).toBe('setup.plan.plugin.byPerson.missing');
    expect(plan.planId).toBeUndefined();
  });

  it('a folder whose path a shell reads differently is not shown to the person to copy', () => {
    onPath('cmd');
    for (const name of ['a$b', 'a`b', 'a%PATH%b', "a'b"]) {
      const odd = path.join(tmp, name);
      pluginTree(odd);
      const plan = service({ pluginRoot: odd }).plan({ level: 3 });
      expect(plan.blocked).toEqual({ key: 'setup.blocked.pluginRootShell', params: { root: odd } });
      expect(plan.commands).toBeUndefined();
      expect(plan.planId).toBeUndefined();
    }
    // the engine starts its program without a shell: the same folder is fine there
    onPath('exe');
    const odd = path.join(tmp, 'a$b');
    expect(service({ pluginRoot: odd }).plan({ level: 3 }).blocked).toBeUndefined();
  });

  it('shellUnsafe names the characters of every shell the person may use', () => {
    for (const c of ['$', '`', '%', '"', "'", '\n', '\r']) expect(shellUnsafe(`C:\\a${c}b`)).toBe(true);
    expect(shellUnsafe('C:\\Program Files\\tools (x86)\\a & b; c')).toBe(false);
  });

  it('once the plugin runs and its hooks are heard, the person gets the file part to apply', () => {
    onPath('cmd');
    level2();
    // the band alone: nothing to write yet
    const early = service({ plugin: () => ({ at: T0 - MIN }) }).plan({ level: 3 });
    expect(early.commands).toBeUndefined();
    expect(keys(early.summary)).toEqual([
      'setup.plan.plugin.running',
      'setup.plan.plugin.stay',
      'setup.plan.plugin.keep',
      'setup.plan.nothing',
    ]);
    expect(early.summary[0]?.params).toEqual({ minutes: 10 });
    expect(early.planId).toBeUndefined();
    const svc = service({ plugin: () => ({ at: T0 - MIN }), heard: heardAt({ hooks: T0 }) });
    const plan = svc.plan({ level: 3 });
    expect(plan.commands).toBeUndefined();
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
    expect(json(settings).hooks).toBeUndefined();
  });
});

describe('[ENT-KURULUM] level 3: status and undo', () => {
  it('the plugin channel is on for ten minutes after a tick, and the level is 3 then', () => {
    let last: { at: number; version?: string } | undefined;
    const svc = service({ plugin: () => last });
    expect(svc.status()).toMatchObject({ level: 0, channels: { plugin: 'off' } });
    last = { at: T0, version: '0.9.0' };
    expect(svc.status()).toMatchObject({ level: 3, channels: { plugin: 'on' }, pluginVersion: '0.9.0' });
    clock.set(T0 + 10 * MIN + 1);
    expect(svc.status()).toMatchObject({ level: 0, channels: { plugin: 'off' }, pluginVersion: '0.9.0' });
  });

  it('undo uninstalls what this engine installed, by command, then takes our entries out by name', async () => {
    onPath('exe');
    level2();
    const fake = fakeRunner((args) => {
      if (args[1] === 'install') agentEnables();
      if (args[1] === 'uninstall') {
        const s = json(settings);
        delete s.enabledPlugins;
        fs.writeFileSync(settings, `${JSON.stringify(s, null, 2)}\n`);
      }
      return undefined;
    });
    const svc = service({ runner: fake.runner });
    expect(await svc.applyPlan(svc.plan({ level: 3 }).planId ?? '')).toMatchObject({ ok: true });

    const undo = svc.undo();
    expect(undo.commandsBy).toBe('engine');
    const exe = path.join(bin, 'claude.exe');
    expect(undo.commands?.map((c) => c.argv)).toEqual([
      [exe, 'plugin', 'uninstall', PLUGIN, '--scope', 'user'],
      [exe, 'plugin', 'marketplace', 'remove', brand.marketplaceName],
    ]);
    expect(keys(undo.summary)[0]).toBe('setup.undo.plugin');
    expect(keys(undo.summary).at(-1)).toBe('setup.plan.restart');
    const out = await svc.applyPlan(undo.planId ?? '');
    expect(out).toMatchObject({ ok: true, kind: 'undo' });
    expect(fake.calls.slice(3).map((c) => c.args[1])).toEqual(['uninstall', 'marketplace']);
    expect(fake.calls.slice(3).every((c) => c.input === undefined)).toBe(true);
    expect(read(settings)).toBe('{}\n');
    expect(json(claudeJson)).toEqual({ numStartups: 3, mcpServers: {} });
    // the two files written, then the copies taken before the commands, then the commands
    expect(kinds().slice(-5)).toEqual(['undo', 'undo', 'plugin-undo', 'plugin-undo', 'plugin-undo']);
    expect(store.setupChanges().find((c) => c.summary.includes('"plugin"'))?.undoneAt).toBe(T0);
    // nothing of ours is left to take back
    expect(service().undo().commands).toBeUndefined();
  });

  it('a plugin this engine did not install is left to the person', () => {
    onPath('exe');
    level2();
    const undo = service({ plugin: () => ({ at: T0 }) }).undo();
    expect(undo.commands).toBeUndefined();
    expect(keys(undo.summary)[0]).toBe('setup.undo.plugin.manual');
    expect(keys(undo.summary).at(-1)).toBe('setup.plan.restart');
  });
});

describe('[GUV-YEREL] TH-11: where the plugin comes from', () => {
  it('the install root is the first folder up with a package.json; the plugin is taken only from there', () => {
    const inst = path.join(tmp, 'inst');
    const deep = path.join(inst, 'dist', 'engine');
    fs.mkdirSync(deep, { recursive: true });
    fs.writeFileSync(path.join(inst, 'package.json'), JSON.stringify({ name: 'published' }));
    pluginTree(inst);
    expect(installRoot(deep)).toBe(inst);
    expect(findPluginRoot(deep)).toBe(inst);
  });

  it('a marketplace above the package root is never picked', () => {
    const outer = path.join(tmp, 'outer');
    pluginTree(outer);
    const pkg = path.join(outer, 'pkg');
    fs.mkdirSync(path.join(pkg, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: 'published' }));
    expect(installRoot(path.join(pkg, 'dist'))).toBe(pkg);
    expect(findPluginRoot(path.join(pkg, 'dist'))).toBeUndefined();
    // nor above a workspace member whose root is no workspace
    const member = path.join(outer, 'packages', 'engine');
    fs.mkdirSync(path.join(member, 'src'), { recursive: true });
    fs.writeFileSync(
      path.join(member, 'package.json'),
      JSON.stringify({ name: `@${brand.cli}/engine`, private: true }),
    );
    fs.writeFileSync(path.join(outer, 'package.json'), '{}');
    expect(findPluginRoot(path.join(member, 'src'))).toBeUndefined();
  });

  it('in the repository the engine package hops once to its workspace root', () => {
    const ws = path.join(tmp, 'ws');
    const member = path.join(ws, 'packages', 'engine');
    fs.mkdirSync(path.join(member, 'src', 'setup'), { recursive: true });
    fs.writeFileSync(
      path.join(member, 'package.json'),
      JSON.stringify({ name: `@${brand.cli}/engine`, private: true }),
    );
    fs.writeFileSync(path.join(ws, 'package.json'), '{}');
    fs.writeFileSync(path.join(ws, 'pnpm-workspace.yaml'), 'packages: []\n');
    pluginTree(ws);
    expect(findPluginRoot(path.join(member, 'src', 'setup'))).toBe(ws);
    // a private package of another scope is a root of its own
    fs.writeFileSync(path.join(member, 'package.json'), JSON.stringify({ name: '@other/engine', private: true }));
    expect(installRoot(path.join(member, 'src'))).toBe(member);
  });

  it('the default is this repository, which holds our plugin', () => {
    const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    expect(findPluginRoot()).toBe(repo);
    expect(isPluginRoot(repo)).toBe(true);
  });

  it('a wrong source, a wrong plugin name, a manifest of another plugin or a second entry is refused', () => {
    const other = { name: brand.marketplaceName, plugins: [{ name: brand.pluginName, source: './elsewhere' }] };
    const cases: Array<[unknown, unknown]> = [
      [other, { name: brand.pluginName }],
      [{ name: brand.marketplaceName, plugins: [{ name: 'another', source: './plugin' }] }, { name: brand.pluginName }],
      [MARKETPLACE, { name: 'another' }],
      [{ ...MARKETPLACE, plugins: [...MARKETPLACE.plugins, { name: brand.pluginName, source: './x' }] }, {}],
      [{ ...MARKETPLACE, name: 'another' }, { name: brand.pluginName }],
      [{ name: brand.marketplaceName }, { name: brand.pluginName }],
    ];
    cases.forEach(([market, manifest], i) => {
      const dir = path.join(tmp, `case-${i}`);
      pluginTree(dir, market, manifest);
      expect(isPluginRoot(dir)).toBe(false);
    });
    // a marketplace file past 64 KiB is not read
    const big = path.join(tmp, 'big');
    pluginTree(big, { ...MARKETPLACE, pad: 'x'.repeat(70 * 1024) });
    expect(isPluginRoot(big)).toBe(false);
    expect(isPluginRoot(root)).toBe(true);
    expect(isPluginRoot(path.join(tmp, 'nowhere'))).toBe(false);
  });
});

describe('[GUV-YEREL] TH-17/18: the command on PATH and how it runs', () => {
  it('only absolute local PATH folders are looked into; a relative, device or network one never is', () => {
    const win = process.platform === 'win32';
    const abs = path.join(tmp, 'tools');
    const entries = ['bin', '.', '', '\\bin', '\\\\server.invalid\\share', '//server.invalid/share', `"${abs}"`];
    if (win) entries.splice(5, 0, '\\\\?\\UNC\\server.invalid\\share', '\\\\?\\C:\\tools', 'C:relative');
    const env = { PATH: entries.join(win ? ';' : ':'), PATHEXT: '.EXE' };
    const asked: string[] = [];
    const found = findOnPath('claude', env, process.platform, (file) => {
      asked.push(file);
      return true;
    });
    const expected = path.join(abs, win ? 'claude.exe' : 'claude');
    expect(asked).toEqual([expected]);
    expect(found).toBe(expected);
    expect(pathFolders(env)).toEqual([abs]);
  });

  it('a program runs from the engine; a .cmd or .bat wrapper, or none, from the person', () => {
    expect(commandRunnable('/usr/local/bin/claude')).toBe('engine');
    expect(commandRunnable('C:\\tools\\claude.exe')).toBe('engine');
    expect(commandRunnable('C:\\npm\\claude.CMD')).toBe('wrapper');
    expect(commandRunnable('C:\\npm\\claude.bat')).toBe('wrapper');
    expect(commandRunnable(undefined)).toBe('missing');
  });

  it('the default runner starts a program without a shell, in the folder given, with the input and a time limit', async () => {
    const node = process.execPath;
    const env = { PATH: process.env.PATH };
    const cwd = tmp;
    const reads = "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>process.exit(d==='{\"a\":1}'?0:3))";
    expect(await execFileRunner.run(node, ['-e', reads], { input: '{"a":1}', timeoutMs: 20_000, cwd, env })).toEqual({
      ok: true,
      code: 0,
    });
    expect(await execFileRunner.run(node, ['-e', 'process.exit(4)'], { timeoutMs: 20_000, cwd, env })).toEqual({
      ok: false,
      code: 4,
      reason: 'exit',
    });
    expect(await execFileRunner.run(node, ['-e', 'setTimeout(()=>{},30000)'], { timeoutMs: 300, cwd, env })).toEqual({
      ok: false,
      reason: 'timeout',
    });
    expect(await execFileRunner.run(path.join(tmp, 'absent.exe'), [], { timeoutMs: 1000, cwd, env })).toEqual({
      ok: false,
      reason: 'start',
    });
    // `;` and `&` are plain characters to a program started without a shell
    const echo = "process.exit(process.argv[1]==='a & b; c'?0:5)";
    expect((await execFileRunner.run(node, ['-e', echo, 'a & b; c'], { timeoutMs: 20_000, cwd, env })).ok).toBe(true);
    // the folder it runs in is the one given
    const where =
      "const fs=require('fs');process.exit(fs.realpathSync(process.cwd())===fs.realpathSync(process.argv[1])?0:6)";
    const user = path.join(tmp, 'user');
    fs.mkdirSync(user);
    expect(await execFileRunner.run(node, ['-e', where, user], { timeoutMs: 20_000, cwd: user, env })).toEqual({
      ok: true,
      code: 0,
    });
  });
});

describe('[ENT-KURULUM] the plugin heard (via=plugin)', () => {
  it('keeps the last time per route in memory, and in the store at most once a minute', () => {
    const writes: unknown[] = [];
    const saved = new Map<string, unknown>();
    const book = {
      getSetting: (k: string) => saved.get(k),
      setSetting: (k: string, v: unknown) => {
        writes.push(v);
        saved.set(k, v);
      },
    };
    const heard = new PluginHeard({ clock, store: book });
    expect(heard.last('claude-code', 'hooks')).toBeUndefined();
    heard.note('claude-code', 'hooks');
    clock.set(T0 + 30_000);
    heard.note('claude-code', 'hooks');
    expect(heard.last('claude-code', 'hooks')).toBe(T0 + 30_000);
    expect(writes).toEqual([{ hooks: T0 }]);
    clock.set(T0 + HEARD_SAVE_MS);
    heard.note('claude-code', 'hooks');
    heard.note('claude-code', 'mcp');
    expect(writes).toEqual([{ hooks: T0 }, { hooks: T0 + 60_000 }, { hooks: T0 + 60_000, mcp: T0 + 60_000 }]);
    // an engine started later reads what was kept
    const later = new PluginHeard({ clock, store: book });
    expect(later.last('claude-code', 'hooks')).toBe(T0 + 60_000);
    expect(later.last('claude-code', 'mcp')).toBe(T0 + 60_000);
    expect(later.last('codex', 'mcp')).toBeUndefined();
  });

  it('never throws from a receiver; a stored value that is not a time is not one', () => {
    const errors: unknown[] = [];
    const broken = {
      getSetting: () => {
        throw new Error('locked');
      },
      setSetting: () => {
        throw new Error('locked');
      },
    };
    const heard = new PluginHeard({ clock, store: broken, onError: (e) => errors.push(e) });
    expect(() => heard.note('claude-code', 'hooks')).not.toThrow();
    expect(heard.last('claude-code', 'hooks')).toBe(T0);
    expect(errors.length).toBe(2);
    const odd = new PluginHeard({
      clock,
      store: { getSetting: () => ({ hooks: 'soon', mcp: Number.POSITIVE_INFINITY }), setSetting: () => {} },
    });
    expect(odd.last('claude-code', 'hooks')).toBeUndefined();
    expect(odd.last('claude-code', 'mcp')).toBeUndefined();
  });
});

describe('[GUV-YEREL] level 3 through the routes', () => {
  type Fetch = (r: Request) => Response | Promise<Response>;
  const build = (svc: SetupService, heard?: PluginHeard): Fetch => {
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    return createApp({
      token: TOKEN,
      port: () => PORT,
      pipeline,
      setup: svc,
      mcp: { handler: { fetch: async () => Response.json({ jsonrpc: '2.0', id: 1, result: {} }) } },
      ...(heard ? { pluginHeard: (route: PluginRoute) => heard.note('claude-code', route) } : {}),
    }).fetch;
  };
  async function call(app: Fetch, p: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await app(
      new Request(`http://127.0.0.1:${PORT}${p}`, {
        method: p === '/api/v1/setup' ? 'GET' : 'POST',
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...headers,
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await res.text();
    return { status: res.status, body: (text === '' ? undefined : JSON.parse(text)) as unknown };
  }

  it('plans with the commands as text, applies them, and reports the plugin channel', async () => {
    const exe = onPath('exe');
    const fake = fakeRunner();
    const app = build(service({ runner: fake.runner, plugin: () => ({ at: T0, version: '0.9.0' }) }));
    const status = SetupStatus.parse((await call(app, '/api/v1/setup', undefined)).body);
    expect(status.agents[0]).toMatchObject({ level: 3, channels: { plugin: 'on' }, pluginVersion: '0.9.0' });

    const offline = build(service({ runner: fake.runner }));
    const planned = await call(offline, '/api/v1/setup/plan?lang=en', { agent: 'claude-code', level: 3 });
    expect(planned.status).toBe(200);
    const plan = SetupPlan.parse(planned.body);
    expect(plan.commandsBy).toBe('engine');
    expect(plan.commands?.[0]?.argv[0]).toBe(exe);
    expect(plan.commands?.[0]?.text.endsWith(` plugin marketplace add "${root}"`)).toBe(true);
    expect(plan.commands?.[1]?.text.endsWith(` plugin install ${PLUGIN} --scope user`)).toBe(true);
    expect(plan.commands?.[2]?.note.text).toBe(
      `Gives the plugin the port (${PORT}) and the connection key; both are passed privately, not on the command line.`,
    );
    expect(JSON.stringify(planned.body)).not.toContain(TOKEN);

    const applied = await call(offline, '/api/v1/setup/apply', { planId: plan.planId });
    expect(applied.status).toBe(200);
    expect(SetupApplied.parse(applied.body).commands).toHaveLength(3);
  });

  it('a failed command answers 503 with its place, and says when the files were copied first', async () => {
    onPath('exe');
    const fake = fakeRunner((args) => (args[1] === 'configure' ? { ok: false, reason: 'timeout' } : undefined));
    const app = build(service({ runner: fake.runner }));
    const plan = SetupPlan.parse((await call(app, '/api/v1/setup/plan', { agent: 'claude-code', level: 3 })).body);
    const failed = await call(app, '/api/v1/setup/apply', { planId: plan.planId });
    expect(failed.status).toBe(503);
    // no agent file was there to copy
    expect(Problem.parse(failed.body)).toMatchObject({ code: 'unavailable', detail: 'command:2' });
    expect(fs.existsSync(settings)).toBe(false);

    level2();
    const again = SetupPlan.parse((await call(app, '/api/v1/setup/plan', { agent: 'claude-code', level: 3 })).body);
    const failedAgain = await call(app, '/api/v1/setup/apply', { planId: again.planId });
    expect(Problem.parse(failedAgain.body)).toMatchObject({ code: 'unavailable', detail: 'command:2:backup' });
  });

  it('the level 3 plan needs the token and a local origin like every route', async () => {
    onPath('exe');
    const fake = fakeRunner();
    const app = build(service({ runner: fake.runner }));
    const req = { agent: 'claude-code', level: 3 };
    expect((await call(app, '/api/v1/setup/plan', req, { authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await call(app, '/api/v1/setup/plan', req, { origin: 'http://evil.example' })).status).toBe(403);
    expect((await call(app, '/api/v1/setup/plan', req, { host: 'evil.example' })).status).toBe(403);
    expect(fake.calls).toEqual([]);
  });

  it('a hook or MCP request with via=plugin that passed the checks is noted per route; others are not', async () => {
    const heard = new PluginHeard({ clock, store });
    const app = build(service(), heard);
    const hook = { hook_event_name: 'SessionStart', session_id: 's-1', cwd: tmp };
    const rpc = { jsonrpc: '2.0', id: 1, method: 'ping' };
    // without via, with the wrong key, or from another host: nothing
    await call(app, '/ingest/claude-code/hooks', hook);
    await call(app, '/mcp', rpc);
    expect((await call(app, '/ingest/claude-code/hooks?via=plugin', hook, { authorization: 'Bearer x' })).status).toBe(
      401,
    );
    expect((await call(app, '/mcp?via=plugin', rpc, { authorization: 'Bearer x' })).status).toBe(401);
    expect((await call(app, '/mcp?via=plugin', rpc, { host: 'evil.example' })).status).toBe(403);
    expect((await call(app, '/mcp?via=other', rpc)).status).toBe(200);
    expect(heard.last('claude-code', 'hooks')).toBeUndefined();
    expect(heard.last('claude-code', 'mcp')).toBeUndefined();

    clock.set(T0 + MIN);
    await call(app, '/ingest/claude-code/hooks?via=plugin', hook);
    expect(heard.last('claude-code', 'hooks')).toBe(T0 + MIN);
    expect(heard.last('claude-code', 'mcp')).toBeUndefined();
    clock.set(T0 + 2 * MIN);
    expect((await call(app, '/mcp?via=plugin', rpc)).status).toBe(200);
    expect(heard.last('claude-code', 'mcp')).toBe(T0 + 2 * MIN);
    // kept in the store for the next engine
    expect(new PluginHeard({ clock, store }).last('claude-code', 'mcp')).toBe(T0 + 2 * MIN);
  });
});
