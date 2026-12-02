// group: GUV-YEREL, ENT-KURULUM
// The published package, built and installed as a person would get it (docs/21 §2–3, §6 `pack`, A13.1):
// packed, installed into an empty folder with npm and no network, then run. It must hold no install
// script and none of the repository's sources or secrets; it must print its version and commit, map a
// sample exactly as the repository does, and start an engine that listens on 127.0.0.1 alone and asks
// for its token like every engine (docs/20 §8). Every folder the engine could read or write is a
// temporary one.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { brand, envVar } from '@seyir/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { root } from './lib.ts';
import { npmCli, npmEnv, packTarball, stage } from './pack.ts';

const MINUTES = 60_000;
let tmp: string;
let cli: string;
let packed: { file: string; files: string[]; size: number };
let built: Awaited<ReturnType<typeof stage>>;

/** The temporary homes: the person's, the engine's and every agent's. */
function env(): NodeJS.ProcessEnv {
  const home = path.join(tmp, 'user');
  return {
    PATH: process.env.PATH ?? '',
    SystemRoot: process.env.SystemRoot ?? '',
    TEMP: process.env.TEMP ?? os.tmpdir(),
    TMP: process.env.TMP ?? os.tmpdir(),
    HOME: home,
    USERPROFILE: home,
    [envVar.home]: path.join(tmp, 'engine-home'),
    [envVar.port]: '0',
    [envVar.lang]: 'en',
    CLAUDE_CONFIG_DIR: path.join(home, '.claude'),
    CODEX_HOME: path.join(home, '.codex'),
    GEMINI_CLI_HOME: home,
  };
}

function run(args: readonly string[]) {
  return spawnSync(process.execPath, [cli, ...args], { cwd: root, encoding: 'utf8', env: env(), timeout: MINUTES });
}

beforeAll(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-'));
  fs.mkdirSync(path.join(tmp, 'user'), { recursive: true });
  built = await stage();
  packed = packTarball();
  const install = spawnSync(
    process.execPath,
    [npmCli(), 'install', '--prefix', path.join(tmp, 'install'), '--offline', '--no-audit', '--no-fund', packed.file],
    { encoding: 'utf8', env: npmEnv(tmp), timeout: 2 * MINUTES },
  );
  expect(install.status, install.stderr).toBe(0);
  // npm wrote its cache inside the test's folder, not the person's.
  expect(fs.existsSync(path.join(tmp, 'npm-cache'))).toBe(true);
  cli = path.join(tmp, 'install', 'node_modules', brand.cli, 'bin', 'cli.js');
}, 5 * MINUTES);

afterAll(() => {
  if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
});

