// group: ENT-ONIZLEME
// Joining, starting and stopping the project's app (docs/14 §2–§3, decision 0030 items 3 and 5–8): a port
// that answers on 127.0.0.1 or ::1 is offered and joined, as the agent's when its serve command named it; a
// candidate's busy port is refused with `port-busy`; a start code works once and for ten minutes; a
// server that does not open its port in time failed and is stopped; its output is kept filtered; the
// status strip asks the root at most every 15 s; stopping takes the engine's own server down with its
// process tree (a real `node` parent and child on this machine) and only lets go of anyone else's.
// Every port a test looks at is one it opened itself.
import fs from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { loopbackProbe } from '../src/preview/probe.ts';
import { NodeRunner } from '../src/preview/runner.ts';
import {
  cleanup,
  event,
  fakeBin,
  folder,
  freePort,
  isWindows,
  listener,
  P,
  rig,
  T0,
  tempDir,
  until,
} from './preview-rig.ts';

afterAll(cleanup);

const launchFile = (configurations: unknown[]): string => JSON.stringify({ configurations });

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as { code?: string }).code === 'EPERM';
  }
};

describe('[ENT-ONIZLEME] joining a server that already runs', () => {
  it('offers a port that answers, joins it with the code, and checks its root', async () => {
    const app = await listener((_q, s) => {
      s.writeHead(200, { 'x-frame-options': 'DENY', 'content-type': 'text/html' });
      s.end('<p>hi</p>');
    });
    const quiet = await freePort();
    const root = folder({});
    const r = rig({ root, ports: [app.port, quiet] });
    const status = await r.preview.status(P, 'en');
    expect(status?.listening).toEqual([app.port]);
    expect(status?.server).toEqual({ state: 'off', health: 'unknown' });
    const joined = await r.preview.start(P, { planId: status?.planId ?? '', join: app.port }, 'en');
    expect(joined.ok).toBe(true);
    const server = joined.ok ? joined.status.server : undefined;
    expect(server).toEqual({
      state: 'running',
      by: 'found',
      port: app.port,
      origin: `http://127.0.0.1:${app.port}`,
      src: `http://127.0.0.1:${app.port}/`,
      startedAt: T0,
      health: 'green',
      healthAt: T0,
      status: 200,
      framable: false,
      note: {
        key: 'preview.note.joined',
        params: { port: app.port },
        text: `Connected to the app already running on port ${app.port}`,
      },
    });
    // The joined port is not offered again, and nothing else can start while it runs.
    expect(joined.ok && joined.status.listening).toEqual([]);
    expect(joined.ok && joined.status.planId).toBeUndefined();
    expect(r.preview.target(P)).toEqual({
      origin: `http://127.0.0.1:${app.port}`,
      src: `http://127.0.0.1:${app.port}/`,
      paths: ['/'],
    });
    expect(app.seen.map((s) => [s.method, s.url])).toEqual([['GET', '/']]);
  });

  it('joins an app that answers on ::1 only, at the origin of the address that answered', async () => {
    // A dev server that bound `localhost` to ::1 alone; a machine where ::1 cannot be bound fails here.
    const app = await listener((_q, s) => {
      s.writeHead(200, { 'content-security-policy': 'frame-ancestors http://127.0.0.1:*' });
      s.end('<p>v6</p>');
    }, '::1');
    const r = rig({ root: folder({}), ports: [app.port] });
    const st = await r.preview.status(P, 'en');
    expect(st?.listening).toEqual([app.port]);
    const joined = await r.preview.start(P, { planId: st?.planId ?? '', join: app.port }, 'en');
    expect(joined.ok && joined.status.server).toMatchObject({
      state: 'running',
      by: 'found',
      port: app.port,
      // The frame names ::1 as localhost (a CSP source cannot hold an IPv6 literal); the engine keeps the literal.
      origin: `http://localhost:${app.port}`,
      src: `http://localhost:${app.port}/`,
      health: 'green',
      status: 200,
      framable: true,
    });
    expect(r.preview.target(P)).toEqual({
      origin: `http://[::1]:${app.port}`,
      src: `http://[::1]:${app.port}/`,
      paths: ['/'],
    });
    // The status strip asked the root on ::1, with that address as the Host.
    expect(app.seen.map((s) => [s.method, s.url, s.headers.host])).toEqual([['GET', '/', `[::1]:${app.port}`]]);
  });

  it('takes 127.0.0.1 when the port answers on both loopback addresses', async () => {
    const v4 = await listener((_q, s) => s.end('v4'));
    const v6 = await listener((_q, s) => s.end('v6'), '::1', v4.port);
    const r = rig({ root: folder({}), ports: [v4.port] });
    const st = await r.preview.status(P, 'en');
    const joined = await r.preview.start(P, { planId: st?.planId ?? '', join: v4.port }, 'en');
    expect(joined.ok && joined.status.server.origin).toBe(`http://127.0.0.1:${v4.port}`);
    expect(r.preview.target(P)?.origin).toBe(`http://127.0.0.1:${v4.port}`);
    expect(v4.seen.map((s) => s.url)).toEqual(['/']);
    expect(v6.seen).toEqual([]);
  });

  it('asks the root at most every 15 s: yellow on 4xx, red on 5xx and on no answer', async () => {
    let code = 404;
    const app = await listener((_q, s) => {
      s.writeHead(code);
      s.end();
    });
    const r = rig({ root: folder({}), ports: [app.port] });
    const st = await r.preview.status(P, 'en');
    await r.preview.start(P, { planId: st?.planId ?? '', join: app.port }, 'en');
    expect((await r.preview.status(P, 'en'))?.server.health).toBe('yellow');
    code = 500;
    r.clock.set(T0 + 14_999);
    expect((await r.preview.status(P, 'en'))?.server.health).toBe('yellow');
    expect(app.seen.length).toBe(1);
    r.clock.set(T0 + 15_000);
    expect((await r.preview.status(P, 'en'))?.server).toMatchObject({ health: 'red', status: 500 });
    await app.close();
    r.clock.set(T0 + 30_000);
    const gone = (await r.preview.status(P, 'en'))?.server;
    expect(gone?.health).toBe('red');
    expect(gone?.status).toBeUndefined();
    expect(app.seen.length).toBe(2);
  });

  it("is the agent's server when its serve command named the port; the API's docs page is found", async () => {
    const app = await listener((q, s) => {
      s.writeHead(q.url === '/docs' ? 200 : 404, { 'content-security-policy': "frame-ancestors 'self'" });
      s.end();
    });
    const root = folder({});
    const r = rig({
      root,
      ports: [],
      map: {
        root,
        generatedAt: T0,
        stacks: [{ kind: 'framework', name: 'fastapi', path: '', evidence: [] }],
        layers: [],
        nodes: [],
        edges: [],
        runCommands: [],
        subprojects: [],
        stats: { files: 0, lines: 0, byLanguage: {}, skipped: 0, links: 0 },
        coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
      },
    });
    r.store.upsertSession({ id: 's1', projectId: P, agent: 'claude-code', cwd: root, startedAt: T0, state: 'working' });
    r.store.append(
      event('s1', T0 - 1000, {
        kind: 'tool.started',
        toolUseId: 'u1',
        tool: 'Bash',
        category: 'run',
        target: `uvicorn main:app --port ${app.port}`,
        shell: true,
      }),
    );
    // The agent's port is looked at although it is not in the list.
    const st = await r.preview.status(P, 'en');
    expect(st?.listening).toEqual([app.port]);
    const joined = await r.preview.start(P, { planId: st?.planId ?? '', join: app.port }, 'en');
    expect(joined.ok && joined.status.server).toMatchObject({ by: 'agent', health: 'yellow', framable: false });
    expect(joined.ok && joined.status.docsPath).toBe('/docs');
  });

  it('refuses a port that is not offered or no longer answers, and a used, expired or foreign code', async () => {
    const app = await listener();
    const other = await freePort();
    const r = rig({ root: folder({}), ports: [app.port] });
    const st = await r.preview.status(P, 'en');
    expect(await r.preview.start(P, { planId: st?.planId ?? '', join: other }, 'en')).toEqual({
      ok: false,
      why: 'not-listening',
    });
    // The code went with the first try.
    expect(await r.preview.start(P, { planId: st?.planId ?? '', join: app.port }, 'en')).toEqual({
      ok: false,
      why: 'plan',
    });
    const late = await r.preview.status(P, 'en');
    r.clock.set(T0 + 10 * 60_000);
    expect(await r.preview.start(P, { planId: late?.planId ?? '', join: app.port }, 'en')).toEqual({
      ok: false,
      why: 'plan',
    });
    expect(await r.preview.start('p-other', { planId: 'x', join: app.port }, 'en')).toEqual({
      ok: false,
      why: 'not-found',
    });
    const fresh = await r.preview.status(P, 'en');
    await app.close();
    expect(await r.preview.start(P, { planId: fresh?.planId ?? '', join: app.port }, 'en')).toEqual({
      ok: false,
      why: 'not-listening',
    });
  });
});

