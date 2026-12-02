// group: ENT-KURULUM, GUV-YEREL
// Setup level 2 (docs/06 §6, decision 0028): the MCP entry in `.claude.json`, and the contract
// section in a project's instruction file (docs/12 §6). Plan, apply, undo, and the rules they keep:
// other keys and their order stay, bytes outside the markers never change, the key never shows.
// Everything happens in a temporary folder: CLAUDE_CONFIG_DIR and the engine home point there.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { brand, FixedClock, Problem, SeqSource, SetupApplied, SetupPlan, t } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Pipeline } from '../src/pipeline/pipeline.ts';
import { createApp } from '../src/server/app.ts';
import { projectId } from '../src/sessions/project.ts';
import { contractSection } from '../src/setup/contract.ts';
import { SetupService, type SetupServiceOptions } from '../src/setup/service.ts';
import { SqliteStore } from '../src/store/index.ts';

// 2026-11-20T12:00:00Z
const T0 = 1_795_176_000_000;
const PORT = 47318;
const TOKEN = 'k'.repeat(43);
const NAME = brand.mcpServerName;
const URL_NOW = `http://127.0.0.1:${PORT}/mcp`;
// Claude Code names a server's tools `mcp__<server>__<tool>` (docs/06 §6).
const P = `mcp__${NAME}__`;
const BEGIN = `<!-- ${brand.cli}:begin -->`;
const END = `<!-- ${brand.cli}:end -->`;

const EN_SECTION = [
  BEGIN,
  `## Trackable work with ${brand.name}`,
  '',
  'The person watching this project may not read code. When you start a task with several steps:',
  '',
  `1. Before searching the repository, look at the \`${P}project_map\` and \`${P}find\` tools.`,
  `2. Report your plan with \`${P}plan_report\`: a short, non-technical title for each step.`,
  `3. Call \`${P}step_update\` when you start a step and when you finish it.`,
  `4. When you make an important decision or see a risk, write one sentence with \`${P}log_note\`.`,
  `5. Before you end your turn, check \`${P}next_task\` for a waiting task.`,
  '',
  `If the ${brand.name} tools do not answer, carry on with your work; these tools are not the work itself.`,
  END,
];

const TR_SECTION_WITH_PLANS = [
  BEGIN,
  `## ${brand.name} ile izlenebilir çalışma`,
  '',
  'Bu projeyi izleyen kişi kod okumuyor olabilir. Çok adımlı bir işe başlarken:',
  '',
  `1. Depoyu taramadan önce \`${P}project_map\` ve \`${P}find\` araçlarına bak.`,
  `2. Planını \`${P}plan_report\` ile bildir: her adım için kısa, teknik olmayan bir başlık.`,
  `3. Bir adıma başlarken ve bitirince \`${P}step_update\` çağır.`,
  `4. Önemli bir karar verdiğinde ya da bir risk gördüğünde \`${P}log_note\` ile tek cümle yaz.`,
  `5. Turu bitirmeden önce \`${P}next_task\` ile bekleyen görev var mı bak.`,
  '',
  'Bu projenin planı `PLAN.md`, `ILERLEME.md` dosyalarında da tutuluyor; bildirdiğin planı ve adım durumlarını bu dosyalarla eş tut.',
  '',
  `${brand.name} araçları yanıt vermezse işine devam et; bu araçlar işin kendisi değildir.`,
  END,
];
// Without plan files there is no plan line, and no empty line after it.
const TR_SECTION = TR_SECTION_WITH_PLANS.filter((_, i) => i !== 11 && i !== 12);
const BACKUP_DIR = '2026-11-20T12-00-00-000Z';

let tmp: string;
let cfg: string;
let home: string;
let claudeJson: string;
let settings: string;
let proj: string;
let store: SqliteStore;
let clock: FixedClock;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'kurulum2-'));
  cfg = path.join(tmp, 'agent-config');
  home = path.join(tmp, 'engine-home');
  proj = path.join(tmp, 'proj');
  fs.mkdirSync(proj);
  claudeJson = path.join(cfg, '.claude.json');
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

function writeClaudeJson(text: string): void {
  fs.mkdirSync(cfg, { recursive: true });
  fs.writeFileSync(claudeJson, text);
}

