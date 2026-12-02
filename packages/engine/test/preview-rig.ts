// Shared pieces of the preview bench's tests (ENT-ONIZLEME, GUV-ONIZLEME): a project folder in the system
// temp folder, a map written by hand, programs "on PATH" that are empty files in a temp folder, local
// listeners on free ports (the only ports a test ever looks at), and the manager with a fake runner.
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { FixedClock, type ProjectMap, type RunCommand, SeyirEvent } from '@seyir/core';
import { PreviewManager, type PreviewOptions } from '../src/preview/manager.ts';
import { FakeRunner } from '../src/preview/runner.ts';
import { MemoryStore } from '../src/store/index.ts';

// 2026-11-21T12:00:00Z
export const T0 = 1_795_262_400_000;
export const P = 'p-preview';
export const ENGINE_PORT = 47_999;

const made: string[] = [];
const servers: http.Server[] = [];

export function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  made.push(dir);
  return dir;
}

/** A folder with these files (forward-slash paths). */
export function folder(files: Record<string, string>, prefix = 'pv-'): string {
  const root = tempDir(prefix);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

export const isWindows = process.platform === 'win32';

/** Programs on a PATH of their own: empty files with this platform's ending (`.cmd` wrappers on Windows). */
export function fakeBin(programs: Record<string, 'exe' | 'cmd'>): {
  dir: string;
  env: Record<string, string>;
  file: (name: string) => string;
} {
  const dir = tempDir('pvbin-');
  const file = (name: string): string => {
    const kind = programs[name];
    return path.join(dir, isWindows ? `${name}.${kind ?? 'exe'}` : name);
  };
  for (const name of Object.keys(programs)) fs.writeFileSync(file(name), '');
  const env: Record<string, string> = isWindows
    ? { PATH: dir, PATHEXT: '.COM;.EXE;.BAT;.CMD', SystemRoot: 'C:\\Windows' }
    : { PATH: dir };
  return { dir, env, file };
}

export function mapOf(parts: Partial<ProjectMap> = {}): ProjectMap {
  return {
    root: '',
    generatedAt: T0,
    stacks: [],
    layers: [],
    nodes: [],
    edges: [],
    runCommands: [],
    subprojects: [],
    stats: { files: 0, lines: 0, byLanguage: {}, skipped: 0, links: 0 },
    coverage: { languages: [], unresolvedImports: 0, partiallyParsed: [], detectorsRun: [], detectorsSkipped: [] },
    ...parts,
  };
}

export const runCommand = (r: Partial<RunCommand> & Pick<RunCommand, 'command'>): RunCommand => ({
  kind: 'dev',
  name: 'x',
  source: 'README',
  path: '',
  evidence: { path: 'README.md', line: 1, excerpt: '' },
  ...r,
});

let seq = 0;
export const event = (sessionId: string, ts: number, fields: Record<string, unknown>): SeyirEvent =>
  SeyirEvent.parse({
    id: `E${String(++seq).padStart(6, '0')}`,
    ts,
    sessionId,
    agent: 'claude-code',
    channel: 'hook',
    ...fields,
  });

export interface Rig {
  root: string;
  store: MemoryStore;
  clock: FixedClock;
  runner: FakeRunner;
  preview: PreviewManager;
  map: { value: ProjectMap | undefined };
}

export function rig(opts: {
  root: string;
  map?: ProjectMap;
  env?: Record<string, string>;
  ports?: number[];
  excluded?: string[];
  extra?: Partial<PreviewOptions>;
}): Rig {
  const store = new MemoryStore();
  store.upsertProject({ id: P, root: opts.root, name: 'app', firstSeen: T0, lastSeen: T0 });
  const clock = new FixedClock(T0);
  const runner = new FakeRunner();
  const map = { value: opts.map };
  const preview = new PreviewManager({
    store,
    maps: {
      current: (id) => (id === P ? map.value : undefined),
      target: (id) => (id === P ? { root: opts.root, excluded: opts.excluded ?? [] } : undefined),
    },
    clock,
    env: opts.env ?? {},
    enginePort: () => ENGINE_PORT,
    runner,
    ports: opts.ports ?? [],
    pollMs: 20,
    ...opts.extra,
  });
  return { root: opts.root, store, clock, runner, preview, map };
}

export interface Listener {
  port: number;
  /** Each request: method, path and headers as the listener saw them. */
  seen: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: string }>;
  close(): Promise<void>;
}

/**
 * An HTTP server on 127.0.0.1 (or only on ::1) at a free port, or at `port`; `answer` writes each
 * response. A listener that cannot be opened fails the test.
 */
export function listener(
  answer: (req: http.IncomingMessage, res: http.ServerResponse, body: string) => void = (_q, s) => s.end('ok'),
  host: '127.0.0.1' | '::1' = '127.0.0.1',
  port = 0,
): Promise<Listener> {
  return new Promise((resolve, reject) => {
    const seen: Listener['seen'] = [];
    const server = http.createServer((req, res) => {
      const parts: Buffer[] = [];
      req.on('data', (c: Buffer) => parts.push(c));
      req.on('end', () => {
        const body = Buffer.concat(parts).toString('utf8');
        seen.push({ method: req.method ?? '', url: req.url ?? '', headers: req.headers, body });
        answer(req, res, body);
      });
    });
    servers.push(server);
    server.once('error', (err) => reject(new Error(`cannot listen on ${host}: ${String(err)}`)));
    server.listen({ port, host, ipv6Only: host === '::1' }, () => {
      const address = server.address();
      resolve({
        port: typeof address === 'object' && address ? address.port : 0,
        seen,
        close: () =>
          new Promise<void>((done) => {
            server.closeAllConnections();
            server.close(() => done());
          }),
      });
    });
  });
}

/** A port nothing listens on now: opened and closed again. */
export async function freePort(): Promise<number> {
  const l = await listener();
  await l.close();
  return l.port;
}

/** Waits until `check` holds, up to `ms`. */
export async function until(check: () => boolean | Promise<boolean>, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!(await check())) {
    if (Date.now() > end) throw new Error('condition not reached in time');
    await new Promise((r) => setTimeout(r, 15));
  }
}

export async function cleanup(): Promise<void> {
  await Promise.all(
    servers.splice(0).map(
      (s) =>
        new Promise<void>((done) => {
          s.closeAllConnections();
          s.close(() => done());
        }),
    ),
  );
  for (const d of made.splice(0)) fs.rmSync(d, { recursive: true, force: true });
}
