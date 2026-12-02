// group: ENT-ALICI
// The hook forwarder process (decision 0032 items 6, 7): `<cli> hook <kind>` hands the hook body to the
// engine and is silent with exit code 0 whatever happens. The engine runs in this process on a free
// port, as `start --foreground` runs it; its home, the agent folder and the user's home are temporary
// folders. A body has reached the engine once the engine stored its event: the time of the agent's
// last hook event shows in the engine's health. The three wrappers run under the real shells the
// agents use (cmd and PowerShell on Windows, a POSIX shell), with Node and the CLI found and with Node
// missing. The forwarder's client alone is tested in packages/engine/test/forward.test.ts.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { envVar } from '@seyir/core';
import { EngineClient, findEngine, forwarderCommand } from '@seyir/engine';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type CliIo, runCli } from '../src/main.ts';
import { statusShell } from '../src/programs.ts';

const BIN = fileURLToPath(new URL('../src/bin.ts', import.meta.url));
/** An engine stand-in that takes a request and never answers; its own process (only the engine opens sockets here). */
const SILENT_ENGINE = fileURLToPath(new URL('../../../tools/stand-ins/silent-engine.ts', import.meta.url));
const FIXTURES = fileURLToPath(new URL('../../../fixtures/', import.meta.url));
// A session start each agent sent, from the adapters' fixtures (hand-built from the hooks pages).
const CODEX_START = JSON.stringify(
  JSON.parse(fs.readFileSync(path.join(FIXTURES, 'codex', '0.171.0', 'hook-bodies.json'), 'utf8')).SessionStart,
);
const GEMINI_START = JSON.stringify(
  JSON.parse(fs.readFileSync(path.join(FIXTURES, 'gemini-cli', '0.70.0', 'hooks.json'), 'utf8'))[0],
);
const START: Record<'codex' | 'gemini-cli', string> = { codex: CODEX_START, 'gemini-cli': GEMINI_START };

let root: string;
let home: string;
let foreground: Promise<number> | undefined;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'forwarder-'));
  home = path.join(root, 'user', '.home');
  fs.mkdirSync(path.join(root, 'user'), { recursive: true });
  foreground = undefined;
});
afterEach(async () => {
  if (findEngine(home)) await runCli(['stop'], io());
  if (foreground) await foreground;
  fs.rmSync(root, { recursive: true, force: true });
});

function io(): CliIo {
  return {
    out: () => {},
    err: () => {},
    write: () => {},
    env: { CLAUDE_CONFIG_DIR: path.join(root, 'agent'), [envVar.home]: home, [envVar.port]: '0', [envVar.lang]: 'en' },
    locale: 'en-US',
    home: path.join(root, 'user'),
    openUrl: () => {},
  };
}

async function waitFor<T>(probe: () => Promise<T | undefined> | T | undefined, ms = 10_000): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const v = await probe();
    if (v !== undefined) return v;
    if (Date.now() > until) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 20));
  }
}

/** A real engine in this process; returns a probe for the time of an agent's last hook event. */
async function engine(): Promise<(kind: string) => Promise<number | undefined>> {
  foreground = runCli(['start', '--foreground', '--no-open'], io());
  const ref = await waitFor(() => findEngine(home));
  const client = new EngineClient(ref);
  return async (kind) => {
    const r = await client.health();
    return r.ok ? r.data.lastEventAt[`${kind}:hook`] : undefined;
  };
}

interface Ran {
  code: number | null;
  stdout: string;
  stderr: string;
  ms: number;
}

function run(
  program: string,
  args: string[],
  input: string,
  extra: { verbatim?: boolean; keepOpen?: boolean } = {},
): Promise<Ran> {
  return new Promise((resolve) => {
    const t0 = performance.now();
    const child = spawn(program, args, {
      env: { ...process.env, [envVar.home]: home },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
      ...(extra.verbatim ? { windowsVerbatimArguments: true } : {}),
    });
    // A child that never ends is ended here, so the test fails on its time instead of hanging.
    const guard = setTimeout(() => child.kill(), 10_000);
    child.on('close', () => clearTimeout(guard));
    if (extra.keepOpen) {
      child.stdin.on('error', () => {});
      child.stdin.write(input);
    }
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    child.stdout.on('data', (b: Buffer) => out.push(b));
    child.stderr.on('data', (b: Buffer) => err.push(b));
    child.on('close', (code) =>
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        ms: performance.now() - t0,
      }),
    );
    if (extra.keepOpen) return;
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}