describe('[ENT-KURULUM] the published package', () => {
  it('holds no install script, none of the sources or secrets, and stays under 15 MB packed', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(tmp, 'install', 'node_modules', brand.cli, 'package.json'), 'utf8'),
    );
    expect(manifest.scripts).toBeUndefined();
    expect(manifest.engines).toEqual({ node: '>=24' });
    expect(manifest.version).toBe(built.version);
    expect(manifest.license).toBe('Apache-2.0');
    // Our own files: the bundle, the workshop, the data tables, the demo, the plugin; no TypeScript.
    const ours = packed.files.filter((f) => !f.startsWith('node_modules/'));
    expect(ours.filter((f) => /\.tsx?$/.test(f) || /(^|\/)(src|test)\//.test(f))).toEqual([]);
    expect(packed.files.filter((f) => /(^|\/)\.env(\.|$)|fixtures\/private|\.local\.jsonl$/.test(f))).toEqual([]);
    expect(ours).toContain('LICENSE');
    expect(ours).toContain('README.md');
    expect(ours).toContain('CHANGELOG.md');
    // The README's recording and pictures stay in the repository. The only pictures packed are the
    // workshop's building art, which the web build puts under web/assets (decision 0035).
    expect(
      ours.filter((f) => f.startsWith('docs/') || (/\.(webm|png)$/.test(f) && !f.startsWith('web/assets/'))),
    ).toEqual([]);
    expect(ours.filter((f) => /^web\/assets\/frontend-[\w-]+\.png$/.test(f))).toHaveLength(1);
    expect(ours).toContain('bin/cli.js');
    expect(ours).toContain('dist/cli.js');
    expect(ours).toContain('dist/worker.js');
    expect(ours).toContain('dist/migrations/001-core.sql');
    expect(ours).toContain('web/index.html');
    expect(ours).toContain('plugin/hooks/register.js');
    // Only the four grammars the map reads (docs/21 §2).
    expect(packed.files.filter((f) => f.endsWith('.wasm') && f.includes('tree-sitter-wasm')).sort()).toEqual(
      ['javascript', 'python', 'tsx', 'typescript'].map(
        (g) => `node_modules/@vscode/tree-sitter-wasm/wasm/tree-sitter-${g}.wasm`,
      ),
    );
    expect(packed.size).toBeLessThan(15 * 1024 * 1024);
  });

  it('carries the notices of every package in it, each under a licence on the list and with no install script', () => {
    expect(packed.files).toContain('THIRD_PARTY_LICENSES.md');
    const names = built.notices.map((n) => n.name);
    // The four vendored packages and a few the bundle holds, written by hand.
    for (const name of ['web-tree-sitter', '@vscode/tree-sitter-wasm', 'node-sql-parser', 'playwright-core']) {
      expect(names, name).toContain(name);
    }
    for (const name of ['hono', 'zod', '@modelcontextprotocol/server', 'ws']) expect(names, name).toContain(name);
    expect(names.filter((n) => n.startsWith('@seyir/'))).toEqual([]);
    expect(built.notices.filter((n) => n.text === '').map((n) => n.name)).toEqual([]);
    const text = fs.readFileSync(
      path.join(tmp, 'install', 'node_modules', brand.cli, 'THIRD_PARTY_LICENSES.md'),
      'utf8',
    );
    for (const n of built.notices) expect(text).toContain(`- ${n.name} ${n.version} (${n.license})`);
  });

  it('installed with no network, it prints its version and the commit it was built from', () => {
    const res = run(['--version']);
    expect(res.status).toBe(0);
    expect(res.stdout.trim()).toBe(`${brand.name} ${built.version} (${built.commit})`);
  });

  it('under a Node older than 24 the launcher stops with a message in both languages and loads nothing else', () => {
    // A Node that reports another version: set before the launcher runs, the same way for each case.
    const as = (version: string) => {
      const preload = path.join(tmp, `node-${version}.cjs`);
      fs.writeFileSync(
        preload,
        [
          `Object.defineProperty(process, 'versions', { value: { ...process.versions, node: '${version}' } });`,
          `Object.defineProperty(process, 'version', { value: 'v${version}' });`,
          '',
        ].join('\n'),
      );
      return spawnSync(process.execPath, ['--require', preload, cli, '--version'], {
        cwd: root,
        encoding: 'utf8',
        env: env(),
        timeout: MINUTES,
      });
    };
    for (const old of ['22.11.0', '23.9.0', '18.20.4']) {
      const res = as(old);
      expect(res.status, old).toBe(1);
      expect(res.stdout, old).toBe('');
      expect(res.stderr, old).toBe(
        `${brand.name} needs Node.js 24 or newer; this is v${old}.\n` +
          `${brand.name} Node.js 24 ya da daha yenisini ister; bu sürüm v${old}.\n`,
      );
    }
    // 24 and later pass the check: the CLI answers.
    for (const ok of ['24.0.0', '26.1.0']) {
      const res = as(ok);
      expect(res.status, ok).toBe(0);
      expect(res.stdout.trim(), ok).toBe(`${brand.name} ${built.version} (${built.commit})`);
    }
  });

  it(
    'maps two samples exactly as the repository does: the parse worker, the grammars and the SQL parser load',
    () => {
      for (const sample of ['samples/fastapi-shop', 'samples/supabase-todo']) {
        const fromPackage = run(['scan', sample, '--json']);
        const fromSource = spawnSync(
          process.execPath,
          [path.join(root, 'apps/cli/src/bin.ts'), 'scan', sample, '--json'],
          {
            cwd: root,
            encoding: 'utf8',
            env: env(),
            timeout: MINUTES,
          },
        );
        expect(fromPackage.status, fromPackage.stderr).toBe(0);
        expect(fromSource.status, fromSource.stderr).toBe(0);
        const { generatedAt: _a, ...packedMap } = JSON.parse(fromPackage.stdout);
        const { generatedAt: _b, ...sourceMap } = JSON.parse(fromSource.stdout);
        expect(packedMap).toEqual(sourceMap);
      }
      // Four programs start here, each allowed a minute: vitest's default 5 s is too short for them on a
      // CI runner, though not on a developer's computer.
    },
    4 * MINUTES,
  );
});

/** The first address of this computer that is not its loopback, if it has one. */
function outsideAddress(): string | undefined {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list ?? []) if (a.family === 'IPv4' && !a.internal) return a.address;
  }
  return undefined;
}