describe('[ENT-ONIZLEME] starting a candidate', () => {
  it('does not start on a busy port, and offers to join what answers there', async () => {
    const busy = await listener();
    const bin = fakeBin({ node: 'exe' });
    const root = folder({
      '.claude/launch.json': launchFile([
        { name: 'web', runtimeExecutable: 'node', runtimeArgs: ['server.js'], port: busy.port },
      ]),
    });
    const r = rig({ root, env: bin.env, ports: [] });
    const st = await r.preview.status(P, 'en');
    // The candidate's own port is looked at too.
    expect(st?.listening).toEqual([busy.port]);
    expect(await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'launch:web' }, 'en')).toEqual({
      ok: false,
      why: 'port-busy',
    });
    expect(r.runner.started).toEqual([]);
    const again = await r.preview.status(P, 'en');
    const joined = await r.preview.start(P, { planId: again?.planId ?? '', join: busy.port }, 'en');
    expect(joined.ok && joined.status.server.state).toBe('running');
  });

  it('is running once the port it printed answers; its output is kept cleaned and filtered', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const r = rig({ root, env: bin.env });
    let app: Awaited<ReturnType<typeof listener>> | undefined;
    r.runner.onStart = (p) => {
      setTimeout(() => {
        void listener().then((l) => {
          app = l;
          const key = `AKIA${'Q'.repeat(16)}`;
          for (let i = 1; i <= 203; i++) p.print(`line ${i}`);
          p.print(`\u001b[32m  VITE ready\u001b[39m key=${key}\u0007`);
          p.print(
            `  \u001b[1m➜\u001b[22m  Local:   \u001b[36mhttp://localhost:\u001b[1m${l.port}\u001b[22m/\u001b[39m`,
          );
        });
      }, 60);
    };
    const st = await r.preview.start(
      P,
      { planId: (await r.preview.status(P, 'en'))?.planId ?? '', candidateId: 'script:dev' },
      'en',
    );
    expect(st.ok && st.status.server).toMatchObject({
      state: 'starting',
      by: 'engine',
      candidateId: 'script:dev',
      health: 'unknown',
      note: { key: 'preview.note.starting', text: 'Starting the app' },
    });
    await until(async () => (await r.preview.status(P, 'en'))?.server.state === 'running');
    const server = (await r.preview.status(P, 'en'))?.server;
    const port = app?.port ?? 0;
    expect(server).toMatchObject({
      state: 'running',
      by: 'engine',
      port,
      origin: `http://127.0.0.1:${port}`,
      src: `http://127.0.0.1:${port}/`,
      health: 'green',
      note: { key: 'preview.note.running', text: 'The app is running' },
    });
    const output = server?.output ?? [];
    expect(output.length).toBe(200);
    // 203 + 2 lines printed: the first five went; colours, the bell and the key are gone.
    expect(output[0]).toBe('line 6');
    expect(output[197]).toBe('line 203');
    expect(output[198]).toBe('  VITE ready key=«gizli»');
    expect(output.join('\n')).not.toContain('AKIA');
    expect(output[199]).toBe(`  ➜  Local:   http://localhost:${port}/`);
    await r.preview.close();
  });

  it('is running once the port it printed answers on ::1 only', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const r = rig({ root, env: bin.env });
    let app: Awaited<ReturnType<typeof listener>> | undefined;
    r.runner.onStart = (p) => {
      setTimeout(() => {
        void listener((_q, s) => s.end('ok'), '::1').then((l) => {
          app = l;
          p.print(`  Local:   http://localhost:${l.port}/`);
        });
      }, 60);
    };
    const planId = (await r.preview.status(P, 'en'))?.planId ?? '';
    expect((await r.preview.start(P, { planId, candidateId: 'script:dev' }, 'en')).ok).toBe(true);
    await until(async () => (await r.preview.status(P, 'en'))?.server.state === 'running');
    const port = app?.port ?? 0;
    expect((await r.preview.status(P, 'en'))?.server).toMatchObject({
      state: 'running',
      by: 'engine',
      port,
      origin: `http://localhost:${port}`,
      src: `http://localhost:${port}/`,
      health: 'green',
    });
    expect(r.preview.target(P)?.origin).toBe(`http://[::1]:${port}`);
    await r.preview.close();
  });

  it('fails and stops the process when the port does not open in time', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const r = rig({ root, env: bin.env, extra: { startMs: 2000 } });
    r.runner.onStart = (p) => setTimeout(() => p.print('compiling…'), 10);
    const st = await r.preview.status(P, 'en');
    await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'script:dev' }, 'en');
    await until(async () => (await r.preview.status(P, 'en'))?.server.state === 'failed', 6000);
    const server = (await r.preview.status(P, 'en'))?.server;
    expect(server?.note).toEqual({
      key: 'preview.note.timeout',
      params: { seconds: 2 },
      text: 'The app did not open its port within 2 seconds and was stopped',
    });
    expect(server?.output).toEqual(['compiling…']);
    expect(server?.port).toBeUndefined();
    expect(r.runner.started[0]?.stopped).toBe(true);
    // After a failure a new start may be asked for.
    expect((await r.preview.status(P, 'en'))?.planId).toBeDefined();
  });

  it('fails when the process ends before it opens its port', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const r = rig({ root, env: bin.env });
    r.runner.onStart = (p) =>
      setTimeout(() => {
        p.print('Error: Cannot find module vite');
        p.exit(1);
      }, 30);
    const st = await r.preview.status(P, 'tr');
    await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'script:dev' }, 'tr');
    await until(async () => (await r.preview.status(P, 'tr'))?.server.state === 'failed');
    const server = (await r.preview.status(P, 'tr'))?.server;
    expect(server?.note).toEqual({ key: 'preview.note.failed', text: 'Uygulama başlarken hata verdi' });
    expect(server?.output).toEqual(['Error: Cannot find module vite']);
  });

  it('one server per project: a second start while one runs is refused', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite', start: 'node x' } }) });
    const r = rig({ root, env: bin.env });
    const a = await r.preview.status(P, 'en');
    const b = await r.preview.status(P, 'en');
    expect((await r.preview.start(P, { planId: a?.planId ?? '', candidateId: 'script:dev' }, 'en')).ok).toBe(true);
    expect(await r.preview.start(P, { planId: b?.planId ?? '', candidateId: 'script:start' }, 'en')).toEqual({
      ok: false,
      why: 'running',
    });
    expect(r.runner.started.length).toBe(1);
    await r.preview.close();
    expect(r.runner.started[0]?.stopped).toBe(true);
  });
});