describe('[ENT-ALICI] the forwarder process is silent and exits 0', () => {
  it('delivers the body and prints nothing', async () => {
    const last = await engine();
    expect(await last('gemini-cli')).toBeUndefined();
    const ran = await run(process.execPath, [BIN, 'hook', 'gemini-cli'], GEMINI_START);
    expect(ran).toMatchObject({ code: 0, stdout: '', stderr: '' });
    // No Gemini hook event before the body, one after it.
    expect(await waitFor(() => last('gemini-cli'))).toBeGreaterThan(0);
  });

  it('an engine that takes the body and never answers, and an input never closed: silent, 0, well under the 2 s limit', async () => {
    // An engine stand-in that accepts and then says nothing (A12 gate, test finding 7).
    const silent = spawn(process.execPath, [SILENT_ENGINE], { stdio: ['ignore', 'pipe', 'ignore'] });
    try {
      const port = await new Promise<number>((resolve, reject) => {
        let text = '';
        silent.stdout.on('data', (b: Buffer) => {
          text += b.toString('utf8');
          const line = /^(\d+)\n/.exec(text);
          if (line) resolve(Number(line[1]));
        });
        silent.on('exit', () => reject(new Error('the stand-in engine ended')));
      });
      fs.mkdirSync(home, { recursive: true });
      fs.writeFileSync(path.join(home, 'engine.lock'), JSON.stringify({ pid: process.pid, port, startedAt: 0 }));
      fs.writeFileSync(path.join(home, 'token'), 'ab'.repeat(32));
      const ran = await run(process.execPath, [BIN, 'hook', 'codex'], CODEX_START, { keepOpen: true });
      expect(ran).toMatchObject({ code: 0, stdout: '', stderr: '' });
      expect(ran.ms).toBeLessThan(1_500);
    } finally {
      const ended = new Promise((r) => silent.on('exit', r));
      silent.kill();
      await ended;
    }
  });

  it('with no engine, no argument or extra arguments it prints nothing and exits 0', async () => {
    for (const args of [['hook', 'codex'], ['hook'], ['hook', 'codex', 'extra']]) {
      const ran = await run(process.execPath, [BIN, ...args], CODEX_START);
      expect(ran).toMatchObject({ code: 0, stdout: '', stderr: '' });
    }
  });
});

/** The shells the agents run a hook command with, where this machine has them. */
const shells: { name: string; run: (command: string, input: string) => Promise<Ran> }[] = [];
if (process.platform === 'win32') {
  const comspec = process.env.ComSpec ?? 'C:\\Windows\\System32\\cmd.exe';
  // Codex: `%COMSPEC% /C "<command>"`, the command line passed as it is (docs/16 §3).
  shells.push({ name: 'cmd', run: (c, i) => run(comspec, ['/C', `"${c}"`], i, { verbatim: true }) });
  // Gemini: `powershell.exe -NoProfile -NonInteractive -Command <command>` (docs/16 §4).
  shells.push({
    name: 'powershell',
    run: (c, i) => run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', c], i),
  });
}
const posix = statusShell(process.platform, process.env);
if (posix) shells.push({ name: 'posix', run: (c, i) => run(posix, ['-c', c], i) });

describe('[ENT-ALICI] each wrapper stays silent and exits 0 under the agent’s real shell', () => {
  it('this machine has at least one of the shells', () => {
    expect(shells.length).toBeGreaterThan(0);
  });

  for (const shell of shells) {
    const kind = shell.name === 'powershell' ? 'gemini-cli' : 'codex';
    const toPosix = (p: string) =>
      shell.name === 'posix' && process.platform === 'win32'
        ? p.replace(/^([A-Za-z]):\\/, '/$1/').replaceAll('\\', '/')
        : p;

    it(`${shell.name}: Node and the CLI found, the body reaches the engine`, async () => {
      const last = await engine();
      const command = forwarderCommand(
        { node: toPosix(process.execPath), cli: toPosix(BIN) },
        kind,
        shell.name as 'cmd' | 'powershell' | 'posix',
      );
      expect(command).toBeDefined();
      const ran = await shell.run(command as string, START[kind]);
      expect(ran).toMatchObject({ code: 0, stdout: '', stderr: '' });
      expect(await waitFor(() => last(kind))).toBeGreaterThan(0);
      // The shell itself may take seconds to start on a CI runner (PowerShell above all); each run is
      // stopped after 10 s, so the test waits longer than that.
    }, 30_000);

    it(`${shell.name}: Node missing, still silent and 0`, async () => {
      const missing = path.join(home, 'no such folder', process.platform === 'win32' ? 'node.exe' : 'node');
      const command = forwarderCommand(
        { node: toPosix(missing), cli: toPosix(BIN) },
        kind,
        shell.name as 'cmd' | 'powershell' | 'posix',
      );
      const ran = await shell.run(command as string, START[kind]);
      expect(ran).toMatchObject({ code: 0, stdout: '', stderr: '' });
    }, 30_000);
  }
});