/** One request with headers fetch would not let a test set (Host); resolves to the status. */
function raw(port: number, method: string, route: string, headers: Record<string, string>): Promise<number> {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: route, headers }, (res) => {
      res.resume();
      resolve(res.statusCode ?? 0);
    });
    req.on('error', reject);
    req.end(method === 'POST' ? '{}' : undefined);
  });
}

/** A listener on `host` for a moment: whether this machine has that address at all. */
function canListen(host: string): Promise<boolean> {
  return new Promise((resolve) => {
    const server = net.createServer();
    server.once('error', () => resolve(false));
    server.listen(0, host, () => {
      const { port } = server.address() as net.AddressInfo;
      void connects(host, port).then((ok) => server.close(() => resolve(ok)));
    });
  });
}

function connects(host: string, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    socket.setTimeout(2000);
    socket.on('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.on('error', () => resolve(false));
    socket.on('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

describe('[GUV-YEREL] the engine started from the package', () => {
  it(
    'serves the workshop on 127.0.0.1 alone, and every route asks for the token and a local Host',
    async ({ annotate }) => {
      const home = path.join(tmp, 'engine-home');
      const child = spawn(process.execPath, [cli, 'start', '--foreground', '--no-open'], {
        cwd: tmp,
        env: env(),
        stdio: 'ignore',
      });
      try {
        const lock = path.join(home, 'engine.lock');
        const until = Date.now() + MINUTES;
        while (!fs.existsSync(lock) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
        const { port } = JSON.parse(fs.readFileSync(lock, 'utf8')) as { port: number };
        const token = fs.readFileSync(path.join(home, 'token'), 'utf8').trim();
        const base = `http://127.0.0.1:${port}`;

        const page = await fetch(`${base}/`);
        expect(page.status).toBe(200);
        expect(await page.text()).toContain('<div id="root">');

        expect((await fetch(`${base}/api/v1/health`)).status).toBe(401);
        const health = await fetch(`${base}/api/v1/health`, { headers: { authorization: `Bearer ${token}` } });
        expect(health.status).toBe(200);
        expect(((await health.json()) as { version: string }).version).toBe(built.version);
        const foreign = await fetch(`${base}/api/v1/health`, {
          headers: { authorization: `Bearer ${token}`, origin: 'http://evil.example' },
        });
        expect(foreign.status).toBe(403);
        expect(foreign.headers.get('access-control-allow-origin')).toBeNull();

        // The Host check (docs/20 §3, DNS rebinding), with the token: a name other than the
        // engine's own is refused on the API, on the workshop page and on a POST; the engine's own
        // names pass. The POST is a dismissal with an empty body, so the passing one stops at
        // validation: `422 invalid-request` (docs/18), no reason given, nothing changed (test audit U4).
        const auth = { authorization: `Bearer ${token}` };
        const own = `127.0.0.1:${port}`;
        expect(await raw(port, 'GET', '/api/v1/health', { ...auth, host: 'evil.example' })).toBe(403);
        expect(await raw(port, 'GET', '/api/v1/health', { ...auth, host: `evil.example:${port}` })).toBe(403);
        expect(await raw(port, 'GET', '/', { host: 'evil.example' })).toBe(403);
        expect(await raw(port, 'GET', '/api/v1/health', { ...auth, host: own })).toBe(200);
        expect(await raw(port, 'GET', '/api/v1/health', { ...auth, host: `localhost:${port}` })).toBe(200);
        const post = { ...auth, 'content-type': 'application/json' };
        const DISMISS = '/api/v1/findings/G-01:0000000000000000/dismiss';
        expect(await raw(port, 'POST', DISMISS, { ...post, host: 'evil.example' })).toBe(403);
        expect(await raw(port, 'POST', DISMISS, { ...post, host: own, origin: 'http://evil.example' })).toBe(403);
        expect(await raw(port, 'POST', DISMISS, { ...post, host: own })).toBe(422);

        // 127.0.0.1 alone: another loopback address of this machine is refused (a listener on every
        // address would take it), and so is the machine's outside address when it has one.
        if (await canListen('127.0.0.2')) expect(await connects('127.0.0.2', port)).toBe(false);
        else await annotate('127.0.0.2 is not an address of this machine: that check did not run', 'notice');
        const outside = outsideAddress();
        if (outside !== undefined) expect(await connects(outside, port)).toBe(false);
        else await annotate('this machine has no address but loopback: the outside check did not run', 'notice');
        expect(await connects('127.0.0.1', port)).toBe(true);
      } finally {
        const stopped = run(['stop']);
        if (stopped.status !== 0) child.kill();
        await new Promise((r) => (child.exitCode === null ? child.on('exit', r) : r(null)));
      }
    },
    2 * MINUTES,
  );
});
