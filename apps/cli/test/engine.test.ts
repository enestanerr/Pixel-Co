// group: GUV-YEREL, ENT-KURULUM, BRM-KAYIT, TKR-OYNAT
// The command line against a real engine (docs/04 §5): start, status, stop, setup, import,
// doctor and the status line bridge. The engine runs in this process on a free port; the engine
// home, the agent folder and the user's home are temporary folders, never the real ones.
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { brand, envVar, LimitsReport, SessionSummary } from '@seyir/core';
import {
  type CommandRunner,
  DB_FILE,
  findEngine,
  LOCK_FILE,
  loadMigrations,
  MARKETPLACE_FILE,
  PLUGIN_MANIFEST,
  readToken,
  SqliteStore,
  SystemClock,
} from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';

const ROOT = fileURLToPath(new URL('../../../fixtures/claude-code/2.1.329/', import.meta.url));
const CODEX_BODIES = fileURLToPath(new URL('../../../fixtures/codex/0.171.0/hook-bodies.json', import.meta.url));
const STATUSLINE = readFileSync(path.join(ROOT, 'statusline', 'statusline.json'), 'utf8');

let root: string;
let user: string;
let home: string;
let agent: string;
let foreground: Promise<number> | undefined;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'cli-motor-'));
  user = path.join(root, 'user');
  home = path.join(user, '.home');
  agent = path.join(user, '.agent');
  mkdirSync(user, { recursive: true });
  foreground = undefined;
});

afterEach(async () => {
  if (findEngine(home)) await runCli(['stop'], make().io);
  if (foreground) await foreground;
  rmSync(root, { recursive: true, force: true });
});

interface Made {
  io: CliIo;
  out: string[];
  err: string[];
  written: string[];
  opened: string[];
}

function make(over: Partial<CliIo> = {}, env: Record<string, string> = {}): Made {
  const out: string[] = [];
  const err: string[] = [];
  const written: string[] = [];
  const opened: string[] = [];
  const io: CliIo = {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    write: (t) => written.push(t),
    env: { CLAUDE_CONFIG_DIR: agent, [envVar.home]: home, [envVar.port]: '0', [envVar.lang]: 'en', ...env },
    locale: 'en-US',
    home: user,
    openUrl: (u) => opened.push(u),
    ...over,
  };
  return { io, out, err, written, opened };
}