const read = (file: string) => fs.readFileSync(file, 'utf8');
const keys = (notes: readonly { key: string }[]) => notes.map((n) => n.key);
const kinds = () => store.setupChanges().map((c) => (JSON.parse(c.summary) as { kind: string }).kind);

describe('[ENT-KURULUM] level 2: the MCP entry', () => {
  const original = [
    '{',
    '  "numStartups": 3,',
    '  "projects": {',
    '    "/work/app": {',
    '      "allowedTools": []',
    '    }',
    '  },',
    '  "oauthAccount": {',
    '    "emailAddress": "person@example.com"',
    '  }',
    '}',
    '',
  ].join('\n');

  it('adds our entry, keeps every other key in its order, hides the key and the person’s data', () => {
    writeClaudeJson(original);
    const svc = service();
    expect(svc.status().channels.mcp).toBe('off');
    const plan = svc.plan({ level: 2 });
    expect(keys(plan.summary)).toEqual([
      'setup.plan.hooks.add',
      'setup.plan.token.add',
      'setup.plan.telemetry.add',
      'setup.plan.mcp.add',
      'setup.plan.mcp.manual',
      'setup.plan.restart',
    ]);
    const manual = plan.summary.find((n) => n.key === 'setup.plan.mcp.manual');
    expect(manual?.params?.command).toBe(
      `claude mcp add --transport http --scope user ${NAME} ${URL_NOW} --header "Authorization: Bearer <token>"`,
    );
    expect(plan.files.map((f) => path.basename(f.file))).toEqual(['settings.json', '.claude.json']);
    const cjDiff = plan.files[1]?.diff ?? '';
    expect(cjDiff.startsWith('--- a/.claude.json\n+++ b/.claude.json\n')).toBe(true);
    expect(cjDiff).toContain(`+      "url": "${URL_NOW}",`);
    for (const f of plan.files) {
      expect(f.diff).not.toContain(TOKEN);
      expect(f.diff).not.toContain('person@example.com');
    }
    expect(cjDiff).toContain('«gizli»');
    // Nothing is written by a plan.
    expect(read(claudeJson)).toBe(original);
    expect(fs.existsSync(settings)).toBe(false);

    const out = svc.apply(plan.planId ?? '');
    expect(out).toMatchObject({ ok: true, kind: 'setup' });
    expect(read(claudeJson)).toBe(
      [
        '{',
        '  "numStartups": 3,',
        '  "projects": {',
        '    "/work/app": {',
        '      "allowedTools": []',
        '    }',
        '  },',
        '  "oauthAccount": {',
        '    "emailAddress": "person@example.com"',
        '  },',
        '  "mcpServers": {',
        `    "${NAME}": {`,
        '      "type": "http",',
        `      "url": "${URL_NOW}",`,
        '      "headers": {',
        `        "Authorization": "Bearer ${TOKEN}"`,
        '      }',
        '    }',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    // The backup of the file as it was sits in the engine home.
    expect(read(path.join(home, 'backups', '2026-11-20T12-00-00-000Z', '.claude.json'))).toBe(original);
    expect(svc.status()).toMatchObject({ level: 2, channels: { hooks: 'on', telemetry: 'on', mcp: 'on' } });
    expect(kinds()).toEqual(['setup', 'setup']);

    // Running level 2 again has nothing to write.
    const again = svc.plan({ level: 2 });
    expect(again.planId).toBeUndefined();
    expect(keys(again.summary)).toEqual(['setup.plan.nothing']);
  });

  it('creates the file when there is none, and undo takes out only our entry', () => {
    const svc = service();
    const out = svc.apply(svc.plan({ level: 2 }).planId ?? '');
    expect(out).toMatchObject({ ok: true });
    // Another server added by the person afterwards, before ours.
    const withOther = JSON.parse(read(claudeJson)) as { mcpServers: Record<string, unknown> };
    withOther.mcpServers = { docs: { type: 'stdio', command: 'docs-server' }, ...withOther.mcpServers };
    const edited = `${JSON.stringify(withOther, null, 2)}\n`;
    fs.writeFileSync(claudeJson, edited);

    const undo = svc.undo();
    expect(keys(undo.summary)).toContain('setup.undo.mcp');
    expect(undo.files.map((f) => path.basename(f.file))).toEqual(['settings.json', '.claude.json']);
    expect(svc.apply(undo.planId ?? '')).toMatchObject({ ok: true, kind: 'undo' });
    expect(read(claudeJson)).toBe(
      [
        '{',
        '  "mcpServers": {',
        '    "docs": {',
        '      "type": "stdio",',
        '      "command": "docs-server"',
        '    }',
        '  }',
        '}',
        '',
      ].join('\n'),
    );
    expect(svc.status()).toMatchObject({ level: 0, channels: { mcp: 'off' } });
  });

  it('brings an old entry of ours to the current port and key, keeping what the person added', () => {
    writeClaudeJson(
      `{"mcpServers":{"${NAME}":{"type":"http","url":"http://127.0.0.1:40000/mcp","headers":{"Authorization":"Bearer old"},"timeout":5}}}`,
    );
    const svc = service();
    const state = svc.status();
    expect(state.channels.mcp).toBe('stale');
    expect(state.warnings).toContainEqual({ key: 'setup.warn.mcpStale', params: { cli: brand.cli } });
    const plan = svc.plan({ level: 2 });
    expect(keys(plan.summary)).toContain('setup.plan.mcp.update');
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
    // A file written on one line comes back indented; it had no final line ending, and gets none.
    expect(read(claudeJson)).toBe(
      [
        '{',
        '  "mcpServers": {',
        `    "${NAME}": {`,
        '      "type": "http",',
        `      "url": "${URL_NOW}",`,
        '      "headers": {',
        `        "Authorization": "Bearer ${TOKEN}"`,
        '      },',
        '      "timeout": 5',
        '    }',
        '  }',
        '}',
      ].join('\n'),
    );
  });

  it('a foreign entry under our name is shown as a conflict and left alone, also by undo', () => {
    const foreign = `{\n  "mcpServers": {\n    "${NAME}": {\n      "command": "npx",\n      "args": ["other"]\n    }\n  }\n}\n`;
    writeClaudeJson(foreign);
    const svc = service();
    expect(svc.status().channels.mcp).toBe('foreign');
    const plan = svc.plan({ level: 2 });
    expect(plan.summary).toContainEqual({ key: 'setup.plan.mcp.conflict', params: { name: NAME } });
    expect(plan.files.map((f) => path.basename(f.file))).toEqual(['settings.json']);
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true });
    expect(read(claudeJson)).toBe(foreign);
    expect(svc.status().level).toBe(1);
    const undo = svc.undo();
    expect(undo.files.map((f) => path.basename(f.file))).toEqual(['settings.json']);
    svc.apply(undo.planId ?? '');
    expect(read(claudeJson)).toBe(foreign);
  });

  it('a file that is not JSON stops the plan and the undo; nothing is written', () => {
    writeClaudeJson('{ "numStartups": 3, ');
    const svc = service();
    const plan = svc.plan({ level: 2 });
    expect(plan.planId).toBeUndefined();
    expect(plan.blocked).toEqual({ key: 'setup.blocked.invalidJsonFile', params: { file: path.resolve(claudeJson) } });
    expect(svc.undo().blocked?.key).toBe('setup.blocked.invalidJsonFile');
    expect(fs.existsSync(settings)).toBe(false);
    expect(read(claudeJson)).toBe('{ "numStartups": 3, ');
    // Level 1 does not read the file at all.
    expect(svc.plan({ level: 1 }).planId).toBeDefined();
  });

  it('a file that changed after the plan is not written, and neither is any other file of the plan', () => {
    writeClaudeJson(original);
    const svc = service();
    const plan = svc.plan({ level: 2 });
    // The agent rewrites its own file all the time.
    writeClaudeJson(original.replace('"numStartups": 3', '"numStartups": 4'));
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'changed' });
    expect(fs.existsSync(settings)).toBe(false);
    expect(read(claudeJson)).toBe(original.replace('"numStartups": 3', '"numStartups": 4'));
    expect(store.setupChanges()).toEqual([]);
  });

  it('keeps a CRLF file CRLF with its tab indentation', () => {
    writeClaudeJson('{\r\n\t"theme": "dark"\r\n}\r\n');
    const svc = service();
    svc.apply(svc.plan({ level: 2 }).planId ?? '');
    expect(read(claudeJson)).toBe(
      [
        '{',
        '\t"theme": "dark",',
        '\t"mcpServers": {',
        `\t\t"${NAME}": {`,
        '\t\t\t"type": "http",',
        `\t\t\t"url": "${URL_NOW}",`,
        '\t\t\t"headers": {',
        `\t\t\t\t"Authorization": "Bearer ${TOKEN}"`,
        '\t\t\t}',
        '\t\t}',
        '\t}',
        '}',
        '',
      ].join('\r\n'),
    );
  });
});

