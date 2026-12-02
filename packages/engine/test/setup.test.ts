// group: ENT-KURULUM, GUV-YEREL, GUV-SIR
// Setup level 1 end to end (docs/06 §7, docs/18 §6): discovery, the plan and its difference,
// apply with a backup and an atomic write, undo, and the routes' guards. Everything happens in
// a temporary folder: CLAUDE_CONFIG_DIR and the engine home point there, never at the real ones.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, envVar, FixedClock, Problem, SeqSource, SetupApplied, SetupPlan, SetupStatus } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { SetupService, type SetupServiceOptions } from '../src/setup/service.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const MIN = 60_000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);
const POSIX = process.platform !== 'win32';

let tmp: string;
let cfg: string;
let home: string;
let bin: string;
let settings: string;
let store: SqliteStore;
let clock: FixedClock;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum-'));
  cfg = path.join(tmp, 'agent-config');
  home = path.join(tmp, 'engine-home');
  bin = path.join(tmp, 'bin');
  fs.mkdirSync(bin);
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
    env: { CLAUDE_CONFIG_DIR: cfg, PATH: bin },
    userHome: path.join(tmp, 'user'),
    managedPaths: [],
    ...over,
  });
}

function writeSettings(text: string): void {
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(settings, text);
}

const read = (file = settings) => fs.readFileSync(file, 'utf8');
// biome-ignore lint/suspicious/noExplicitAny: settings files are free-form JSON
const json = (file = settings): any => JSON.parse(read(file));
const mode = (file: string) => fs.statSync(file).mode & 0o777;

describe('[ENT-KURULUM] discovery', () => {
  it('reads the folder from CLAUDE_CONFIG_DIR, else ~/.claude, and finds the command by looking', () => {
    const svc = service();
    expect(svc.status()).toMatchObject({
      agent: 'claude-code',
      installed: false,
      configDir: path.resolve(cfg),
      settingsFile: path.resolve(settings),
      file: 'missing',
      level: 0,
      channels: { hooks: 'off', telemetry: 'off', statusLine: 'off' },
      warnings: [],
    });
    fs.writeFileSync(path.join(bin, POSIX ? 'claude' : 'claude.cmd'), '');
    expect(svc.status().installed).toBe(true);
    expect(service({ env: { PATH: bin } }).configDir()).toBe(path.join(tmp, 'user', '.claude'));
  });

  it('reads managed settings for the warnings, and a file that is not JSON is reported', () => {
    const managed = path.join(tmp, 'managed-settings.json');
    fs.writeFileSync(managed, '{ "allowManagedHooksOnly": true }');
    writeSettings('{ broken');
    const state = service({ managedPaths: [managed, path.join(tmp, 'absent.json')] }).status();
    expect(state.file).toBe('invalid');
    expect(state.warnings.map((w) => w.key)).toEqual(['setup.warn.managedHooksOnly']);
  });
});

