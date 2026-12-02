// group: ENT-KURULUM, GUV-YEREL
// The guard hooks' own plan (decision 0031 item 3): `PreToolUse` with the guard matcher and
// `UserPromptSubmit` with none, each in a group of its own beside the monitoring hook, with the hook
// timeout and the token header. Install, take out, leave every foreign entry and the monitoring hook
// alone; `channels.guard` says what is there. CLAUDE_CONFIG_DIR and the engine home are temporary.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { envVar, FixedClock, SeqSource, SetupPlan, SetupStatus } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SetupService, type SetupServiceOptions } from '../src/setup/service.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);
const TOOL_URL = `http://127.0.0.1:${PORT}/guard/claude-code/pre-tool-use`;
const PROMPT_URL = `http://127.0.0.1:${PORT}/guard/claude-code/user-prompt-submit`;
const MONITOR_URL = `http://127.0.0.1:${PORT}/ingest/claude-code/hooks`;

const handler = (url: string) => ({
  type: 'http',
  url,
  // docs/15 §2.1: the guard hook's timeout is 3 seconds.
  timeout: 3,
  headers: { Authorization: `Bearer $${envVar.token}` },
  allowedEnvVars: [envVar.token],
});
// docs/15 §2.1 and decision 0031 item 3: the commands and the file writes.
const TOOL_GROUP = { matcher: 'Bash|PowerShell|Write|Edit', hooks: [handler(TOOL_URL)] };
const PROMPT_GROUP = { hooks: [handler(PROMPT_URL)] };
const FOREIGN = { matcher: 'Bash', hooks: [{ type: 'command', command: 'echo checked' }] };

let tmp: string;
let cfg: string;
let home: string;
let settings: string;
let store: SqliteStore;
let clock: FixedClock;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum-guard-'));
  cfg = path.join(tmp, 'agent-config');
  home = path.join(tmp, 'engine-home');
  settings = path.join(cfg, 'settings.json');
  clock = new FixedClock(T0);
  store = SqliteStore.open(':memory:', { clock });
});