async function waitFor<T>(probe: () => T | undefined, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = probe();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** `start --foreground` here, as the background process would run it. */
async function runEngine(
  env: Record<string, string> = {},
  over: Partial<CliIo> = {},
): Promise<{ port: number; token: string; made: Made }> {
  const made = make(over, env);
  foreground = runCli(['start', '--foreground', '--no-open'], made.io);
  const ref = await waitFor(() => findEngine(home));
  return { port: ref.port, token: ref.token, made };
}

const LINK =
  /^If the workshop did not open, use this link \(valid for 5 minutes\): http:\/\/127\.0\.0\.1:\d+\/#\/auth\?t=[A-Za-z0-9_-]{32}$/;

describe('[GUV-YEREL] start, status, stop', () => {
  it('runs in the foreground; status and stop find it through the lock', async () => {
    const { port, made } = await runEngine();
    await waitFor(() => (made.out.length >= 3 ? true : undefined));
    expect(made.out[0]).toBe(`${brand.name} is running: http://127.0.0.1:${port}`);
    expect(made.out[1]).toMatch(LINK);
    expect(made.out[2]).toBe('The engine runs in this window; press Ctrl+C to stop it.');
    expect(made.opened).toEqual([]);

    const s = make();
    expect(await runCli(['status'], s.io)).toBe(0);
    expect(s.out.slice(0, 3)).toEqual([
      `${brand.name} is running · pid ${process.pid} · http://127.0.0.1:${port}`,
      'Open sessions: 0',
      'Claude Code: level 0 · hooks off · usage data off · status line off',
    ]);
    expect(s.out[3]).toMatch(LINK);

    const stop = make();
    expect(await runCli(['stop'], stop.io)).toBe(0);
    expect(stop.out).toEqual([`${brand.name} stopped.`]);
    expect(await foreground).toBe(0);
    foreground = undefined;
    expect(existsSync(path.join(home, LOCK_FILE))).toBe(false);

    const again = make();
    expect(await runCli(['stop'], again.io)).toBe(0);
    expect(again.out).toEqual([`${brand.name} is not running.`]);
    const status = make();
    expect(await runCli(['status'], status.io)).toBe(1);
    expect(status.out).toEqual([`${brand.name} is not running. To start it: ${brand.cli} start`]);
  });

  it('start opens the workshop signed in; a second start only opens it again', async () => {
    let spawned = 0;
    const spawnEngine = () => {
      spawned++;
      const child = make();
      foreground = runCli(['start', '--foreground', '--no-open'], child.io);
      return { exited: foreground.then(() => 0) };
    };
    const first = make({ spawnEngine });
    expect(await runCli(['start'], first.io)).toBe(0);
    expect(spawned).toBe(1);
    expect(first.opened).toHaveLength(1);
    expect(first.opened[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/#\/auth\?t=[A-Za-z0-9_-]{32}$/);

    const second = make({ spawnEngine });
    expect(await runCli([], second.io)).toBe(0);
    expect(spawned).toBe(1);
    expect(second.opened).toHaveLength(1);
    expect(second.opened[0]).not.toBe(first.opened[0]);

    const quiet = make({ spawnEngine }, { [envVar.noOpen]: '1' });
    expect(await runCli(['start'], quiet.io)).toBe(0);
    expect(quiet.opened).toEqual([]);
    expect(quiet.out[1]).toMatch(LINK);
  });

  it('a busy port is reported, not swapped for another', async () => {
    const { port } = await runEngine();
    const otherHome = path.join(root, 'other');
    const f = make({}, { [envVar.home]: otherHome, [envVar.port]: String(port) });
    expect(await runCli(['start', '--foreground', '--no-open'], f.io)).toBe(1);
    expect(f.err).toEqual([
      `Port ${port} is used by another program. Set ${envVar.port} to choose another port; the hooks stay on the old port until you run setup again.`,
    ]);
  });

  it('a data file this build cannot open is explained, not thrown: newer, or an upgrade that failed', async () => {
    mkdirSync(home, { recursive: true });
    const file = path.join(home, DB_FILE);
    const steps = loadMigrations();
    const newer = [...steps, { version: steps.length + 1, name: 'newer', sql: 'CREATE TABLE newer (a TEXT) STRICT;' }];
    SqliteStore.open(file, { clock: new SystemClock(), migrations: newer }).close();
    const tooNew = make();
    expect(await runCli(['start', '--foreground', '--no-open'], tooNew.io)).toBe(1);
    expect(tooNew.err).toEqual([`The data file was written by a newer version; update ${brand.name}.`]);

    // An upgrade that fails: the table migration 6 makes is there already, so that step stops.
    rmSync(home, { recursive: true, force: true });
    mkdirSync(home, { recursive: true });
    SqliteStore.open(file, { clock: new SystemClock(), migrations: steps.slice(0, 5) }).close();
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE session_trail (x TEXT)');
    db.close();
    const failed = make();
    expect(await runCli(['start', '--foreground', '--no-open'], failed.io)).toBe(1);
    expect(failed.err).toEqual([
      `The data file could not be upgraded to this version and was left as it was; the previous version of ${brand.name} still opens it. The copy taken before the upgrade is in ~${path.sep}.home, its name starting with ${brand.cli}.db.bak-.`,
    ]);
    expect(existsSync(`${file}.bak-5`)).toBe(true);
  });

  it('an unknown option exits with 2', async () => {
    for (const cmd of [
      ['start', '--fast'],
      ['stop', '--now'],
      ['status', '-x'],
      ['doctor', 'x'],
    ]) {
      const f = make();
      expect(await runCli(cmd, f.io)).toBe(2);
      expect(f.err[0]).toBe(`Unknown option: ${cmd[1]}`);
    }
  });
});

describe('[ENT-KURULUM] setup from the command line', () => {
  it('through the running engine: writes after yes, and undo takes it back', async () => {
    const { token } = await runEngine();
    const f = make();
    expect(await runCli(['setup', '--yes'], f.io)).toBe(0);
    const settings = path.join(agent, 'settings.json');
    expect(f.out[0]).toBe(
      `Claude Code will tell ${brand.name} on this computer about every step (18 hook events). Nothing goes to the internet.`,
    );
    expect(f.out).toContain(`File: ${settings}`);
    expect(f.out).toContain('--- /dev/null');
    expect(f.out).toContain(`Written: ${settings}`);
    expect(f.out.at(-1)).toBe('Claude Code: level 1 · hooks on · usage data on · status line off');
    expect(f.out.join('\n')).toContain('«gizli»');
    expect(f.out.join('\n')).not.toContain(token);
    expect(JSON.parse(readFileSync(settings, 'utf8')).env[envVar.token]).toBe(token);

    const undo = make();
    expect(await runCli(['setup', '--undo', '--yes'], undo.io)).toBe(0);
    expect(undo.out[0]).toBe(`The ${brand.name} hooks will be removed (18 handlers).`);
    expect(undo.out.some((l) => l.startsWith('Backup: '))).toBe(true);
    expect(readFileSync(settings, 'utf8')).toBe('{}\n');
  });

  it('without an engine: asks first, and writes nothing without a yes', async () => {
    const settings = path.join(agent, 'settings.json');
    const env = { [envVar.port]: '47999' };
    const no = make({ ask: async () => 'n' }, env);
    expect(await runCli(['setup'], no.io)).toBe(0);
    expect(no.out.at(-1)).toBe('Nothing was written.');
    expect(existsSync(settings)).toBe(false);

    const nobody = make({}, env);
    expect(await runCli(['setup'], nobody.io)).toBe(1);
    expect(nobody.err).toEqual(['Could not ask for confirmation; add --yes to apply.']);
    expect(existsSync(settings)).toBe(false);

    const asked: string[] = [];
    const yes = make(
      {
        ask: async (q) => {
          asked.push(q);
          return 'y';
        },
      },
      env,
    );
    expect(await runCli(['setup', '--status-line'], yes.io)).toBe(0);
    expect(asked).toEqual(['Write this change? [y/N] ']);
    const written = JSON.parse(readFileSync(settings, 'utf8'));
    expect(written.env[envVar.token]).toBe(readToken(home));
    expect(written.hooks.Stop[0].hooks[0].url).toBe('http://127.0.0.1:47999/ingest/claude-code/hooks');
    expect(written.statusLine).toEqual({ type: 'command', command: `${brand.cli} statusline` });
  });

  it('refuses another level, and a settings file that is not JSON', async () => {
    const level = make();
    expect(await runCli(['setup', '--level', '4'], level.io)).toBe(2);
    expect(level.err).toEqual(['There is no level 4; nothing was set up. Run with --level 1, --level 2 or --level 3.']);
    mkdirSync(agent, { recursive: true });
    writeFileSync(path.join(agent, 'settings.json'), '{ broken');
    const broken = make();
    expect(await runCli(['setup', '--yes'], broken.io)).toBe(1);
    expect(broken.err).toEqual([
      'The settings file is not valid JSON; nothing will be written. Fix the file and try again.',
    ]);
    expect(readFileSync(path.join(agent, 'settings.json'), 'utf8')).toBe('{ broken');
  });

  it('--agent sets up Codex CLI in its own folder and says what is left to do in it', async () => {
    // A12 (decision 0032 annex 11): CODEX_HOME points at a temporary folder, never the real one.
    const codexHome = path.join(user, 'codex-home');
    const hooks = path.join(codexHome, 'hooks.json');
    const env = { [envVar.port]: '47999', CODEX_HOME: codexHome };
    const f = make({ hookCommand: { node: '/opt/node/bin/node', cli: '/opt/app/cli.js' } }, env);
    expect(await runCli(['setup', '--agent', 'codex', '--yes'], f.io)).toBe(0);
    expect(f.out[0]).toBe(
      `Codex CLI will tell ${brand.name} on this computer about every step (7 hook events). Nothing goes to the internet.`,
    );
    expect(f.out[1]).toBe('Open Codex CLI sessions see the change after a restart.');
    expect(f.out).toContain(`Written: ${hooks}`);
    expect(f.out.at(-1)).toBe('In Codex CLI, type /hooks and approve the new hooks; no live feed comes until you do.');
    const written = JSON.parse(readFileSync(hooks, 'utf8'));
    expect(Object.keys(written.hooks)).toEqual([
      'SessionStart',
      'PreToolUse',
      'PostToolUse',
      'SubagentStart',
      'SubagentStop',
      'Stop',
      'SessionEnd',
    ]);
    expect(written.hooks.Stop[0].hooks[0].command).toContain('/opt/app/cli.js');
    expect(written.hooks.Stop[0].hooks[0].command).toContain('hook codex');
    // Claude Code's folder was not touched.
    expect(existsSync(path.join(agent, 'settings.json'))).toBe(false);

    const undo = make({ hookCommand: { node: '/opt/node/bin/node', cli: '/opt/app/cli.js' } }, env);
    expect(await runCli(['setup', '--agent', 'codex', '--undo', '--yes'], undo.io)).toBe(0);
    expect(undo.out[0]).toBe(`The ${brand.name} hooks will be removed (7 handlers).`);
    expect(JSON.parse(readFileSync(hooks, 'utf8'))).toEqual({});
  });

  it('--agent refuses an agent it does not know, and level 3 or the status line for another agent', async () => {
    const unknown = make();
    expect(await runCli(['setup', '--agent', 'nobody'], unknown.io)).toBe(2);
    expect(unknown.err).toEqual([
      'There is no agent called nobody; nothing was set up. Choose one of: claude-code, codex, gemini-cli.',
    ]);
    for (const extra of [['--level', '3'], ['--status-line']]) {
      const f = make();
      expect(await runCli(['setup', '--agent', 'gemini-cli', ...extra], f.io)).toBe(2);
      expect(f.err).toEqual([
        'Gemini CLI has levels 1 and 2 only, and no status line; nothing was set up. Run with --level 1 or --level 2.',
      ]);
    }
    expect(existsSync(path.join(user, '.gemini'))).toBe(false);
  });

  it('level 2 and the contract through the running engine: each asks on its own, undo takes each back', async () => {
    const { port, token } = await runEngine();
    const project = path.join(root, 'shop');
    mkdirSync(project);
    writeFileSync(path.join(project, 'CLAUDE.md'), '# Shop\n\nRun the tests before you commit.\n');
    const asked: string[] = [];
    const f = make({
      ask: async (q) => {
        asked.push(q);
        return 'y';
      },
    });
    expect(await runCli(['setup', '--level', '2', '--contract', project], f.io)).toBe(0);
    expect(asked).toEqual(['Write this change? [y/N] ', 'Write this change? [y/N] ']);
    const claudeJson = path.join(agent, '.claude.json');
    expect(f.out).toContain(`Written: ${path.join(agent, 'settings.json')}`);
    expect(f.out).toContain(`Written: ${claudeJson}`);
    expect(f.out).toContain(`Written: ${path.join(project, 'CLAUDE.md')}`);
    expect(f.out).toContain('Claude Code: level 2 · hooks on · usage data on · status line off');
    expect(f.out).toContain('The section will be written in English.');
    expect(f.out.join('\n')).not.toContain(token);
    expect(JSON.parse(readFileSync(claudeJson, 'utf8')).mcpServers[brand.mcpServerName]).toEqual({
      type: 'http',
      url: `http://127.0.0.1:${port}/mcp`,
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(readFileSync(path.join(project, 'CLAUDE.md'), 'utf8')).toContain(`\n<!-- ${brand.cli}:begin -->\n`);

    // `--contract` alone is about the project only.
    const contractOnly = make();
    expect(await runCli(['setup', '--undo', '--contract', project, '--yes'], contractOnly.io)).toBe(0);
    expect(readFileSync(path.join(project, 'CLAUDE.md'), 'utf8')).toBe('# Shop\n\nRun the tests before you commit.\n');
    expect(existsSync(claudeJson)).toBe(true);
    expect(JSON.parse(readFileSync(claudeJson, 'utf8')).mcpServers[brand.mcpServerName]).toBeDefined();

    const agentUndo = make();
    expect(await runCli(['setup', '--undo', '--yes'], agentUndo.io)).toBe(0);
    expect(JSON.parse(readFileSync(claudeJson, 'utf8'))).toEqual({ mcpServers: {} });
  });

  it('the contract without an engine: a new instruction file, and a folder that does not exist', async () => {
    const env = { [envVar.port]: '47999' };
    const project = path.join(root, 'blog');
    mkdirSync(project);
    const f = make({}, env);
    expect(await runCli(['setup', '--contract', project, '--yes'], f.io)).toBe(0);
    expect(f.out[0]).toBe(
      'CLAUDE.md does not exist; a new CLAUDE.md holding the traceability contract will be created.',
    );
    expect(f.out.at(-1)).toBe(`Written: ${path.join(project, 'CLAUDE.md')}`);
    expect(existsSync(path.join(agent, 'settings.json'))).toBe(false);
    const undo = make({}, env);
    expect(await runCli(['setup', '--undo', '--contract', project, '--yes'], undo.io)).toBe(0);
    expect(undo.out).toContain(`Removed: ${path.join(project, 'CLAUDE.md')}`);
    expect(existsSync(path.join(project, 'CLAUDE.md'))).toBe(false);

    const missing = make({}, env);
    expect(await runCli(['setup', '--contract', path.join(root, 'absent'), '--yes'], missing.io)).toBe(1);
    expect(missing.err).toEqual([`Folder not found: ${path.join(root, 'absent')}`]);
  });

  it('prints a terminal escape of the instruction file as text, never as the escape itself (S3)', async () => {
    const env = { [envVar.port]: '47999' };
    const project = path.join(root, 'esc');
    mkdirSync(project);
    // OSC 52 writes to the clipboard and CSI 2J clears the screen, when a terminal gets them raw.
    const body = '# Shop\n\nRun \u{1B}]52;c;aGk=\u{7} and \u{1B}[2J\n';
    writeFileSync(path.join(project, 'CLAUDE.md'), body);
    const f = make({}, env);
    expect(await runCli(['setup', '--contract', project, '--yes'], f.io)).toBe(0);
    for (const line of [...f.out, ...f.err]) {
      expect(line).not.toContain('\u{1B}');
      expect(line).not.toContain('\u{7}');
    }
    expect(f.out).toContain(' Run \\u001b]52;c;aGk=\\u0007 and \\u001b[2J');
    // Only the printing escapes: the file keeps what the person wrote.
    expect(readFileSync(path.join(project, 'CLAUDE.md'), 'utf8').startsWith(body)).toBe(true);
  });
});

describe('[BRM-KAYIT] import through the running engine', () => {
  it('prints the same report the engine counted', async () => {
    cpSync(path.join(ROOT, 'transcripts'), agent, { recursive: true });
    await runEngine();
    const f = make({}, { [envVar.lang]: 'tr' });
    expect(await runCli(['import'], f.io)).toBe(0);
    expect(f.out).toEqual([
      '2 dosya bakıldı; 0 dosyada yeni satır yok.',
      'Tanınan satır oranı: %85 (17/20).',
      '1 oturum, 17 olay eklendi.',
      'claude-haiku-5-5: 1 istek · girdi 5 · çıktı 40 · önbellek okuma 3.000 · önbellek yazma 1.200',
      'claude-opus-5-5: 4 istek · girdi 18 · çıktı 308 · önbellek okuma 67.100 · önbellek yazma 2.350',
      'Kayıt dosyasından okunan belirteç sayıları tahmindir.',
    ]);
    const s = make();
    await runCli(['status'], s.io);
    expect(s.out[1]).toBe('Open sessions: 0');
  });
});

describe('[GUV-YEREL] status line bridge and doctor', () => {
  it('passes the input on, prints its mark, and wraps the user command as it is', async () => {
    const off = make({ readStdin: async () => STATUSLINE });
    expect(await runCli(['statusline'], off.io)).toBe(0);
    expect(off.out).toEqual([`${brand.name} ○`]);

    const { port, token } = await runEngine();
    const on = make({ readStdin: async () => STATUSLINE });
    expect(await runCli(['statusline'], on.io)).toBe(0);
    expect(on.out).toEqual([`${brand.name} ●`]);
    let kinds: string[] = [];
    for (let i = 0; i < 200 && kinds.length === 0; i++) {
      const r = await fetch(`http://127.0.0.1:${port}/api/v1/limits`, {
        headers: { authorization: `Bearer ${token}` },
      });
      kinds = LimitsReport.parse(await r.json()).windows.map((w) => w.kind);
      if (kinds.length === 0) await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(kinds.sort()).toEqual(['five_hour', 'seven_day']);

    const calls: Array<[string, string]> = [];
    const wrapped = make({
      readStdin: async () => STATUSLINE,
      runShell: async (command, input) => {
        calls.push([command, input]);
        return 'my line\n';
      },
    });
    expect(await runCli(['statusline', '--wrap', 'echo "$X"'], wrapped.io)).toBe(0);
    expect(calls).toEqual([['echo "$X"', STATUSLINE]]);
    expect(wrapped.written).toEqual(['my line\n']);
    expect(wrapped.out).toEqual([]);

    const bad = make();
    expect(await runCli(['statusline', '--bogus'], bad.io)).toBe(2);
  });

  it('doctor shows the home as ~ and never the token', async () => {
    const stopped = make();
    expect(await runCli(['doctor'], stopped.io)).toBe(0);
    expect(stopped.out).toContain('Engine: not running');
    expect(stopped.out).toContain(`Data folder: ~${path.sep}.home`);

    const { port, token } = await runEngine();
    const f = make();
    expect(await runCli(['doctor'], f.io)).toBe(0);
    expect(f.out[0]).toMatch(new RegExp(`^${brand.name} \\S+ · Node v\\d+\\.\\d+\\.\\d+ · \\S+$`));
    expect(f.out).toContain('Connection key file: present');
    expect(f.out).toContain('Port: 0 (environment variable)');
    expect(f.out).toContain(`Engine: running (pid ${process.pid}, port ${port})`);
    expect(f.out).toContain(`Agent settings file: ~${path.sep}.agent${path.sep}settings.json (missing)`);
    expect(f.out).toContain('Claude Code: level 0 · hooks off · usage data off · status line off');
    expect(f.out).toContain('Claude Code version: not known yet (read once the agent sends data)');
    expect(f.out.find((l) => l.startsWith('Up for '))).toMatch(
      /^Up for \d+:\d\d:\d\d · 0 events queued · 0 events dropped since start$/,
    );
    expect(f.out.join('\n')).not.toContain(token);
    expect(f.out.join('\n')).not.toContain(user);
  });

  it('doctor writes the format guard: the agent version, the rates and what was not recognised', async () => {
    const { port, token } = await runEngine();
    const send = (body: unknown, route = '/ingest/claude-code/hooks') =>
      fetch(`http://127.0.0.1:${port}${route}`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    await send(JSON.parse(STATUSLINE), '/ingest/claude-code/statusline');
    // 4 known hooks and 16 of a kind the adapter does not know: 4 of 20 recognised.
    const stop = JSON.parse(readFileSync(path.join(ROOT, 'hooks', 'stop.json'), 'utf8'));
    for (let i = 0; i < 4; i++) await send(stop);
    for (let i = 0; i < 16; i++) await send({ ...stop, hook_event_name: 'BrandNewEvent' });
    const f = make();
    expect(await runCli(['doctor'], f.io)).toBe(0);
    expect(f.out).toContain('Claude Code version: 2.1.90 (from status line)');
    expect(f.out).toContain('hooks: 20% recognised over the last 20 records (20 since start)');
    expect(f.out).toContain(
      'Warning: the hooks channel has a low recognition rate; Claude Code may have been updated and some information may be missing.',
    );
    expect(f.out).toContain('  unknown events: BrandNewEvent ×16');
    expect(f.out).toContain('status line: 100% recognised over the last 1 records (1 since start)');
    // each channel's last event, as an age
    expect(f.out.filter((l) => /^Last event \((hooks|status line)\): .+ ago$/.test(l))).toHaveLength(2);
  });

  it('doctor names another agent’s channels after that agent (A12 gate)', async () => {
    const { port, token } = await runEngine();
    const send = (body: unknown) =>
      fetch(`http://127.0.0.1:${port}/ingest/codex/hooks`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
    const bodies = JSON.parse(readFileSync(CODEX_BODIES, 'utf8')) as Record<string, Record<string, unknown>>;
    const { transcript_path: _none, ...start } = bodies.SessionStart ?? {};
    // 5 session starts and 15 tool calls without their tool fields: 5 of 20 recognised.
    for (let i = 0; i < 5; i++) await send(start);
    for (let i = 0; i < 15; i++) await send({ hook_event_name: 'PreToolUse', session_id: 'codex-doctor-1' });
    const f = make();
    expect(await runCli(['doctor'], f.io)).toBe(0);
    expect(f.out).toContain('Codex CLI · hooks: 25% recognised over the last 20 records (20 since start)');
    expect(f.out).toContain(
      'Warning: the hooks channel has a low recognition rate; Codex CLI may have been updated and some information may be missing.',
    );
    expect(f.out.filter((l) => /^ {2}missing required fields: PreToolUse\.\w+ ×15$/.test(l))).toHaveLength(1);
    expect(f.out.filter((l) => /^Last event \(Codex CLI · hooks\): .+ ago$/.test(l))).toHaveLength(1);
    // Nothing of it is Claude Code's: no line of a Claude Code channel.
    expect(f.out.filter((l) => /^(hooks|Last event \(hooks\))/.test(l))).toEqual([]);
  });
});

describe('[TKR-OYNAT] doctor --rebuild', () => {
  it('refuses while the engine runs; once it is stopped, writes the summaries again from the events', async () => {
    const empty = make();
    expect(await runCli(['doctor', '--rebuild'], empty.io)).toBe(0);
    expect(empty.out).toEqual(['No database; nothing to write again.']);

    const { port, token } = await runEngine();
    for (const name of ['user-prompt-submit.json', 'pre-tool-use-bash.json', 'stop.json']) {
      await fetch(`http://127.0.0.1:${port}/ingest/claude-code/hooks`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: readFileSync(path.join(ROOT, 'hooks', name), 'utf8'),
      });
    }
    const running = make();
    expect(await runCli(['doctor', '--rebuild'], running.io)).toBe(1);
    expect(running.err).toEqual([`The engine is running; stop it first with \`${brand.cli} stop\`.`]);
    expect(await runCli(['doctor', '--rebuild', '--x'], running.io)).toBe(2);

    await runCli(['stop'], make().io);
    await foreground;
    foreground = undefined;
    const file = path.join(home, DB_FILE);
    const read = () => {
      const store = SqliteStore.open(file, { clock: new SystemClock() });
      try {
        return store.sessions().map((r) => (r.summary === undefined ? undefined : SessionSummary.parse(r.summary)));
      } finally {
        store.close();
      }
    };
    const before = read();
    expect(before.map((s) => [s?.id, s?.turns])).toEqual([['abc123', 1]]);
    // the derived data is lost; the events are not
    const store = SqliteStore.open(file, { clock: new SystemClock() });
    store.clearDerived();
    store.close();
    expect(read()).toEqual([undefined]);

    const done = make();
    expect(await runCli(['doctor', '--rebuild'], done.io)).toBe(0);
    expect(done.out).toEqual(['Summaries and usage totals written again from the events (sessions: 1, events: 3).']);
    const after = read();
    expect(after).toHaveLength(1);
    expect(after[0]).toEqual({ ...before[0], activeMs: after[0]?.activeMs });
  });
});

describe('[TKR-OYNAT] replay into the running engine', () => {
  const FLOWS = fileURLToPath(new URL('../../../fixtures/replays/', import.meta.url));
  const FEATURE = '7d1e2f30-0001-4a5b-8c6d-000000000001';

  it('plays a handmade flow fast, moved to start now; the session is in the API', async () => {
    const before = Date.now();
    const { port, token } = await runEngine();
    const r = make();
    expect(await runCli(['replay', path.join(FLOWS, 'ozellik-ekleme.jsonl'), '--speed', '1000'], r.io)).toBe(0);
    expect(r.err).toEqual([]);
    expect(r.out).toEqual(['Played 16 bodies; 0 failed, 0 skipped.']);
    // The engine re-reduces a moment after the last body; ask until the session has ended.
    let s: SessionSummary | undefined;
    for (const until = Date.now() + 10_000; Date.now() < until; await new Promise((w) => setTimeout(w, 20))) {
      const res = await fetch(`http://127.0.0.1:${port}/api/v1/sessions/${FEATURE}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      const body = res.ok ? SessionSummary.parse(await res.json()) : undefined;
      if (body?.state === 'ended') {
        s = body;
        break;
      }
    }
    if (!s) throw new Error('the replayed session did not end');
    // Recorded on 2026-11-20 at noon, played from now: the 40 s from start to end take a
    // thousandth of that, and the usage records keep pace with the hooks.
    expect(s.startedAt).toBeGreaterThanOrEqual(before);
    expect((s.endedAt ?? 0) - s.startedAt).toBeGreaterThanOrEqual(40);
    expect((s.endedAt ?? 0) - s.startedAt).toBeLessThan(10_000);
    expect(s.lastEventAt).toBe(s.endedAt);
    expect(s.usage).toMatchObject({ input: 3100, output: 1210, requests: 3 });
  });

  it('a missing file, a bad speed, a stray argument and a stopped engine are explained', async () => {
    const flow = path.join(FLOWS, 'ozellik-ekleme.jsonl');
    const cases: [string[], number, string][] = [
      [['replay'], 2, `Usage: ${brand.cli} replay <file> [--speed N | --print-feed tr|en]`],
      [['replay', flow, '--speed', '0'], 2, 'Give --speed a number above 0, up to 1000.'],
      [['replay', flow, '--speed', 'fast'], 2, 'Give --speed a number above 0, up to 1000.'],
      [['replay', flow, 'extra'], 2, 'Unknown option: extra'],
      [['replay', path.join(root, 'none.jsonl')], 1, `Could not read the file: ${path.join(root, 'none.jsonl')}`],
      [['replay', flow], 1, `${brand.name} is not running. To start it: ${brand.cli} start`],
    ];
    for (const [args, code, message] of cases) {
      const m = make();
      expect(await runCli(args, m.io)).toBe(code);
      expect(m.err).toEqual([message]);
    }
    const bad = path.join(root, 'bad.jsonl');
    writeFileSync(bad, 'not json\n{"ts":1,"endpoint":"/api/v1/engine/stop","body":{}}\n');
    const m = make();
    expect(await runCli(['replay', bad], m.io)).toBe(1);
    expect(m.err).toEqual([
      '2 lines are not replay lines and were skipped: 1, 2',
      `There is nothing to play in ${bad}.`,
    ]);
  });

  it('--print-feed prints what the expected files say, with no engine running (T12, A3 audit)', async () => {
    interface Expected {
      feed: Array<{ prompt: string | null; lines: string[] }>;
      summary: { header: string; lines: string[]; attention: string | null };
    }
    for (const name of ['ozellik-ekleme', 'hata-duzeltme', 'alt-ajan-izin']) {
      for (const lang of ['tr', 'en'] as const) {
        const expected = JSON.parse(
          readFileSync(path.join(FLOWS, 'expected', `${name}.${lang}.json`), 'utf8'),
        ) as Expected;
        // The printed form: a request line per turn, its lines indented, then the summary.
        const text = [
          ...expected.feed.flatMap((turn) => [
            ...(turn.prompt === null ? [] : [`▸ "${turn.prompt}"`]),
            ...turn.lines.map((l) => `  ${l}`),
          ]),
          '',
          expected.summary.header,
          ...expected.summary.lines.map((l) => `  ${l}`),
          ...(expected.summary.attention === null ? [] : [expected.summary.attention]),
        ].join('\n');
        const m = make();
        expect(await runCli(['replay', path.join(FLOWS, `${name}.jsonl`), '--print-feed', lang], m.io), name).toBe(0);
        expect(m.err).toEqual([]);
        expect(m.out.join('\n'), `${name}.${lang}`).toBe(text);
      }
    }
    expect(findEngine(home)).toBeUndefined();
  });
});

describe('[ENT-KURULUM] setup level 3 from the command line', () => {
  const PLUGIN = `${brand.pluginName}@${brand.marketplaceName}`;
  let bin: string;
  let plugins: string;
  let exe: string;

  beforeEach(() => {
    bin = path.join(root, 'bin');
    mkdirSync(bin);
    exe = path.join(bin, process.platform === 'win32' ? 'claude.exe' : 'claude');
    plugins = path.join(root, 'plugin root');
    mkdirSync(path.join(plugins, '.claude-plugin'), { recursive: true });
    mkdirSync(path.join(plugins, 'plugin', '.claude-plugin'), { recursive: true });
    const marketplace = { name: brand.marketplaceName, plugins: [{ name: brand.pluginName, source: './plugin' }] };
    writeFileSync(path.join(plugins, MARKETPLACE_FILE), JSON.stringify(marketplace));
    writeFileSync(path.join(plugins, PLUGIN_MANIFEST), JSON.stringify({ name: brand.pluginName }));
  });

  /** The agent's command as a program on PATH; it is never started, the fake runner stands in. */
  function program(): void {
    writeFileSync(exe, '');
  }

  function fake(failAt?: number): {
    runner: CommandRunner;
    calls: string[][];
    inputs: (string | undefined)[];
    cwds: string[];
  } {
    const calls: string[][] = [];
    const inputs: (string | undefined)[] = [];
    const cwds: string[] = [];
    return {
      calls,
      inputs,
      cwds,
      runner: {
        run: async (_file, args, opts) => {
          calls.push([...args]);
          inputs.push(opts.input);
          cwds.push(opts.cwd);
          return calls.length - 1 === failAt ? { ok: false, code: 1, reason: 'exit' } : { ok: true, code: 0 };
        },
      },
    };
  }

  it('without an engine: shows the commands before asking, runs them after yes, then writes', async () => {
    program();
    const runner = fake();
    const asked: string[] = [];
    const f = make(
      {
        commandRunner: runner.runner,
        pluginRoot: plugins,
        ask: async (q) => {
          asked.push(q);
          return 'y';
        },
      },
      { [envVar.port]: '47999', PATH: bin },
    );
    expect(await runCli(['setup', '--level', '3'], f.io)).toBe(0);
    const heading = f.out.indexOf('Commands to run (in this order; the settings files are written after):');
    expect(heading).toBeGreaterThan(-1);
    // the program as found on PATH, the very one that runs
    expect(f.out.slice(heading + 1, heading + 3)).toEqual([
      `  ${exe} plugin marketplace add "${plugins}"`,
      `    Adds the ${brand.name} folder as a plugin marketplace of Claude Code.`,
    ]);
    expect(asked).toEqual(['Write this change? [y/N] ']);
    expect(runner.calls.map((c) => c[1])).toEqual(['marketplace', 'install', 'configure']);
    // from the person's home folder, never the folder the command line was started in
    expect(runner.cwds).toEqual([user, user, user]);
    const token = readToken(home) ?? '';
    expect(runner.inputs[2]).toBe(JSON.stringify({ port: '47999', token }));
    expect(f.out).toContain(`Ran: ${exe} plugin install ${PLUGIN} --scope user`);
    expect(f.out).toContain(`Written: ${path.join(agent, 'settings.json')}`);
    expect(f.out.join('\n')).not.toContain(token);
    expect(JSON.parse(readFileSync(path.join(agent, 'settings.json'), 'utf8')).hooks).toBeUndefined();
  });

  it('a failed command: says what ran, which one failed and what did not run; nothing is written', async () => {
    program();
    const runner = fake(1);
    const f = make({ commandRunner: runner.runner, pluginRoot: plugins }, { [envVar.port]: '47999', PATH: bin });
    expect(await runCli(['setup', '--level', '3', '--yes'], f.io)).toBe(1);
    expect(f.out).toContain(`Ran: ${exe} plugin marketplace add "${plugins}"`);
    expect(f.err).toEqual([
      `A command failed: ${exe} plugin install ${PLUGIN} --scope user. The ones before it ran; the settings files were not touched. You can start the setup again.`,
      `Not run: ${exe} plugin configure ${PLUGIN} --values-stdin`,
    ]);
    expect(existsSync(path.join(agent, 'settings.json'))).toBe(false);
  });

  it('a failed command after the agent files were copied: says so, and names the copy', async () => {
    program();
    mkdirSync(agent, { recursive: true });
    writeFileSync(path.join(agent, 'settings.json'), '{\n  "model": "opus"\n}\n');
    const runner = fake(1);
    const f = make({ commandRunner: runner.runner, pluginRoot: plugins }, { [envVar.port]: '47999', PATH: bin });
    expect(await runCli(['setup', '--level', '3', '--yes'], f.io)).toBe(1);
    expect(f.err[0]).toBe(
      `A command failed: ${exe} plugin install ${PLUGIN} --scope user. The ones before it ran; the settings files were not touched, and a backup of each was taken before the commands. You can start the setup again.`,
    );
    const copy = f.out.find((l) => l.startsWith('Backup: '))?.slice('Backup: '.length) ?? '';
    expect(path.basename(copy)).toBe('settings.json');
    expect(readFileSync(copy, 'utf8')).toBe('{\n  "model": "opus"\n}\n');
    expect(readFileSync(path.join(agent, 'settings.json'), 'utf8')).toBe('{\n  "model": "opus"\n}\n');
  });

  it('no program to start: the commands are for the person, and nothing is asked or run', async () => {
    const runner = fake();
    const asked: string[] = [];
    const f = make(
      {
        commandRunner: runner.runner,
        pluginRoot: plugins,
        ask: async (q) => {
          asked.push(q);
          return 'y';
        },
      },
      { [envVar.port]: '47999', PATH: bin },
    );
    expect(await runCli(['setup', '--level', '3'], f.io)).toBe(0);
    expect(f.out).toContain(`Run these commands yourself; ${brand.name} runs none of them:`);
    expect(f.out).toContain(`  claude plugin configure ${PLUGIN} --values-stdin`);
    expect(asked).toEqual([]);
    expect(runner.calls).toEqual([]);
    expect(existsSync(path.join(agent, 'settings.json'))).toBe(false);
  });

  it('through the running engine: the same commands run in the engine, and the level follows the plugin', async () => {
    program();
    const runner = fake();
    const env = { PATH: bin };
    await runEngine(env, { commandRunner: runner.runner, pluginRoot: plugins });
    const f = make({}, env);
    expect(await runCli(['setup', '--level', '3', '--yes'], f.io)).toBe(0);
    expect(runner.calls.map((c) => c[1])).toEqual(['marketplace', 'install', 'configure']);
    expect(f.out).toContain(`Ran: ${exe} plugin configure ${PLUGIN} --values-stdin`);
    // no tick from the plugin yet: the channel is off until its band asks
    expect(f.out.at(-1)).toBe('Claude Code: level 0 · hooks off · usage data on · status line off');
  });
});