describe('[ENT-KURULUM] plan and apply', () => {
  it('a plan shows the difference with secrets hidden and writes nothing', () => {
    const original = '{\n  "env": {\n    "ANTHROPIC_API_KEY": "sk-ant-test-000000000000000000"\n  }\n}\n';
    writeSettings(original);
    const plan = service().plan();
    expect(plan.planId).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(plan.expiresAt).toBe(T0 + 5 * MIN);
    expect(plan.created).toBe(false);
    expect(plan.diff.startsWith('--- a/settings.json\n+++ b/settings.json\n@@ -1,5 +1,')).toBe(true);
    expect(plan.diff).not.toContain(TOKEN);
    expect(plan.diff).not.toContain('sk-ant-test');
    expect(plan.diff).toContain('«gizli»');
    expect(read()).toBe(original);
    expect(fs.existsSync(path.join(home, 'backups'))).toBe(false);

    fs.rmSync(settings);
    const fresh = service().plan();
    expect(fresh.created).toBe(true);
    expect(fresh.diff.startsWith('--- /dev/null\n+++ b/settings.json\n@@ -0,0 +1,')).toBe(true);
    expect(fs.existsSync(settings)).toBe(false);
  });

  it('a settings file that is a link is not replaced: the plan stops and says why', () => {
    const original = '{\n  "model": "opus"\n}\n';
    const target = path.join(tmp, 'dotfiles-settings.json');
    fs.writeFileSync(target, original);
    fs.mkdirSync(cfg, { recursive: true });
    fs.linkSync(target, settings);
    const plan = service().plan();
    expect(plan.planId).toBeUndefined();
    expect(plan.blocked).toEqual({ key: 'setup.blocked.link', params: { kind: 'hardlink' } });
    expect(plan.diff).toBe('');
    expect(read(target)).toBe(original);
    expect(fs.statSync(settings).nlink).toBe(2);
  });

  it('a file that became a link after the plan is not written either', () => {
    writeSettings('{}\n');
    const svc = service();
    const plan = svc.plan();
    const other = path.join(tmp, 'other.json');
    fs.renameSync(settings, other);
    fs.linkSync(other, settings);
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'changed' });
    expect(read(other)).toBe('{}\n');
  });

  it('only the newest 20 backups are kept, and every write is logged without its text', () => {
    const backups = path.join(home, 'backups');
    for (let i = 0; i < 20; i++) {
      fs.mkdirSync(path.join(backups, `2026-11-19T00-00-${String(i).padStart(2, '0')}-000Z`), { recursive: true });
    }
    writeSettings('{\n  "model": "opus"\n}\n');
    const lines: Record<string, unknown>[] = [];
    const svc = service({ log: (e) => lines.push({ ...e }) });
    const out = svc.apply(svc.plan().planId ?? '');
    expect(out.ok).toBe(true);
    const left = fs.readdirSync(backups).sort();
    expect(left).toHaveLength(20);
    expect(left[0]).toBe('2026-11-19T00-00-01-000Z');
    expect(left[19]).toBe('2026-11-20T12-00-00-000Z');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: 'info',
      msg: 'setup.applied',
      file: settings,
      change: 'C0000000000000000000000001',
    });
    expect(lines[0]?.before).toMatch(/^[0-9a-f]{64}$/);
    expect(lines[0]?.after).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(lines)).not.toContain(TOKEN);
    expect(JSON.stringify(lines)).not.toContain('opus');
  });

  it('apply takes a backup, writes the plan once and records the change', () => {
    const original = '{\n  "model": "opus"\n}\n';
    writeSettings(original);
    const svc = service();
    const plan = svc.plan();
    const out = svc.apply(plan.planId ?? '');
    const backup = path.join(home, 'backups', '2026-11-20T12-00-00-000Z', 'settings.json');
    expect(out).toEqual({
      ok: true,
      agent: 'claude-code',
      kind: 'setup',
      file: settings,
      backup,
      changeId: 'C0000000000000000000000001',
    });
    expect(read(backup)).toBe(original);
    const after = json();
    expect(after.model).toBe('opus');
    expect(after.env[envVar.token]).toBe(TOKEN);
    expect(Object.keys(after.hooks)).toHaveLength(18);
    if (POSIX) {
      expect(mode(backup)).toBe(0o600);
      expect(mode(path.dirname(backup))).toBe(0o700);
    }
    const [change] = store.setupChanges();
    expect(change).toMatchObject({ id: 'C0000000000000000000000001', ts: T0, file: settings, backupPath: backup });
    expect(change?.summary).not.toContain(TOKEN);
    expect(JSON.parse(change?.summary ?? '{}')).toEqual({
      agent: 'claude-code',
      kind: 'setup',
      notes: ['setup.plan.hooks.add', 'setup.plan.token.add', 'setup.plan.telemetry.add', 'setup.plan.restart'],
      env: [
        envVar.token,
        'CLAUDE_CODE_ENABLE_TELEMETRY',
        'OTEL_LOGS_EXPORTER',
        'OTEL_METRICS_EXPORTER',
        'OTEL_EXPORTER_OTLP_PROTOCOL',
        'OTEL_EXPORTER_OTLP_ENDPOINT',
        'OTEL_EXPORTER_OTLP_HEADERS',
        'OTEL_LOGS_EXPORT_INTERVAL',
      ],
    });
    expect(svc.status()).toMatchObject({ level: 1, channels: { hooks: 'on', telemetry: 'on', statusLine: 'off' } });
    // A used plan id is gone; running setup again has nothing to write.
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'plan' });
    const again = svc.plan();
    expect(again.planId).toBeUndefined();
    expect(again.diff).toBe('');
    expect(again.summary.map((n) => n.key)).toEqual(['setup.plan.nothing']);
  });

  it('a file that changed after the plan is not written', () => {
    writeSettings('{}\n');
    const svc = service();
    const plan = svc.plan();
    writeSettings('{\n  "theme": "dark"\n}\n');
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'changed' });
    expect(read()).toBe('{\n  "theme": "dark"\n}\n');
    expect(fs.existsSync(path.join(home, 'backups'))).toBe(false);
    expect(store.setupChanges()).toEqual([]);
  });

  it('a plan is good for five minutes', () => {
    const svc = service();
    const late = svc.plan();
    const inTime = svc.plan();
    clock.set(T0 + 5 * MIN - 1);
    expect(svc.apply(inTime.planId ?? '')).toMatchObject({ ok: true });
    clock.set(T0 + 5 * MIN);
    expect(svc.apply(late.planId ?? '')).toEqual({ ok: false, reason: 'plan' });
  });

  it('a write that fails half way leaves the file as it was and no temporary file', () => {
    const original = '{\n  "model": "opus"\n}\n';
    writeSettings(original);
    const svc = service({
      writeOps: {
        rename: () => {
          throw new Error('disk');
        },
      },
    });
    const plan = svc.plan();
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'write' });
    expect(read()).toBe(original);
    expect(fs.readdirSync(cfg)).toEqual(['settings.json']);
    expect(store.setupChanges()).toEqual([]);
  });

  it('a new file is the user’s alone; an existing one keeps its permission bits', () => {
    const svc = service();
    const out = svc.apply(svc.plan().planId ?? '');
    expect(out).toMatchObject({ ok: true });
    expect(out.ok && out.backup).toBe(undefined);
    if (POSIX) expect(mode(settings)).toBe(0o600);
    fs.writeFileSync(settings, '{}\n');
    fs.chmodSync(settings, 0o640);
    const again = service({ ids: new SeqSource('D') });
    expect(again.apply(again.plan().planId ?? '')).toMatchObject({ ok: true });
    if (POSIX) expect(mode(settings)).toBe(0o640);
    expect(json().env[envVar.token]).toBe(TOKEN);
  });

  it('a file that is not JSON gets no plan id', () => {
    writeSettings('{ broken');
    const plan = service().plan();
    expect(plan.planId).toBeUndefined();
    expect(plan.blocked).toEqual({ key: 'setup.blocked.invalidJson' });
    expect(read()).toBe('{ broken');
  });
});