describe('[ENT-ONIZLEME] stopping', () => {
  it('lets go of a joined server without touching it', async () => {
    const app = await listener();
    const r = rig({ root: folder({}), ports: [app.port] });
    const st = await r.preview.status(P, 'en');
    await r.preview.start(P, { planId: st?.planId ?? '', join: app.port }, 'en');
    const stopped = await r.preview.stop(P, 'en');
    expect(stopped?.server).toEqual({
      state: 'off',
      health: 'unknown',
      note: { key: 'preview.note.disconnected', text: 'Disconnected; the app itself was left running' },
    });
    expect(await loopbackProbe.open(app.port)).toBe('127.0.0.1');
    expect(r.preview.target(P)).toBeUndefined();
  });

  it('stops a real process tree: the parent the runner started and the child it started', async () => {
    const dir = tempDir('pvtree-');
    const script = path.join(dir, 'parent.cjs');
    fs.writeFileSync(
      script,
      [
        "const { spawn } = require('node:child_process');",
        "const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });",
        "console.log('child ' + child.pid);",
        'setInterval(() => {}, 1000);',
      ].join('\n'),
    );
    const proc = new NodeRunner().start({ file: process.execPath, args: [script], cwd: dir, env: process.env });
    const lines: string[] = [];
    proc.onLine((l) => lines.push(l));
    await until(() => lines.some((l) => l.startsWith('child ')), 10_000);
    const parent = proc.pid ?? 0;
    const child = Number(lines.find((l) => l.startsWith('child '))?.slice(6));
    expect(parent).toBeGreaterThan(0);
    expect(child).toBeGreaterThan(0);
    expect([alive(parent), alive(child)]).toEqual([true, true]);
    await proc.stop();
    await until(() => !alive(parent) && !alive(child), 10_000);
    expect(proc.exited).toBe(true);
  }, 30_000);

  it('starts a wrapper through the real runner and stops it with its tree', async () => {
    const dir = tempDir('pvwrap-');
    const port = await freePort();
    fs.writeFileSync(
      path.join(dir, 'server.cjs'),
      [
        "const http = require('node:http');",
        'const port = Number(process.argv[2]);',
        "http.createServer((q, s) => s.end('ok')).listen(port, '127.0.0.1', () => console.log('Local: http://127.0.0.1:' + port + '/ pid ' + process.pid));",
      ].join('\n'),
    );
    const name = isWindows ? 'serve.cmd' : 'serve';
    const body = isWindows
      ? `@"${process.execPath}" "%~dp0server.cjs" %*\r\n`
      : `#!/bin/sh\nexec "${process.execPath}" "\${0%/*}/server.cjs" "$@"\n`;
    fs.writeFileSync(path.join(dir, name), body, { mode: 0o755 });
    const root = folder({
      '.claude/launch.json': launchFile([
        { name: 'web', runtimeExecutable: 'serve', runtimeArgs: [String(port)], port },
      ]),
    });
    // Only the test's folder is on PATH, so no other `serve` on this machine can be found.
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(process.env))
      if (v !== undefined && !['PATH', 'PATHEXT'].includes(k.toUpperCase())) env[k] = v;
    env.PATH = dir;
    if (isWindows) env.PATHEXT = '.COM;.EXE;.BAT;.CMD';
    const r = rig({ root, env, extra: { runner: new NodeRunner(), startMs: 20_000 } });
    const st = await r.preview.status(P, 'en');
    const cand = st?.candidates[0];
    expect(cand?.blocked).toBeUndefined();
    const started = await r.preview.start(P, { planId: st?.planId ?? '', candidateId: 'launch:web' }, 'en');
    expect(started.ok).toBe(true);
    await until(async () => (await r.preview.status(P, 'en'))?.server.state === 'running', 20_000);
    const running = await r.preview.status(P, 'en');
    expect(running?.server).toMatchObject({ state: 'running', by: 'engine', port, health: 'green' });
    const line = running?.server.output?.find((l) => l.startsWith('Local:')) ?? '';
    const serverPid = Number(line.slice(line.lastIndexOf(' ') + 1));
    expect(alive(serverPid)).toBe(true);
    const stopped = await r.preview.stop(P, 'en');
    expect(stopped?.server).toEqual({
      state: 'off',
      health: 'unknown',
      note: { key: 'preview.note.stopped', text: 'The app was stopped' },
    });
    await until(async () => !alive(serverPid) && !(await loopbackProbe.open(port)), 10_000);
  }, 60_000);
});
