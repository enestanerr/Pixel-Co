// group: ENT-MCP, GUV-YOL
// MCP-only mode (docs/16 §5, decision 0032 annex 6): a call that names a folder opens one connected tool
// session in its project when no watched session works there, every call keeps it, and 30 minutes
// without a call end it. What the project's watcher saw change is told there. A folder the map's root
// guard refuses opens nothing, whatever way it is spelled. Real folders in a temporary home; the
// pipeline and the tracker are the real ones. Ids, paths and counts are written out by hand.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { CallToolResult } from '@modelcontextprotocol/server';
import { brand, type Draft, FixedClock, SeqSource, type SeyirEvent } from '@seyir/core';
import type { FileChange } from '@seyir/mapper';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { rootGuard } from '../src/map/roots.ts';
import { ConnectedSessions } from '../src/mcp/connected.ts';
import type { McpDeps } from '../src/mcp/context.ts';
import { guarded } from '../src/mcp/read-tools.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { SessionTracker } from '../src/sessions/tracker.ts';
import { MemoryStore } from '../src/store/memory-store.ts';
import type { Timers } from '../src/timers.ts';

const T0 = 1_795_176_000_000;
const MIN = 60_000;
const FIRST = `${brand.cli}-tool-C0000000000000000000000001`;
const noTimers: Timers = { set: () => 0, clear: () => {} };
const OK: CallToolResult = { content: [{ type: 'text', text: 'done' }] };

let tmp: string;
let home: string;
let shop: string;
let src: string;

beforeEach(() => {
  tmp = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), 'connected-')));
  home = path.join(tmp, 'home');
  shop = path.join(tmp, 'work', 'shop');
  src = path.join(shop, 'src');
  fs.mkdirSync(path.join(home, '.claude'), { recursive: true });
  fs.mkdirSync(path.join(home, '.engine', 'logs'), { recursive: true });
  fs.mkdirSync(path.join(shop, '.git'), { recursive: true });
  fs.mkdirSync(src);
  fs.writeFileSync(path.join(shop, 'package.json'), '{}');
});
afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }));

function rig() {
  const clock = new FixedClock(T0);
  const store = new MemoryStore();
  const queued: Array<() => void> = [];
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: (run) => queued.push(run) });
  const tracker = new SessionTracker({ store, clock, pricing: () => undefined, timers: noTimers });
  tracker.resume();
  tracker.attach(pipeline);
  const settle = () => {
    while (queued.length > 0) queued.shift()?.();
    tracker.flush();
  };
  const submitted: Draft[] = [];
  const submit = (draft: Draft) => {
    submitted.push(draft);
    pipeline.submit({ draft, ts: clock.now() });
  };
  const roots = rootGuard({ userHome: home, engineHome: path.join(home, '.engine'), env: {} });
  const connected = new ConnectedSessions({
    clock,
    ids: new SeqSource('C'),
    submit,
    refused: (root) => roots.refusal(root) !== undefined,
  });
  const deps: Pick<McpDeps, 'store' | 'tracker' | 'submit' | 'settle' | 'connected' | 'onError'> = {
    store,
    tracker,
    submit,
    settle: async () => settle(),
    connected,
  };
  const call = (project: unknown) => guarded(deps as McpDeps, () => OK, project);
  const events = (sessionId = FIRST): SeyirEvent[] => store.events({ sessionId });
  const agentStarts = (sessionId: string, cwd: string) => {
    pipeline.submit({
      draft: { sessionId, agent: 'claude-code', channel: 'hook', kind: 'session.started', source: 'startup', cwd },
      ts: clock.now(),
    });
    settle();
  };
  return { clock, store, tracker, connected, call, events, submitted, settle, agentStarts };
}