describe("[GUV-SIR] the setup difference shows no values of the user's variables", () => {
  it('keys of any service and collector headers stay hidden; names and the values we write are shown', () => {
    const env = {
      OPENROUTER_KEY: 'duz-deger-123',
      MY_SERVICE_AUTH: 'abc-def-ghi',
      OTEL_EXPORTER_OTLP_HEADERS: 'x-honeycomb-team=hc1abcdef0123456789',
    };
    writeSettings(`${JSON.stringify({ model: 'opus', env }, null, 2)}\n`);
    const plan = service().plan();
    for (const secret of ['duz-deger-123', 'abc-def-ghi', 'hc1abcdef0123456789', TOKEN]) {
      expect(plan.diff).not.toContain(secret);
    }
    expect(plan.diff).toContain('"OPENROUTER_KEY": "«gizli»"');
    expect(plan.diff).toContain('"MY_SERVICE_AUTH": "«gizli»"');

    fs.rmSync(settings);
    const fresh = service().plan();
    expect(fresh.diff).toContain('+    "OTEL_LOGS_EXPORTER": "otlp",');
    expect(fresh.diff).toContain('+    "OTEL_EXPORTER_OTLP_HEADERS": "«gizli»",');
    expect(fresh.diff).not.toContain(TOKEN);
  });

  it('a signal endpoint in the inherited environment keeps our token out of the telemetry headers', () => {
    const plan = service({
      env: { CLAUDE_CONFIG_DIR: cfg, PATH: bin, OTEL_EXPORTER_OTLP_LOGS_ENDPOINT: 'https://collector.example.com' },
    }).plan();
    expect(plan.summary.map((n) => n.key)).toContain('setup.plan.telemetry.conflict');
    expect(plan.diff).not.toContain('OTEL_EXPORTER_OTLP_HEADERS');
  });
});

