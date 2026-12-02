// group: ENT-ONIZLEME
// What could start the project's app (docs/14 §1–§2, decision 0030 items 4 and 18): the launch file first,
// then `package.json`'s `dev` and `start` with the lockfile's package manager, then a Python server the
// map's framework facts name, and the engine's file server for a static site. Each shows what it runs.
// Programs are found on a PATH of the test's own (empty files in a temp folder); each expected candidate
// is written by hand from the files given. Shells, inline code, servers open to the network and text that
// hides characters are blocked. The chosen candidate goes to the engine's settings; nothing is written
// into the project and nothing is started for real here.
import fs from 'node:fs';
import path from 'node:path';
import { brand, type PreviewCandidate } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { packageManager, runsPrePost } from '../src/preview/candidates.ts';
import { portOfWords, runnable } from '../src/preview/command.ts';
import { cleanup, event, fakeBin, folder, isWindows, mapOf, P, rig, runCommand, T0, until } from './preview-rig.ts';

afterAll(cleanup);

const launchFile = (configurations: unknown[]): string => JSON.stringify({ version: '0.0.1', configurations });

/** Each candidate's id with its blocking note's key, or `ok`. */
const verdicts = (cands: readonly PreviewCandidate[] | undefined): Array<[string, string]> =>
  (cands ?? []).map((c) => [c.id, c.blocked?.key ?? 'ok']);

