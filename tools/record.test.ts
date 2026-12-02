// group: BRM-SIR, BRM-KANCA
// Recording tool (docs/19 §6, tools/record.md). Cleaning, shapes and comparison run on
// hand-written lines with a made-up login; the recorder writes to a temporary file only,
// never to fixtures/private.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { brand } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { root } from './lib.ts';
import { readCleaned, readLines, recorderApp } from './record.ts';
import {
  compareShapes,
  formatSettings,
  LISTENED_HOOKS,
  mergeShapes,
  type RecordLine,
  recordingSettings,
  scrubContext,
  scrubLines,
  scrubText,
  shapeLines,
  shapeOf,
  TOKEN_PLACEHOLDER,
} from './record-lib.ts';

const HOOKS = '/ingest/claude-code/hooks';
const LOGS = '/ingest/otlp/v1/logs';
const METRICS = '/ingest/otlp/v1/metrics';
const STATUS = '/ingest/claude-code/statusline';
const USER = 'kerem';
const JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefgh12345678';

const at = (endpoint: string, body: unknown, ts = 0): RecordLine => ({ ts, endpoint, body });
const attr = (key: string, value: Record<string, unknown>) => ({ key, value });

const hook = {
  hook_event_name: 'PreToolUse',
  session_id: 's1',
  cwd: 'C:\\Users\\Kerem\\Desktop\\gizli-proje',
  transcript_path: 'C:\\Users\\Kerem\\.claude\\projects\\C--Users-Kerem-Desktop-gizli-proje\\s1.jsonl',
  tool_name: 'Bash',
  tool_input: {
    command: `curl -H "Authorization: Bearer ${JWT}" https://example.test`,
    description: 'kerem@example.org adresine Kerembe ve Genesis notunu yolla',
  },
};
const otlp = {
  resourceLogs: [
    {
      resource: {
        attributes: [attr('host.name', { stringValue: 'KEREM-PC' }), attr('service.name', { stringValue: 'cli' })],
      },
      scopeLogs: [
        {
          logRecords: [
            {
              timeUnixNano: '1795176000000000000',
              body: { stringValue: 'claude_code.api_request' },
              attributes: [
                attr('event.name', { stringValue: 'api_request' }),
                attr('user.email', { stringValue: 'someone@corp.example' }),
                attr('user.account_uuid', { stringValue: 'acc-0b5c' }),
                attr('organization.id', { stringValue: 'org-123' }),
                attr('cost_usd', { doubleValue: 0.0123 }),
                attr('input_tokens', { intValue: '12' }),
              ],
            },
          ],
        },
      ],
    },
  ],
};
const status = {
  workspace: { current_dir: '/home/kerem/kod/ikinci', project_dir: '/home/kerem/kod/ikinci' },
  dirs: { 'gizli-proje': true },
  cost: { total_cost_usd: 0.5 },
};
const RAW: RecordLine[] = [at(HOOKS, hook, 1), at(LOGS, otlp, 2), at(STATUS, status, 3)];