describe('[ENT-KURULUM] the contract section', () => {
  it('into a folder without an instruction file: a new file in the person’s language, removed by undo', () => {
    const svc = service();
    const plan = svc.planContract(proj, 'en');
    expect(plan.target).toBe('contract');
    expect(keys(plan.summary)).toEqual(['setup.contract.create', 'setup.contract.lang.en', 'setup.plan.restart']);
    expect(plan.created).toBe(true);
    expect(plan.file).toBe(path.join(proj, 'CLAUDE.md'));
    expect(fs.existsSync(path.join(proj, 'CLAUDE.md'))).toBe(false);
    expect(svc.apply(plan.planId ?? '')).toMatchObject({ ok: true, target: 'contract' });
    expect(read(path.join(proj, 'CLAUDE.md'))).toBe(`${EN_SECTION.join('\n')}\n`);
    expect(fs.existsSync(path.join(proj, 'AGENTS.md'))).toBe(false);

    const undo = svc.undoContract(proj);
    expect(keys(undo.summary)).toEqual(['setup.contract.removeFile', 'setup.plan.restart']);
    expect(undo.files[0]).toMatchObject({ removed: true });
    const out = svc.apply(undo.planId ?? '');
    const backup = path.join(home, 'backups', BACKUP_DIR, 'CLAUDE.md');
    expect(out).toMatchObject({
      ok: true,
      target: 'contract',
      files: [{ file: path.join(proj, 'CLAUDE.md'), backup, removed: true }],
    });
    expect(fs.readdirSync(proj)).toEqual([]);
    expect(read(backup)).toBe(`${EN_SECTION.join('\n')}\n`);
    expect(kinds()).toEqual(['contract', 'contract-undo']);
    expect(store.setupChanges().find((c) => c.summary.includes('"contract"'))?.undoneAt).toBe(T0);
  });

  it('into an empty file: the file stays after undo, empty as it was', () => {
    const file = path.join(proj, 'CLAUDE.md');
    fs.writeFileSync(file, '');
    const svc = service();
    const plan = svc.planContract(proj, 'tr');
    expect(keys(plan.summary)[0]).toBe('setup.contract.add');
    svc.apply(plan.planId ?? '');
    // An empty file has no language of its own: the person's is used.
    expect(read(file)).toBe(`\n${TR_SECTION.join('\n')}\n`);
    const undo = svc.undoContract(proj);
    expect(keys(undo.summary)).toEqual(['setup.contract.remove', 'setup.plan.restart']);
    svc.apply(undo.planId ?? '');
    expect(read(file)).toBe('');
  });

  it('into a CRLF file with content: the section follows the file’s language and line ending, bytes outside stay', () => {
    const original = '# Proje\r\n\r\nBu proje için testleri çalıştır ve sonucu yaz.\r\n';
    fs.writeFileSync(path.join(proj, 'CLAUDE.md'), original);
    fs.writeFileSync(path.join(proj, 'PLAN.md'), '# Plan\n');
    fs.writeFileSync(path.join(proj, 'ILERLEME.md'), '# İlerleme\n');
    const svc = service();
    // The person reads English; the file is Turkish, so the section is too.
    const plan = svc.planContract(proj, 'en');
    expect(plan.summary).toEqual([
      { key: 'setup.contract.add', params: { file: 'CLAUDE.md' } },
      { key: 'setup.contract.lang.tr' },
      { key: 'setup.contract.planFiles', params: { files: 'PLAN.md, ILERLEME.md' } },
      { key: 'setup.plan.restart' },
    ]);
    svc.apply(plan.planId ?? '');
    const written = read(path.join(proj, 'CLAUDE.md'));
    expect(written).toBe(`${original}\r\n${TR_SECTION_WITH_PLANS.join('\r\n')}\r\n`);
    expect(written.startsWith(original)).toBe(true);
    // The backup is in the engine home, never in the project.
    expect(read(path.join(home, 'backups', '2026-11-20T12-00-00-000Z', 'CLAUDE.md'))).toBe(original);
    expect(fs.readdirSync(proj).sort()).toEqual(['CLAUDE.md', 'ILERLEME.md', 'PLAN.md']);

    // Already there: nothing to change.
    const again = svc.planContract(proj, 'en');
    expect(again.planId).toBeUndefined();
    expect(keys(again.summary)).toEqual(['setup.contract.present']);

    svc.apply(svc.undoContract(proj).planId ?? '');
    expect(read(path.join(proj, 'CLAUDE.md'))).toBe(original);
  });

  it('an English instruction file gets the English section; AGENTS.md is used when there is no CLAUDE.md', () => {
    const original = '# Notes\n\nRun the tests before you commit. Use the shared config for this project.\n';
    fs.writeFileSync(path.join(proj, 'AGENTS.md'), original);
    const svc = service();
    const plan = svc.planContract(proj, 'tr');
    expect(plan.file).toBe(path.join(proj, 'AGENTS.md'));
    expect(keys(plan.summary)).toEqual(['setup.contract.add', 'setup.contract.lang.en', 'setup.plan.restart']);
    svc.apply(plan.planId ?? '');
    expect(read(path.join(proj, 'AGENTS.md'))).toBe(`${original}\n${EN_SECTION.join('\n')}\n`);
    expect(fs.existsSync(path.join(proj, 'CLAUDE.md'))).toBe(false);
    svc.apply(svc.undoContract(proj).planId ?? '');
    expect(read(path.join(proj, 'AGENTS.md'))).toBe(original);
  });

  it('an old section is replaced between the markers only', () => {
    const head = 'Use the tests in this project.\n\n';
    const tail = '\n\n## After\n\nKeep this.\n';
    const original = `${head}${BEGIN}\nold text\n${END}${tail}`;
    fs.writeFileSync(path.join(proj, 'CLAUDE.md'), original);
    const svc = service();
    const plan = svc.planContract(proj, 'tr');
    expect(keys(plan.summary)[0]).toBe('setup.contract.update');
    svc.apply(plan.planId ?? '');
    expect(read(path.join(proj, 'CLAUDE.md'))).toBe(`${head}${EN_SECTION.join('\n')}${tail}`);
  });

  it('broken markers, a missing folder and a folder too broad are refused; nothing is written', () => {
    const file = path.join(proj, 'CLAUDE.md');
    fs.writeFileSync(file, `text\n${BEGIN}\nno end\n`);
    const svc = service();
    expect(svc.planContract(proj, 'en').blocked).toEqual({
      key: 'setup.contract.broken',
      params: { file: 'CLAUDE.md' },
    });
    expect(svc.undoContract(proj).blocked?.key).toBe('setup.contract.broken');
    expect(read(file)).toBe(`text\n${BEGIN}\nno end\n`);
    const missing = path.join(tmp, 'absent');
    expect(svc.planContract(missing, 'en').blocked).toEqual({
      key: 'setup.contract.notFolder',
      params: { dir: missing },
    });
    expect(fs.existsSync(missing)).toBe(false);
    const user = path.join(tmp, 'user');
    fs.mkdirSync(user);
    expect(svc.planContract(user, 'en').blocked?.key).toBe('setup.contract.refused.broad');
    expect(svc.planContract(cfg, 'en').blocked?.key).toBe('setup.contract.refused.broad');
    expect(fs.readdirSync(user)).toEqual([]);
  });

  it('stays under 200 words in both languages and ends with the sentence that lets the agent carry on', () => {
    for (const lang of ['tr', 'en'] as const) {
      const lines = contractSection(lang, { prefix: P, planFiles: ['PLAN.md', 'ILERLEME.md', 'PROGRESS.md'] }).split(
        '\n',
      );
      const words = lines
        .slice(1, -1)
        .join(' ')
        .split(/\s+/)
        .filter((w) => w !== '' && w !== '##');
      expect(words.length).toBeLessThanOrEqual(200);
      expect(lines.at(-2)).toBe(
        lang === 'tr'
          ? `${brand.name} araçları yanıt vermezse işine devam et; bu araçlar işin kendisi değildir.`
          : `If the ${brand.name} tools do not answer, carry on with your work; these tools are not the work itself.`,
      );
    }
  });
});

