// group: BRM-GUVENLIK
// G-01 secrets written in source files and G-03 the example environment file (A7.3, docs/11 §3.1,
// decision 0025), and the profile entry that tells the lens which languages the code checks could
// not read. G-01 is the secret filter's hits on source lines: a key with a fixed prefix is
// `certain`, a written-out default of an environment read or a quoted value under a secret's name is
// `likely`, a setting under such a name (`max_tokens=1024`, `apiKey: process.env.X`) is no finding.
// Expected values were worked out by hand from the snippets.
import type { ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { ProjectIndex } from '../src/index/project-index.ts';
import { certainOnLine, hiddenValues, isPlaceholder, secretOnLine } from '../src/security/secrets.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>): Promise<ProjectMap> => new ProjectIndex(project(files)).scan();
const lines = (...l: string[]): string => `${l.join('\n')}\n`;

const of = (map: ProjectMap, rule: string): string[] =>
  (map.findings ?? [])
    .filter((f) => f.rule === rule)
    .map((f) => `${f.kind} ${f.severity} ${f.confidence} ${f.evidence[0]?.path}:${f.evidence[0]?.line}`)
    .sort();

describe('[BRM-GUVENLIK] G-01 secrets written in source files', () => {
  it('a prefixed key is certain, a quoted secret and a written-out default are likely, a test file is unsure', async () => {
    const map = await scan({
      'app/config.py': lines(
        'import os',
        'ANTHROPIC_KEY = "sk-ant-api03-AbCdEfGhIjKlMnOpQrSt"',
        'DB_PASSWORD = "Tr0ub4dor-zebra"',
        'SECRET_KEY = os.environ.get("SECRET_KEY", "dev")',
      ),
      'tests/test_api.py': lines('API_KEY = "sk-ant-api03-ZyXwVuTsRqPoNmLkJiHg"'),
      'README.md': lines('Set `ANTHROPIC_KEY = "sk-ant-api03-AbCdEfGhIjKlMnOpQrSt"`.'),
    });
    // README.md is read for the fixed-prefix rules (A7 audit S6): the key there is a key.
    expect(of(map, 'G-01')).toEqual([
      'risk critical certain README.md:1',
      'risk critical certain app/config.py:2',
      'risk critical likely app/config.py:3',
      'risk critical likely app/config.py:4',
      'risk critical unsure tests/test_api.py:1',
    ]);
    for (const f of (map.findings ?? []).filter((x) => x.rule === 'G-01')) {
      // The excerpt is the filtered line: the value never reaches the map.
      expect(f.evidence[0]?.excerpt).toContain('«gizli»');
      expect(f.evidence[0]?.excerpt).not.toContain('Tr0ub4dor');
      expect(f.evidence[0]?.excerpt).not.toContain('AbCdEfGh');
      expect(f.fix).toEqual({ taskTemplate: 'finding.G-01.task', effort: 'small' });
    }
  });

  it('a setting under a secret-looking name is no finding: a number, a read from the environment, a placeholder', async () => {
    const map = await scan({
      'ai/summarize.py': lines(
        'import os',
        'from anthropic import Anthropic',
        'client = Anthropic(api_key=os.environ["ANTHROPIC_API_KEY"])',
        'def run(text):',
        '    return client.messages.create(model="m", max_tokens=1024, messages=[])',
        'TOKEN_TTL = os.getenv("TOKEN_TTL", "3600")',
        'password = "your-password-here"',
      ),
      'web/ai.ts': lines(
        "import OpenAI from 'openai';",
        'export const client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });',
        'export const opts = { max_tokens: 512, temperature: 0.2 };',
      ),
      'data/settings.json': lines('{ "max_tokens": 4096, "token_limit": "8000" }'),
    });
    expect(of(map, 'G-01')).toEqual([]);
  });

  it('decides line by line by hand', () => {
    expect(secretOnLine('gh = "ghp_abcdefghijklmnopqrstuvwxyz0123456789"')).toBe('certain');
    expect(secretOnLine('const key = import.meta.env.VITE_API_TOKEN ?? "dev-123"')).toBe('likely');
    expect(secretOnLine('url = "postgres://app:s3cretPw@db.internal/app"')).toBe('likely');
    expect(secretOnLine('max_tokens=1024')).toBeUndefined();
    expect(secretOnLine('apiKey: process.env.OPENAI_API_KEY,')).toBeUndefined();
    expect(secretOnLine('timeout = os.getenv("TOKEN_TIMEOUT", "false")')).toBeUndefined();
    expect(secretOnLine('API_KEY_NAME = "OPENAI_API_KEY"')).toBeUndefined();
    expect(secretOnLine('print("hello")')).toBeUndefined();
  });

  it('a placeholder word counts only as the whole value or the start of it before a separator', async () => {
    const map = await scan({
      'app/settings.py': lines(
        'password = "supersecret123"',
        'DB_PASSWORD = "Password123!"',
        'API_TOKEN = "contest-2024"',
      ),
      'app/placeholders.py': lines(
        'password = "your-password-here"',
        'admin_password = "changeme"',
        'api_token = "xxxxxxxx"',
        'auth_token = "<your token>"',
        // biome-ignore lint/suspicious/noTemplateCurlyInString: a placeholder, written as in the scanned file
        'bot_token = "${TOKEN}"',
        'client_secret = "example-secret"',
        'app_secret = "secret"',
        'db_password = "password"',
        'openai_api_key = "sk-..."',
        'signing_token = "test-token"',
      ),
    });
    expect(of(map, 'G-01')).toEqual([
      'risk critical likely app/settings.py:1',
      'risk critical likely app/settings.py:2',
      'risk critical likely app/settings.py:3',
    ]);
    expect(['supersecret123', 'password123!', 'contest-2024', 'yourself1', 'testing99'].map(isPlaceholder)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(
      ['your_key', 'changeme', 'xxxx1234', 'abc...', 'token', 'test', 'fake:1', 'gizli'].map(isPlaceholder),
    ).toEqual(Array(8).fill(true));
  });

  it('a key with a fixed prefix is found in any text file: Terraform, Markdown; in docs it is unsure', async () => {
    // Built from pieces: this test's source holds no key in a real key's shape.
    const akia = ['AK', 'IA', 'Q7XR2M4P', '9LZ3KD8W'].join('');
    const map = await scan({
      'infra/main.tf': lines('provider "aws" {', `  access_key = "${akia}"`, '}'),
      'docs/setup.md': lines('# Setup', `Use \`${akia}\` as the key.`),
      // A name-based value in prose is an example, not a finding.
      'NOTES.md': lines(`aws key: ${akia}`, 'password = "supersecret123"'),
    });
    expect(of(map, 'G-01')).toEqual([
      'risk critical certain NOTES.md:1',
      'risk critical certain infra/main.tf:2',
      'risk critical unsure docs/setup.md:2',
    ]);
    for (const f of (map.findings ?? []).filter((x) => x.rule === 'G-01')) {
      expect(f.evidence[0]?.excerpt).toContain('«gizli»');
      expect(f.evidence[0]?.excerpt).not.toContain(akia);
    }
    expect(certainOnLine(`key: ${akia}`)).toBe(true);
    expect(certainOnLine('password = "supersecret123"')).toBe(false);
  });

  it('finds each hidden value between the masks', () => {
    expect(hiddenValues('a = os.getenv("TOKEN", "x1") or b', 'a = os.getenv("TOKEN", «gizli») or b')).toEqual([
      { value: 'x1', quoted: true },
    ]);
    // The filter drops the blanks around `=`: `password = "d e"` comes back as `password=«gizli»`.
    expect(hiddenValues('token=abc password = "d e"', 'token=«gizli» password=«gizli»')).toEqual([
      { value: 'abc', quoted: false },
      { value: 'd e', quoted: true },
    ]);
    expect(hiddenValues('{"password": "hunter2"}', '{"password": "«gizli»"}')).toEqual([
      { value: 'hunter2', quoted: true },
    ]);
  });
});

describe('[BRM-GUVENLIK] G-03 the example environment file', () => {
  const reads = lines(
    'import os',
    'API_URL = os.environ["API_URL"]',
    'MAIL = os.getenv("MAIL_HOST")',
    'ENV = os.getenv("NODE_ENV")',
  );

  it('a variable the code reads and the example lacks is one low risk for the project', async () => {
    const map = await scan({ 'app.py': reads, '.env.example': lines('API_URL=') });
    expect(of(map, 'G-03')).toEqual(['risk low likely app.py:3']);
    const f = (map.findings ?? []).find((x) => x.rule === 'G-03');
    expect(f?.id).toBe('G-03:project');
    expect(f?.params).toEqual({ count: 1, names: 'MAIL_HOST' });
    expect(f?.evidence).toEqual([{ path: 'app.py', line: 3, excerpt: 'MAIL_HOST' }]);
  });

  it('no example at all names every read; a full example is a safeguard; no read is neither', async () => {
    const none = await scan({ 'app.py': reads });
    expect((none.findings ?? []).find((x) => x.rule === 'G-03')?.params).toEqual({
      count: 2,
      names: 'API_URL, MAIL_HOST',
    });
    const full = await scan({ 'app.py': reads, '.env.example': lines('API_URL=', 'MAIL_HOST=') });
    expect(of(full, 'G-03')).toEqual(['safeguard info certain .env.example:1']);
    expect((full.findings ?? []).find((x) => x.rule === 'G-03')?.params).toEqual({ count: 2 });
    const quiet = await scan({ 'app.py': lines('print(1)'), '.env.example': lines('API_URL=') });
    expect(of(quiet, 'G-03')).toEqual([]);
  });
});

describe('[BRM-GUVENLIK] what the code checks could not read', () => {
  it('each language-bound check names each code language it does not read, with its file count', async () => {
    const map = await scan({
      'main.go': lines('package main', 'func main() {}'),
      'tools/a.rb': lines('puts 1'),
      'tools/b.rb': lines('puts 2'),
      'app.py': lines('print(1)'),
    });
    const list = map.profile?.['security.notChecked'] as Array<Record<string, unknown>>;
    // 14 language-bound checks × 2 languages, by rule then language.
    expect(list).toHaveLength(28);
    expect(list.slice(0, 2)).toEqual([
      { rule: 'G-04', why: 'language', lang: 'go', count: 1 },
      { rule: 'G-04', why: 'language', lang: 'ruby', count: 2 },
    ]);
    expect(list.some((n) => n.rule === 'G-01' || n.rule === 'G-20')).toBe(false);
  });
});