describe('[BRM-SIR] cleaning a recording', () => {
  it('collects project folder names from cwd, current_dir and project_dir once each', () => {
    const lines = [...RAW, at(HOOKS, { cwd: '/x/ab' }), at(HOOKS, { cwd: '' })];
    expect(scrubContext(lines, USER)).toEqual({ user: USER, projects: ['gizli-proje', 'ikinci'] });
    expect(scrubContext([])).toEqual({ projects: [] });
  });

  it('replaces the login at the start of a word with its suffix, in any case', () => {
    const ctx = { user: USER, projects: [] };
    expect(scrubText('C:\\Users\\Kerem\\x /home/kerem/y C--Users-KEREM-z', ctx)).toBe(
      'C:\\Users\\demo\\x /home/demo/y C--Users-demo-z',
    );
    expect(scrubText('Kerembe Kerem’in keremler kerem2', ctx)).toBe('demo demo’in demo demo2');
    // inside another word it is not the login
    expect(scrubText('Akerem Genesis', { user: 'enes', projects: [] })).toBe('Akerem Genesis');
  });

  it('hides project names, e-mails, personal telemetry attributes and secrets', () => {
    const [h, o, s] = scrubLines(RAW, scrubContext(RAW, USER));
    expect(h).toEqual({
      ts: 1,
      endpoint: HOOKS,
      body: expect.objectContaining({
        cwd: 'C:\\Users\\demo\\Desktop\\proje1',
        transcript_path: 'C:\\Users\\demo\\.claude\\projects\\C--Users-demo-Desktop-proje1\\s1.jsonl',
        tool_input: {
          command: expect.stringContaining('curl -H'),
          description: 'demo@example.com adresine demo ve Genesis notunu yolla',
        },
      }),
    });
    const logs = o?.body as typeof otlp | undefined;
    const record = logs?.resourceLogs[0]?.scopeLogs[0]?.logRecords[0];
    expect(record?.attributes).toEqual([
      attr('event.name', { stringValue: 'api_request' }),
      attr('user.email', { stringValue: 'demo-user.email' }),
      attr('user.account_uuid', { stringValue: 'demo-user.account_uuid' }),
      attr('organization.id', { stringValue: 'demo-organization.id' }),
      attr('cost_usd', { doubleValue: 0.0123 }),
      attr('input_tokens', { intValue: '12' }),
    ]);
    expect(logs?.resourceLogs[0]?.resource.attributes[0]).toEqual(attr('host.name', { stringValue: 'demo-host.name' }));
    expect(s?.body).toEqual({
      workspace: { current_dir: '/home/demo/kod/proje2', project_dir: '/home/demo/kod/proje2' },
      dirs: { proje1: true },
      cost: { total_cost_usd: 0.5 },
    });
  });

  it('keeps only the length of typed, written and printed text', () => {
    const line = at(HOOKS, {
      hook_event_name: 'PostToolUse',
      prompt: 'Kerem: şifrem hunter2',
      tool_input: { file_path: '/Users/kerem/a.txt', content: 'gizli içerik' },
      tool_response: { stdout: 'satır 1\nsatır 2', stderr: '', file: { content: 'abc' } },
    });
    const [c] = scrubLines([line], { user: USER, projects: [] });
    expect(c?.body).toEqual({
      hook_event_name: 'PostToolUse',
      prompt: '<21 karakter>',
      tool_input: { file_path: '/Users/demo/a.txt', content: '<12 karakter>' },
      tool_response: { stdout: '<15 karakter>', stderr: '<0 karakter>', file: { content: '<3 karakter>' } },
    });
  });

  it('leaves nothing personal or secret anywhere in the cleaned lines', () => {
    const text = JSON.stringify(scrubLines(RAW, scrubContext(RAW, USER)));
    for (const s of [JWT.slice(0, 20), 'gizli-proje', 'ikinci', 'someone@corp', 'kerem@', 'org-123', 'acc-0b5c']) {
      expect(text).not.toContain(s);
    }
    expect(text).not.toMatch(/\bkerem\b/i);
  });

  it('reads a raw file, skips broken lines and cleans in memory', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'record-read-'));
    try {
      const file = path.join(dir, 'raw.jsonl');
      writeFileSync(file, `${JSON.stringify(RAW[0])}\n{broken\n\n${JSON.stringify(RAW[2])}\n`);
      expect(readLines(file)).toHaveLength(2);
      const [hookLine, statusLine] = readCleaned(file, USER);
      expect(hookLine?.body).toMatchObject({
        cwd: 'C:\\Users\\demo\\Desktop\\proje1',
        tool_input: { description: 'demo@example.com adresine demo ve Genesis notunu yolla' },
      });
      expect(statusLine?.body).toEqual({
        workspace: { current_dir: '/home/demo/kod/proje2', project_dir: '/home/demo/kod/proje2' },
        dirs: { proje1: true },
        cost: { total_cost_usd: 0.5 },
      });
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('[BRM-KANCA] shapes', () => {
  it('reduces values to their types and merges array items', () => {
    expect(shapeOf({ b: 1, a: 'x', c: [1, 2.5], d: [], e: null, f: true, g: [{ x: 1 }, { y: 'z' }] })).toEqual({
      a: 'string',
      b: 'integer',
      c: { '[]': 'integer|number' },
      d: { '[]': 'empty' },
      e: 'null',
      f: 'boolean',
      g: { '[]': { x: 'integer', y: 'string' } },
    });
    expect(mergeShapes({ a: 'string' }, 'null')).toBe('null|object');
    expect(mergeShapes('empty', 'string')).toBe('string');
    expect(mergeShapes({ a: 'string' }, { a: 'null', b: 'integer' })).toEqual({ a: 'null|string', b: 'integer' });
  });

  it('groups hooks by event, telemetry by event name and keeps no value (as the tool does, after cleaning)', () => {
    const cleaned = scrubLines(RAW, scrubContext(RAW, USER));
    const shapes = shapeLines([...cleaned, at(METRICS, { resourceMetrics: [] }), at(HOOKS, { x: 1 })]);
    expect(Object.keys(shapes)).toEqual([
      'hooks:(unnamed)',
      'hooks:PreToolUse',
      'other:/ingest/otlp/v1/metrics',
      'otlp:api_request',
      'otlp:resource',
      'statusline',
    ]);
    expect(shapes.statusline).toMatchObject({ dirs: { proje1: 'boolean' } });
    expect(shapes['otlp:api_request']).toEqual({
      attributes: {
        'event.name': 'stringValue',
        'user.email': 'stringValue',
        'user.account_uuid': 'stringValue',
        'organization.id': 'stringValue',
        cost_usd: 'doubleValue',
        input_tokens: 'intValue',
      },
      record: { body: { stringValue: 'string' }, timeUnixNano: 'string' },
    });
    expect(shapes['otlp:resource']).toEqual({ 'host.name': 'stringValue', 'service.name': 'stringValue' });
    expect(shapes['hooks:PreToolUse']).toMatchObject({ tool_input: { command: 'string', description: 'string' } });
    const text = JSON.stringify(shapes);
    for (const s of ['curl', 'gizli', 'kerem', 'Kerem', 'someone', '0.0123', 'claude_code.api_request']) {
      expect(text).not.toContain(s);
    }
  });

  it('a key that is not a field name, a nameless record and an odd path show as placeholders', () => {
    const shapes = shapeLines([
      at(HOOKS, { hook_event_name: 'Kerem ne dedi?', answers: { 'Hangi veritabanı kullanılsın?': 'Postgres', ok: 1 } }),
      at(LOGS, {
        resourceLogs: [
          {
            scopeLogs: [
              {
                logRecords: [
                  { body: { stringValue: 'parola sızdı' }, attributes: [attr('soru metni?', { stringValue: 'x' })] },
                ],
              },
            ],
          },
        ],
      }),
      at('/ingest/../özel yol', { a: 1 }),
    ]);
    expect(shapes).toEqual({
      'hooks:<anahtar>': { answers: { '<anahtar>': 'string', ok: 'integer' }, hook_event_name: 'string' },
      'otlp:resource': {},
      'otlp:(unnamed)': { attributes: { '<anahtar>': 'stringValue' }, record: { body: { stringValue: 'string' } } },
      'other:<yol>': { a: 'integer' },
    });
    const text = JSON.stringify(shapes);
    for (const word of ['Kerem', 'Hangi', 'Postgres', 'parola', 'soru', 'özel']) expect(text).not.toContain(word);
  });

  it('lists added, missing and changed fields and one-sided events', () => {
    const recorded = {
      'hooks:Stop': { a: 'string', b: 'integer', d: 'null', n: { x: 'string' } },
      'hooks:New': { z: 'string' },
    };
    const fixtures = {
      'hooks:Stop': { a: 'string', b: 'string', c: 'boolean', n: { x: 'string' } },
      'hooks:Old': { y: 'string' },
    };
    expect(compareShapes(recorded, fixtures)).toEqual({
      added: ['hooks:Stop.d: null'],
      missing: ['hooks:Stop.c: boolean'],
      changed: ['hooks:Stop.b: string -> integer'],
      groupsOnlyRecorded: ['hooks:New'],
      groupsOnlyFixtures: ['hooks:Old'],
    });
    expect(compareShapes(recorded, recorded)).toEqual({
      added: [],
      missing: [],
      changed: [],
      groupsOnlyRecorded: [],
      groupsOnlyFixtures: [],
    });
  });
});

describe('[BRM-KANCA] recorder', () => {
  const TOKEN = 'a'.repeat(64);
  const PORT = 47318;
  let dir: string;
  let out: string;
  let app: ReturnType<typeof recorderApp>;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'record-app-'));
    out = path.join(dir, 'rec.jsonl');
    app = recorderApp({ token: TOKEN, port: () => PORT, out, now: () => 1000 });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));

  const post = (p: string, body: string, headers: Record<string, string> = {}) =>
    app.request(`http://127.0.0.1:${PORT}${p}`, {
      method: 'POST',
      body,
      headers: {
        host: `127.0.0.1:${PORT}`,
        authorization: `Bearer ${TOKEN}`,
        'content-type': 'application/json',
        ...headers,
      },
    });
  const written = () => (existsSync(out) ? readLines(out) : []);

  it('answers like the engine and appends each body with time and endpoint', async () => {
    const h = await post(HOOKS, JSON.stringify({ hook_event_name: 'Stop' }));
    expect([h.status, await h.text()]).toEqual([204, '']);
    const l = await post(LOGS, JSON.stringify(otlp));
    expect([l.status, await l.json()]).toEqual([200, {}]);
    const m = await post(METRICS, '{}');
    expect([m.status, await m.json()]).toEqual([200, {}]);
    const s = await post(STATUS, JSON.stringify(status));
    expect(s.status).toBe(204);
    expect(written()).toEqual([
      { ts: 1000, endpoint: HOOKS, contentType: 'application/json', body: { hook_event_name: 'Stop' } },
      { ts: 1000, endpoint: LOGS, contentType: 'application/json', body: otlp },
      { ts: 1000, endpoint: METRICS, contentType: 'application/json', body: {} },
      { ts: 1000, endpoint: STATUS, contentType: 'application/json', body: status },
    ]);
  });

  it('keeps a body that is not JSON as text', async () => {
    await post(HOOKS, '{"broken', {});
    await post(HOOKS, 'plain', { 'content-type': 'text/plain' });
    expect(written().map((l) => l.body)).toEqual(['{"broken', 'plain']);
  });

  it('refuses a missing token, a foreign host and a foreign origin, and writes nothing', async () => {
    expect((await post(HOOKS, '{}', { authorization: '' })).status).toBe(401);
    expect((await post(HOOKS, '{}', { host: `evil.test:${PORT}` })).status).toBe(403);
    expect((await post(HOOKS, '{}', { origin: 'https://evil.test' })).status).toBe(403);
    expect(written()).toEqual([]);
  });
});