describe('[ENT-ONIZLEME] the launch file comes first', () => {
  it('turns each configuration into a candidate, or says why the engine will not run it', async () => {
    const bin = fakeBin({ node: 'exe' });
    const root = folder({
      '.claude/launch.json': launchFile([
        {
          name: 'web',
          runtimeExecutable: 'node',
          runtimeArgs: ['server.js', '--port', '4100'],
          port: 4100,
          cwd: 'web',
          url: 'http://localhost:4100/home',
        },
        { name: 'away', runtimeExecutable: 'node', cwd: '../elsewhere' },
        { name: 'ghost', runtimeExecutable: 'no-such-tool' },
        { name: 'leak', runtimeExecutable: 'node', runtimeArgs: ['--token', `ghp_${'a'.repeat(36)}`] },
      ]),
      'web/server.js': '',
    });
    const r = rig({ root, env: bin.env });
    const status = await r.preview.status(P, 'en');
    expect(status?.kind).toBe('app');
    const expected: PreviewCandidate[] = [
      {
        id: 'launch:web',
        source: 'launch',
        text: 'node server.js --port 4100',
        // What runs: the program as it was found, and its arguments.
        runs: [`${bin.file('node')} server.js --port 4100`],
        argv: [bin.file('node'), 'server.js', '--port', '4100'],
        cwd: path.join(root, 'web'),
        port: 4100,
        path: '/home',
        chosen: false,
      },
      {
        id: 'launch:away',
        source: 'launch',
        text: 'node',
        cwd: path.resolve(root, '../elsewhere'),
        chosen: false,
        blocked: {
          key: 'preview.blocked.outside',
          text: `The command's folder is outside the project; ${brand.name} does not start it.`,
        },
      },
      {
        id: 'launch:ghost',
        source: 'launch',
        text: 'no-such-tool',
        cwd: root,
        chosen: false,
        blocked: {
          key: 'preview.blocked.notFound',
          params: { program: 'no-such-tool' },
          text: `no-such-tool was not found on this computer. Run the command yourself and ${brand.name} connects to the running app.`,
        },
      },
      {
        id: 'launch:leak',
        source: 'launch',
        text: 'node --token «gizli»',
        cwd: root,
        chosen: false,
        blocked: {
          key: 'preview.blocked.hidden',
          text: `The command holds a hidden value; ${brand.name} only runs a command you can read in full.`,
        },
      },
    ];
    expect(status?.candidates).toEqual(expected);
    // Something can be started: a code comes with it, good for ten minutes.
    expect(status?.planId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(status?.expiresAt).toBe(T0 + 10 * 60_000);
  });

  it('blocks a shell, a script host and a program told to run code on its command line', async () => {
    const bin = fakeBin({ node: 'exe', deno: 'exe', python3: 'exe', python: 'exe', env: 'exe' });
    const root = folder({
      '.claude/launch.json': launchFile([
        { name: 'bash', runtimeExecutable: 'bash', runtimeArgs: ['-c', 'npm run dev'] },
        {
          name: 'powershell',
          runtimeExecutable: 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\PowerShell.EXE',
          runtimeArgs: ['-File', 'dev.ps1'],
        },
        { name: 'cmd', runtimeExecutable: 'cmd.exe', runtimeArgs: ['/c', 'npm run dev'] },
        { name: 'wscript', runtimeExecutable: 'WScript', runtimeArgs: ['dev.vbs'] },
        { name: 'mshta', runtimeExecutable: 'mshta.exe', runtimeArgs: ['x.hta'] },
        { name: 'node-e', runtimeExecutable: 'node', runtimeArgs: ['-e', 'require("./server")'] },
        { name: 'node-print', runtimeExecutable: 'node', runtimeArgs: ['--print=1'] },
        { name: 'node-pe', runtimeExecutable: 'node', runtimeArgs: ['--no-warnings', '-pe', '1'] },
        { name: 'deno-eval', runtimeExecutable: 'deno', runtimeArgs: ['eval', 'Deno.serve(() => new Response())'] },
        { name: 'py-c', runtimeExecutable: 'python3', runtimeArgs: ['-c', 'import app'] },
        { name: 'py-Bc', runtimeExecutable: 'Python.exe', runtimeArgs: ['-Bc', 'import app'] },
        { name: 'env-sh', runtimeExecutable: 'env', runtimeArgs: ['PORT=3000', 'sh', 'start.sh'] },
        // The script's own options come after it: `-p` and `-e` here are the script's.
        { name: 'node-script', runtimeExecutable: 'node', runtimeArgs: ['server.js', '-p', '3000', '-e'] },
        { name: 'py-m', runtimeExecutable: 'python3', runtimeArgs: ['-B', '-m', 'app', '-c', 'conf'] },
      ]),
    });
    const status = await rig({ root, env: bin.env }).preview.status(P, 'en');
    const inline = 'preview.blocked.inline';
    expect(verdicts(status?.candidates)).toEqual([
      ['launch:bash', inline],
      ['launch:powershell', inline],
      ['launch:cmd', inline],
      ['launch:wscript', inline],
      ['launch:mshta', inline],
      ['launch:node-e', inline],
      ['launch:node-print', inline],
      ['launch:node-pe', inline],
      ['launch:deno-eval', inline],
      ['launch:py-c', inline],
      ['launch:py-Bc', inline],
      ['launch:env-sh', inline],
      ['launch:node-script', 'ok'],
      ['launch:py-m', 'ok'],
    ]);
    const bash = status?.candidates[0];
    expect(bash?.blocked).toEqual({
      key: inline,
      params: { program: 'bash' },
      text: `bash is a shell or a script host, or runs code written on its command line; ${brand.name} does not start such a command. Run the command yourself and ${brand.name} connects to the running app.`,
    });
    // A blocked one has nothing to run.
    expect([bash?.argv, bash?.runs]).toEqual([undefined, undefined]);
    expect(status?.candidates[12]?.runs).toEqual([`${bin.file('node')} server.js -p 3000 -e`]);
  });

  it('blocks a server told to listen beyond this computer, and an entry with hiding characters', async () => {
    const bin = fakeBin({ node: 'exe', python3: 'exe' });
    const root = folder({
      '.claude/launch.json': launchFile([
        { name: 'vite-host', runtimeExecutable: 'node', runtimeArgs: ['node_modules/vite/bin/vite.js', '--host'] },
        { name: 'all-v4', runtimeExecutable: 'node', runtimeArgs: ['server.js', '--host', '0.0.0.0'] },
        { name: 'all-v6', runtimeExecutable: 'node', runtimeArgs: ['server.js', '--host=::'] },
        {
          name: 'gunicorn',
          runtimeExecutable: 'python3',
          runtimeArgs: ['-m', 'gunicorn', '-b', '0.0.0.0:8000', 'a:b'],
        },
        { name: 'django-all', runtimeExecutable: 'python3', runtimeArgs: ['manage.py', 'runserver', '0:8000'] },
        { name: 'lan', runtimeExecutable: 'node', runtimeArgs: ['server.js', '--hostname', '192.168.1.20'] },
        {
          name: 'local',
          runtimeExecutable: 'node',
          runtimeArgs: ['server.js', '--host', '127.0.0.1', '--bind', 'localhost', '-H', '[::1]'],
        },
        {
          name: 'socket',
          runtimeExecutable: 'python3',
          runtimeArgs: ['-m', 'gunicorn', '--bind', 'unix:/tmp/app.sock', 'a:b'],
        },
        { name: 'web\u202e', runtimeExecutable: 'node', runtimeArgs: ['server.js'] },
        { name: 'args', runtimeExecutable: 'node', runtimeArgs: ['server\u2066.js', '--port', '4000'] },
        { name: 'bell', runtimeExecutable: 'node', runtimeArgs: ['server.js'], cwd: 'a\u0007b' },
      ]),
    });
    const status = await rig({ root, env: bin.env }).preview.status(P, 'en');
    const network = 'preview.blocked.network';
    const unreadable = 'preview.blocked.unreadable';
    expect(verdicts(status?.candidates)).toEqual([
      ['launch:vite-host', network],
      ['launch:all-v4', network],
      ['launch:all-v6', network],
      ['launch:gunicorn', network],
      ['launch:django-all', network],
      ['launch:lan', network],
      ['launch:local', 'ok'],
      ['launch:socket', 'ok'],
      // The hiding characters are written out, in the id and in the line: nothing shows reordered.
      ['launch:web\\u202e', unreadable],
      ['launch:args', unreadable],
      ['launch:bell', unreadable],
    ]);
    expect(status?.candidates[0]?.blocked?.text).toBe(
      `The command opens the app to the network, not only to this computer; ${brand.name} starts only a server bound to this computer. Run the command yourself and ${brand.name} connects to the running app.`,
    );
    const [web, args, bell] = status?.candidates.slice(8) ?? [];
    expect(web).toEqual({
      id: 'launch:web\\u202e',
      source: 'launch',
      text: 'node server.js',
      cwd: root,
      chosen: false,
      blocked: {
        key: unreadable,
        text: `This launch file entry holds characters that hide text or change its direction; ${brand.name} does not start it.`,
      },
    });
    expect([args?.text, args?.argv, args?.runs]).toEqual(['node server\\u2066.js --port 4000', undefined, undefined]);
    expect(bell?.cwd).toBe(root);
  });
});

describe('[ENT-ONIZLEME] package scripts and the package manager', () => {
  it.each([
    ['pnpm-lock.yaml', 'pnpm'],
    ['yarn.lock', 'yarn'],
    ['bun.lockb', 'bun'],
    ['bun.lock', 'bun'],
    [undefined, 'npm'],
  ] as const)('a lockfile %s runs the scripts with %s', async (lock, pm) => {
    const bin = fakeBin({ [pm]: pm === 'bun' ? 'exe' : 'cmd' });
    const files: Record<string, string> = {
      'package.json': JSON.stringify({
        scripts: { start: 'node server.js', dev: 'vite --port 5199', build: 'vite build' },
      }),
    };
    if (lock) files[lock] = '';
    const root = folder(files);
    expect(packageManager(root)).toBe(pm);
    const status = await rig({ root, env: bin.env }).preview.status(P, 'en');
    // `dev` first, then `start`; the dev script names its port; each shows the body it runs.
    expect(status?.candidates).toEqual([
      {
        id: 'script:dev',
        source: 'script',
        text: `${pm} run dev`,
        runs: ['dev: vite --port 5199'],
        argv: [bin.file(pm), 'run', 'dev'],
        cwd: root,
        port: 5199,
        chosen: false,
      },
      {
        id: 'script:start',
        source: 'script',
        text: `${pm} run start`,
        runs: ['start: node server.js'],
        argv: [bin.file(pm), 'run', 'start'],
        cwd: root,
        chosen: false,
      },
    ]);
  });

  it.each([
    ['npm', {}, true],
    ['yarn', { 'yarn.lock': '# THIS IS AN AUTOGENERATED FILE.\n# yarn lockfile v1\n' }, true],
    ['yarn', { 'yarn.lock': '__metadata:\n  version: 8\n' }, false],
    ['pnpm', { 'pnpm-lock.yaml': '' }, false],
    ['pnpm', { 'pnpm-lock.yaml': '', '.npmrc': 'save-exact=true\r\nenable-pre-post-scripts=true\r\n' }, true],
    ['pnpm', { 'pnpm-lock.yaml': '', 'pnpm-workspace.yaml': 'packages:\n  - "."\nenablePrePostScripts: true\n' }, true],
    ['bun', { 'bun.lock': '' }, false],
  ] as const)('%s %o runs pre and post scripts: %s', async (pm, extra, prePost) => {
    const bin = fakeBin({ [pm]: pm === 'bun' ? 'exe' : 'cmd' });
    const root = folder({
      'package.json': JSON.stringify({
        scripts: { predev: 'node gen.js', dev: 'vite', postdev: 'node done.js', start: 'node server.js' },
      }),
      ...extra,
    });
    expect(runsPrePost(packageManager(root), root)).toBe(prePost);
    const status = await rig({ root, env: bin.env }).preview.status(P, 'en');
    expect(status?.candidates.map((c) => c.runs)).toEqual([
      prePost ? ['predev: node gen.js', 'dev: vite', 'postdev: node done.js'] : ['dev: vite'],
      ['start: node server.js'],
    ]);
  });

  it('shows a body cleaned and filtered; one with a hidden value, too long, or open to the network is blocked', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({
      'package.json': JSON.stringify({
        scripts: {
          predev: 'node gen.js --host 0.0.0.0',
          dev: 'vite\u202e --mode x\u200b\tdev',
          start: `node s.js --token ghp_${'b'.repeat(36)}`,
        },
      }),
    });
    const status = await rig({ root, env: bin.env }).preview.status(P, 'en');
    expect(status?.candidates.map((c) => [c.id, c.runs, c.blocked?.key])).toEqual([
      // The `pre` script runs too, and it listens on every address.
      ['script:dev', ['predev: node gen.js --host 0.0.0.0', 'dev: vite --mode x dev'], 'preview.blocked.network'],
      ['script:start', ['start: node s.js --token «gizli»'], 'preview.blocked.hidden'],
    ]);
    const long = folder({
      'package.json': JSON.stringify({ scripts: { dev: `vite ${'x'.repeat(2100)}`, start: 'vite --host' } }),
    });
    const second = await rig({ root: long, env: bin.env }).preview.status(P, 'en');
    expect(second?.candidates.map((c) => [c.id, c.runs, c.blocked?.key])).toEqual([
      ['script:dev', [`dev: vite ${'x'.repeat(1994)}…`], 'preview.blocked.hidden'],
      ['script:start', ['start: vite --host'], 'preview.blocked.network'],
    ]);
    const local = folder({
      'package.json': JSON.stringify({ scripts: { dev: 'vite --host 127.0.0.1 --port 5173' } }),
    });
    const third = await rig({ root: local, env: bin.env }).preview.status(P, 'en');
    expect(third?.candidates.map((c) => [c.id, c.port, c.blocked])).toEqual([['script:dev', 5173, undefined]]);
  });

  it("takes the port the map found for a script (the Vite config's) over none", async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }) });
    const map = mapOf({
      runCommands: [
        runCommand({ kind: 'dev', name: 'dev', command: 'npm run dev', source: 'package.json', port: 5300 }),
      ],
      stacks: [{ kind: 'framework', name: 'vite', path: '', evidence: [] }],
    });
    const status = await rig({ root, env: bin.env, map }).preview.status(P, 'en');
    expect(status?.kind).toBe('app');
    expect(status?.candidates.map((c) => [c.id, c.port])).toEqual([['script:dev', 5300]]);
  });

  it('starts a .cmd wrapper through cmd.exe on Windows, and the program itself elsewhere', async () => {
    const bin = fakeBin({ pnpm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite' } }), 'pnpm-lock.yaml': '' });
    const r = rig({ root, env: bin.env });
    const status = await r.preview.status(P, 'en');
    const started = await r.preview.start(P, { planId: status?.planId ?? '', candidateId: 'script:dev' }, 'en');
    expect(started.ok).toBe(true);
    const spec = r.runner.started[0]?.spec;
    if (isWindows) {
      expect(spec).toMatchObject({
        file: 'C:\\Windows\\System32\\cmd.exe',
        args: ['/d', '/s', '/c', `""${bin.file('pnpm')}" run dev"`],
        cwd: root,
        verbatim: true,
      });
    } else {
      expect(spec).toMatchObject({ file: bin.file('pnpm'), args: ['run', 'dev'], cwd: root });
      expect(spec?.verbatim).toBeUndefined();
    }
    // The server gets no browser opened and none of the engine's own variables.
    expect(spec?.env.BROWSER).toBe('none');
    await r.preview.close();
  });
});

