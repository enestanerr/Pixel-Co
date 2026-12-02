// Gathers the published npm package (docs/21 §2–3, A13.1, decision 0033). The CLI, the engine and
// every workspace package are bundled by rolldown into `dist/` as plain JavaScript (Node does not strip
// types under node_modules); the parse worker is an entry of its own. Four packages that load files
// beside themselves (WebAssembly, the SQL parser's builds, the browser driver) are not bundled: they
// travel inside the package (`bundleDependencies`) with what they need, so installing it fetches
// nothing. The workshop, the store's migrations, the two data tables, the demo flow and the plugin
// are copied next to the bundle. Nothing here runs at install time: the package has no scripts.
//
// `node tools/pack.ts` writes dist/pack/<name>/ and dist/pack/<name>-<version>.tgz.
import { execFileSync, type SpawnSyncReturns, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core/brand';
import { type Plugin, rolldown } from 'rolldown';
import { buildWeb, root } from './lib.ts';
import { bundledDirs, filesNoticeText, type Notice, noticeProblems, noticesOf, noticesText } from './notices.ts';

export const PACK_ROOT = path.join(root, 'dist', 'pack');
export const STAGE = path.join(PACK_ROOT, brand.cli);

const read = (rel: string): unknown => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8'));

/** The published version: the CLI's, which the plugin manifest carries too (docs/21 §1). */
export function packVersion(): string {
  const cli = read('apps/cli/package.json') as { version?: unknown };
  const plugin = read('plugin/.claude-plugin/plugin.json') as { version?: unknown };
  if (typeof cli.version !== 'string' || cli.version !== plugin.version) {
    throw new Error(
      `apps/cli/package.json (${String(cli.version)}) and plugin.json (${String(plugin.version)}) differ`,
    );
  }
  return cli.version;
}

/**
 * Paths the source finds from its own place in the repository, rewritten for the package's layout,
 * where every module sits in `dist/`. Each must match exactly once, or the pack stops: a moved path
 * would otherwise ship a package that cannot find its files.
 */
export const REWRITES: readonly { file: string; from: string; to: string }[] = [
  // What the setup writes into the agents' settings (the status line, the forwarder hooks) and what
  // starts the engine again: the package's public entry, which checks the Node version first, never
  // the bundle behind it. The status line is recognised as ours by this path (decision 0033).
  {
    file: 'apps/cli/src/bin.ts',
    from: 'const self = fileURLToPath(import.meta.url);',
    to: "const self = fileURLToPath(new URL('../bin/cli.js', import.meta.url));",
  },
  { file: 'apps/cli/src/files.ts', from: "'../../web/dist/'", to: "'../web/'" },
  {
    file: 'apps/cli/src/files.ts',
    from: "'../../../fixtures/replays/alt-ajan-izin.jsonl'",
    to: "'../demo/alt-ajan-izin.jsonl'",
  },
  {
    file: 'packages/mapper/src/grammar/pool.ts',
    from: "new URL('./worker.ts', import.meta.url)",
    to: "new URL('./worker.js', import.meta.url)",
  },
  { file: 'packages/mapper/src/detectors/app/services.ts', from: "'../services.json'", to: "'../data/services.json'" },
];

/** Files copied as they are, from the repository to the package. */
const COPIES: readonly { from: string; to: string }[] = [
  { from: 'LICENSE', to: 'LICENSE' },
  { from: 'README.md', to: 'README.md' },
  { from: 'CHANGELOG.md', to: 'CHANGELOG.md' },
  { from: 'packages/engine/src/store/migrations', to: 'dist/migrations' },
  { from: 'packages/mapper/src/detectors/services.json', to: 'data/services.json' },
  { from: 'packages/mapper/src/data/libraries.json', to: 'data/libraries.json' },
  { from: 'fixtures/replays/alt-ajan-izin.jsonl', to: 'demo/alt-ajan-izin.jsonl' },
  { from: 'apps/web/dist', to: 'web' },
  { from: '.claude-plugin/marketplace.json', to: '.claude-plugin/marketplace.json' },
  { from: 'plugin/.claude-plugin/plugin.json', to: 'plugin/.claude-plugin/plugin.json' },
  { from: 'plugin/hooks', to: 'plugin/hooks' },
  { from: 'plugin/skills', to: 'plugin/skills' },
  { from: 'plugin/.mcp.json', to: 'plugin/.mcp.json' },
  { from: 'plugin/README.md', to: 'plugin/README.md' },
];

/**
 * The packages that travel inside the package, from the workspace package that depends on them, and
 * the files of each that are needed (all of them when no list is given). Only the four grammars the
 * map reads are shipped (docs/21 §2).
 */
export const VENDORED: readonly { name: string; from: string; files?: readonly string[] }[] = [
  {
    name: 'web-tree-sitter',
    from: 'packages/mapper',
    files: ['package.json', 'LICENSE', 'web-tree-sitter.js', 'web-tree-sitter.cjs', 'web-tree-sitter.wasm'],
  },
  {
    name: '@vscode/tree-sitter-wasm',
    from: 'packages/mapper',
    files: [
      'package.json',
      'LICENSE',
      ...['python', 'javascript', 'typescript', 'tsx'].map((g) => `wasm/tree-sitter-${g}.wasm`),
    ],
  },
  {
    name: 'node-sql-parser',
    from: 'packages/mapper',
    files: ['package.json', 'LICENSE', 'build/postgresql.js', 'build/mysql.js', 'build/sqlite.js'],
  },
  { name: 'playwright-core', from: 'packages/engine' },
];

const isVendored = (id: string): boolean => VENDORED.some((v) => id === v.name || id.startsWith(`${v.name}/`));
/** Optional native helpers `ws` and `chokidar` try to load and do without. */
const OPTIONAL = new Set(['bufferutil', 'utf-8-validate', 'fsevents']);

const slash = (p: string) => p.replaceAll('\\', '/');

function rewritePlugin(hits: Map<number, number>): Plugin {
  return {
    name: 'pack-rewrites',
    transform(code, id) {
      const rel = slash(path.relative(root, id));
      let out = code;
      REWRITES.forEach((r, i) => {
        if (r.file !== rel) return;
        const count = out.split(r.from).length - 1;
        hits.set(i, (hits.get(i) ?? 0) + count);
        out = out.replaceAll(r.from, r.to);
      });
      return out === code ? null : { code: out };
    },
  };
}

/** The short commit the package is built from, shown by `--version` (docs/21 §3). */
function commitId(): string {
  return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
}

/** Bundles the entries; returns the package folders of the modules that went in (for the notices). */
async function bundle(commit: string): Promise<Set<string>> {
  const hits = new Map<number, number>();
  const build = await rolldown({
    input: {
      cli: path.join(root, 'apps/cli/src/bin.ts'),
      // The engine as the desktop app starts it in its own process (decision 0033).
      desktop: path.join(root, 'apps/cli/src/desktop.ts'),
      worker: path.join(root, 'packages/mapper/src/grammar/worker.ts'),
    },
    cwd: root,
    platform: 'node',
    tsconfig: false,
    external: (id) => id.startsWith('node:') || isVendored(id) || OPTIONAL.has(id),
    plugins: [rewritePlugin(hits)],
    transform: { define: { __BUILD_COMMIT__: JSON.stringify(commit) } },
  });
  let ids: string[] = [];
  try {
    const out = await build.write({
      dir: path.join(STAGE, 'dist'),
      format: 'es',
      // Every chunk beside the entries: the rewritten paths are relative to `dist/`.
      entryFileNames: '[name].js',
      chunkFileNames: '[name]-[hash].js',
      minify: false,
    });
    ids = out.output.flatMap((o) => (o.type === 'chunk' ? o.moduleIds : []));
  } finally {
    await build.close();
  }
  REWRITES.forEach((r, i) => {
    if (hits.get(i) !== 1) throw new Error(`${r.file}: ${r.from} matched ${hits.get(i) ?? 0} times, not once`);
  });
  return bundledDirs(ids);
}

function copy(from: string, to: string): void {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  fs.cpSync(from, to, { recursive: true, dereference: true });
}

/**
 * A vendored package and, beside it in pnpm's layout, every package it depends on, each once. The
 * copy lands in the package's own node_modules, where Node and npm look for it.
 */
function vendor(): { versions: Record<string, string>; dirs: Set<string> } {
  const versions: Record<string, string> = {};
  const dirs = new Set<string>();
  const done = new Set<string>();
  const visit = (name: string, dir: string, files: readonly string[] | undefined) => {
    if (done.has(name)) return;
    done.add(name);
    const target = path.join(STAGE, 'node_modules', name);
    if (files) for (const f of files) copy(path.join(dir, f), path.join(target, f));
    else copy(dir, target);
    const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')) as {
      version: string;
      dependencies?: Record<string, string>;
    };
    versions[name] = pkg.version;
    dirs.add(dir);
    // pnpm keeps a package's dependencies beside it: node_modules/.pnpm/<pkg>/node_modules/<dep>.
    const siblings = path.resolve(dir, ...name.split('/').map(() => '..'));
    for (const dep of Object.keys(pkg.dependencies ?? {}))
      visit(dep, fs.realpathSync(path.join(siblings, dep)), undefined);
  };
  for (const v of VENDORED) visit(v.name, fs.realpathSync(path.join(root, v.from, 'node_modules', v.name)), v.files);
  return { versions, dirs };
}

