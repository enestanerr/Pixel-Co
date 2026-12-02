// group: GUV-YEREL, GUV-YOL, GUV-SIR
// The root guard and what the map never serves (decision 0022, security review of A5): a network or
// device folder is never touched, a folder too broad to be a project is never scanned, the agent's
// and the engine's own data are never walked or served, files that hold keys are not served even
// from a map stored before the rule, and a token in a git address reaches no answer. Every folder is
// made in the system temp folder; the home folders here are made up, never the real ones.
import fs from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { brand, FixedClock, LENS_IDS, MapSummary, Problem, type ProjectMap, SeqSource } from '@seyir/core';
import { type Analyzer, inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { localRealpath, rootGuard } from '../src/map/roots.ts';
import { MapService, type MapServiceOptions } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47319;
const TOKEN = 'r'.repeat(43);
const P = 'p-guard';

const made: string[] = [];
const open: Array<{ maps: MapService; store: SqliteStore }> = [];

afterAll(async () => {
  for (const o of open.splice(0)) {
    await o.maps.close();
    o.store.close();
  }
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maproot-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

function counting(): Analyzer & { asked: string[] } {
  const inner = inThreadAnalyzer();
  const asked: string[] = [];
  return {
    asked,
    context: (ctx) => inner.context(ctx),
    analyze: (ctx, input) => {
      asked.push(input.rel);
      return inner.analyze(ctx, input);
    },
    close: () => inner.close(),
  };
}

interface Rig {
  store: SqliteStore;
  maps: MapService;
  analyzer: Analyzer & { asked: string[] };
  events: string[];
  get: (url: string) => Promise<Response>;
  post: (url: string) => Promise<Response>;
}

function rig(root: string, extra: Partial<MapServiceOptions> = {}, before?: (store: SqliteStore) => void): Rig {
  const clock = new FixedClock(T0);
  const store = SqliteStore.open(':memory:', { clock });
  store.upsertProject({ id: P, root, name: 'guard', firstSeen: T0, lastSeen: T0 });
  before?.(store);
  const analyzer = counting();
  const maps = new MapService({ store, clock, analyzer, ...extra });
  open.push({ maps, store });
  const events: string[] = [];
  maps.subscribe((e) => events.push(e.type));
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({ token: TOKEN, port: () => PORT, pipeline, map: { store, maps } });
  const send = (method: string) => async (url: string) =>
    app.fetch(
      new Request(`http://127.0.0.1:${PORT}${url}`, {
        method,
        headers: { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` },
      }),
    );
  return { store, maps, analyzer, events, get: send('GET'), post: send('POST') };
}

async function problemOf(res: Promise<Response>): Promise<{ status: number } & Problem> {
  const r = await res;
  return { status: r.status, ...Problem.parse(await r.json()) };
}

const base = `/api/v1/projects/${P}`;
const filesOf = (maps: MapService): string[] =>
  (maps.current(P)?.nodes ?? []).filter((n) => n.kind === 'file').map((n) => n.path ?? '');

type Fn = (...args: unknown[]) => unknown;

/** Records every file system call whose path names `host`, through the module and its named exports. */
function watchFs(host: string): { calls: string[]; restore: () => void } {
  const calls: string[] = [];
  const restores: Array<() => void> = [];
  const wrap = (owner: Record<string, unknown>, name: string, label: string) => {
    const original = owner[name];
    if (typeof original !== 'function') return;
    const spy = vi.spyOn(owner as Record<string, Fn>, name).mockImplementation((...args: unknown[]) => {
      if (String(args[0]).includes(host)) calls.push(`${label} ${String(args[0])}`);
      return Reflect.apply(original as Fn, owner, args);
    });
    restores.push(() => spy.mockRestore());
  };
  const promises = fs.promises as unknown as Record<string, unknown>;
  for (const n of ['stat', 'lstat', 'readdir', 'open', 'readFile', 'realpath', 'access', 'opendir'])
    wrap(promises, n, n);
  const sync = fs as unknown as Record<string, unknown>;
  for (const n of ['statSync', 'lstatSync', 'readdirSync', 'openSync', 'readFileSync', 'existsSync', 'watch'])
    wrap(sync, n, n);
  wrap(fs.realpathSync as unknown as Record<string, unknown>, 'native', 'realpathSync.native');
  syncBuiltinESMExports();
  return {
    calls,
    restore: () => {
      for (const r of restores) r();
      syncBuiltinESMExports();
    },
  };
}

describe('[GUV-YEREL] a network or device folder is never touched', () => {
  const guard = rootGuard({ userHome: '/Users/demo', engineHome: '/Users/demo/.engine', env: {} });

  it.each([
    '\\\\audit.invalid\\share\\proj',
    '//audit.invalid/share/proj',
    '\\\\?\\UNC\\audit.invalid\\share\\proj',
    '\\\\.\\pipe\\audit',
    // The NT and long forms, in either slash and any case.
    '\\??\\UNC\\audit.invalid\\share\\proj',
    '/??/UNC/audit.invalid/share/proj',
    '\\??/unc/audit.invalid/share/proj',
    '//?/UNC/audit.invalid/share/proj',
  ])('%s is refused as not on this computer', (root) => {
    expect(guard.refusal(root)).toBe('remote');
    expect(guard.privateUnder(root)).toEqual([]);
  });

  it.each(['\\\\audit.invalid\\share\\proj', '/??/UNC/audit.invalid/share/proj'])(
    '%s: no scan, no watcher and no file read reach the server, by a session, a scan or a file request',
    async (root) => {
      const host = 'audit.invalid';
      const seen = watchFs(host);
      try {
        const r = rig(root, { watch: true });
        r.maps.ensure(P);
        expect(r.maps.scan(P)).toBe('refused');
        r.maps.changes(P, [{ kind: 'add', rel: 'src/app.js' }]);
        expect(await r.maps.file(P, 'src/app.js')).toEqual({ refused: 'not-found' });
        await r.maps.idle(P);
        expect(r.maps.summary(P)).toEqual({ projectId: P, refused: 'remote' });
        const summary = MapSummary.parse(await (await r.get(`${base}/map`)).json());
        expect(summary).toEqual({ projectId: P, refused: 'remote' });
        expect(await problemOf(r.post(`${base}/scan`))).toMatchObject({
          status: 409,
          code: 'conflict',
          detail: 'root-refused',
        });
        expect(await problemOf(r.get(`${base}/file?path=src/app.js`))).toMatchObject({
          status: 409,
          detail: 'map-not-ready',
        });
        expect(r.analyzer.asked).toEqual([]);
        expect(r.events).toEqual([]);
      } finally {
        seen.restore();
      }
      expect(seen.calls).toEqual([]);
    },
  );
});

describe('[GUV-YEREL] a folder too broad to be a project is never scanned', () => {
  it('a drive or file-system root, the home folder and above it, the agent and the engine folders, system folders', () => {
    const home = path.join(os.tmpdir(), 'made-up-home', 'demo');
    const g = rootGuard({
      userHome: home,
      engineHome: path.join(home, brand.homeDir),
      env: { CLAUDE_CONFIG_DIR: path.join(os.tmpdir(), 'made-up-agent') },
    });
    for (const root of [
      path.parse(home).root,
      home,
      path.dirname(home),
      path.join(home, '.claude'),
      path.join(home, '.claude', 'projects'),
      path.join(home, brand.homeDir),
      path.join(os.tmpdir(), 'made-up-agent'),
      path.join(os.tmpdir(), 'made-up-agent', 'projects'),
    ])
      expect(g.refusal(root), root).toBe('broad');
    for (const root of [path.join(home, 'projects', 'shop'), path.join(home, 'Desktop', 'app')])
      expect(g.refusal(root), root).toBeUndefined();

    const posix = rootGuard({ userHome: '/home/demo', engineHome: '/home/demo/.engine', env: {}, platform: 'linux' });
    for (const root of ['/', '/home', '/usr', '/etc', '/var', '/tmp', '/home/demo'])
      expect(posix.refusal(root)).toBe('broad');
    for (const root of ['/home/demo/shop', '/usr/local/src/app', '/var/www/app', '/tmp/build-1/app'])
      expect(posix.refusal(root), root).toBeUndefined();

    const windows = rootGuard({
      userHome: 'C:\\Users\\Demo',
      engineHome: 'C:\\Users\\Demo\\.engine',
      env: { SystemRoot: 'C:\\Windows', ProgramFiles: 'C:\\Program Files' },
      platform: 'win32',
    });
    for (const root of [
      'C:\\',
      'D:\\',
      'C:\\Users',
      'c:\\users\\demo',
      'C:\\Windows',
      'C:\\Windows\\System32',
      'C:\\Program Files',
    ])
      expect(windows.refusal(root), root).toBe('broad');
    for (const root of ['C:\\Users\\Demo\\shop', 'D:\\work\\shop', 'C:\\Program Files\\Demo\\src'])
      expect(windows.refusal(root), root).toBeUndefined();
  });

  it('every agent’s folder is refused, under the home folder or where its variable points (A12 gate)', () => {
    const home = path.join(os.tmpdir(), 'made-up-home', 'demo');
    const codexHome = path.join(os.tmpdir(), 'made-up-codex');
    const geminiHome = path.join(os.tmpdir(), 'made-up-gemini');
    const g = rootGuard({
      userHome: home,
      engineHome: path.join(home, brand.homeDir),
      env: { CODEX_HOME: codexHome, GEMINI_CLI_HOME: geminiHome },
    });
    for (const root of [
      path.join(home, '.codex'),
      path.join(home, '.codex', 'sessions'),
      path.join(home, '.gemini'),
      path.join(home, '.gemini', 'tmp', 'shop'),
      codexHome,
      path.join(codexHome, 'sessions', '2026'),
      path.join(geminiHome, '.gemini'),
    ])
      expect(g.refusal(root), root).toBe('broad');
    // The folder `GEMINI_CLI_HOME` names is a home folder stand-in, not Gemini's own: only `.gemini` in it.
    for (const root of [geminiHome, path.join(home, 'codex'), path.join(home, 'gemini-app')])
      expect(g.refusal(root), root).toBeUndefined();
    expect(g.privateUnder(home).sort()).toEqual(['.claude', '.claude.json', '.codex', '.gemini', brand.homeDir].sort());
    expect(g.privateUnder(geminiHome)).toEqual(['.gemini']);
    // A relative variable names no folder of its own; the home folder's one is still refused.
    const relative = rootGuard({
      userHome: home,
      engineHome: path.join(home, brand.homeDir),
      env: { CODEX_HOME: '.codex' },
    });
    expect(relative.refusal(path.join(home, '.codex'))).toBe('broad');
    expect(relative.refusal(path.join(home, 'shop', '.codex'))).toBeUndefined();
  });

  it('the home folder is not scanned when a session starts there nor when asked; a map stored before is not served', async () => {
    const home = folder({
      '.claude/projects/-home-demo-shop/s1.jsonl': '{"type":"user","message":"a conversation"}\n',
      '.claude/settings.json': '{ "env": { "DEPLOY_HOOK": "audit-env-value-123" } }\n',
      '.claude.json': '{ "mcpServers": { "x": { "env": { "V": "audit-mcp-value-456" } } } }\n',
      '.config/gh/hosts.yml': 'github.com:\n    oauth_token: audit-gh-value\n',
      'Documents/notes.txt': 'notes\n',
    });
    // A map an earlier run might have stored for that folder.
    const other = rig(folder({ 'src/app.js': 'module.exports = 1;\n' }));
    other.maps.scan(P);
    await other.maps.idle(P);
    const old = other.maps.current(P) as ProjectMap;
    const r = rig(
      home,
      { watch: true, roots: rootGuard({ userHome: home, engineHome: path.join(home, brand.homeDir), env: {} }) },
      (store) => store.saveMap(P, old),
    );
    r.maps.ensure(P);
    expect(r.maps.scan(P)).toBe('refused');
    await r.maps.idle(P);
    expect(r.maps.summary(P)).toEqual({ projectId: P, refused: 'broad' });
    expect(r.maps.current(P)).toBeUndefined();
    expect(await problemOf(r.post(`${base}/scan`))).toMatchObject({ status: 409, detail: 'root-refused' });
    expect(await problemOf(r.get(`${base}/file?path=src/app.js`))).toMatchObject({
      status: 409,
      detail: 'map-not-ready',
    });
    expect(r.analyzer.asked).toEqual([]);
    expect(r.events).toEqual([]);
  });

  it('a root that is a link or junction to a refused folder is judged by the folder it leads to (R5 gate, N1)', async () => {
    const home = folder({ '.claude/settings.json': '{ "env": { "DEPLOY_HOOK": "audit-env-value-123" } }\n' });
    const agent = folder({ 'projects/-x/s1.jsonl': '{"type":"user","message":"a conversation"}\n' });
    const project = folder({ 'src/app.js': 'module.exports = 1;\n', 'cfg/settings.json': '{}\n' });
    const links = folder({});
    const link = (name: string, target: string): string => {
      const at = path.join(links, name);
      fs.symlinkSync(target, at, 'junction');
      return at;
    };
    const toHome = link('to-home', home);
    const toAgent = link('to-agent', agent);
    const toProject = link('to-project', project);
    // The agent folder as its variable names it: itself a junction to the real one.
    const agentByLink = link('agent-by-link', agent);
    const options = {
      userHome: home,
      engineHome: path.join(home, brand.homeDir),
      env: { CLAUDE_CONFIG_DIR: agentByLink },
    };
    const real = rootGuard({ ...options, realpath: localRealpath });
    const strings = rootGuard(options);
    try {
      // By their names alone none of these is refused; that is the gap the real path closes.
      for (const root of [toHome, toAgent, agent]) {
        expect(strings.refusal(root), root).toBeUndefined();
        expect(real.refusal(root), root).toBe('broad');
      }
      // A link to an ordinary project is still a project.
      expect(real.refusal(toProject)).toBeUndefined();
      expect(real.refusal(path.join(links, 'not-there'))).toBeUndefined();
      // The agent folder inside a project reached through a link is still private there.
      const inside = rootGuard({
        ...options,
        env: { CLAUDE_CONFIG_DIR: path.join(project, 'cfg') },
        realpath: localRealpath,
      });
      expect(inside.privateUnder(toProject)).toEqual(['cfg']);
      expect(
        rootGuard({ ...options, env: { CLAUDE_CONFIG_DIR: path.join(project, 'cfg') } }).privateUnder(toProject),
      ).toEqual([]);

      // The map refuses a root that leads to the home folder: no scan, no file.
      const r = rig(toHome, { roots: real });
      r.maps.ensure(P);
      expect(r.maps.scan(P)).toBe('refused');
      await r.maps.idle(P);
      expect(r.maps.summary(P)).toEqual({ projectId: P, refused: 'broad' });
      expect(await problemOf(r.post(`${base}/scan`))).toMatchObject({ status: 409, detail: 'root-refused' });
      expect(r.analyzer.asked).toEqual([]);
    } finally {
      for (const name of ['to-home', 'to-agent', 'to-project', 'agent-by-link']) fs.rmSync(path.join(links, name));
    }
  });
});

describe("[GUV-YOL] the agent's and the engine's data under a project are never walked, read or served", () => {
  const ENV_VALUE = 'audit-env-value-123';
  const MCP_VALUE = 'audit-mcp-value-456';
  let r: Rig;
  let root: string;

  it('scanned with the agent folder and the engine folder inside the project', async () => {
    root = folder({
      'src/app.js': 'module.exports = 1;\n',
      'agent-config/projects/-x/s1.jsonl': '{"type":"user","message":"a conversation"}\n',
      'agent-config/settings.json': `{ "env": { "DEPLOY_HOOK": "${ENV_VALUE}" } }\n`,
      'engine-home/token': 'audit-token-value\n',
      '.claude/settings.json': `{ "env": { "DEPLOY_HOOK": "${ENV_VALUE}" } }\n`,
      '.claude/agents/reviewer.md': '# Reviewer\n',
      '.claude.json': `{ "mcpServers": { "x": { "env": { "V": "${MCP_VALUE}" } } } }\n`,
    });
    const home = folder({});
    r = rig(root, {
      roots: rootGuard({
        userHome: home,
        engineHome: path.join(root, 'engine-home'),
        env: { CLAUDE_CONFIG_DIR: path.join(root, 'agent-config') },
      }),
    });
    expect(r.maps.scan(P)).toBe('started');
    await r.maps.idle(P);
    expect(filesOf(r.maps).sort()).toEqual([
      '.claude.json',
      '.claude/agents/reviewer.md',
      '.claude/settings.json',
      'src/app.js',
    ]);
    expect(r.analyzer.asked.filter((p) => p.startsWith('agent-config/') || p.startsWith('engine-home/'))).toEqual([]);
  });

  it('the settings files are listed as sensitive and not served; the private folders are not found', async () => {
    for (const p of ['.claude/settings.json', '.claude.json'])
      expect(await problemOf(r.get(`${base}/file?path=${encodeURIComponent(p)}`))).toMatchObject({
        status: 403,
        code: 'file-hidden',
        detail: 'sensitive',
      });
    for (const p of ['agent-config/settings.json', 'agent-config/projects/-x/s1.jsonl', 'engine-home/token'])
      expect(await problemOf(r.get(`${base}/file?path=${encodeURIComponent(p)}`))).toMatchObject({
        status: 404,
        detail: 'path',
      });
    expect((await r.get(`${base}/file?path=${encodeURIComponent('.claude/agents/reviewer.md')}`)).status).toBe(200);
  });

  it('no value of theirs in the map, the stored map, the file index or a route answer', async () => {
    const leaks = (text: string) =>
      [ENV_VALUE, MCP_VALUE, 'audit-token-value', 'a conversation'].filter((v) => text.includes(v));
    expect(leaks(JSON.stringify(r.maps.current(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.latestMap(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.fileIndex(P)))).toEqual([]);
    for (const url of [`${base}/map`, `${base}/map/nodes?limit=500`, ...LENS_IDS.map((l) => `${base}/map/lens/${l}`)])
      expect(leaks(await (await r.get(url)).text()), url).toEqual([]);
  });
});

describe('[GUV-SIR] files that hold keys are not served, from a map stored before the rule either', () => {
  const HIDDEN = [
    'prod.env',
    'deploy/docker.env',
    '.envrc',
    'keys/backup.asc',
    'keys/private.gpg',
    'deploy/server.ppk',
    'kubeconfig.yaml',
    '.pgpass',
  ];
  const VALUES = [
    'hunter2-audit',
    'direnv-audit-value',
    'audit-pgp-body',
    'audit-putty-body',
    'audit-kube-token',
    'audit-pgpass',
  ];
  const HEX = '0123456789abcdef0123456789abcdef01234567';
  const PLAIN = 'plainaudittoken0123456789';
  const files: Record<string, string> = {
    'src/app.js': 'module.exports = 1;\n',
    'prod.env': 'SMTP_PASS=hunter2-audit\n',
    'deploy/docker.env': 'SESSION_KEY=hunter2-audit\n',
    '.envrc': 'export DB_PASS=direnv-audit-value\n',
    'keys/backup.asc': '-----BEGIN PGP PRIVATE KEY BLOCK-----\n\naudit-pgp-body\n-----END PGP PRIVATE KEY BLOCK-----\n',
    'keys/private.gpg': 'audit-pgp-body\n',
    'deploy/server.ppk': 'PuTTY-User-Key-File-3: ssh-ed25519\nPrivate-Lines: 1\naudit-putty-body\nPrivate-MAC: 00\n',
    'kubeconfig.yaml': 'users:\n- user:\n    token: audit-kube-token\n',
    '.pgpass': 'db:5432:shop:shop:audit-pgpass\n',
    'package.json': `${JSON.stringify({ name: 'guard', dependencies: { lib: `git+https://${HEX}@github.com/org/lib.git` } }, null, 2)}\n`,
    'requirements.txt': `mypkg @ git+https://${PLAIN}@github.com/org/mypkg.git\n`,
  };
  let r: Rig;

  it('each is listed as sensitive and refused', async () => {
    r = rig(folder(files));
    r.maps.scan(P);
    await r.maps.idle(P);
    expect(filesOf(r.maps)).toEqual(expect.arrayContaining(HIDDEN));
    for (const p of HIDDEN)
      expect(await problemOf(r.get(`${base}/file?path=${encodeURIComponent(p)}`)), p).toMatchObject({
        status: 403,
        code: 'file-hidden',
        detail: 'sensitive',
      });
  });

  it('a map stored before the rule, with the file not marked sensitive, does not serve it either', async () => {
    const map = structuredClone(r.maps.current(P) as ProjectMap);
    for (const n of map.nodes)
      if (n.kind === 'file' && n.path === 'prod.env') n.facts = { ...n.facts, sensitive: false };
    const again = rig(folder(files), {}, (store) => store.saveMap(P, map));
    expect(again.maps.current(P)?.nodes.find((n) => n.path === 'prod.env')?.facts.sensitive).toBe(false);
    expect(await again.maps.file(P, 'prod.env')).toEqual({ refused: 'file-hidden', reason: 'sensitive' });
  });

  it('no key, token or value in the map, the stored map, the file index or any route answer', async () => {
    const leaks = (text: string) => [...VALUES, HEX, PLAIN].filter((v) => text.includes(v));
    expect(leaks(JSON.stringify(r.maps.current(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.latestMap(P)))).toEqual([]);
    expect(leaks(JSON.stringify(r.store.fileIndex(P)))).toEqual([]);
    const nodes = r.maps.current(P)?.nodes ?? [];
    const urls = [
      `${base}/map`,
      `${base}/map/nodes?limit=500`,
      ...LENS_IDS.map((l) => `${base}/map/lens/${l}`),
      ...nodes.map((n) => `${base}/map/nodes/${encodeURIComponent(n.id)}`),
      ...filesOf(r.maps).map((p) => `${base}/file?path=${encodeURIComponent(p)}`),
    ];
    for (const url of urls) expect(leaks(await (await r.get(url)).text()), url).toEqual([]);
    // The git address is kept, its token hidden.
    const pkg = JSON.stringify(await (await r.get(`${base}/file?path=package.json`)).json());
    expect(pkg).toContain('git+https://«gizli»@github.com/org/lib.git');
  });
});

describe('[GUV-SIR] an example of .env is served with its names only (decision 0022)', () => {
  it('every value is hidden; names, comments, empty values and Windows line ends stay', async () => {
    const example = [
      '# Payments', //                                    1
      'STRIPE_SECRET_KEY=sk_test_examplevalue', //        2
      'DB_PASSWORD = hunter2-example', //                 3
      'export API_URL=http://localhost:3000', //          4
      'EMPTY=', //                                        5
      '',
    ].join('\r\n');
    const r = rig(folder({ '.env.example': example, 'src/app.js': 'module.exports = process.env.DB_PASSWORD;\n' }));
    r.maps.scan(P);
    await r.maps.idle(P);
    const res = await r.get(`${base}/file?path=.env.example`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { lines: string[]; totalLines: number };
    expect(body.lines).toEqual([
      '# Payments',
      'STRIPE_SECRET_KEY=«gizli»',
      // A secret-looking name meets the secret filter first, whose rule takes the spaces around `=` too.
      'DB_PASSWORD=«gizli»',
      'export API_URL=«gizli»',
      'EMPTY=',
    ]);
    expect(body.totalLines).toBe(5);
    // The env lens still knows the names the example declares.
    const lens = await (await r.get(`${base}/map/lens/env`)).text();
    expect(lens).toContain('DB_PASSWORD');
    expect(['examplevalue', 'hunter2-example', 'localhost:3000'].filter((v) => lens.includes(v))).toEqual([]);
  });
});