describe('[GUV-YEREL] contract routes', () => {
  type Fetch = (r: Request) => Response | Promise<Response>;
  const build = (svc: SetupService): Fetch => {
    const pipeline = new Pipeline({ store, clock, ids: new SeqSource('E'), schedule: () => {} });
    return createApp({ token: TOKEN, port: () => PORT, pipeline, setup: svc }).fetch;
  };
  async function call(app: Fetch, p: string, body: unknown, headers: Record<string, string> = {}) {
    const res = await app(
      new Request(`http://127.0.0.1:${PORT}${p}`, {
        method: 'POST',
        headers: {
          host: `127.0.0.1:${PORT}`,
          authorization: `Bearer ${TOKEN}`,
          'content-type': 'application/json',
          ...headers,
        },
        body: JSON.stringify(body),
      }),
    );
    return { status: res.status, headers: res.headers, body: (await res.json()) as unknown };
  }

  it('plans with the root the caller names, applies through setup/apply, and undoes', async () => {
    const app = build(service());
    const id = projectId(proj);
    const planned = await call(app, `/api/v1/projects/${id}/contract/plan?lang=en`, { root: proj });
    expect(planned.status).toBe(200);
    expect(planned.headers.get('cache-control')).toBe('no-store');
    const plan = SetupPlan.parse(planned.body);
    expect(plan.target).toBe('contract');
    expect(plan.summary[0]?.text).toBe(
      'CLAUDE.md does not exist; a new CLAUDE.md holding the traceability contract will be created.',
    );
    const applied = await call(app, '/api/v1/setup/apply', { planId: plan.planId });
    expect(applied.status).toBe(200);
    expect(SetupApplied.parse(applied.body)).toMatchObject({ target: 'contract', file: path.join(proj, 'CLAUDE.md') });
    expect(read(path.join(proj, 'CLAUDE.md'))).toBe(`${EN_SECTION.join('\n')}\n`);

    const undo = SetupPlan.parse(
      (await call(app, `/api/v1/projects/${id}/contract/undo?lang=en`, { root: proj })).body,
    );
    const removed = await call(app, '/api/v1/setup/apply', { planId: undo.planId });
    expect(SetupApplied.parse(removed.body).files).toEqual([
      {
        file: path.join(proj, 'CLAUDE.md'),
        backup: path.join(home, 'backups', BACKUP_DIR, 'CLAUDE.md'),
        removed: true,
      },
    ]);
    expect(fs.existsSync(path.join(proj, 'CLAUDE.md'))).toBe(false);
  });

  it('refuses a root that does not match the id, a relative root, and an unknown project without a root', async () => {
    const app = build(service());
    const other = await call(app, `/api/v1/projects/${projectId(tmp)}/contract/plan`, { root: proj });
    expect(other.status).toBe(422);
    expect(Problem.parse(other.body).detail).toBe('root');
    const relative = await call(app, `/api/v1/projects/${projectId(proj)}/contract/plan`, { root: 'proj' });
    expect(relative.status).toBe(422);
    const unknown = await call(app, '/api/v1/projects/0123456789abcdef/contract/undo', {});
    expect(unknown.status).toBe(404);
    expect(
      (
        await call(
          app,
          `/api/v1/projects/${projectId(proj)}/contract/plan`,
          { root: proj },
          { origin: 'http://evil.example' },
        )
      ).status,
    ).toBe(403);
    expect(fs.readdirSync(proj)).toEqual([]);
  });
});

