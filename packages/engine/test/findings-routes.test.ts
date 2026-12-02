// group: ENT-API, BRM-KARNE
// The findings routes (docs/18 §4, decision 0025) over a real map of a folder in the system temp
// folder: the list and its filters, dismissing and opening again, marking sent, the task draft and
// its prompt-box targets, the scorecard with its history, the outbound switches and the A11 settings
// with what their changes log, an item's findings, and every refusal (401, 403, 404, 409, 422). git is a fake reader and the scorecard a fake source,
// so each answer is worked out by hand from what the test gives them.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BUDGET_THRESHOLDS_MAX,
  type CategoryScore,
  type Finding,
  type FindingCore,
  FindingsPage,
  FixedClock,
  findingId,
  NodeDetail,
  Problem,
  SCORE_CATEGORIES,
  Scorecard,
  SeqSource,
  Settings,
  TaskDraft,
} from '@seyir/core';
import { inThreadAnalyzer } from '@seyir/mapper';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { compareFindings } from '../src/findings/lifecycle.ts';
import { FindingsService, type ScorecardSource } from '../src/findings/service.ts';
import type { RepoFacts } from '../src/map/git.ts';
import { MapService } from '../src/map/service.ts';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import type { LogEntry } from '../src/runtime/log.ts';
import { createApp } from '../src/server/app.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47323;
const TOKEN = 'f'.repeat(43);
const P = 'p-app';
const P2 = 'p-clean';

const made: string[] = [];

function folder(files: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'findroutes-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) {
    const abs = path.join(root, ...rel.split('/'));
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  return root;
}

const APP: Record<string, string> = {
  'package.json': '{ "name": "app", "dependencies": { "express": "^4.21.0" } }\n',
  'src/server.js': "const express = require('express');\nexpress().listen(3000);\n",
  '.env': 'PORT_VALUE_NEVER_SHOWN=3000\n',
};
const CLEAN: Record<string, string> = {
  'package.json': '{ "name": "clean" }\n',
  'index.js': 'module.exports = 1;\n',
  '.gitignore': 'node_modules\n.env\n',
};

/** A scorecard with these scores, in category order, and no criteria. */
function cardOf(projectId: string, at: number, scores: ReadonlyArray<number | null>): Scorecard {
  const categories: CategoryScore[] = SCORE_CATEGORIES.map((id, i) => ({ id, score: scores[i] ?? null, criteria: [] }));
  return { projectId, at, categories, weakest: [], history: [] };
}

const GAP: FindingCore = {
  id: 'KR-T1:project',
  rule: 'KR-T1',
  kind: 'gap',
  severity: 'medium',
  confidence: 'certain',
  title: 'finding.KR-T1.title',
  why: 'finding.KR-T1.why',
  evidence: [],
  nodes: [],
  fix: { taskTemplate: 'finding.KR-T1.task', effort: 'medium' },
};

interface Rig {
  store: SqliteStore;
  maps: MapService;
  findings: FindingsService;
  clock: FixedClock;
  tracked: Map<string, string[]>;
  scores: Array<number | null>;
  /** The engine log lines of the findings service. */
  log: LogEntry[];
  send(
    method: string,
    url: string,
    init?: { body?: unknown; headers?: Record<string, string | undefined> },
  ): Promise<Response>;
}

let r: Rig;

