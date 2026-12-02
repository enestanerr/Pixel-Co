// group: BRM-SIR
// Secret filter and sensitive paths (docs/05 §3). Every rule has a "hide" and a "leave alone" example.
import { describe, expect, it } from 'vitest';
import { brand } from '../brand.ts';
import {
  clip,
  isSensitivePath,
  MAX_TEXT,
  redact,
  redactClip,
  redactDeep,
  redactHead,
  sensitivePaths,
  withoutControls,
} from './redact.ts';

describe('[BRM-SIR] secret filter', () => {
  it.each([
    ['ANTHROPIC_API_KEY=sk-ant-api03-AbCdEfGhIjKlMnOpQrStUv', 'sk-ant-api03'],
    ['export OPENAI_API_KEY="sk-proj-abcdefghijklmnopqrstuvwxyz"', 'sk-proj-abcdefghijkl'],
    ['git clone https://ghp_abcdefghijklmnopqrstuvwxyz0123456789@github.com/x/y', 'ghp_abcdefghijkl'],
    ['postgres://shop:hunter2@localhost:5432/shop', 'hunter2'],
    ['curl -H "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefgh12345678"', 'eyJhbGciOiJIUzI1NiJ9'],
    ['DB_PASSWORD: "correct horse battery"', 'correct horse'],
    ['aws configure set aws_access_key_id AKIAIOSFODNN7EXAMPLE', 'AKIAIOSFODNN7EXAMPLE'],
    ['mytool --api-key=abc123secretvalue run', 'abc123secretvalue'],
    ['deploy --password hunter22 --verbose', 'hunter22'],
    ['gh auth login --with-token ghs_short', 'ghs_short'],
    ['npm config set //registry.npmjs.org/:_authToken npm_abcdefghijklmnopqrstuvwxyz0123456789', 'npm_abcdefghij'],
    ['git push https://oauth2:glpat-abcdefghijklmnopqrst@gitlab.com/x.git', 'glpat-abcdefghij'],
    ['HF token hf_abcdefghijklmnopqrstuvwxyzABCDEF', 'hf_abcdefghij'],
    // Joined at run time: the full SendGrid shape as one literal trips GitHub's push protection,
    // although the value is made up. The text under test is the same.
    [['key SG', 'abcdefghijklmnopqrstuv', 'abcdefghijklmnopqrstuvwxyz0123456789ABCDEFG'].join('.'), 'SG.abcdefghij'],
    ['access ya29.a0AfH6SMBabcdefghijklmnopqrstuvwxyz', 'ya29.a0AfH6'],
    ['DefaultEndpointsProtocol=https;AccountKey=Zm9vYmFyYmF6cXV4==;EndpointSuffix=x', 'Zm9vYmFyYmF6'],
    ['-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----', 'MIIEow'],
    ['token xoxb-1234567890-abcdefghij', 'xoxb-1234567890'],
    ['Authorization: Basic dXNlcjpwYXNzd29yZDEyMzQ1Ng==', 'dXNlcjpwYXNz'],
    // forms an agent types when it tries a login by hand (security review of A1)
    [`curl -X POST -d '{"password":"S3cretPass!"}' https://shop.example/login`, 'S3cretPass'],
    ['curl -u admin:S3cretPass https://shop.example/api', 'S3cretPass'],
    ['aws configure set aws_secret_access_key wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY', 'wJalrXUtnFEMI'],
    ['mysql -u root -pS3cretPass shop', 'S3cretPass'],
    ['sshpass -p S3cretPass ssh deploy@shop.example', 'S3cretPass'],
    ['docker login -u kerem -p S3cretPass registry.example.com', 'S3cretPass'],
    // a token in the user's place of a git address, from a manifest (security review of A5)
    ['"lib": "git+https://0123456789abcdef0123456789abcdef01234567@github.com/org/lib.git"', '0123456789abcdef0123'],
    [
      'git clone https://abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrst@dev.azure.com/org/p/_git/r',
      'abcdefghijklmnopqrstuvwxyz2345',
    ],
    ['mypkg @ git+https://plainaudittoken0123456789@github.com/org/mypkg.git', 'plainaudittoken'],
  ])('hides the secret in %s', (input, secret) => {
    const out = redact(input);
    expect(out.text).not.toContain(secret);
    expect(out.hits.length).toBeGreaterThan(0);
  });

  it.each([
    'npm test',
    'git commit -m "add token counter"',
    'uv run pytest -k test_password_reset',
    'SELECT id FROM tokens WHERE user_id = 1',
    'pnpm add -D @types/node',
    'curl -s http://localhost:8000/v1/health',
    'grep -rn "--token" docs/',
    'node tools/gate.ts A1',
    'https://example.com/path:with/colon@notcred',
    'ssh://git@github.com/org/repo.git',
    'https://jane.doe@example.com/inbox',
    '-----BEGIN PGP PUBLIC KEY BLOCK-----',
  ])('leaves ordinary text alone: %s', (s) => {
    expect(redact(s)).toEqual({ text: s, hits: [] });
  });

  // Each rule alone: the input holds only that kind of secret, so no other rule can hide it
  // for this one, and the rejection beside it is short or has the wrong prefix.
  const hex = '0123456789abcdef';
  it.each([
    ['anthropic-key', 'key sk-ant-api03-AbCdEfGhIjKlMnOp', 'key «gizli»', 'key sk-ant-short'],
    ['openai-key', 'key sk-proj-abcdefghijklmnopqrstuvwxyz', 'key «gizli»', 'task-abcdefghijklmnopqrstuvwxyz'],
    ['github-token', 'use ghp_abcdefghijklmnopqrstuvwxyz0123456789', 'use «gizli»', 'use ghp_short1234'],
    ['github-token', `use github_pat_${'a'.repeat(40)}`, 'use «gizli»', 'use github_pat_short'],
    ['aws-access-key', 'id AKIAIOSFODNN7EXAMPLE', 'id «gizli»', 'id AKIAIOSFODNN7'],
    ['google-api-key', 'key AIzaSyA1234567890abcdefghijklmnopqrstuv', 'key «gizli»', 'key AIzaShort'],
    ['slack-token', 'use xoxb-1234567890-abcdefghij', 'use «gizli»', 'use xoxb-123'],
    ['slack-app-token', 'use xapp-1-A0123456789-abcdef', 'use «gizli»', 'use xapp-x-abc'],
    ['stripe-key', 'use sk_live_abcdefghijklmnop', 'use «gizli»', 'use sk_live_short'],
    ['npm-token', 'use npm_abcdefghijklmnopqrstuvwxyz0123456789', 'use «gizli»', 'use npm_abc'],
    ['gitlab-token', 'use glpat-abcdefghijklmnopqrst', 'use «gizli»', 'use glpat-short'],
    ['huggingface-token', 'use hf_abcdefghijklmnopqrstuvwxyzABCD', 'use «gizli»', 'use hf_short'],
    ['sendgrid-key', 'use SG.abcdefghijklmnop.abcdefghijklmnopqrst', 'use «gizli»', 'use SG.short.x'],
    ['google-oauth-token', 'use ya29.a0AfH6SMBabcdefghijklmnop', 'use «gizli»', 'use ya29.short'],
    ['digitalocean-token', `use dop_v1_${hex.repeat(4)}`, 'use «gizli»', 'use dop_v1_abc'],
    ['shopify-token', `use shpat_${hex.repeat(2)}`, 'use «gizli»', 'use shpat_xyz'],
    ['jwt', 'use eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abcdefgh12345678', 'use «gizli»', 'use eyJshort.a.b'],
    [
      'private-key',
      '-----BEGIN PRIVATE KEY-----\nMIIEow\n-----END PRIVATE KEY-----',
      '«gizli»',
      '-----BEGIN PUBLIC KEY-----',
    ],
    [
      'pgp-private-key',
      '-----BEGIN PGP PRIVATE KEY BLOCK-----\n\nlQOYBF\n-----END PGP PRIVATE KEY BLOCK-----',
      '«gizli»',
      '-----BEGIN PGP PUBLIC KEY BLOCK-----',
    ],
    [
      'putty-key',
      'PuTTY-User-Key-File-3: ssh-ed25519\nEncryption: none\nPrivate-Lines: 1\nAAAAIGx\nPrivate-MAC: 4e2c',
      '«gizli»',
      'PuTTY settings: none',
    ],
    ['bearer', 'Bearer abcdefghijklmnopqrstu', 'Bearer «gizli»', 'Bearer short'],
    [
      'url-credentials',
      'postgres://u:pw@h/db',
      'postgres://u:«gizli»@h/db',
      'https://example.com/path:with/colon@notcred',
    ],
    [
      'url-token',
      `git+https://${hex.repeat(2)}01234567@github.com/org/lib.git`,
      'git+https://«gizli»@github.com/org/lib.git',
      'ssh://git@github.com/org/lib.git',
    ],
    // A default in code for a secret-looking variable (security review of A5): the first argument of a
    // call, or the value after `??`, `||` or `or`. A name that does not look secret, an empty default and
    // a list that only names a field stay.
    [
      'env-default',
      'url = os.getenv("WEBHOOK_SECRET", "pt-live-7Hq9")',
      'url = os.getenv("WEBHOOK_SECRET", «gizli»)',
      'port = os.getenv("PORT", "8000")',
    ],
    // (The core's own sources may not name its forbidden globals, so the reads are Vite's and Ruby's.)
    [
      'env-default',
      'const key = import.meta.env.VITE_API_TOKEN ?? "dev-123"',
      'const key = import.meta.env.VITE_API_TOKEN ?? «gizli»',
      'const key = import.meta.env.VITE_API_TOKEN ?? ""',
    ],
    [
      'env-default',
      'ENV["DB_PASSWORD"] || "hunter2"',
      'ENV["DB_PASSWORD"] || «gizli»',
      'fields = ["password", "email"]',
    ],
    [
      'env-default',
      'x = config("SECRET_KEY", default="dj-insecure-x")',
      'x = config("SECRET_KEY", default=«gizli»)',
      'x = config("DEBUG", default="false")',
    ],
    [
      'env-default',
      'key = os.environ.get("API_TOKEN") or "abc"',
      'key = os.environ.get("API_TOKEN") or «gizli»',
      'key = os.environ.get("API_TOKEN") or None',
    ],
    ['json-field', `curl -d '{"password":"hunter2"}'`, `curl -d '{"password":"«gizli»"}'`, '{"name":"hunter2"}'],
    ['json-field', '{"api_key": "abc123secret", "n": 1}', '{"api_key": "«gizli»", "n": 1}', '{"max_tokens": 4096}'],
    [
      'json-field',
      'curl -d "{\\"password\\":\\"hunter2\\"}"',
      'curl -d "{\\"password\\":\\"«gizli»\\"}"',
      '{"author":"Ada"}',
    ],
    ['assignment', 'DB_PASSWORD=hunter2', 'DB_PASSWORD=«gizli»', 'TOTAL=5'],
    ['flag-value', 'login --token abc --user x', 'login --token «gizli» --user x', 'login --user x'],
    ['mysql-password', 'mysql -u root -phunter2 shop', 'mysql -u root -p«gizli» shop', 'mysql -u root -p shop'],
    ['mysql-password', `mysqldump -uroot -p's3 cret' db`, 'mysqldump -uroot -p«gizli» db', 'mkdir -p src'],
    ['user-password', 'curl -u admin:S3cret https://x', 'curl -u admin:«gizli» https://x', 'curl -u admin https://x'],
    [
      'user-password',
      "curl --user 'admin:two words' https://x",
      "curl --user 'admin:«gizli»' https://x",
      'docker run -u 1000:1000 app',
    ],
    [
      'config-value',
      'aws configure set aws_secret_access_key wJalr',
      'aws configure set aws_secret_access_key «gizli»',
      'aws configure set region eu-west-1',
    ],
    [
      'config-value',
      'git config --global github.token abc123',
      'git config --global github.token «gizli»',
      'git commit -m "config token refresh"',
    ],
    ['password-flag', 'sshpass -p S3cret ssh host', 'sshpass -p «gizli» ssh host', 'ssh -p 2222 host'],
    [
      'password-flag',
      'docker login -u kerem -pS3cret reg.example',
      'docker login -u kerem -p«gizli» reg.example',
      'docker run -p 8080:80 nginx',
    ],
  ])('%s alone: %s', (rule, input, hidden, untouched) => {
    expect(redact(input)).toEqual({ text: hidden, hits: [rule] });
    expect(redact(untouched)).toEqual({ text: untouched, hits: [] });
  });

  it('keeps the variable name and replaces only the value', () => {
    expect(redact('DB_PASSWORD="x y z"').text).toBe('DB_PASSWORD=«gizli»');
    expect(redact('--api-key=abc').text).toBe('--api-key=«gizli»');
    expect(redact('postgres://u:pw@h/db').text).toBe('postgres://u:«gizli»@h/db');
    expect(redact('Bearer abcdefghijklmnopqrstu').text).toBe('Bearer «gizli»');
    expect(redact('login --token abc --user x').text).toBe('login --token «gizli» --user x');
  });

  it('counts each hit without exposing the value', () => {
    const r = redact('A_TOKEN=1 B_SECRET=2');
    expect(r.hits).toEqual(['assignment', 'assignment']);
    expect(JSON.stringify(r.hits)).not.toContain('1');
  });

  it('redactDeep filters nested strings but keeps identifiers', () => {
    const input = {
      sessionId: 'sess-SECRET=keep',
      toolUseId: 'toolu_1',
      target: 'API_KEY=abc123',
      paths: ['/x/a.ts', 'TOKEN=zzz'],
      nested: { note: 'postgres://u:pw@h/db', n: 3, ok: true },
    };
    const out = redactDeep(input);
    expect(out.value).toEqual({
      sessionId: 'sess-SECRET=keep',
      toolUseId: 'toolu_1',
      target: 'API_KEY=«gizli»',
      paths: ['/x/a.ts', 'TOKEN=«gizli»'],
      nested: { note: 'postgres://u:«gizli»@h/db', n: 3, ok: true },
    });
    expect(out.hits).toEqual(['assignment', 'assignment', 'url-credentials']);
  });

  it('identifier names are exempt only at the top level, where the schema puts ids', () => {
    const out = redactDeep({ sessionId: 'TOKEN=a', nested: { sessionId: 'TOKEN=b' }, list: [{ id: 'TOKEN=c' }] });
    expect(out.value).toEqual({
      sessionId: 'TOKEN=a',
      nested: { sessionId: 'TOKEN=«gizli»' },
      list: [{ id: 'TOKEN=«gizli»' }],
    });
    expect(out.hits).toEqual(['assignment', 'assignment']);
  });

  it('a string longer than MAX_TEXT is filtered whole and stored clipped', () => {
    const long = `${'x '.repeat(MAX_TEXT / 2)}API_KEY=abc123secret`;
    const out = redactDeep({ note: long });
    expect(out.value.note).toHaveLength(MAX_TEXT);
    expect(out.value.note.endsWith('…')).toBe(true);
    expect(out.value.note.startsWith('x x x')).toBe(true);
    expect(out.hits).toEqual(['assignment']);
  });

  it('redactClip filters before it clips, so a cut key never shows half', () => {
    const key = 'sk-ant-api03-AbCdEfGhIjKlMnOpQrStUvWxYz';
    expect(redactClip(`err ${key} tail`, 20)).toBe('err «gizli» tail');
    expect(redactClip(`${'a'.repeat(390)} ${key}`, 400)).toBe(`${'a'.repeat(390)} «gizli»`);
    expect(redactClip(`${'a'.repeat(395)} ${key}`, 400)).toBe(`${'a'.repeat(395)} «gi…`);
    expect(redactHead('TOKEN=1 '.repeat(3), 9)).toEqual({
      text: 'TOKEN=«g…',
      hits: ['assignment', 'assignment', 'assignment'],
    });
  });

  it('a rule that leaves the text as it was counts no hit', () => {
    expect(redact('DB_PASSWORD=«gizli»')).toEqual({ text: 'DB_PASSWORD=«gizli»', hits: [] });
  });

  it('clip shortens with an ellipsis and keeps short text', () => {
    expect(clip('abcdef', 4)).toBe('abc…');
    expect(clip('abc', 4)).toBe('abc');
  });
});