describe('[ENT-KURULUM] undo', () => {
  it('removes what setup added, keeps later edits and marks the setup undone', () => {
    writeSettings('{\n  "model": "opus"\n}\n');
    const svc = service();
    svc.apply(svc.plan().planId ?? '');
    const edited = json();
    edited.theme = 'dark';
    fs.writeFileSync(settings, `${JSON.stringify(edited, null, 2)}\n`);
    clock.set(T0 + MIN);
    const undo = svc.undo();
    expect(undo.kind).toBe('undo');
    expect(undo.summary.map((n) => n.key)).toEqual(['setup.undo.hooks', 'setup.undo.env', 'setup.plan.restart']);
    expect(undo.diff).not.toContain(TOKEN);
    const out = svc.apply(undo.planId ?? '');
    expect(out).toMatchObject({ ok: true, kind: 'undo' });
    expect(read()).toBe('{\n  "model": "opus",\n  "theme": "dark"\n}\n');
    const [setup, removal] = store.setupChanges();
    expect(setup?.undoneAt).toBe(T0 + MIN);
    expect(JSON.parse(removal?.summary ?? '{}')).toMatchObject({ kind: 'undo' });
    expect(removal?.undoneAt).toBeUndefined();
    expect(store.getSetting('setup.claude-code')).toEqual({ env: [] });
    expect(svc.status().level).toBe(0);
    expect(svc.undo().planId).toBeUndefined();
  });
});