beforeAll(async () => {
  const clock = new FixedClock(T0);
  const store = SqliteStore.open(':memory:', { clock });
  const app1 = folder(APP);
  const app2 = folder(CLEAN);
  store.upsertProject({ id: P, root: app1, name: 'app', firstSeen: T0, lastSeen: T0 });
  store.upsertProject({ id: P2, root: app2, name: 'clean', firstSeen: T0, lastSeen: T0 });
  const maps = new MapService({ store, clock, analyzer: inThreadAnalyzer() });
  const tracked = new Map<string, string[]>([
    [app1, ['.env', 'package.json', 'src/server.js']],
    [app2, ['.gitignore', 'index.js', 'package.json']],
  ]);
  const scores: Array<number | null> = [50, 60, null, 70, 80, 90, 100, 40];
  const card: ScorecardSource = {
    scorecard: (_map, inputs) => cardOf(inputs.projectId, inputs.at, scores),
    gapsOf: () => [GAP],
  };
  const log: LogEntry[] = [];
  const findings = new FindingsService({
    store,
    clock,
    maps,
    git: { read: async (root): Promise<RepoFacts> => ({ tracked: tracked.get(root), head: new Map(), commits: [] }) },
    heat: { lastWriter: () => 'S-writer' },
    card,
    delayMs: 0,
    log: (e) => log.push(e),
  });
  const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
  const app = createApp({
    token: TOKEN,
    port: () => PORT,
    pipeline,
    map: { store, maps, findings },
    findings: { store, maps, findings },
  });
  const send: Rig['send'] = (method, url, init = {}) => {
    const h: Record<string, string> = { host: `127.0.0.1:${PORT}`, authorization: `Bearer ${TOKEN}` };
    if (init.body !== undefined) h['content-type'] = 'application/json';
    for (const [k, v] of Object.entries(init.headers ?? {})) {
      if (v === undefined) delete h[k];
      else h[k] = v;
    }
    return Promise.resolve(
      app.fetch(
        new Request(`http://127.0.0.1:${PORT}${url}`, {
          method,
          headers: h,
          ...(init.body === undefined
            ? {}
            : { body: typeof init.body === 'string' ? init.body : JSON.stringify(init.body) }),
        }),
      ),
    );
  };
  r = { store, maps, findings, clock, tracked, scores, log, send };
});

