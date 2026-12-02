// group: ENT-KURULUM
// The desktop entry's own decisions (docs/21 §4, decision 0033; test-auditor finding T8 at the A13
// gate): which Node it hands the hooks, and what the tray is told about the open sessions. Node is
// looked up on a PATH made in a temporary folder and its version is given by the test; the engine is
// a fake client that answers only the two calls the tray makes. Expected values are written by hand.
// How the app starts its engine (test audit U5): when another engine runs (a first copy of the app),
// a second copy shows that one and quitting it leaves it alone; without Node the engine starts with
// the status line blocked and a reason. Those engines run in this process, on a free port, with
// every folder a temporary one.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { envVar } from '@seyir/core';
import { EngineClient, findEngine, readLock, readToken } from '@seyir/engine';
import { afterEach, describe, expect, it } from 'vitest';
import { findNode, glance, startDesktop } from '../src/desktop.ts';

const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** A PATH with one folder holding the named files (empty: only their names are looked up). */
function pathWith(...names: string[]): { env: Record<string, string>; dir: string } {
  const dir = mkdtempSync(path.join(tmpdir(), 'acme-node-'));
  dirs.push(dir);
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  for (const n of names) writeFileSync(path.join(bin, n), '');
  const env: Record<string, string> = { PATH: bin };
  if (process.platform === 'win32') env.PATHEXT = '.COM;.EXE;.BAT;.CMD';
  return { env, dir: bin };
}
const exe = process.platform === 'win32' ? 'node.exe' : 'node';