afterEach(() => {
  store.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function service(over: Partial<SetupServiceOptions> = {}): SetupService {
  return new SetupService({
    store,
    clock,
    ids: new SeqSource('C'),
    token: TOKEN,
    port: () => PORT,
    home,
    env: { CLAUDE_CONFIG_DIR: cfg, PATH: path.join(tmp, 'bin') },
    userHome: path.join(tmp, 'user'),
    managedPaths: [],
    ...over,
  });
}

function writeSettings(value: unknown): string {
  fs.mkdirSync(cfg, { recursive: true });
  const text = `${JSON.stringify(value, null, 2)}\n`;
  fs.writeFileSync(settings, text);
  return text;
}

const read = () => fs.readFileSync(settings, 'utf8');
// biome-ignore lint/suspicious/noExplicitAny: settings files are free-form JSON
const json = (): any => JSON.parse(read());
const keys = (notes: readonly { key: string }[]) => notes.map((n) => n.key);
const kinds = () => store.setupChanges().map((c) => (JSON.parse(c.summary) as { kind: string }).kind);
const urls = (): string[] => {
  const hooks = (json().hooks ?? {}) as Record<string, Array<{ hooks: Array<{ url?: string }> }>>;
  return Object.values(hooks).flatMap((groups) => groups.flatMap((g) => g.hooks.map((h) => h.url ?? '')));
};

function apply(svc: SetupService, planId: string | undefined): void {
  expect(planId).toBeDefined();
  const out = svc.apply(planId ?? '');
  expect(out.ok).toBe(true);
}

describe('[ENT-KURULUM] the guard hooks: install', () => {
  it('adds both entries in groups of their own with the timeout and the token header, and the token', () => {
    const before = writeSettings({ model: 'opus', hooks: { PreToolUse: [FOREIGN] } });
    const svc = service();
    expect(svc.status().channels.guard).toBe('off');
    expect(svc.guardState()).toBe('off');

    const plan = svc.planGuard(true);
    expect(plan.kind).toBe('setup');
    expect(keys(plan.summary)).toEqual(['guard.setup.add', 'setup.plan.token.add', 'setup.plan.restart']);
    expect(plan.diff).not.toContain(TOKEN);
    expect(read()).toBe(before);

    apply(svc, plan.planId);
    expect(json()).toEqual({
      model: 'opus',
      hooks: { PreToolUse: [FOREIGN, TOOL_GROUP], UserPromptSubmit: [PROMPT_GROUP] },
      env: { [envVar.token]: TOKEN },
    });
    expect(svc.status().channels.guard).toBe('on');
    expect(svc.guardState()).toBe('on');
    expect(kinds()).toEqual(['guard']);

    const again = svc.planGuard(true);
    expect(keys(again.summary)).toEqual(['guard.setup.nothing']);
    expect(again.planId).toBeUndefined();
  });

  it('brings our entry to this port and matcher; a group someone shares keeps its matcher', () => {
    writeSettings({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [handler('http://127.0.0.1:1111/guard/claude-code/pre-tool-use')] }],
        UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo prompt' }, handler(PROMPT_URL)] }],
      },
      env: { [envVar.token]: TOKEN },
    });
    const svc = service();
    expect(svc.guardState()).toBe('partial');
    const plan = svc.planGuard(true);
    expect(plan.summary).toEqual([
      { key: 'guard.setup.update', params: { port: PORT } },
      { key: 'setup.plan.restart' },
    ]);
    apply(svc, plan.planId);
    expect(json().hooks).toEqual({
      PreToolUse: [TOOL_GROUP],
      UserPromptSubmit: [{ hooks: [{ type: 'command', command: 'echo prompt' }, handler(PROMPT_URL)] }],
    });
    expect(svc.guardState()).toBe('on');

    // A matcher in a shared group is the other entry's to set: the state stays partial.
    writeSettings({
      hooks: {
        PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'echo x' }, handler(TOOL_URL)] }],
        UserPromptSubmit: [PROMPT_GROUP],
      },
      env: { [envVar.token]: TOKEN },
    });
    expect(keys(svc.planGuard(true).summary)).toEqual(['guard.setup.nothing']);
    expect(svc.guardState()).toBe('partial');
  });

  it('a token of another engine is partial and the plan writes ours', () => {
    writeSettings({
      hooks: { PreToolUse: [TOOL_GROUP], UserPromptSubmit: [PROMPT_GROUP] },
      env: { [envVar.token]: 'x' },
    });
    const svc = service();
    expect(svc.guardState()).toBe('partial');
    const plan = svc.planGuard(true);
    expect(keys(plan.summary)).toEqual(['setup.plan.token.update', 'setup.plan.restart']);
    apply(svc, plan.planId);
    expect(json().env).toEqual({ [envVar.token]: TOKEN });
    expect(svc.guardState()).toBe('on');
  });
});

describe('[ENT-KURULUM] the guard hooks beside the connection levels', () => {
  it('a level 1 plan leaves the guard entries where they are; the full undo takes them out too', () => {
    writeSettings({ hooks: { PreToolUse: [FOREIGN] } });
    const svc = service();
    apply(svc, svc.planGuard(true).planId);
    apply(svc, svc.plan({ level: 1 }).planId);
    expect(svc.status()).toMatchObject({ level: 1, channels: { hooks: 'on', guard: 'on' } });
    const pre = json().hooks.PreToolUse as unknown[];
    expect(pre).toContainEqual(FOREIGN);
    expect(pre).toContainEqual(TOOL_GROUP);
    expect(urls()).toContain(MONITOR_URL);

    // Changed by the A11 gate (finding 3): the guard entries left behind would send every command,
    // file write and prompt to a port another program may hold once the engine is gone.
    const undo = svc.undo();
    // 18 monitoring handlers (one per hook event, docs/06 §2.1) and the 2 guard entries.
    expect(undo.summary[0]).toMatchObject({ key: 'setup.undo.hooks', params: { count: 20 } });
    apply(svc, undo.planId);
    // Only the foreign command handler is left, and it has no address.
    expect(urls()).toEqual(['']);
    expect(json().hooks).toEqual({ PreToolUse: [FOREIGN] });
    expect(svc.guardState()).toBe('off');
    expect(svc.status()).toMatchObject({ level: 0, channels: { hooks: 'off', guard: 'off' } });
    expect(kinds()).toEqual(['guard', 'setup', 'undo']);
    // The undo ends the guard row as well as the level 1 row.
    const undone = store.setupChanges().map((c) => [(JSON.parse(c.summary) as { kind: string }).kind, c.undoneAt]);
    expect(undone).toEqual([
      ['guard', T0],
      ['setup', T0],
      ['undo', undefined],
    ]);
  });

  it('taking out removes only the guard handlers: the monitoring hook, foreign entries and the token stay', () => {
    writeSettings({ hooks: { PreToolUse: [FOREIGN] } });
    const svc = service();
    apply(svc, svc.plan({ level: 1 }).planId);
    apply(svc, svc.planGuard(true).planId);
    const plan = svc.planGuard(false);
    expect(plan.kind).toBe('undo');
    expect(plan.summary).toEqual([{ key: 'guard.setup.remove', params: { count: 2 } }, { key: 'setup.plan.restart' }]);
    apply(svc, plan.planId);
    expect(urls()).not.toContain(TOOL_URL);
    expect(urls()).not.toContain(PROMPT_URL);
    expect(urls()).toContain(MONITOR_URL);
    expect(json().hooks.PreToolUse).toContainEqual(FOREIGN);
    expect(json().env[envVar.token]).toBe(TOKEN);
    expect(svc.status()).toMatchObject({ level: 1, channels: { hooks: 'on', guard: 'off' } });
    expect(kinds()).toEqual(['setup', 'guard', 'guard-undo']);
    // The guard undo marked only the guard row undone; level 1 is still in place.
    const undone = store.setupChanges().map((c) => [(JSON.parse(c.summary) as { kind: string }).kind, c.undoneAt]);
    expect(undone).toEqual([
      ['setup', undefined],
      ['guard', T0],
      ['guard-undo', undefined],
    ]);

    expect(keys(svc.planGuard(false).summary)).toEqual(['guard.setup.nothingToRemove']);
    fs.rmSync(settings);
    const none = svc.planGuard(false);
    expect(keys(none.summary)).toEqual(['guard.setup.nothingToRemove']);
    expect(none.planId).toBeUndefined();
    expect(fs.existsSync(settings)).toBe(false);
  });
});