afterAll(async () => {
  r.findings.dispose();
  await r.maps.close();
  r.store.close();
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

async function problemOf(res: Response | Promise<Response>): Promise<{ status: number } & Problem> {
  const got = await res;
  expect(got.headers.get('content-type')).toContain('application/problem+json');
  return { status: got.status, ...Problem.parse(await got.json()) };
}

const G02 = findingId('G-02', { path: '.env', excerpt: '.env' });
const base = `/api/v1/projects/${P}`;

describe('[ENT-API] findings routes before a map', () => {
  it('a known project without a map: 409 map-not-ready; an unknown one: 404', async () => {
    for (const [method, url, body] of [
      ['GET', `${base}/findings`, undefined],
      ['GET', `${base}/scorecard`, undefined],
      ['POST', `${base}/tasks/draft`, { ids: [G02] }],
      ['POST', `${base}/findings/sent`, { ids: [G02] }],
    ] as const) {
      expect(await problemOf(r.send(method, url, { body }))).toMatchObject({
        status: 409,
        code: 'conflict',
        detail: 'map-not-ready',
      });
    }
    expect(await problemOf(r.send('GET', '/api/v1/projects/nope/findings'))).toMatchObject({ status: 404 });
    expect(await problemOf(r.send('GET', '/api/v1/projects/nope/scorecard'))).toMatchObject({ status: 404 });
  });

  it('every route needs the token, the Host and an own Origin', async () => {
    const urls: Array<[string, string]> = [
      ['GET', `${base}/findings`],
      ['GET', `${base}/scorecard`],
      ['GET', '/api/v1/settings'],
      ['PATCH', '/api/v1/settings'],
      ['POST', `/api/v1/findings/${G02}/dismiss`],
      ['POST', `/api/v1/findings/${G02}/reopen`],
      ['POST', `${base}/findings/sent`],
      ['POST', `${base}/tasks/draft`],
    ];
    for (const [method, url] of urls) {
      expect(await problemOf(r.send(method, url, { headers: { authorization: undefined } }))).toMatchObject({
        status: 401,
        code: 'unauthorized',
      });
      expect(await problemOf(r.send(method, url, { headers: { origin: 'http://evil.example' } }))).toMatchObject({
        status: 403,
        code: 'forbidden-origin',
      });
      expect(await problemOf(r.send(method, url, { headers: { host: 'evil.example' } }))).toMatchObject({
        status: 403,
        code: 'forbidden-origin',
      });
    }
  });
});

describe('[ENT-API] findings routes over a scanned project', () => {
  beforeAll(async () => {
    for (const id of [P, P2]) {
      r.maps.scan(id);
      await r.maps.idle(id);
      await r.findings.check(id);
    }
  });

  it('the list: the tracked .env is a critical, certain risk named by its path, never its content', async () => {
    const res = await r.send('GET', `${base}/findings`);
    expect(res.status).toBe(200);
    const page = FindingsPage.parse(await res.json());
    expect(page.total).toBe(page.items.length);
    expect([...page.items].sort(compareFindings).map((f) => f.id)).toEqual(page.items.map((f) => f.id));
    const g02 = page.items.find((f) => f.id === G02);
    expect(g02).toEqual({
      id: G02,
      rule: 'G-02',
      kind: 'risk',
      severity: 'critical',
      confidence: 'certain',
      title: 'finding.G-02.risk.title',
      why: 'finding.G-02.risk.why',
      params: { path: '.env' },
      evidence: [{ path: '.env', line: 1, excerpt: '.env' }],
      nodes: ['file:.env'],
      fix: { taskTemplate: 'finding.G-02.task', effort: 'small' },
      state: 'open',
      firstSeen: T0,
      lastSeen: T0,
    });
    expect(page.items.find((f) => f.id === GAP.id)).toMatchObject({ kind: 'gap', state: 'open' });
    expect(JSON.stringify(page)).not.toContain('PORT_VALUE_NEVER_SHOWN');
  });

  it('filters by state, rule and kind; a bad filter is 422 naming it', async () => {
    const byRule = FindingsPage.parse(await (await r.send('GET', `${base}/findings?rule=G-02`)).json());
    expect(byRule.items.map((f) => f.id)).toEqual([G02]);
    const gaps = FindingsPage.parse(await (await r.send('GET', `${base}/findings?kind=gap`)).json());
    expect(gaps.items.map((f) => f.id)).toEqual([GAP.id]);
    const none = FindingsPage.parse(await (await r.send('GET', `${base}/findings?state=dismissed`)).json());
    expect(none).toEqual({ items: [], total: 0 });
    expect(await problemOf(r.send('GET', `${base}/findings?state=closed`))).toMatchObject({
      status: 422,
      detail: 'state',
    });
    expect(await problemOf(r.send('GET', `${base}/findings?rule=X-1`))).toMatchObject({ status: 422, detail: 'rule' });
    expect(await problemOf(r.send('GET', `${base}/findings?kind=bug`))).toMatchObject({ status: 422, detail: 'kind' });
  });

  it('the clean project: no sensitive file tracked and .gitignore keeps .env out, a safeguard with its line', async () => {
    const page = FindingsPage.parse(await (await r.send('GET', `/api/v1/projects/${P2}/findings?rule=G-02`)).json());
    expect(page.items).toEqual([
      {
        id: 'G-02:project',
        rule: 'G-02',
        kind: 'safeguard',
        severity: 'info',
        confidence: 'certain',
        title: 'finding.G-02.safeguard.title',
        why: 'finding.G-02.safeguard.why',
        evidence: [{ path: '.gitignore', line: 2, excerpt: '.env' }],
        nodes: ['file:.gitignore'],
        state: 'open',
        firstSeen: T0,
        lastSeen: T0,
      },
    ]);
  });

  it('an item carries its open findings; one without any has an empty list', async () => {
    const env = NodeDetail.parse(
      await (await r.send('GET', `${base}/map/nodes/${encodeURIComponent('file:.env')}`)).json(),
    );
    expect(env.findings?.map((f) => f.id)).toEqual([G02]);
    const server = NodeDetail.parse(
      await (await r.send('GET', `${base}/map/nodes/${encodeURIComponent('file:src/server.js')}`)).json(),
    );
    expect(server.findings?.filter((f) => f.rule === 'G-02')).toEqual([]);
  });

  it('dismiss with a reason, open again; a dismissed finding stays dismissed while its evidence stands', async () => {
    const changes = () => r.log.filter((e) => e.msg === 'finding-dismissed' || e.msg === 'finding-reopened');
    expect(changes()).toEqual([]);
    const res = await r.send('POST', `/api/v1/findings/${G02}/dismiss`, { body: { reason: '  kept on purpose  ' } });
    expect(res.status).toBe(200);
    // Any holder of the token may dismiss, the agent too: each change is one log line, never its reason.
    expect(changes()).toEqual([{ level: 'info', msg: 'finding-dismissed', project: P, finding: G02 }]);
    expect(JSON.stringify(r.log)).not.toContain('kept on purpose');
    expect((await res.json()) as Finding).toMatchObject({
      id: G02,
      state: 'dismissed',
      dismissed: { at: T0, reason: 'kept on purpose' },
    });
    r.clock.set(T0 + 1000);
    await r.findings.check(P);
    const kept = FindingsPage.parse(await (await r.send('GET', `${base}/findings?state=dismissed`)).json());
    expect(kept.items.map((f) => [f.id, f.lastSeen, f.dismissed?.reason])).toEqual([
      [G02, T0 + 1000, 'kept on purpose'],
    ]);
    const env = NodeDetail.parse(
      await (await r.send('GET', `${base}/map/nodes/${encodeURIComponent('file:.env')}`)).json(),
    );
    expect(env.findings).toEqual([]);
    const back = await r.send('POST', `/api/v1/findings/${G02}/reopen`);
    expect(back.status).toBe(200);
    const open = (await back.json()) as Finding;
    expect(open.state).toBe('open');
    expect(open.dismissed).toBeUndefined();
    expect(await problemOf(r.send('POST', `/api/v1/findings/${G02}/reopen`))).toMatchObject({
      status: 409,
      detail: 'not-dismissed',
    });
    // The refused one changed nothing and is not logged.
    expect(changes()).toEqual([
      { level: 'info', msg: 'finding-dismissed', project: P, finding: G02 },
      { level: 'info', msg: 'finding-reopened', project: P, finding: G02 },
    ]);
  });

  it('dismiss refusals: a safeguard 409, unknown 404, no reason or no JSON 422, an id in two projects 422', async () => {
    expect(
      await problemOf(r.send('POST', '/api/v1/findings/G-02:project/dismiss', { body: { reason: 'no' } })),
    ).toMatchObject({ status: 409, code: 'conflict', detail: 'safeguard' });
    expect(
      await problemOf(r.send('POST', '/api/v1/findings/G-02:0000000000000000/dismiss', { body: { reason: 'x' } })),
    ).toMatchObject({ status: 404, detail: 'finding' });
    expect(
      await problemOf(r.send('POST', `/api/v1/findings/${G02}/dismiss`, { body: { reason: '   ' } })),
    ).toMatchObject({ status: 422, detail: 'reason' });
    expect(
      await problemOf(r.send('POST', `/api/v1/findings/${G02}/dismiss`, { body: { reason: 'x', extra: 1 } })),
    ).toMatchObject({ status: 422 });
    expect(
      await problemOf(
        r.send('POST', `/api/v1/findings/${G02}/dismiss`, {
          body: 'reason',
          headers: { 'content-type': 'text/plain' },
        }),
      ),
    ).toMatchObject({ status: 422, detail: 'content-type' });
    expect(
      await problemOf(r.send('POST', `/api/v1/findings/${GAP.id}/dismiss`, { body: { reason: 'x' } })),
    ).toMatchObject({ status: 422, detail: 'project' });
    const one = await r.send('POST', `/api/v1/findings/${GAP.id}/dismiss?project=${P2}`, { body: { reason: 'later' } });
    expect(one.status).toBe(200);
    expect(((await one.json()) as Finding).dismissed?.reason).toBe('later');
    expect(await problemOf(r.send('POST', `/api/v1/findings/${GAP.id}/reopen?project=nope`))).toMatchObject({
      status: 404,
    });
    // Opening again is as ambiguous without the project as dismissing (decision 0026 item 2).
    expect(await problemOf(r.send('POST', `/api/v1/findings/${GAP.id}/reopen`))).toMatchObject({
      status: 422,
      code: 'invalid-request',
      detail: 'project',
    });
    expect(r.store.findings(P2).find((f) => f.id === GAP.id)?.state).toBe('dismissed');
  });

  it('sent: marks the findings named; an unknown id is 404, more than five or an empty list 422', async () => {
    r.clock.set(T0 + 2000);
    const res = await r.send('POST', `${base}/findings/sent`, { body: { ids: [G02, G02] } });
    expect(res.status).toBe(200);
    const sent = (await res.json()) as { items: Finding[] };
    expect(sent.items.map((f) => [f.id, f.sent])).toEqual([[G02, { at: T0 + 2000 }]]);
    expect(await problemOf(r.send('POST', `${base}/findings/sent`, { body: { ids: ['G-02:nope'] } }))).toMatchObject({
      status: 404,
      detail: 'finding',
    });
    const six = ['a', 'b', 'c', 'd', 'e', 'f'];
    expect(await problemOf(r.send('POST', `${base}/findings/sent`, { body: { ids: six } }))).toMatchObject({
      status: 422,
      detail: 'ids',
    });
    expect(await problemOf(r.send('POST', `${base}/findings/sent`, { body: { ids: [] } }))).toMatchObject({
      status: 422,
      detail: 'ids',
    });
  });

  it('the task draft names path:line, offers the prompt box only of an agent seen in the project', async () => {
    const res = await r.send('POST', `${base}/tasks/draft`, { body: { ids: [G02], lang: 'en' } });
    expect(res.status).toBe(200);
    const draft = TaskDraft.parse(await res.json());
    expect(draft.ids).toEqual([G02]);
    expect(draft.text).toContain('- .env:1  .env');
    expect(draft.text).not.toContain('PORT_VALUE_NEVER_SHOWN');
    expect(draft.targets).toEqual([]);
    r.store.upsertSession({ id: 'S-1', projectId: P, agent: 'claude-code', startedAt: T0, state: 'active' });
    const seen = TaskDraft.parse(await (await r.send('POST', `${base}/tasks/draft`, { body: { ids: [G02] } })).json());
    expect(seen.targets).toEqual([
      {
        agent: 'claude-code',
        kind: 'vscode-prompt',
        prefix: 'vscode://anthropic.claude-code/open?prompt=',
        maxLength: 8000,
      },
    ]);
    expect(await problemOf(r.send('POST', `${base}/tasks/draft`, { body: { ids: ['G-02:nope'] } }))).toMatchObject({
      status: 404,
      detail: 'finding',
    });
    expect(await problemOf(r.send('POST', `${base}/tasks/draft`, { body: { ids: [G02], lang: 'fr' } }))).toMatchObject({
      status: 422,
      detail: 'lang',
    });
  });

  it('evidence gone: resolved, with the session that last wrote its file; a resolved finding cannot be dismissed', async () => {
    r.tracked.set(r.maps.target(P)?.root ?? '', ['package.json', 'src/server.js']);
    r.clock.set(T0 + 3000);
    await r.findings.check(P);
    const page = FindingsPage.parse(await (await r.send('GET', `${base}/findings?rule=G-02`)).json());
    expect(page.items.map((f) => [f.id, f.state, f.resolved, f.firstSeen])).toEqual([
      [G02, 'resolved', { at: T0 + 3000, sessionId: 'S-writer' }, T0],
    ]);
    expect(await problemOf(r.send('POST', `/api/v1/findings/${G02}/dismiss`, { body: { reason: 'x' } }))).toMatchObject(
      { status: 409, detail: 'resolved' },
    );
    // Back again: open, first seen kept, the earlier sending gone with its earlier life.
    r.tracked.set(r.maps.target(P)?.root ?? '', ['.env', 'package.json', 'src/server.js']);
    r.clock.set(T0 + 4000);
    await r.findings.check(P);
    const again = FindingsPage.parse(await (await r.send('GET', `${base}/findings?rule=G-02`)).json());
    expect(again.items.map((f) => [f.state, f.firstSeen, f.lastSeen, f.resolved, f.sent])).toEqual([
      ['open', T0, T0 + 4000, undefined, undefined],
    ]);
  });

  it('a dismissed finding whose evidence goes away is resolved; back again it opens without its dismissal', async () => {
    const root = r.maps.target(P)?.root ?? '';
    const res = await r.send('POST', `/api/v1/findings/${G02}/dismiss`, { body: { reason: 'tracked on purpose' } });
    expect(res.status).toBe(200);
    r.tracked.set(root, ['package.json', 'src/server.js']);
    r.clock.set(T0 + 4100);
    await r.findings.check(P);
    const gone = FindingsPage.parse(await (await r.send('GET', `${base}/findings?rule=G-02`)).json());
    // Resolved (decision 0025); the dismissal stays on it as what happened before.
    expect(gone.items.map((f) => [f.state, f.resolved, f.dismissed])).toEqual([
      ['resolved', { at: T0 + 4100, sessionId: 'S-writer' }, { at: T0 + 4000, reason: 'tracked on purpose' }],
    ]);
    expect(await problemOf(r.send('POST', `/api/v1/findings/${G02}/reopen`))).toMatchObject({
      status: 409,
      detail: 'not-dismissed',
    });
    r.tracked.set(root, ['.env', 'package.json', 'src/server.js']);
    r.clock.set(T0 + 4200);
    await r.findings.check(P);
    const back = FindingsPage.parse(await (await r.send('GET', `${base}/findings?rule=G-02`)).json());
    expect(back.items.map((f) => [f.state, f.firstSeen, f.lastSeen, f.resolved, f.dismissed])).toEqual([
      ['open', T0, T0 + 4200, undefined, undefined],
    ]);
    expect(back.items[0]).not.toHaveProperty('dismissed');
  });
});

describe('[BRM-KARNE] the scorecard route and its history', () => {
  it('the scorecard with one history point; the same scores add none, new ones add one', async () => {
    const res = await r.send('GET', `${base}/scorecard`);
    expect(res.status).toBe(200);
    const card = Scorecard.parse(await res.json());
    expect(card.categories.map((c) => c.score)).toEqual([50, 60, null, 70, 80, 90, 100, 40]);
    expect(card.history).toEqual([{ at: T0, scores: [50, 60, null, 70, 80, 90, 100, 40] }]);
    r.scores[0] = 55;
    r.clock.set(T0 + 5000);
    await r.findings.check(P);
    const next = Scorecard.parse(await (await r.send('GET', `${base}/scorecard`)).json());
    expect(next.at).toBe(T0 + 5000);
    expect(next.history.map((p) => [p.at, p.scores[0]])).toEqual([
      [T0, 50],
      [T0 + 5000, 55],
    ]);
    expect(await problemOf(r.send('GET', `${base}/scorecard?lang=xx`))).toMatchObject({ status: 422 });
  });
});

describe('[ENT-API] the outbound switches', () => {
  it('all off at the start; only the advisory query can be turned on; anything else is 422', async () => {
    const switched = () => r.log.filter((e) => e.msg === 'setting-changed');
    const first = Settings.parse(await (await r.send('GET', '/api/v1/settings')).json());
    // From A11 the guard, budget and checkpoint parts too, at their docs/15 defaults (decision 0031).
    expect(first).toEqual({
      outbound: { advisories: false, describe: false, updates: false },
      guard: {
        levels: {
          'E-01': 'explain',
          'E-02': 'explain',
          'E-03': 'explain',
          'E-04': 'explain',
          'E-05': 'ask',
          'E-06': 'explain',
          'E-07': 'explain',
          'E-08': 'explain',
          'E-09': 'ask',
        },
        publishBranches: ['main', 'master'],
      },
      budget: { thresholds: [] },
      checkpoints: { auto: false },
    });
    const on = await r.send('PATCH', '/api/v1/settings', { body: { outbound: { advisories: true } } });
    expect(on.status).toBe(200);
    expect(Settings.parse(await on.json()).outbound.advisories).toBe(true);
    expect(Settings.parse(await (await r.send('GET', '/api/v1/settings')).json()).outbound.advisories).toBe(true);
    // Any holder of the token may turn it on, the agent too: the change is one log line.
    expect(switched()).toEqual([
      { level: 'info', msg: 'setting-changed', setting: 'outbound.advisories', value: true },
    ]);
    for (const bad of [
      { outbound: { describe: true } },
      { outbound: { advisories: true, updates: true } },
      { outbound: { advisories: 'yes' } },
      { other: 1 },
      {},
    ])
      expect(await problemOf(r.send('PATCH', '/api/v1/settings', { body: bad }))).toMatchObject({ status: 422 });
    // The same value again changes nothing: no line.
    expect((await r.send('PATCH', '/api/v1/settings', { body: { outbound: { advisories: true } } })).status).toBe(200);
    expect(switched().length).toBe(1);
    const off = await r.send('PATCH', '/api/v1/settings', { body: { outbound: { advisories: false } } });
    expect(Settings.parse(await off.json()).outbound.advisories).toBe(false);
    expect(switched()).toEqual([
      { level: 'info', msg: 'setting-changed', setting: 'outbound.advisories', value: true },
      { level: 'info', msg: 'setting-changed', setting: 'outbound.advisories', value: false },
    ]);
  });
});

describe('[ENT-API] the A11 settings: guard, budget and checkpoints (decision 0031 item 1, T7)', () => {
  const now = async (): Promise<Settings> => Settings.parse(await (await r.send('GET', '/api/v1/settings')).json());
  const changes = () => r.log.filter((e) => e.msg === 'setting-changed');
  const bySetting = (lines: LogEntry[]) =>
    [...lines].sort((a, b) => String(a.setting).localeCompare(String(b.setting)));
  const changed = (setting: string, value: string | number | boolean) => ({
    level: 'info',
    msg: 'setting-changed',
    setting,
    value,
  });
  const session = { id: 'oturum', kind: 'sessionTokens', limit: 2_000_000, action: 'stop' } as const;
  const window = { id: 'pencere', kind: 'windowPct', limit: 85, action: 'stop' } as const;

  it('a bad level, rule, branch, threshold or field is 422 naming it; nothing changes and nothing is logged', async () => {
    const before = await now();
    const lines = changes().length;
    const tooMany = Array.from({ length: BUDGET_THRESHOLDS_MAX + 1 }, (_, i) => ({ ...session, id: `esik-${i + 1}` }));
    const cases: Array<[unknown, string | RegExp]> = [
      // `allow` is no level: allowing is never the guard's job (docs/15 §2.1); nor is the brake's `block`.
      [{ guard: { levels: { 'E-01': 'allow' } } }, 'guard.levels.E-01'],
      [{ guard: { levels: { 'E-05': 'block' } } }, 'guard.levels.E-05'],
      // There are nine rules, E-01 to E-09.
      [{ guard: { levels: { 'E-10': 'ask' } } }, /^guard\.levels(\.E-10)?$/],
      // A branch with a character a shell or a pattern would read, a space, or nothing.
      [{ guard: { publishBranches: ['main;rm'] } }, 'guard.publishBranches.0'],
      [{ guard: { publishBranches: ['main', 'release candidate'] } }, 'guard.publishBranches.1'],
      [{ guard: { publishBranches: [''] } }, 'guard.publishBranches.0'],
      [{ budget: { thresholds: tooMany } }, 'budget.thresholds'],
      [{ budget: { thresholds: [{ ...session, limit: 0 }] } }, 'budget.thresholds.0.limit'],
      [{ budget: { thresholds: [session, { ...session, id: 'eksi', limit: -5 }] } }, 'budget.thresholds.1.limit'],
      [{ budget: { thresholds: [{ ...session, kind: 'monthCost' }] } }, 'budget.thresholds.0.kind'],
      // The five-hour and the weekly window are the two there are.
      [{ budget: { thresholds: [{ ...window, window: 'one_hour' }] } }, 'budget.thresholds.0.window'],
      [{ budget: { thresholds: [{ ...window, window: '' }] } }, 'budget.thresholds.0.window'],
      [{ checkpoints: { auto: 'yes' } }, 'checkpoints.auto'],
      // A field no section has, and one no threshold has.
      [{ guard: { levels: {}, mode: 'strict' } }, 'guard'],
      [{ budget: { thresholds: [], hard: true } }, 'budget'],
      [{ budget: { thresholds: [{ ...session, note: 'x' }] } }, 'budget.thresholds.0'],
      [{ checkpoints: { auto: true, every: 60 } }, 'checkpoints'],
    ];
    for (const [body, detail] of cases) {
      const got = await problemOf(r.send('PATCH', '/api/v1/settings', { body }));
      expect([got.status, got.code], JSON.stringify(body)).toEqual([422, 'invalid-request']);
      if (typeof detail === 'string') expect(got.detail, JSON.stringify(body)).toBe(detail);
      else expect(got.detail, JSON.stringify(body)).toMatch(detail);
    }
    expect(await now()).toEqual(before);
    expect(changes()).toHaveLength(lines);
  });

  it('a change is one line per level with its rule; branches and thresholds by their count, never a name or limit', async () => {
    const mark = changes().length;
    const thresholds = [
      { id: 'oturum', kind: 'sessionTokens', limit: 1_234_567, action: 'stop' },
      { id: 'gun', kind: 'dayCost', limit: 37.5, action: 'warn' },
    ];
    const res = await r.send('PATCH', '/api/v1/settings', {
      body: {
        guard: { levels: { 'E-01': 'stop', 'E-08': 'ask' }, publishBranches: ['release/2026-q4', 'main', 'prod-eu'] },
        budget: { thresholds },
        checkpoints: { auto: true },
      },
    });
    expect(res.status).toBe(200);
    expect(Settings.parse(await res.json())).toEqual({
      outbound: { advisories: false, describe: false, updates: false },
      guard: {
        levels: {
          'E-01': 'stop',
          'E-02': 'explain',
          'E-03': 'explain',
          'E-04': 'explain',
          'E-05': 'ask',
          'E-06': 'explain',
          'E-07': 'explain',
          'E-08': 'ask',
          'E-09': 'ask',
        },
        publishBranches: ['release/2026-q4', 'main', 'prod-eu'],
      },
      budget: { thresholds },
      checkpoints: { auto: true },
    });
    expect(bySetting(changes().slice(mark))).toEqual([
      changed('budget.thresholds', 2),
      changed('checkpoints.auto', true),
      changed('guard.E-01', 'stop'),
      changed('guard.E-08', 'ask'),
      changed('guard.publishBranches', 3),
    ]);

    // Levels merge rule by rule; the same number of thresholds with other limits is still one line.
    const mark2 = changes().length;
    const next = await r.send('PATCH', '/api/v1/settings', {
      body: {
        guard: { levels: { 'E-02': 'off' }, publishBranches: ['release/2027-q1', 'main', 'prod-eu'] },
        budget: {
          thresholds: [
            { id: 'oturum', kind: 'sessionTokens', limit: 7_654_321, action: 'warn' },
            { id: 'gun', kind: 'dayCost', limit: 12.25, action: 'warn' },
          ],
        },
      },
    });
    expect(next.status).toBe(200);
    expect(Settings.parse(await next.json()).guard.levels).toMatchObject({
      'E-01': 'stop',
      'E-02': 'off',
      'E-08': 'ask',
    });
    expect(bySetting(changes().slice(mark2))).toEqual([
      changed('budget.thresholds', 2),
      changed('guard.E-02', 'off'),
      changed('guard.publishBranches', 3),
    ]);

    // The threshold list is replaced whole; the same values again change nothing and write no line.
    const one = [{ id: 'proje', kind: 'projectTokens', limit: 30_000_000, action: 'warn', projectId: P }];
    const mark3 = changes().length;
    const whole = await r.send('PATCH', '/api/v1/settings', { body: { budget: { thresholds: one } } });
    expect(Settings.parse(await whole.json()).budget).toEqual({ thresholds: one });
    expect(changes().slice(mark3)).toEqual([changed('budget.thresholds', 1)]);
    const same = await r.send('PATCH', '/api/v1/settings', {
      body: { budget: { thresholds: one }, guard: { levels: { 'E-02': 'off' } } },
    });
    expect(same.status).toBe(200);
    expect(changes()).toHaveLength(mark3 + 1);

    // Each line holds its key and value only; no branch name, threshold id or limit went into the log.
    for (const line of changes().slice(mark))
      expect(Object.keys(line).sort()).toEqual(['level', 'msg', 'setting', 'value']);
    const logged = JSON.stringify(r.log);
    for (const kept of ['release/2026-q4', 'release/2027-q1', 'prod-eu', '1234567', '7654321', '37.5', '12.25'])
      expect(logged).not.toContain(kept);
    expect(logged).not.toContain('30000000');
    expect(logged).not.toContain('3e7');
    const ours = JSON.stringify(changes().slice(mark));
    for (const id of ['oturum', 'gun', 'proje']) expect(ours).not.toContain(id);
  });
});