describe('[GUV-YEREL] setup routes', () => {
  type Fetch = (r: Request) => Response | Promise<Response>;
  const build = (svc: SetupService): Fetch => {
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    return createApp({ token: TOKEN, port: () => PORT, pipeline, setup: svc }).fetch;
  };
  async function call(app: Fetch, method: string, p: string, body?: unknown, headers: Record<string, string> = {}) {
    const all: Record<string, string> = {
      host: `127.0.0.1:${PORT}`,
      authorization: `Bearer ${TOKEN}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    };
    for (const [k, v] of Object.entries(all)) if (v === '') delete all[k];
    const res = await app(
      new Request(`http://127.0.0.1:${PORT}${p}`, {
        method,
        headers: all,
        ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
      }),
    );
    return { status: res.status, headers: res.headers, body: (await res.json()) as unknown };
  }

  it('every route needs the token and a local origin', async () => {
    const app = build(service());
    expect((await call(app, 'GET', '/api/v1/setup', undefined, { authorization: '' })).status).toBe(401);
    const plan = { agent: 'claude-code', level: 1 };
    expect((await call(app, 'POST', '/api/v1/setup/plan', plan, { authorization: 'Bearer wrong' })).status).toBe(401);
    expect((await call(app, 'POST', '/api/v1/setup/plan', plan, { origin: 'http://evil.example' })).status).toBe(403);
    expect(
      (await call(app, 'POST', '/api/v1/setup/undo', { agent: 'claude-code' }, { host: 'evil.example' })).status,
    ).toBe(403);
    expect((await call(app, 'POST', '/api/v1/setup/apply', { planId: 'x' }, { authorization: '' })).status).toBe(401);
    expect(fs.existsSync(settings)).toBe(false);
  });

  it('reports, plans, applies and undoes, in the asked language', async () => {
    const app = build(service());
    const status = await call(app, 'GET', '/api/v1/setup?lang=en');
    expect(status.status).toBe(200);
    expect(status.headers.get('cache-control')).toBe('no-store');
    expect(SetupStatus.parse(status.body).agents[0]?.level).toBe(0);

    const planned = await call(app, 'POST', '/api/v1/setup/plan?lang=en', {
      agent: 'claude-code',
      level: 1,
      statusLine: true,
    });
    expect(planned.status).toBe(200);
    const plan = SetupPlan.parse(planned.body);
    expect(plan.changes).toHaveLength(1);
    expect(plan.changes[0]?.created).toBe(true);
    expect(plan.summary.map((n) => n.key)).toContain('setup.plan.statusLine.add');
    expect(plan.summary[0]?.text).toBe(
      `Claude Code will tell ${brand.name} on this computer about every step (18 hook events). Nothing goes to the internet.`,
    );
    expect(JSON.stringify(planned.body)).not.toContain(TOKEN);

    const applied = await call(app, 'POST', '/api/v1/setup/apply', { planId: plan.planId });
    expect(applied.status).toBe(200);
    expect(SetupApplied.parse(applied.body)).toMatchObject({ kind: 'setup', file: settings });
    expect(json().statusLine).toEqual({ type: 'command', command: `${brand.cli} statusline` });

    const undone = SetupPlan.parse(
      (await call(app, 'POST', '/api/v1/setup/undo?lang=tr', { agent: 'claude-code' })).body,
    );
    expect(undone.summary[0]?.text).toBe(`${brand.name} kancaları kaldırılacak (18 işleyici).`);
    expect((await call(app, 'POST', '/api/v1/setup/apply', { planId: undone.planId })).status).toBe(200);
    expect(read()).toBe('{}\n');
  });

  it('a plan works once and for five minutes; a file changed after the plan is refused (409)', async () => {
    const app = build(service());
    const undoPlan = async () =>
      SetupPlan.parse((await call(app, 'POST', '/api/v1/setup/undo', { agent: 'claude-code' })).body);
    const apply = async (planId: string | undefined) => {
      const r = await call(app, 'POST', '/api/v1/setup/apply', { planId });
      return r.status === 200 ? { status: 200 } : { status: r.status, ...Problem.parse(r.body) };
    };
    const connect = SetupPlan.parse(
      (await call(app, 'POST', '/api/v1/setup/plan', { agent: 'claude-code', level: 1 })).body,
    );
    expect(await apply(connect.planId)).toEqual({ status: 200 });
    // used once: the same id again is a conflict, and nothing is written twice
    expect(await apply(connect.planId)).toMatchObject({ status: 409, code: 'conflict', detail: 'plan' });

    // five minutes is the plan's whole life
    const late = await undoPlan();
    expect(late.expiresAt).toBe(T0 + 5 * MIN);
    clock.set(T0 + 5 * MIN + 1);
    expect(await apply(late.planId)).toMatchObject({ status: 409, detail: 'plan' });

    // the file changed between the plan and the write: refused, and the user's edit stays
    const fresh = await undoPlan();
    const edited = `${fs.readFileSync(settings, 'utf8').trimEnd().slice(0, -1)},\n  "model": "opus"\n}\n`;
    fs.writeFileSync(settings, edited);
    expect(await apply(fresh.planId)).toMatchObject({ status: 409, detail: 'changed' });
    expect(fs.readFileSync(settings, 'utf8')).toBe(edited);
  });

  it('a writing route without its one-time id, or with a bad body, is refused', async () => {
    const app = build(service());
    const problem = async (p: string, body: unknown, headers: Record<string, string> = {}) => {
      const r = await call(app, 'POST', p, body, headers);
      return { status: r.status, ...Problem.parse(r.body) };
    };
    expect(await problem('/api/v1/setup/apply', {})).toMatchObject({ status: 422, detail: 'planId' });
    expect(await problem('/api/v1/setup/apply', { planId: 'never-issued' })).toMatchObject({
      status: 409,
      code: 'conflict',
      detail: 'plan',
    });
    expect(await problem('/api/v1/setup/apply', '{"planId":"x"}', { 'content-type': 'text/plain' })).toMatchObject({
      status: 422,
      detail: 'content-type',
    });
    expect(await problem('/api/v1/setup/apply', { planId: 'x'.repeat(5000) })).toMatchObject({ status: 413 });
    expect(await problem('/api/v1/setup/plan', { agent: 'claude-code', level: 4 })).toMatchObject({
      status: 422,
      detail: 'level',
    });
    // A12 (decision 0032 annex 11): Codex and Gemini CLI have levels 1 and 2; an agent without an
    // adapter, level 3 or the status line for them is refused before anything is read.
    expect(await problem('/api/v1/setup/plan', { agent: 'unknown', level: 1 })).toMatchObject({
      status: 422,
      detail: 'agent',
    });
    expect(await problem('/api/v1/setup/plan', { agent: 'codex', level: 3 })).toMatchObject({
      status: 422,
      detail: 'level',
    });
    expect(await problem('/api/v1/setup/plan', { agent: 'gemini-cli', level: 1, statusLine: true })).toMatchObject({
      status: 422,
      detail: 'level',
    });
    expect(await problem('/api/v1/setup/undo', { agent: 'unknown' })).toMatchObject({ status: 422, detail: 'agent' });
    expect(await problem('/api/v1/setup/plan?lang=xx', { agent: 'claude-code', level: 1 })).toMatchObject({
      status: 422,
      detail: 'lang',
    });
    expect(fs.existsSync(settings)).toBe(false);
  });

  it('a failed write answers 503 without saying why', async () => {
    const app = build(
      service({
        writeOps: {
          rename: () => {
            throw new Error(`cannot write ${settings}`);
          },
        },
      }),
    );
    const plan = SetupPlan.parse(
      (await call(app, 'POST', '/api/v1/setup/plan', { agent: 'claude-code', level: 1 })).body,
    );
    const r = await call(app, 'POST', '/api/v1/setup/apply', { planId: plan.planId });
    expect(r.status).toBe(503);
    expect(Problem.parse(r.body)).toEqual({ code: 'unavailable', title: expect.any(String) });
    expect(JSON.stringify(r.body)).not.toContain(tmp);
  });
});