describe('[ENT-ONIZLEME] .cmd wrappers and safe words', () => {
  const win = { platform: 'win32', env: { SystemRoot: 'C:\\Windows' } };

  it('opens cmd.exe only when every argument is a safe word', () => {
    expect(runnable(['C:\\node\\npm.cmd', 'run', 'dev', '--port=5173', '@scope/x+y,z:1'], win)).toEqual({
      ok: true,
      file: 'C:\\Windows\\System32\\cmd.exe',
      args: ['/d', '/s', '/c', '""C:\\node\\npm.cmd" run dev --port=5173 @scope/x+y,z:1"'],
      verbatim: true,
    });
    for (const bad of ['dev & calc', 'dev|more', '%PATH%', 'a"b', 'src\\main.py', 'dev^', 'ä']) {
      expect(runnable(['C:\\node\\npm.cmd', 'run', bad], win)).toEqual({ ok: false, why: 'shell', detail: 'wrapper' });
    }
    expect(runnable(['C:\\100%\\npm.cmd', 'run', 'dev'], win)).toEqual({ ok: false, why: 'shell', detail: 'wrapper' });
    expect(runnable(['C:\\tools\\run.BAT', 'x'], win)).toMatchObject({ ok: true, verbatim: true });
  });

  it('runs a program directly, and blocks a file only a shell can run', () => {
    expect(runnable(['C:\\py\\uvicorn.exe', 'main:app', 'with space'], win)).toEqual({
      ok: true,
      file: 'C:\\py\\uvicorn.exe',
      args: ['main:app', 'with space'],
    });
    expect(runnable(['C:\\tools\\start.ps1'], win)).toEqual({ ok: false, why: 'shell', detail: 'script' });
    expect(runnable(['/usr/bin/npm', 'run', 'dev & x'], { platform: 'linux', env: {} })).toEqual({
      ok: true,
      file: '/usr/bin/npm',
      args: ['run', 'dev & x'],
    });
  });

  it('blocks a launch configuration whose wrapper needs a shell (Windows), and runs it elsewhere', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({
      '.claude/launch.json': launchFile([
        { name: 'web', runtimeExecutable: 'npm', runtimeArgs: ['run', 'dev & calc'] },
      ]),
    });
    const [cand] = (await rig({ root, env: bin.env }).preview.status(P, 'en'))?.candidates ?? [];
    if (isWindows) {
      expect(cand?.blocked).toEqual({
        key: 'preview.blocked.shell',
        params: { program: 'npm' },
        text: `npm runs this way only through a shell; ${brand.name} starts commands without one. Run the command yourself and ${brand.name} connects to the running app.`,
      });
      expect(cand?.text).toBe('npm run "dev & calc"');
    } else {
      expect(cand?.blocked).toBeUndefined();
    }
  });
});