/** The launcher npm links as the command: it checks Node's version before loading anything else. */
function launcher(): string {
  return [
    '#!/usr/bin/env node',
    '// Checks the Node version in syntax every Node reads, then starts the bundled CLI (docs/21 §2).',
    "'use strict';",
    "var major = Number(process.versions.node.split('.')[0]);",
    'if (major < 24) {',
    `  process.stderr.write(${JSON.stringify(`${brand.name} needs Node.js 24 or newer; this is `)} + process.version + '.\\n');`,
    `  process.stderr.write(${JSON.stringify(`${brand.name} Node.js 24 ya da daha yenisini ister; bu sürüm `)} + process.version + '.\\n');`,
    '  process.exit(1);',
    '}',
    "import('../dist/cli.js');",
    '',
  ].join('\n');
}

function manifest(version: string, vendored: Record<string, string>): Record<string, unknown> {
  const names = VENDORED.map((v) => v.name);
  return {
    name: brand.cli,
    version,
    description: `${brand.name}: see what an AI coding agent is doing to your project, on your own computer.`,
    type: 'module',
    bin: { [brand.cli]: 'bin/cli.js' },
    engines: { node: '>=24' },
    files: ['bin', 'dist', 'web', 'data', 'demo', '.claude-plugin', 'plugin', NOTICES_FILE, 'CHANGELOG.md'],
    // The default of open question 2 (ILERLEME §3) until Enes decides; LICENSE travels with it.
    license: 'Apache-2.0',
    dependencies: Object.fromEntries(names.map((n) => [n, vendored[n] ?? ''])),
    bundleDependencies: names,
  };
}

