// group: ENT-DIZIN
// Which sessions start their project's scan (docs/10 §9; T6 of the A5 audit): "Motor bir projeyi, ondan son 10
// dakikada canlı bir kanal duyulduysa tarar ve izler; içe aktarılan geçmiş taramayı başlatmaz." A running engine in a
// temporary home, with a clock the test moves, a stream client that hears the map events and a spy on the map
// service's `ensure`, the call a session makes. Every folder is a /Users/demo path that does not exist, so a scan
// that starts fails at once and the stream says `scan.failed`; a project whose scan never started keeps a bare map
// summary. The ten minutes are written here from the docs, not read from the code.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  DemoStarted,
  FixedClock,
  ImportResult,
  MapSummary,
  ProjectDetail,
  ProjectList,
  SessionSummary,
} from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';
import { WebSocket } from 'ws';
import { MapService } from '../src/map/service.ts';
import { type EngineOptions, type RunningEngine, startEngine } from '../src/runtime/engine.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
/** docs/10 §9: a live channel heard "in the last 10 minutes". */
const LIVE_MS = 600_000;
/** The sweep's period where a test needs it; elsewhere the sweep stays out of the way. */
const SWEEP_MS = 20;

interface Heard {
  type: string;
  projectId?: string;
}

let tmp: string;
let engines: RunningEngine[];
let sockets: WebSocket[];
let ensure: MockInstance<(projectId: string) => void>;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tarama-'));
  engines = [];
  sockets = [];
  ensure = vi.spyOn(MapService.prototype, 'ensure');
});

afterEach(async () => {
  for (const s of sockets) s.close();
  for (const e of engines) await e.stop();
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function start(clock: FixedClock, extra: Partial<EngineOptions> = {}): Promise<RunningEngine> {
  const e = await startEngine({
    home: path.join(tmp, 'home'),
    env: { CLAUDE_CONFIG_DIR: path.join(tmp, 'agent') },
    userHome: path.join(tmp, 'user'),
    port: 0,
    version: '0.0.0-test',
    clock,
    sweepMs: 60_000,
    stopDelayMs: 0,
    ...extra,
  });
  engines.push(e);
  return e;
}

async function until(ok: () => boolean | Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 250; i++) {
    if (await ok()) return;
    await new Promise((r) => setTimeout(r, SWEEP_MS));
  }
  throw new Error(`not reached in 5 s: ${what}`);
}

function api(engine: RunningEngine) {
  const url = (p: string) => `http://127.0.0.1:${engine.port}${p}`;
  const auth = { authorization: `Bearer ${engine.token}` };
  return {
    get: (p: string) => fetch(url(p), { headers: auth }),
    post: (p: string, body: unknown) =>
      fetch(url(p), {
        method: 'POST',
        headers: { ...auth, 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
  };
}

/** A client of the engine's stream, subscribed to every project; what it hears is collected. */
async function listen(engine: RunningEngine): Promise<Heard[]> {
  const heard: Heard[] = [];
  const socket = new WebSocket(`ws://127.0.0.1:${engine.port}/api/v1/stream`);
  sockets.push(socket);
  socket.on('message', (data) => heard.push(JSON.parse(String(data)) as Heard));
  await new Promise<void>((resolve, reject) => {
    socket.on('error', reject);
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'auth', token: engine.token }));
      socket.send(JSON.stringify({ type: 'subscribe' }));
      resolve();
    });
  });
  await until(() => heard.some((m) => m.type === 'subscribed'), 'subscribed');
  return heard;
}

const failedScans = (heard: readonly Heard[], projectId: string): Heard[] =>
  heard.filter((m) => m.type === 'scan.failed' && m.projectId === projectId);

async function hook(engine: RunningEngine, body: Record<string, unknown>): Promise<void> {
  const res = await api(engine).post('/ingest/claude-code/hooks', body);
  expect(res.status).toBe(204);
}

const startSession = (engine: RunningEngine, sessionId: string, cwd: string) =>
  hook(engine, { session_id: sessionId, cwd, hook_event_name: 'SessionStart', source: 'startup' });

/** A tool call that has not finished: while it runs, the session's active time grows with the clock. */
const runTool = (engine: RunningEngine, sessionId: string) =>
  hook(engine, {
    session_id: sessionId,
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_use_id: `tu-${sessionId}`,
    tool_input: { command: 'npm test' },
  });

/** The session as the API gives it, once `ok` holds for it. */
async function session(
  engine: RunningEngine,
  sessionId: string,
  ok: (s: SessionSummary) => boolean = () => true,
): Promise<SessionSummary> {
  let last: SessionSummary | undefined;
  await until(async () => {
    const res = await api(engine).get(`/api/v1/sessions/${sessionId}`);
    if (res.status !== 200) {
      await res.body?.cancel();
      return false;
    }
    last = SessionSummary.parse(await res.json());
    return ok(last);
  }, `session ${sessionId}`);
  if (!last) throw new Error(`no session ${sessionId}`);
  return last;
}