describe('[GUV-YEREL] the guard plan route', () => {
  it('POST /api/v1/setup/guard/plan needs the token, takes ?lang=, and /setup/apply applies it', async () => {
    writeSettings({ model: 'opus' });
    const svc = service();
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E') });
    const app = createApp({ token: TOKEN, port: () => PORT, pipeline, setup: svc });
    const call = (p: string, body: unknown, auth = true) =>
      app.fetch(
        new Request(`http://127.0.0.1:${PORT}${p}`, {
          method: body === undefined ? 'GET' : 'POST',
          headers: {
            host: `127.0.0.1:${PORT}`,
            'content-type': 'application/json',
            ...(auth ? { authorization: `Bearer ${TOKEN}` } : {}),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );

    expect((await call('/api/v1/setup/guard/plan', { agent: 'claude-code', on: true }, false)).status).toBe(401);
    expect((await call('/api/v1/setup/guard/plan', { agent: 'claude-code', on: 'yes' })).status).toBe(422);
    // An agent with no guard (docs/16 §1) and a tool with no setup are refused by name (A12 gate).
    for (const agent of ['codex', 'gemini-cli', 'unknown']) {
      const refused = await call('/api/v1/setup/guard/plan', { agent, on: true });
      expect(refused.status, agent).toBe(422);
      expect(((await refused.json()) as { detail?: string }).detail, agent).toBe('agent');
    }
    const res = await call('/api/v1/setup/guard/plan?lang=en', { agent: 'claude-code', on: true });
    expect(res.status).toBe(200);
    const plan = SetupPlan.parse(await res.json());
    expect(plan.summary.map((n) => n.text)).toEqual([
      'The guard hooks will be added: one before each command and file write, one before each request.',
      'A connection key will be written to the env section; it never leaves this computer.',
      'Open Claude Code sessions see the change after a restart.',
    ]);
    const tr = SetupPlan.parse(
      await (await call('/api/v1/setup/guard/plan?lang=tr', { agent: 'claude-code', on: true })).json(),
    );
    expect(tr.summary[0]?.text).toBe(
      'Koruma kancaları eklenecek: biri her komuttan ve dosya yazmadan önce, biri her istekten önce.',
    );

    const applied = await call('/api/v1/setup/apply', { planId: tr.planId });
    expect(applied.status).toBe(200);
    expect(read()).not.toBe('{\n  "model": "opus"\n}\n');
    const status = SetupStatus.parse(await (await call('/api/v1/setup', undefined)).json());
    expect(status.agents[0]?.channels.guard).toBe('on');
    // The English plan was made for the file as it was; once the other one is applied it is refused.
    expect((await call('/api/v1/setup/apply', { planId: plan.planId })).status).toBe(409);
    await pipeline.idle();
  });
});