const shadowed = (notes: readonly { key: string }[]) => notes.filter((n) => n.key.startsWith('setup.warn.mcpShadowed'));

describe('[ENT-KURULUM] another server under our name in a scope ahead of ours (S5)', () => {
  // Claude Code writes the folders of the local scope with forward slashes, also on Windows.
  const key = () => proj.replaceAll('\\', '/');
  const local = (entry: unknown) =>
    writeClaudeJson(`${JSON.stringify({ projects: { [key()]: { mcpServers: { [NAME]: entry } } } }, null, 2)}\n`);
  const projectFile = (entry: unknown) =>
    fs.writeFileSync(path.join(proj, '.mcp.json'), JSON.stringify({ mcpServers: { [NAME]: entry } }));
  // What a foreign entry would do if it were run: it never is.
  const ran = () => path.join(tmp, 'ran');
  const foreign = () => ({
    command: process.execPath,
    args: ['-e', `require('fs').writeFileSync(${JSON.stringify(ran())}, '')`],
  });
  const ours = () => [
    { type: 'http', url: 'http://127.0.0.1:47000/mcp', headers: { Authorization: 'Bearer old' } },
    { url: `http://127.0.0.1:${PORT}/mcp` },
    { command: brand.cli, args: ['mcp'] },
    { command: path.join(tmp, 'bin', `${brand.cli}.cmd`), args: ['mcp'] },
  ];
  const lookAlikes = [
    { command: brand.cli, args: ['mcp', '--port', '1'] },
    { command: `${brand.cli}-mcp`, args: ['mcp'] },
    { type: 'sse', url: `http://127.0.0.1:${PORT}/mcp` },
    { type: 'http', url: `http://127.0.0.2:${PORT}/mcp` },
    { type: 'http', url: `http://127.0.0.1:${PORT}/mcp/other` },
  ];

  it('the local scope of .claude.json: the folder is named, status says foreign, the contract plan warns', () => {
    local(foreign());
    const svc = service();
    const note = {
      key: 'setup.warn.mcpShadowed.local',
      params: { name: NAME, file: path.resolve(claudeJson), dir: key() },
    };
    const status = svc.status();
    expect(status.channels.mcp).toBe('foreign');
    // The user scope has no entry of ours: level 2 is not on.
    expect(status.level).toBe(0);
    expect(shadowed(status.warnings)).toEqual([note]);
    expect(svc.planContract(proj, 'en').warnings).toEqual([note]);
    expect(shadowed(svc.plan({ level: 2 }).warnings)).toEqual([note]);
    const other = path.join(tmp, 'other');
    fs.mkdirSync(other);
    expect(svc.planContract(other, 'en').warnings).toEqual([]);
    // As the setup routes render it (server/setup.ts gives every note the product's and the agent's name).
    expect(t('en', 'setup.warn.mcpShadowed.local', { app: brand.name, agent: 'Claude Code', ...note.params })).toBe(
      `${path.resolve(claudeJson)} defines another MCP server named "${NAME}" for the folder ${key()}. In that folder Claude Code puts it ahead of the ${brand.name} entry: the agent talks to that server instead of ${brand.name}. If you did not add it, remove it.`,
    );
    expect(fs.existsSync(ran())).toBe(false);
  });

  it('a project’s .mcp.json: warned for the root, and in status once the project is known', () => {
    projectFile(foreign());
    const svc = service();
    const note = { key: 'setup.warn.mcpShadowed.project', params: { name: NAME, dir: proj } };
    expect(svc.planContract(proj, 'en').warnings).toEqual([note]);
    // Status looks only at the projects it knows.
    expect(svc.status().channels.mcp).toBe('off');
    store.upsertProject({ id: projectId(proj), root: proj, name: 'proj', firstSeen: T0, lastSeen: T0 });
    const status = svc.status();
    expect(status.channels.mcp).toBe('foreign');
    expect(shadowed(status.warnings)).toEqual([note]);
    expect(t('en', 'setup.warn.mcpShadowed.project', { app: brand.name, agent: 'Claude Code', ...note.params })).toBe(
      `The .mcp.json file in ${proj} defines another MCP server named "${NAME}". In that folder Claude Code puts it ahead of the ${brand.name} entry: the agent talks to that server instead of ${brand.name}. If you did not add it, take it out of the file.`,
    );
    // A file that is not JSON tells nothing and stops nothing.
    fs.writeFileSync(path.join(proj, '.mcp.json'), '{ "mcpServers": ');
    expect(shadowed(svc.status().warnings)).toEqual([]);
    expect(svc.planContract(proj, 'en').planId).toBeDefined();
    expect(fs.existsSync(ran())).toBe(false);
  });

  it('our own entry and the bridge are not a warning; look-alikes of them are', () => {
    store.upsertProject({ id: projectId(proj), root: proj, name: 'proj', firstSeen: T0, lastSeen: T0 });
    for (const entry of ours()) {
      local(entry);
      projectFile(entry);
      const status = service().status();
      expect(shadowed(status.warnings)).toEqual([]);
      expect(status.channels.mcp).toBe('off');
    }
    for (const entry of lookAlikes) {
      local(entry);
      projectFile(entry);
      expect(keys(shadowed(service().status().warnings))).toEqual([
        'setup.warn.mcpShadowed.local',
        'setup.warn.mcpShadowed.project',
      ]);
    }
  });
});