describe('[ENT-KURULUM] the Node the desktop app hands the hooks', () => {
  it('Node 24 or later on PATH is taken by its absolute path', () => {
    const { env, dir } = pathWith(exe);
    const asked: string[] = [];
    const found = findNode(env, (file) => {
      asked.push(file);
      return 'v24.0.0\n';
    });
    expect(found).toBe(path.join(dir, exe));
    expect(asked).toEqual([path.join(dir, exe)]);
    expect(findNode(env, () => 'v26.13.0')).toBe(path.join(dir, exe));
  });

  it('an older Node, an unreadable answer or a failing probe gives none', () => {
    const { env } = pathWith(exe);
    expect(findNode(env, () => 'v23.11.0')).toBeUndefined();
    expect(findNode(env, () => 'v22.0.0')).toBeUndefined();
    expect(findNode(env, () => 'node')).toBeUndefined();
    expect(
      findNode(env, () => {
        throw new Error('timed out');
      }),
    ).toBeUndefined();
  });

  it('a .cmd or .bat wrapper is not taken, and an empty PATH gives none', () => {
    const asked: string[] = [];
    const probe = (file: string) => {
      asked.push(file);
      return 'v26.0.0';
    };
    expect(findNode(pathWith('node.cmd').env, probe)).toBeUndefined();
    expect(findNode(pathWith('node.bat').env, probe)).toBeUndefined();
    expect(findNode(pathWith().env, probe)).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

type Projects = Awaited<ReturnType<Parameters<typeof glance>[0]['projects']>>;
type Sessions = Awaited<ReturnType<Parameters<typeof glance>[0]['sessions']>>;

function project(id: string, name: string, openSessions: number) {
  return { id, name, root: `/Users/demo/${name}`, firstSeen: 0, lastSeen: 0, openSessions };
}
function session(state: string) {
  return { state } as unknown as Extract<Sessions, { ok: true }>['data']['items'][number];
}

function fakeClient(projects: Projects, sessions: Record<string, Sessions>) {
  const asked: string[] = [];
  return {
    asked,
    client: {
      projects: async () => projects,
      sessions: async (id: string) => {
        asked.push(id);
        const answer = sessions[id];
        if (answer === undefined) throw new Error(`unexpected sessions(${id})`);
        return answer;
      },
    } as unknown as Parameters<typeof glance>[0],
  };
}
const ok = <T>(data: T) => ({ ok: true as const, data });

describe('[ENT-KURULUM] what the tray is told', () => {
  it('counts the open sessions, the waiting ones, and lists them waiting first', async () => {
    const { client, asked } = fakeClient(
      ok({ items: [project('p1', 'orchard', 2), project('p2', 'kiln', 0), project('p3', 'loom', 2)] }) as Projects,
      {
        p1: ok({ items: [session('working'), session('ended'), session('waiting-user')] }) as Sessions,
        p3: ok({ items: [session('waiting-permission'), session('background')] }) as Sessions,
      },
    );
    expect(await glance(client)).toEqual({
      openSessions: 4,
      waiting: 2,
      sessions: [
        { project: 'orchard', waiting: true },
        { project: 'loom', waiting: true },
        { project: 'orchard', waiting: false },
        { project: 'loom', waiting: false },
      ],
    });
    // A project with no open session is not asked for its sessions.
    expect(asked).toEqual(['p1', 'p3']);
  });

  it('an engine that does not answer gives no glance; a project whose sessions fail is counted, not listed', async () => {
    const down = fakeClient({ ok: false, reason: 'down' } as unknown as Projects, {});
    expect(await glance(down.client)).toBeUndefined();
    const partial = fakeClient(ok({ items: [project('p1', 'orchard', 3)] }) as Projects, {
      p1: { ok: false, reason: 'down' } as unknown as Sessions,
    });
    expect(await glance(partial.client)).toEqual({ openSessions: 3, waiting: 0, sessions: [] });
  });
});

/** Temporary folders for one start: the engine's home, the agent's and the person's. */
function folders() {
  const root = mkdtempSync(path.join(tmpdir(), 'acme-desktop-'));
  dirs.push(root);
  const home = path.join(root, 'home');
  const user = path.join(root, 'user');
  mkdirSync(user, { recursive: true });
  const env: Record<string, string> = {
    CLAUDE_CONFIG_DIR: path.join(root, 'agent'),
    [envVar.home]: home,
    [envVar.port]: '0',
    [envVar.lang]: 'en',
  };
  // The package's entry as the app names it: an installed one, not one npx unpacked.
  return { env, home, user, cli: path.join(root, 'app', 'bin', 'cli.js') };
}

describe('[ENT-KURULUM] the engine the desktop app starts or finds', () => {
  it('another engine runs: a second copy shows that one, and quitting it leaves the engine and its lock alone', async () => {
    const { env, home, user, cli } = folders();
    const first = await startDesktop({ env, locale: 'en-US', userHome: user, cli, node: process.execPath });
    try {
      expect(first.own).toBe(true);
      const held = readLock(home);
      expect(held).toMatchObject({ pid: process.pid, port: first.port });
      const second = await startDesktop({ env, locale: 'en-US', userHome: user, cli, node: process.execPath });
      expect({ own: second.own, port: second.port, home: second.home }).toEqual({ own: false, port: first.port, home });
      await second.stop();
      expect(readLock(home)).toEqual(held);
      expect(findEngine(home)).toEqual({ port: first.port, token: readToken(home), pid: process.pid });
      // The first engine still answers the second copy: its sign-in link names the first engine's port.
      const link = await second.signIn();
      expect(link?.startsWith(`http://127.0.0.1:${first.port}/#/auth?t=`)).toBe(true);
    } finally {
      await first.stop();
    }
    expect(readLock(home)).toBeUndefined();
  });

  it('without Node 24 on PATH its own engine starts, and the status line is refused with the reason', async () => {
    const { env, home, user, cli } = folders();
    const d = await startDesktop({ env, locale: 'en-US', userHome: user, cli });
    try {
      expect(d.own).toBe(true);
      expect(d.port).toBeGreaterThan(0);
      expect(readLock(home)).toMatchObject({ pid: process.pid, port: d.port });
      const client = new EngineClient({ port: d.port, token: readToken(home) ?? '' });
      const plan = await client.setupPlan({ agent: 'claude-code', level: 1, statusLine: true }, 'en');
      expect(plan.ok && plan.data.blocked).toMatchObject({ key: 'setup.blocked.noNode' });
    } finally {
      await d.stop();
    }
    await d.stopped;
    expect(readLock(home)).toBeUndefined();

    // With Node the same request is not refused for that reason: the note comes from its absence.
    const withNode = folders();
    const e = await startDesktop({
      env: withNode.env,
      locale: 'en-US',
      userHome: withNode.user,
      cli: withNode.cli,
      node: process.execPath,
    });
    try {
      expect(e.own).toBe(true);
      const client = new EngineClient({ port: e.port, token: readToken(withNode.home) ?? '' });
      const plan = await client.setupPlan({ agent: 'claude-code', level: 1, statusLine: true }, 'en');
      expect(plan.ok).toBe(true);
      expect(plan.ok && plan.data.blocked).toBeUndefined();
    } finally {
      await e.stop();
    }
  });
});