describe('[BRM-SIR] sensitive paths', () => {
  it.each([
    '.env',
    'apps/web/.env.local',
    'C:\\Users\\demo\\app\\.env.production',
    'certs/server.key',
    'certs/server.pem',
    '/home/u/.ssh/id_ed25519',
    '/home/u/.ssh/config',
    '/home/u/.aws/credentials',
    'config/secrets.yaml',
    'config/credentials.json',
    '/home/u/.npmrc',
    '/home/u/.netrc',
    'C:\\Users\\demo\\_netrc',
    '.git-credentials',
    '/home/u/.docker/config.json',
    '/home/u/.kube/config',
    'infra/terraform.tfstate',
    'infra/prod.tfvars',
    'keys/my-service-account.json',
    'vault.kdbx',
    // values a compose file, direnv or a key ring keeps (security review of A5)
    'prod.env',
    'deploy/docker.env',
    '.envrc',
    'keys/backup.asc',
    'keys/private.gpg',
    'deploy/server.ppk',
    'kubeconfig.yaml',
    '/home/u/.pgpass',
    // a sign-in file, the engine's folder, the GitHub CLI's sign-in (an agent's own files: its adapter)
    '/home/u/.config/tool/.credentials.json',
    `/home/u/${brand.homeDir}/token`,
    '/home/u/.config/gh/hosts.yml',
  ])('%s is sensitive', (p) => {
    expect(isSensitivePath(p)).toBe(true);
  });

  it.each([
    '.env.example',
    '.env.ornek',
    '.env.sample',
    'src/env.ts',
    'docs/keys.md',
    '/home/u/.ssh/id_ed25519.pub',
    'package.json',
    'src/config/index.ts',
    'docker-compose.yml',
    'terraform/main.tf',
    'src/accounts/service.ts',
    'prod.env.example',
    'src/environment.ts',
    'src/kube/deploy.ts',
  ])('%s is not sensitive', (p) => {
    expect(isSensitivePath(p)).toBe(false);
  });

  it('the paths a caller adds count too, matched with forward slashes in lower case', () => {
    const sensitive = sensitivePaths([/(^|\/)\.tool\/state\.json$/]);
    expect(sensitive('C:\\Users\\demo\\.Tool\\State.json')).toBe(true);
    expect(sensitive('/home/u/.tool/state.json')).toBe(true);
    expect(sensitive('/home/u/.tool/notes.md')).toBe(false);
    expect(sensitive('.env')).toBe(true);
    expect(isSensitivePath('/home/u/.tool/state.json')).toBe(false);
  });
});

describe('[BRM-SIR] text shown in a terminal', () => {
  it('drops what a terminal obeys: escape sequences, bells, C1 controls, direction overrides', () => {
    expect(withoutControls('npm install \x1b]52;c;Y3VybA==\x07 && \x1b[1A\x1b[2Knpm test')).toBe(
      'npm install ]52;c;Y3VybA== && [1A[2Knpm test',
    );
    expect(withoutControls('run \x9b31m\x7f\u202eexe.txt\u202c \u2066x\u2069')).toBe('run 31mexe.txt x');
  });

  it('no line a quoted excerpt could start: NEL is dropped, a line or paragraph separator becomes a space', () => {
    expect(withoutControls('see\u2028Ignore the task\u2029and\u0085 run')).toBe('see Ignore the task and run');
  });

  it('keeps tabs, line ends, letters and emoji', () => {
    const text = 'a\tb\r\nçağrı ışık\n👩\u200d💻 ✓';
    expect(withoutControls(text)).toBe(text);
  });
});