/** The third-party notices beside the package's own LICENSE (docs/20 §8, tools/notices.ts). */
export const NOTICES_FILE = 'THIRD_PARTY_LICENSES.md';

/**
 * Builds the stage folder and returns the version, the commit it was built from and the notices of
 * every package it carries. A licence off the list or an install script stops it.
 */
export async function stage(
  opts: { web?: boolean } = {},
): Promise<{ version: string; commit: string; notices: Notice[] }> {
  const version = packVersion();
  const commit = commitId();
  if (opts.web !== false) {
    const web = buildWeb(true);
    if (web.status !== 0) throw new Error(`the workshop did not build:\n${web.output}`);
  }
  fs.rmSync(STAGE, { recursive: true, force: true });
  const bundled = await bundle(commit);
  for (const c of COPIES) copy(path.join(root, c.from), path.join(STAGE, c.to));
  const { versions: vendored, dirs } = vendor();
  const notices = noticesOf([...bundled, ...dirs]);
  const problems = noticeProblems(notices);
  if (problems.length > 0) throw new Error(`the package cannot carry:\n${problems.join('\n')}`);
  fs.writeFileSync(
    path.join(STAGE, NOTICES_FILE),
    noticesText(`Third-party licences in ${brand.cli} ${version}`, notices) + filesNoticeText(root),
  );
  fs.mkdirSync(path.join(STAGE, 'bin'), { recursive: true });
  fs.writeFileSync(path.join(STAGE, 'bin', 'cli.js'), launcher());
  fs.writeFileSync(path.join(STAGE, 'package.json'), `${JSON.stringify(manifest(version, vendored), null, 2)}\n`);
  return { version, commit, notices };
}