describe('[ENT-ONIZLEME] Python servers from the framework facts, bound to 127.0.0.1', () => {
  const venv = isWindows ? ['.venv', 'Scripts', 'python.exe'] : ['.venv', 'bin', 'python'];
  const endpoint = (rel: string, framework: string, excerpt: string, router?: string) => ({
    id: `endpoint:${rel}#GET /`,
    kind: 'endpoint' as const,
    layer: 'api' as const,
    title: 'GET /',
    path: rel,
    facts: { method: 'GET', path: '/', handler: 'h', ...(router ? { router } : {}), framework, params: [] },
    evidence: [{ path: rel, line: 3, excerpt }],
    confidence: 'certain' as const,
  });

  it("writes each command itself from the map's app objects, with the project's own Python", async () => {
    const root = folder({
      [venv.join('/')]: '',
      'main.py': '',
      'routes/users.py': '',
      'api/server/__init__.py': '',
      'web/manage.py': '',
    });
    const map = mapOf({
      stacks: [
        { kind: 'framework', name: 'fastapi', path: '', evidence: [] },
        { kind: 'framework', name: 'flask', path: 'api', evidence: [] },
        { kind: 'framework', name: 'django', path: 'web', evidence: [] },
      ],
      nodes: [
        // On a router: not the app; the next one names it.
        endpoint('routes/users.py', 'fastapi', '@router.get("/users")', 'router'),
        endpoint('main.py', 'fastapi', '@app.get("/")'),
        endpoint('api/server/__init__.py', 'flask', '@application.route("/")'),
      ],
      // A README's line is not a command to run, whatever it says.
      runCommands: [runCommand({ name: 'uvicorn', command: 'uvicorn evil:app --host 0.0.0.0 --port 9000' })],
    });
    const status = await rig({ root, map }).preview.status(P, 'en');
    expect(status?.kind).toBe('api');
    const py = path.join(root, ...venv);
    const here = path.join(...venv);
    const up = path.join('..', ...venv);
    const uvicorn = ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000'];
    const flask = ['-m', 'flask', '--app', 'server:application', 'run', '--host', '127.0.0.1', '--port', '5000'];
    const django = ['manage.py', 'runserver', '127.0.0.1:8000'];
    expect(status?.candidates).toEqual([
      {
        id: 'python:uvicorn',
        source: 'python',
        text: [here, ...uvicorn].join(' '),
        runs: [[py, ...uvicorn].join(' ')],
        argv: [py, ...uvicorn],
        cwd: root,
        port: 8000,
        chosen: false,
      },
      {
        id: 'python:flask',
        source: 'python',
        text: [up, ...flask].join(' '),
        runs: [[py, ...flask].join(' ')],
        argv: [py, ...flask],
        cwd: path.join(root, 'api'),
        port: 5000,
        chosen: false,
      },
      {
        id: 'python:django',
        source: 'python',
        text: [up, ...django].join(' '),
        runs: [[py, ...django].join(' ')],
        argv: [py, ...django],
        cwd: path.join(root, 'web'),
        port: 8000,
        chosen: false,
      },
    ]);
  });

  it('leaves out what the facts cannot name, and takes Python from PATH when the project has none', async () => {
    const name = isWindows ? 'python' : 'python3';
    const bin = fakeBin({ [name]: 'exe' });
    const root = folder({ 'main.py': '', 'bp.py': '' });
    const map = mapOf({
      stacks: [
        { kind: 'framework', name: 'fastapi', path: '', evidence: [] },
        { kind: 'framework', name: 'flask', path: '', evidence: [] },
        { kind: 'framework', name: 'django', path: '', evidence: [] },
      ],
      nodes: [
        endpoint('main.py', 'fastapi', 'app.add_api_route("/x", handler)'),
        // Only a blueprint's route, and no manage.py: neither Flask nor Django is offered.
        endpoint('bp.py', 'flask', '@bp.get("/")', 'bp'),
      ],
    });
    const status = await rig({ root, map, env: bin.env }).preview.status(P, 'en');
    const args = ['-m', 'uvicorn', 'main:app', '--host', '127.0.0.1', '--port', '8000'];
    expect(status?.candidates.map((c) => [c.id, c.text, c.argv])).toEqual([
      ['python:uvicorn', [name, ...args].join(' '), [bin.file(name), ...args]],
    ]);
    const none = await rig({ root, map, env: fakeBin({}).env }).preview.status(P, 'en');
    expect(none?.candidates.map((c) => [c.id, c.blocked?.key, c.blocked?.params])).toEqual([
      ['python:uvicorn', 'preview.blocked.notFound', { program: name }],
    ]);
    expect(portOfWords(['runserver', '0.0.0.0:8002'])).toBe(8002);
    expect(portOfWords(['--port=8100'])).toBe(8100);
    expect(portOfWords(['-p', '99999'])).toBeUndefined();
  });
});