describe('[BRM-KANCA] settings block in tools/record.md', () => {
  const settings = recordingSettings(brand.defaultPort, brand.envPrefix) as {
    env: Record<string, string>;
    hooks: Record<string, Array<{ matcher?: string; hooks: Array<Record<string, unknown>> }>>;
  };
  const tokenVar = `${brand.envPrefix}TOKEN`;

  const fenced = (file: string, marker: string): string => {
    const text = readFileSync(path.join(root, file), 'utf8');
    const open = text.indexOf('```json\n', text.indexOf(marker));
    return text.slice(open + 8, text.indexOf('\n```', open + 8));
  };

  it('listens to exactly the events in the docs/06 §2.3 table, in its order', () => {
    const doc = readFileSync(path.join(root, 'docs', '06-claude-code-baglantisi.md'), 'utf8');
    const table = doc.slice(doc.indexOf('### 2.3'), doc.indexOf('Dinlenmeyenler'));
    const names = table
      .split('\n')
      .filter((l) => l.startsWith('| `'))
      .flatMap((l) => [...(l.split('|')[1] ?? '').matchAll(/`(\w+)`/g)].map((m) => m[1]));
    expect(names).toEqual([...LISTENED_HOOKS]);
    expect(Object.keys(settings.hooks)).toEqual([...LISTENED_HOOKS]);
  });

  it('the guide shows exactly what --settings prints, and it is valid JSON', () => {
    const block = fenced('tools/record.md', '<!-- record-settings -->');
    expect(block).toBe(formatSettings(settings));
    expect(JSON.parse(block)).toEqual(settings);
  });

  it('matches the handler of docs/06 §2.1 and the variables of docs/06 §3.1', () => {
    const doc = 'docs/06-claude-code-baglantisi.md';
    const hooks = JSON.parse(fenced(doc, '### 2.1')) as { hooks: { PreToolUse: unknown } };
    expect(settings.hooks.PreToolUse).toEqual(hooks.hooks.PreToolUse);
    const env = JSON.parse(fenced(doc, '### 3.1').replaceAll('<belirteç>', TOKEN_PLACEHOLDER)) as { env: unknown };
    expect(settings.env).toEqual(env.env);
  });

  it('every handler is a 2 s local http hook that cannot block, and only tool events take a matcher', () => {
    for (const [event, groups] of Object.entries(settings.hooks)) {
      expect(groups).toHaveLength(1);
      const tool = ['PreToolUse', 'PostToolUse', 'PostToolUseFailure', 'PermissionRequest'].includes(event);
      expect(groups[0]?.matcher).toBe(tool ? '*' : undefined);
      expect(groups[0]?.hooks).toEqual([
        {
          type: 'http',
          url: `http://127.0.0.1:${brand.defaultPort}/ingest/claude-code/hooks`,
          timeout: 2,
          headers: { Authorization: `Bearer $${tokenVar}` },
          allowedEnvVars: [tokenVar],
        },
      ]);
    }
    expect(JSON.stringify(settings)).not.toMatch(/onFailure|0\.0\.0\.0|OTEL_LOG_|asUser/);
    expect(settings.env[tokenVar]).toBe(TOKEN_PLACEHOLDER);
    expect(settings.env.OTEL_METRICS_EXPORTER).toBe('none');
  });
});