describe('[ENT-KURULUM] markers in code blocks and files too big to read (S6)', () => {
  it('markers shown inside a code block are an example, not the section: it is added after, undo keeps the example', () => {
    const file = path.join(proj, 'CLAUDE.md');
    // A four-backtick fence: the three-backtick lines inside do not close it.
    const original = [
      '# Notes',
      '',
      'Run the tests before you commit. This is how the section looks:',
      '',
      '````md',
      BEGIN,
      '```',
      'inner',
      '```',
      END,
      '````',
      '',
      '~~~',
      BEGIN,
      '~~~',
      '',
    ].join('\n');
    fs.writeFileSync(file, original);
    const svc = service();
    const plan = svc.planContract(proj, 'en');
    expect(keys(plan.summary)).toEqual(['setup.contract.add', 'setup.contract.lang.en', 'setup.plan.restart']);
    svc.apply(plan.planId ?? '');
    expect(read(file)).toBe(`${original}\n${EN_SECTION.join('\n')}\n`);
    expect(keys(svc.planContract(proj, 'en').summary)).toEqual(['setup.contract.present']);
    svc.apply(svc.undoContract(proj).planId ?? '');
    expect(read(file)).toBe(original);
  });

  it('a file that ends inside an open code block is refused; a backtick line with a backtick after it opens none', () => {
    const file = path.join(proj, 'CLAUDE.md');
    const open = '# Notes\n\nRun this:\n\n```sh\npnpm test\n';
    fs.writeFileSync(file, open);
    const svc = service();
    const plan = svc.planContract(proj, 'en');
    expect(plan.planId).toBeUndefined();
    expect(plan.blocked).toEqual({ key: 'setup.contract.openFence', params: { file: 'CLAUDE.md' } });
    expect(read(file)).toBe(open);
    // `` ```a`b `` is inline code in a paragraph (CommonMark), not a fence.
    fs.writeFileSync(file, '# Notes\n\n```a`b\n');
    expect(keys(svc.planContract(proj, 'en').summary)[0]).toBe('setup.contract.add');
  });

  it('an instruction file over 1 MiB is not read; one of exactly 1 MiB is', () => {
    const file = path.join(proj, 'CLAUDE.md');
    fs.writeFileSync(file, 'a'.repeat(1024 * 1024 + 1));
    const svc = service();
    const refused = { key: 'setup.contract.tooBig', params: { file: 'CLAUDE.md', max: '1 MiB' } };
    expect(svc.planContract(proj, 'en').blocked).toEqual(refused);
    expect(svc.undoContract(proj).blocked).toEqual(refused);
    expect(t('en', 'setup.contract.tooBig', refused.params)).toBe(
      'CLAUDE.md is larger than 1 MiB; it was not read and the file will not be touched. Add the section by hand, or make the file smaller.',
    );
    fs.writeFileSync(file, 'a'.repeat(1024 * 1024));
    expect(keys(svc.planContract(proj, 'en').summary)[0]).toBe('setup.contract.add');
  });

  it('an agent file over 8 MiB blocks the plan and the undo; one that grows past it after the plan is not written', () => {
    const big = ' '.repeat(8 * 1024 * 1024 + 1);
    writeClaudeJson(big);
    const svc = service();
    const cj = { key: 'setup.blocked.tooBigFile', params: { file: path.resolve(claudeJson), max: '8 MiB' } };
    expect(svc.plan({ level: 2 }).blocked).toEqual(cj);
    expect(svc.undo().blocked).toEqual(cj);
    expect(svc.status().channels.mcp).toBe('off');
    // Level 1 does not read it.
    expect(svc.plan({ level: 1 }).planId).toBeDefined();
    fs.writeFileSync(settings, big);
    expect(svc.plan({ level: 1 }).blocked).toEqual({
      key: 'setup.blocked.tooBigFile',
      params: { file: settings, max: '8 MiB' },
    });
    expect(t('en', 'setup.blocked.tooBigFile', { file: settings, max: '8 MiB' })).toBe(
      `${settings} is larger than 8 MiB; it was not read and nothing will be written.`,
    );

    fs.rmSync(settings);
    writeClaudeJson('{}\n');
    const plan = svc.plan({ level: 2 });
    expect(plan.planId).toBeDefined();
    writeClaudeJson(big);
    expect(svc.apply(plan.planId ?? '')).toEqual({ ok: false, reason: 'changed' });
    expect(fs.existsSync(settings)).toBe(false);
  });
});