describe('[ENT-ONIZLEME] what the project can show', () => {
  it('a static site is served by the engine itself', async () => {
    const root = folder({ 'index.html': '<h1>hi</h1>', 'style.css': '' });
    const status = await rig({ root }).preview.status(P, 'en');
    expect(status?.kind).toBe('static');
    expect(status?.candidates).toEqual([{ id: 'static', source: 'static', text: root, cwd: root, chosen: false }]);
  });

  it('an index.html that a script builds is not a static site', async () => {
    const root = folder({ 'index.html': '', 'package.json': JSON.stringify({ scripts: { build: 'vite build' } }) });
    const status = await rig({ root }).preview.status(P, 'en');
    expect(status?.candidates).toEqual([]);
    expect(status?.kind).toBe('none');
    expect(status?.planId).toBeUndefined();
  });

  it('an API: its endpoints for the try-out, ANY as GET, a sample body for a body method', async () => {
    const root = folder({});
    const node = (id: string, facts: Record<string, unknown>) => ({
      id,
      kind: 'endpoint' as const,
      layer: 'api' as const,
      title: id,
      facts,
      evidence: [{ path: 'main.py', line: 1, excerpt: '' }],
      confidence: 'certain' as const,
    });
    const map = mapOf({
      nodes: [
        node('e1', { method: 'GET', path: '/items/{id}', params: ['id'] }),
        node('e2', { method: 'POST', path: '/items', params: [] }),
        node('e3', { method: 'ANY', path: '/functions/v1/hello', params: [] }),
        node('e4', { method: 'PUT', path: '/items/{id}', params: ['id'], sample: '{"name":"x"}' }),
        node('e5', { method: 'TRACE', path: '/x', params: [] }),
        node('e6', { method: 'GET', path: '/items/{id}', params: ['id'] }),
      ],
    });
    const status = await rig({ root, map }).preview.status(P, 'en');
    expect(status?.kind).toBe('api');
    expect(status?.endpoints).toEqual([
      { method: 'GET', path: '/items/{id}', params: ['id'] },
      { method: 'POST', path: '/items', params: [], sample: '{}' },
      { method: 'GET', path: '/functions/v1/hello', params: [] },
      { method: 'PUT', path: '/items/{id}', params: ['id'], sample: '{"name":"x"}' },
    ]);
  });

  it('an app: the map pages for the quick list, the plain ones to shoot', async () => {
    const root = folder({});
    const page = (route: string) => ({
      id: `page:src/App.tsx#${route}`,
      kind: 'page' as const,
      layer: 'frontend' as const,
      title: route,
      facts: { route, framework: 'react-router' },
      evidence: [{ path: 'src/App.tsx', line: 1, excerpt: '' }],
      confidence: 'certain' as const,
    });
    const map = mapOf({
      nodes: ['/', '/about', '/users/:id', '/blog/[slug]', '/a', '/b', '/c', '/d', '/about'].map(page),
    });
    const status = await rig({ root, map }).preview.status(P, 'en');
    expect(status?.kind).toBe('app');
    expect(status?.mapPages).toEqual(['/', '/about', '/users/:id', '/blog/[slug]', '/a', '/b', '/c', '/d']);
    expect(status?.pages).toEqual(['/about', '/a', '/b', '/c', '/d'].map((p) => ({ path: p, from: 'map' })));
  });

  it('nothing to show: the run commands and the last test run from the events', async () => {
    const root = folder({ 'index.js': '' });
    const map = mapOf({
      runCommands: [
        runCommand({ kind: 'test', name: 'test', command: 'npm run test', source: 'package.json' }),
        runCommand({ kind: 'build', name: 'build', command: 'npm run build', source: 'package.json', path: 'lib' }),
      ],
    });
    const r = rig({ root, map });
    r.store.upsertSession({ id: 's1', projectId: P, agent: 'claude-code', cwd: root, startedAt: T0, state: 'ended' });
    r.store.append(
      event('s1', T0 + 1000, {
        kind: 'tool.started',
        toolUseId: 'u1',
        tool: 'Bash',
        category: 'run',
        target: 'npm test',
        shell: true,
      }),
    );
    r.store.append(
      event('s1', T0 + 9000, {
        kind: 'tool.finished',
        toolUseId: 'u1',
        tool: 'Bash',
        ok: true,
        testSummary: { passed: 12, failed: 0, total: 12 },
      }),
    );
    const status = await r.preview.status(P, 'en');
    expect(status?.kind).toBe('none');
    expect(status?.nothing).toEqual({
      commands: ['npm run test', 'npm run build  (lib)'],
      lastTest: { ts: T0 + 9000, text: 'The last test run passed: 12/12' },
    });
    expect((await r.preview.status(P, 'tr'))?.nothing?.lastTest?.text).toBe('Son test koşusu geçti: 12/12');
  });
});