describe('[ENT-MCP] a connected tool session per project', () => {
  it('the first call naming a folder opens one session there; calls naming the project keep it', async () => {
    const r = rig();
    expect(await r.call(src)).toEqual(OK);
    expect(r.tracker.openSessions()).toEqual([FIRST]);
    const [started] = r.events();
    expect(started).toMatchObject({
      kind: 'session.started',
      agent: 'unknown',
      channel: 'mcp',
      source: 'startup',
      cwd: src,
    });
    // The folder is inside the repository: the project is the repository.
    const summary = r.tracker.summary(FIRST);
    expect(r.store.getProject(summary?.projectId ?? '')?.root).toBe(shop);

    r.clock.advance(5 * MIN);
    await r.call(shop);
    await r.call(path.join(shop, 'src', '..', 'src'));
    expect(r.tracker.openSessions()).toEqual([FIRST]);
    expect(r.submitted.map((d) => d.kind)).toEqual(['session.started']);
  });

  it('30 minutes without a call end it as idle; each call moves that time', async () => {
    const r = rig();
    await r.call(shop);
    r.clock.advance(20 * MIN);
    await r.call(shop);
    r.clock.advance(29 * MIN);
    r.connected.sweep();
    expect(r.submitted).toHaveLength(1);
    r.clock.advance(1 * MIN);
    r.connected.sweep();
    r.settle();
    expect(r.events().map((e) => [e.kind, e.kind === 'session.ended' ? e.reason : ''])).toEqual([
      ['session.started', ''],
      ['session.ended', 'idle'],
    ]);
    expect(r.tracker.openSessions()).toEqual([]);
    // The next call opens a new one.
    await r.call(shop);
    expect(r.tracker.openSessions()).toEqual([`${brand.cli}-tool-C0000000000000000000000002`]);
  });

  it('a session the tracker ended for want of events opens again under the same id at the next call', async () => {
    const r = rig();
    await r.call(shop);
    r.clock.advance(10 * MIN);
    await r.call(shop);
    // Read calls leave no event: 31 minutes after its only event the tracker ends the session.
    r.clock.advance(21 * MIN);
    r.tracker.sweep();
    expect(r.tracker.summary(FIRST)?.state).toBe('ended');
    await r.call(shop);
    const kinds = r.events().map((e) => (e.kind === 'session.started' ? `start:${e.source}` : e.kind));
    expect(kinds).toEqual(['start:startup', 'start:resume']);
    expect(r.tracker.summary(FIRST)?.state).not.toBe('ended');
    expect(r.tracker.openSessions()).toEqual([FIRST]);
  });

  it('a project an agent session is watched in opens nothing', async () => {
    const r = rig();
    r.agentStarts('agent-1', shop);
    await r.call(shop);
    await r.call(src);
    expect(r.submitted).toEqual([]);
    expect(r.tracker.openSessions()).toEqual(['agent-1']);
  });

  it('tells what the watcher saw change as file.changed on the fs channel, 50 at most per batch', async () => {
    const r = rig();
    await r.call(shop);
    const projectId = r.tracker.summary(FIRST)?.projectId ?? '';
    const batch: FileChange[] = [
      { kind: 'add', rel: 'src/new.ts' },
      { kind: 'change', rel: 'src/app.ts' },
      { kind: 'unlink', rel: 'old.txt' },
      { kind: 'addDir', rel: 'lib' },
      { kind: 'unlinkDir', rel: 'tmp' },
    ];
    r.connected.files(projectId, batch);
    r.connected.files('another-project', batch);
    r.settle();
    const told = r.events().filter((e) => e.kind === 'file.changed');
    expect(told.map((e) => (e.kind === 'file.changed' ? [e.channel, e.path, e.change] : []))).toEqual([
      ['fs', 'src/new.ts', 'add'],
      ['fs', 'src/app.ts', 'modify'],
      ['fs', 'old.txt', 'delete'],
    ]);
    r.connected.files(
      projectId,
      Array.from({ length: 60 }, (_, i) => ({ kind: 'change' as const, rel: `f${i}.ts` })),
    );
    r.settle();
    expect(r.events().filter((e) => e.kind === 'file.changed')).toHaveLength(3 + 50);
  });

  it('when the engine stops, its connected sessions end', async () => {
    const r = rig();
    await r.call(shop);
    r.connected.close();
    r.settle();
    expect(r.events().at(-1)).toMatchObject({ kind: 'session.ended', reason: 'other' });
    expect(r.connected.owns(FIRST)).toBe(false);
  });
});

describe('[GUV-YOL] folders that are not a project open no connected session', () => {
  it('a relative path, the home, a folder above it, the agent’s and the engine’s folders, a file, a missing folder', async () => {
    const r = rig();
    const link = path.join(tmp, 'work', 'via');
    fs.symlinkSync(home, link, 'junction');
    // Other agents' folders, there for real so only the guard can refuse them (A12 gate).
    fs.mkdirSync(path.join(home, '.codex', 'sessions'), { recursive: true });
    fs.mkdirSync(path.join(home, '.gemini', 'tmp'), { recursive: true });
    for (const p of [
      'work/shop',
      path.join('..', 'shop'),
      home,
      `${home}${path.sep}`,
      tmp,
      path.parse(tmp).root,
      path.join(home, '.claude'),
      path.join(home, '.codex'),
      path.join(home, '.codex', 'sessions'),
      path.join(home, '.gemini'),
      path.join(home, '.gemini', 'tmp'),
      path.join(home, '.engine', 'logs'),
      path.join(shop, 'package.json'),
      path.join(shop, 'missing'),
      // A junction that leads to the home is the home.
      link,
      `${shop}\0`,
      '',
      7,
      undefined,
    ]) {
      await r.call(p);
    }
    expect(r.submitted).toEqual([]);
    expect(r.store.sessions({})).toEqual([]);
  });

  it('network and device paths are not looked up', async () => {
    const r = rig();
    for (const p of ['\\\\server\\share\\shop', '//server/share/shop', '\\\\?\\UNC\\server\\share', '\\\\.\\pipe\\x']) {
      await r.call(p);
    }
    expect(r.submitted).toEqual([]);
  });

  it('a folder whose repository is the home is refused as the home is', async () => {
    const r = rig();
    fs.mkdirSync(path.join(home, '.git'));
    fs.mkdirSync(path.join(home, 'notes'));
    await r.call(path.join(home, 'notes'));
    expect(r.submitted).toEqual([]);
  });
});