async function mapSummary(engine: RunningEngine, projectId: string): Promise<MapSummary> {
  const res = await api(engine).get(`/api/v1/projects/${projectId}/map`);
  expect(res.status).toBe(200);
  return MapSummary.parse(await res.json());
}

async function rootOf(engine: RunningEngine, projectId: string): Promise<string> {
  const res = await api(engine).get(`/api/v1/projects/${projectId}`);
  expect(res.status).toBe(200);
  return ProjectDetail.parse(await res.json()).root;
}

/** A session log with one prompt, as the agent writes it, in the agent folder the import reads. */
function writeTranscript(sessionId: string, cwd: string, ts: number): void {
  const dir = path.join(tmp, 'agent', 'projects', cwd.replaceAll('/', '-'));
  fs.mkdirSync(dir, { recursive: true });
  const line = {
    type: 'user',
    timestamp: new Date(ts).toISOString(),
    sessionId,
    cwd,
    message: { role: 'user', content: 'add a contact page' },
  };
  fs.writeFileSync(path.join(dir, `${sessionId}.jsonl`), `${JSON.stringify(line)}\n`);
}

/** A recorded demo flow: a session starts in `cwd`, takes a prompt and is left with a tool running. */
function writeFlow(file: string, cwd: string): void {
  const recorded = 'rec-demo-session';
  const endpoint = '/ingest/claude-code/hooks';
  const bodies = [
    { hook_event_name: 'SessionStart', source: 'startup' },
    { hook_event_name: 'UserPromptSubmit', prompt: 'add a contact page' },
    {
      hook_event_name: 'PreToolUse',
      tool_name: 'Read',
      tool_use_id: 'tu-demo-1',
      tool_input: { file_path: `${cwd}/src/app.js` },
    },
  ];
  const lines = bodies.map((b, i) => ({ ts: 1_000 * (i + 1), endpoint, body: { session_id: recorded, cwd, ...b } }));
  fs.writeFileSync(file, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`);
}

describe('[ENT-DIZIN] which sessions start their project’s scan (docs/10 §9)', () => {
  it('a hook heard live starts the scan; a folder that is not there fails it, and the stream says so', async () => {
    const e = await start(new FixedClock(T0));
    const heard = await listen(e);
    await startSession(e, 'live', '/Users/demo/gone-live');
    const s = await session(e, 'live');
    expect(s.connection.hook).toBe(true);
    expect(await rootOf(e, s.projectId)).toBe('/Users/demo/gone-live');
    await until(() => failedScans(heard, s.projectId).length > 0, 'scan.failed');
    expect(ensure.mock.calls).toEqual([[s.projectId]]);
    expect(failedScans(heard, s.projectId)).toHaveLength(1);
    // Failed, not scanning, no map: what a client reads in answer to the message.
    expect(await mapSummary(e, s.projectId)).toEqual({ projectId: s.projectId, failed: true });
  }, 15_000);

  it('imported history starts no scan, though a minute old; the same session heard live later does', async () => {
    const sid = '5d1a0c2e-7b3f-4c1d-9a2e-0000000000a6';
    writeTranscript(sid, '/Users/demo/history-shop', T0 - 60_000);
    const e = await start(new FixedClock(T0));
    const heard = await listen(e);
    const res = await api(e).post('/api/v1/import', {});
    expect(res.status).toBe(200);
    // One line: the session's start and its prompt.
    expect(ImportResult.parse(await res.json())).toMatchObject({ files: 1, lines: 1, recognized: 1, events: 2 });
    const s = await session(e, sid);
    // A session known only from its log is over (docs/07), and no live channel was heard from it.
    expect(s.state).toBe('ended');
    expect(s.connection).toEqual({ hook: false, otel: false, statusline: false, mod: false, mcp: false });
    expect(await rootOf(e, s.projectId)).toBe('/Users/demo/history-shop');
    expect(ensure).not.toHaveBeenCalled();
    expect(await mapSummary(e, s.projectId)).toEqual({ projectId: s.projectId });

    // Its status line, heard now, is a live channel: the session is no longer history only, and the scan starts.
    const line = await api(e).post('/ingest/claude-code/statusline', { session_id: sid });
    expect(line.status).toBe(204);
    const live = await session(e, sid, (x) => x.connection.statusline);
    expect(live.state).toBe('working');
    await until(() => failedScans(heard, s.projectId).length > 0, 'scan.failed');
    expect(ensure.mock.calls).toEqual([[s.projectId]]);
  }, 15_000);

  it('a SessionEnd as the only live word starts no scan: for a new session, nor for one from history', async () => {
    const sid = '5d1a0c2e-7b3f-4c1d-9a2e-0000000000b6';
    writeTranscript(sid, '/Users/demo/ended-history', T0 - 60_000);
    const e = await start(new FixedClock(T0));
    const heard = await listen(e);

    // Never seen before: only a session's start names its folder, so this one has no project to scan.
    await hook(e, {
      session_id: 'lone-end',
      cwd: '/Users/demo/ended-shop',
      hook_event_name: 'SessionEnd',
      reason: 'exit',
    });
    const lone = await session(e, 'lone-end');
    expect(lone).toMatchObject({ state: 'ended', endedAt: T0, cwd: '', projectId: '' });
    expect(lone.connection.hook).toBe(true);

    // Known from history: its project is known and its end is heard live, but an ended session starts nothing.
    expect((await api(e).post('/api/v1/import', {})).status).toBe(200);
    await hook(e, { session_id: sid, cwd: '/Users/demo/ended-history', hook_event_name: 'SessionEnd', reason: 'exit' });
    const ended = await session(e, sid, (x) => x.connection.hook);
    expect(ended).toMatchObject({ state: 'ended', endedAt: T0 });
    expect(await rootOf(e, ended.projectId)).toBe('/Users/demo/ended-history');
    expect(ensure).not.toHaveBeenCalled();
    expect(await mapSummary(e, ended.projectId)).toEqual({ projectId: ended.projectId });

    // A session that starts after them is scanned in the same engine, and its failure is heard on the stream.
    await startSession(e, 'after', '/Users/demo/gone-after-end');
    const after = await session(e, 'after');
    await until(() => failedScans(heard, after.projectId).length > 0, 'scan.failed');
    expect(ensure.mock.calls).toEqual([[after.projectId]]);
    expect(failedScans(heard, ended.projectId)).toEqual([]);
    const roots = ProjectList.parse(await (await api(e).get('/api/v1/projects')).json()).items.map((p) => p.root);
    expect(roots).not.toContain('/Users/demo/ended-shop');
  }, 15_000);

  it('the demo starts no scan, though it speaks through the hook receiver and looks live', async () => {
    const flow = path.join(tmp, 'demo-flow.jsonl');
    writeFlow(flow, '/Users/demo/demo-shop');
    const e = await start(new FixedClock(T0), { demoFile: flow, demoSpeed: 1_000_000 });
    const heard = await listen(e);
    const res = await api(e).post('/api/v1/demo', {});
    expect(res.status).toBe(201);
    const demo = DemoStarted.parse(await res.json());
    // The flow's last line is the tool call: once the session shows it, every line was taken.
    const s = await session(e, demo.sessionId, (x) => x.current?.toolUseId === 'tu-demo-1');
    expect(s).toMatchObject({ state: 'working', projectId: demo.projectId, turns: 1 });
    expect(s.connection.hook).toBe(true);
    expect(await rootOf(e, demo.projectId)).toBe('/Users/demo/demo-shop');
    expect(ensure).not.toHaveBeenCalled();
    expect(await mapSummary(e, demo.projectId)).toEqual({ projectId: demo.projectId });

    await startSession(e, 'after', '/Users/demo/gone-after-demo');
    const after = await session(e, 'after');
    await until(() => failedScans(heard, after.projectId).length > 0, 'scan.failed');
    expect(ensure.mock.calls).toEqual([[after.projectId]]);
    expect(failedScans(heard, demo.projectId)).toEqual([]);
  }, 15_000);

  it('after a restart, a hook exactly 10 min old still starts the scan; one 2 ms older does not', async () => {
    // The run before: two sessions, each left with a tool running, their hooks 2 ms apart.
    const before = new FixedClock(T0);
    const first = await start(before);
    await startSession(first, 'stale', '/Users/demo/stale-shop');
    await runTool(first, 'stale');
    before.set(T0 + 2);
    await startSession(first, 'edge', '/Users/demo/edge-shop');
    await runTool(first, 'edge');
    // The tracker writes a session a moment after its events; the next run picks up what was written.
    const stale = await session(first, 'stale', (x) => x.current !== undefined);
    const edge = await session(first, 'edge', (x) => x.current !== undefined);
    await first.stop();
    ensure.mockClear();

    // The next run starts 10 min + 1 ms after the first session's hooks: that session is no longer live, the other is.
    const later = new FixedClock(T0 + LIVE_MS + 1);
    const second = await start(later, { sweepMs: SWEEP_MS });
    const heard = await listen(second);
    // A millisecond on, the sweep moves both (their tools run, so their active time grows). The second session's
    // hooks are now exactly ten minutes old; the first session's, ten minutes and two milliseconds.
    later.set(T0 + LIVE_MS + 2);
    await until(() => failedScans(heard, edge.projectId).length > 0, 'scan.failed of the session heard 10 min ago');
    // Active time with a tool running is the whole time since the hooks (docs/09 §2): 600 002 ms and 600 000 ms.
    const staleNow = await session(second, 'stale', (x) => x.activeMs === LIVE_MS + 2);
    const edgeNow = await session(second, 'edge', (x) => x.activeMs === LIVE_MS);
    expect(staleNow).toMatchObject({ state: 'working', connection: { hook: false } });
    expect(edgeNow).toMatchObject({ state: 'working', connection: { hook: true } });
    const asked = ensure.mock.calls.map(([id]) => id);
    expect(asked).toContain(edge.projectId);
    expect(asked).not.toContain(stale.projectId);
    expect(await mapSummary(second, stale.projectId)).toEqual({ projectId: stale.projectId });
    expect(failedScans(heard, stale.projectId)).toEqual([]);
  }, 20_000);
});