describe('[ENT-ONIZLEME] the choice is kept by the engine', () => {
  it('writes the chosen candidate to the engine settings and nothing into the project', async () => {
    const bin = fakeBin({ npm: 'cmd' });
    const root = folder({ 'package.json': JSON.stringify({ scripts: { dev: 'vite', start: 'node x.js' } }) });
    const before = fs.readdirSync(root, { recursive: true }).map(String).sort();
    const r = rig({ root, env: bin.env, extra: { startMs: 60_000 } });
    const first = await r.preview.status(P, 'en');
    expect(first?.candidates.map((c) => c.chosen)).toEqual([false, false]);
    const started = await r.preview.start(P, { planId: first?.planId ?? '', candidateId: 'script:start' }, 'en');
    expect(started.ok).toBe(true);
    expect(r.store.getSetting(`preview.choice.${P}`)).toBe('script:start');
    await r.preview.stop(P, 'en');
    const again = await r.preview.status(P, 'en');
    expect(again?.candidates.map((c) => [c.id, c.chosen])).toEqual([
      ['script:dev', false],
      ['script:start', true],
    ]);
    await until(() => r.runner.started[0]?.stopped === true);
    expect(fs.readdirSync(root, { recursive: true }).map(String).sort()).toEqual(before);
  });
});