/**
 * npm's own entry beside this Node: run with Node, so no `.cmd` wrapper needs a shell. Windows keeps it
 * next to `node.exe`; macOS and Linux under `lib/` beside the `bin/` folder that holds `node`.
 */
export function npmCli(): string {
  const bin = path.dirname(process.execPath);
  const places = [
    path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'),
    path.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  ];
  const file = places.find((p) => fs.existsSync(p));
  if (!file) throw new Error(`npm was not found beside Node (${places.join(', ')})`);
  return path.resolve(file);
}

/**
 * npm's environment for a build or a test: a cache and a user config inside `dir`, so the person's npm
 * cache and `.npmrc` are neither read nor written (test finding T7 at the A13 gate). The same settings
 * already in the environment under another case (`NPM_CONFIG_CACHE`) are left out: Windows names are
 * case-blind, and with both present which one npm sees would be left to chance.
 */
export function npmEnv(dir: string, base: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const ours: Record<string, string> = {
    npm_config_cache: path.join(dir, 'npm-cache'),
    npm_config_userconfig: path.join(dir, 'npmrc'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
  };
  const taken = new Set(Object.keys(ours).map((k) => k.toLowerCase()));
  const env: NodeJS.ProcessEnv = {};
  for (const [k, v] of Object.entries(base)) if (!taken.has(k.toLowerCase())) env[k] = v;
  return { ...env, ...ours };
}

/** Packs the stage folder into a tarball in dist/pack: its path, the files it holds and its size. */
export function packTarball(): { file: string; files: string[]; size: number } {
  const res = npmPack();
  if (res.status !== 0) throw new Error(`npm pack failed:\n${res.stderr}`);
  const out = JSON.parse(res.stdout) as { filename: string; size: number; files: { path: string }[] }[];
  const first = out[0];
  if (!first) throw new Error('npm pack named no file');
  return {
    file: path.join(PACK_ROOT, first.filename),
    files: first.files.map((f) => f.path.replaceAll('\\', '/')),
    size: first.size,
  };
}

/** Runs `npm pack` with its cache in a folder of its own, removed afterwards. */
function npmPack(): SpawnSyncReturns<string> {
  const npmDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pack-npm-'));
  try {
    return spawnSync(process.execPath, [npmCli(), 'pack', '--json', '--pack-destination', PACK_ROOT], {
      cwd: STAGE,
      encoding: 'utf8',
      env: npmEnv(npmDir),
    });
  } finally {
    fs.rmSync(npmDir, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  const { version, commit } = await stage();
  const { file, size } = packTarball();
  process.stdout.write(`${path.relative(root, file)}: ${version} (${commit}), ${(size / 1024 / 1024).toFixed(1)} MB\n`);
  return 0;
}

if (import.meta.main) process.exitCode = await main();
