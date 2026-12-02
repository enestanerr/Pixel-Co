// group: BRM-ANLATICI
// The narrator (docs/08 §2, §4–5, §8) and the session summary (docs/07 §6). Every expected
// sentence is copied from the docs tables and the catalogs by hand, not from the output.
import { describe, expect, it } from 'vitest';
import { NowCard } from '../api/feed.ts';
import type { SeyirEvent } from '../events/schema.ts';
import { formatCount, formatDuration, formatList, formatUsd } from '../i18n/units.ts';
import { reduceSession } from '../session/reduce.ts';
import { buildFeed, feedPage, nowCard } from './feed.ts';
import { narrate } from './narrate.ts';
import { baseName, FILE_ROLES, fileRole } from './roles.ts';
import { summarizeSession } from './summary.ts';

const T0 = 1_795_176_000_000;
const SID = 'session-1';
let seq = 0;
type Kind = SeyirEvent['kind'];
type Of<K extends Kind> = Extract<SeyirEvent, { kind: K }>;
type Fields<K extends Kind> = Omit<Of<K>, 'id' | 'ts' | 'sessionId' | 'agent' | 'channel' | 'kind'>;

function ev<K extends Kind>(kind: K, fields: Fields<K>, ts = T0, extra: Partial<Of<K>> = {}): SeyirEvent {
  seq += 1;
  return {
    id: `E${String(seq).padStart(25, '0')}`,
    ts,
    sessionId: SID,
    agent: 'claude-code',
    channel: 'hook',
    kind,
    ...fields,
    ...extra,
  } as SeyirEvent;
}

const read = (path: string, id: string, ts = T0) =>
  ev('tool.started', { toolUseId: id, tool: 'Read', category: 'read', target: path, paths: [path] }, ts);
const edit = (path: string, id: string, ts = T0) =>
  ev('tool.started', { toolUseId: id, tool: 'Edit', category: 'edit', target: path, paths: [path] }, ts);
const bash = (command: string, id: string, category: Of<'tool.started'>['category'], ts = T0) =>
  ev('tool.started', { toolUseId: id, tool: 'Bash', category, target: command, paths: [], shell: true }, ts);
const done = (id: string, ts = T0, more: Partial<Fields<'tool.finished'>> = {}) =>
  ev('tool.finished', { toolUseId: id, tool: 'Bash', ok: true, interrupted: false, ...more }, ts);

const tr = { lang: 'tr' as const };
const en = { lang: 'en' as const };

describe('[BRM-ANLATICI] file roles', () => {
  const paths: Array<[string, (typeof FILE_ROLES)[number]]> = [
    ['/Users/demo/shop/.env.local', 'env'],
    ['/Users/demo/shop/PLAN.md', 'plan'],
    ['/Users/demo/shop/tests/test_orders.py', 'test'],
    ['/Users/demo/shop/alembic/versions/0003_refunds.py', 'migration'],
    ['/Users/demo/shop/prisma/schema.prisma', 'schema'],
    ['/Users/demo/shop/package.json', 'deps'],
    ['/Users/demo/shop/docs/setup.md', 'doc'],
    ['/Users/demo/shop/prompts/system.txt', 'prompt'],
    ['/Users/demo/shop/src/styles/main.css', 'style'],
    ['/Users/demo/shop/app/routes/orders.py', 'api'],
    ['/Users/demo/shop/src/pages/Home.tsx', 'page'],
    ['/Users/demo/shop/src/components/Button.tsx', 'component'],
    ['/Users/demo/shop/vite.config.ts', 'config'],
    ['/Users/demo/shop/src/lib/money.ts', 'code'],
  ];
  it.each(paths)('%s is %s', (p, role) => expect(fileRole(p)).toBe(role));

  it('every role is covered and Windows paths work', () => {
    expect(new Set(paths.map(([, r]) => r))).toEqual(new Set(FILE_ROLES));
    expect(fileRole('C:\\Users\\demo\\shop\\tests\\orders.test.ts')).toBe('test');
    expect(baseName('C:\\Users\\demo\\shop\\src\\a.ts')).toBe('a.ts');
  });

  // For each role a path that looks like it but is not (T8, A3 audit): path, the role it must not
  // get, the role it gets.
  const lookAlikes: Array<[string, (typeof FILE_ROLES)[number], (typeof FILE_ROLES)[number]]> = [
    ['/Users/demo/shop/.env.example', 'env', 'config'],
    ['/Users/demo/shop/.env.sample', 'env', 'config'],
    ['/Users/demo/shop/.env.template', 'env', 'config'],
    ['/Users/demo/shop/src/environment.ts', 'env', 'code'],
    ['/Users/demo/shop/notes/PLAN-v2.md', 'plan', 'doc'],
    ['/Users/demo/shop/src/latest.ts', 'test', 'code'],
    ['/Users/demo/shop/src/testimonials.ts', 'test', 'code'],
    ['/Users/demo/shop/queries/report.sql', 'migration', 'code'],
    ['/Users/demo/shop/src/remodels/order.ts', 'schema', 'code'],
    ['/Users/demo/shop/src/package.ts', 'deps', 'code'],
    ['/Users/demo/shop/src/promptly.ts', 'prompt', 'code'],
    ['/Users/demo/shop/src/docker.ts', 'doc', 'code'],
    ['/Users/demo/shop/src/css-utils.ts', 'style', 'code'],
    ['/Users/demo/shop/src/rapid/queue.ts', 'api', 'code'],
    ['/Users/demo/shop/src/pages/helpers.ts', 'page', 'code'],
    ['/Users/demo/shop/src/componentsKit.ts', 'component', 'code'],
    ['/Users/demo/shop/src/config.ts', 'config', 'code'],
  ];
  it.each(lookAlikes)('%s is not %s but %s', (p, not, role) => {
    expect(fileRole(p)).not.toBe(not);
    expect(fileRole(p)).toBe(role);
  });

  it('every role has a look-alike, and the numbered SQL files are still migrations', () => {
    expect(new Set(lookAlikes.map(([, r]) => r))).toEqual(new Set(FILE_ROLES.filter((r) => r !== 'code')));
    expect(fileRole('/Users/demo/shop/db/0004_add_refunds.sql')).toBe('migration');
    expect(fileRole('/Users/demo/shop/db/V4__add_refunds.sql')).toBe('migration');
    expect(fileRole('/Users/demo/shop/supabase/migrations/20261101_init.sql')).toBe('migration');
    expect(fileRole('/Users/demo/shop/db/schema.sql')).toBe('schema');
    expect(fileRole('/Users/demo/shop/.env.production')).toBe('env');
  });
});

describe('[BRM-ANLATICI] reading and writing sentences follow the role (docs/08 §2)', () => {
  const cases: Array<[string, string, string, string, string]> = [
    // path, reading TR, writing TR, reading EN, writing EN
    ['tests/test_a.py', 'Testleri inceliyor', 'Test yazıyor', 'Reviewing the tests', 'Writing tests'],
    [
      'migrations/001.sql',
      'Veritabanı değişikliklerini inceliyor',
      'Veritabanı değişikliği yazıyor',
      'Reviewing database changes',
      'Writing a database change',
    ],
    [
      'models/user.py',
      'Veri yapısını inceliyor',
      'Veri yapısını değiştiriyor',
      'Reviewing the data model',
      'Changing the data model',
    ],
    [
      'package.json',
      'Kullanılan kütüphanelere bakıyor',
      'Kütüphane listesini güncelliyor',
      'Checking which libraries are used',
      'Updating the list of libraries',
    ],
    [
      '.env',
      'Gizli ayar dosyasına bakıyor',
      'Gizli ayar dosyasını değiştiriyor',
      'Looking at the secrets file',
      'Changing the secrets file',
    ],
    [
      'PLAN.md',
      'Plana bakıyor',
      'Planı ve ilerlemeyi güncelliyor',
      'Checking the plan',
      'Updating the plan and progress',
    ],
    ['README.md', 'Belgeleri okuyor', 'Belge yazıyor', 'Reading the documentation', 'Writing documentation'],
    [
      'prompts/a.txt',
      'Kodu okuyor',
      'Yapay zekâ talimatlarını düzenliyor',
      'Reading the code',
      'Editing the AI instructions',
    ],
    ['src/app.css', 'Kodu okuyor', 'Görünümü düzenliyor', 'Reading the code', 'Adjusting the look and feel'],
    [
      'api/orders.ts',
      'Kodu okuyor',
      'Sunucu tarafındaki bir işlevi düzenliyor',
      'Reading the code',
      'Changing code on the server side',
    ],
    ['pages/Home.tsx', 'Kodu okuyor', 'Bir ekranı düzenliyor', 'Reading the code', 'Changing a screen'],
    [
      'components/Card.tsx',
      'Kodu okuyor',
      'Bir arayüz parçasını düzenliyor',
      'Reading the code',
      'Changing a piece of the interface',
    ],
    [
      'tsconfig.json',
      'Ayar dosyasına bakıyor',
      'Proje ayarlarını değiştiriyor',
      'Checking a settings file',
      'Changing project settings',
    ],
    ['src/money.ts', 'Kodu okuyor', 'Kod yazıyor', 'Reading the code', 'Writing code'],
  ];
  it.each(cases)('%s', (p, readTr, writeTr, readEn, writeEn) => {
    expect(narrate(read(p, 'r'), tr)?.text).toBe(readTr);
    expect(narrate(edit(p, 'w'), tr)?.text).toBe(writeTr);
    expect(narrate(read(p, 'r'), en)?.text).toBe(readEn);
    expect(narrate(edit(p, 'w'), en)?.text).toBe(writeEn);
  });

  it('writing the secrets file is risky, other writing is work', () => {
    expect(narrate(edit('.env', 'w'), tr)?.tone).toBe('risk');
    expect(narrate(edit('src/a.ts', 'w'), tr)?.tone).toBe('work');
    expect(narrate(read('.env', 'r'), tr)?.tone).toBe('work');
  });

  it('a new file of no special role is a new file', () => {
    const create = ev('tool.started', { toolUseId: 'c', tool: 'Write', category: 'create', paths: ['src/new.ts'] });
    expect(narrate(create, tr)).toMatchObject({ text: 'Yeni bir dosya oluşturuyor', tone: 'work' });
    const test = ev('tool.started', { toolUseId: 'c', tool: 'Write', category: 'create', paths: ['tests/x.test.ts'] });
    expect(narrate(test, en)?.text).toBe('Writing tests');
  });
});

describe('[BRM-ANLATICI] other tools and shell commands', () => {
  const tool = (category: Of<'tool.started'>['category'], name: string, target?: string) =>
    ev('tool.started', { toolUseId: 't', tool: name, category, paths: [], ...(target ? { target } : {}) });
  const cases: Array<[SeyirEvent, string, string, string]> = [
    [tool('search', 'Grep', 'TODO'), 'Projede arama yapıyor', 'Searching the project', 'work'],
    [tool('web', 'WebFetch', 'docs.example'), 'İnternetten bir sayfa okuyor', 'Reading a web page', 'work'],
    [tool('web', 'WebSearch', 'refund api'), 'İnternette araştırıyor', 'Searching the web', 'work'],
    [tool('delegate', 'Task', 'Explore'), 'Yardımcı ajana iş veriyor', 'Handing work to a helper agent', 'work'],
    [tool('plan', 'TodoWrite'), 'Plan yapıyor', 'Planning', 'work'],
    [tool('ask', 'AskUserQuestion'), 'Sana bir soru soruyor', 'Asking you a question', 'wait'],
    [tool('mcp', 'mcp__db__query', 'db'), 'Bağlı bir aracı kullanıyor', 'Using a connected tool', 'work'],
    [tool('other', 'NotebookEdit'), 'Bir araç kullanıyor', 'Using a tool', 'work'],
    [bash('npm test', 'b', 'test'), 'Testleri çalıştırıyor', 'Running the tests', 'work'],
    [bash('ls -la', 'b', 'read'), 'Dosyalara göz atıyor', 'Looking through files', 'work'],
    [bash('mkdir -p src/x', 'b', 'create'), 'Dosya ya da klasör oluşturuyor', 'Creating files or folders', 'work'],
    [bash('rm notes.txt', 'b', 'edit'), 'Dosya siliyor', 'Deleting files', 'work'],
    [bash('mv a.ts b.ts', 'b', 'edit'), 'Dosyaları taşıyor ya da kopyalıyor', 'Moving or copying files', 'work'],
    [bash('chmod +x run.sh', 'b', 'edit'), 'Dosya izinlerini değiştiriyor', 'Changing file permissions', 'work'],
    [bash('ruff format .', 'b', 'build'), 'Kodu biçimlendiriyor', 'Formatting the code', 'work'],
    [bash('ruff format --check .', 'b', 'build'), 'Kodu denetliyor', 'Checking the code', 'work'],
    [
      bash('winget install Git.Git', 'b', 'install'),
      'Bilgisayara program kuruyor: Git.Git',
      'Installing a program on this computer: Git.Git',
      'work',
    ],
    [
      bash('alembic revision -m add_refunds', 'b', 'database'),
      'Veritabanı değişikliği hazırlıyor',
      'Preparing a database change',
      'work',
    ],
    [
      bash('git stash pop', 'b', 'vcs'),
      'Kaydedilmemiş değişiklikleri kenara koyuyor',
      'Setting unsaved changes aside',
      'work',
    ],
    [bash('git rebase main', 'b', 'vcs'), 'Dalları birleştiriyor', 'Combining branches', 'work'],
    [bash('rm -rf dist', 'b', 'run'), 'Klasör siliyor', 'Deleting a folder', 'risk'],
    [
      bash('pip install fastapi uvicorn', 'b', 'install'),
      'Kütüphane kuruyor: fastapi, uvicorn',
      'Installing libraries: fastapi, uvicorn',
      'work',
    ],
    [bash('npm install', 'b', 'install'), 'Kütüphane kuruyor', 'Installing libraries', 'work'],
    [bash('frobnicate --all', 'b', 'run'), 'Bir komut çalıştırıyor', 'Running a command', 'work'],
  ];
  it.each(cases.map((c, i) => [i, ...c] as const))('#%s', (_i, e, textTr, textEn, tone) => {
    expect(narrate(e, tr)).toMatchObject({ text: textTr, tone });
    expect(narrate(e, en)?.text).toBe(textEn);
  });

  it('a web request from the shell is a command; a web tool is a page; unmarked old events still work', () => {
    expect(narrate(bash('curl -s localhost:8000/health', 'b', 'web'), tr)?.text).toBe('Bir adrese istek gönderiyor');
    expect(narrate(tool('web', 'WebFetch', 'localhost'), tr)?.text).toBe('İnternetten bir sayfa okuyor');
    const old = (category: Of<'tool.started'>['category'], target: string) =>
      ev('tool.started', { toolUseId: 'o', tool: 'Bash', category, target, paths: [] });
    expect(narrate(old('read', 'ls -la'), tr)?.text).toBe('Dosyalara göz atıyor');
    expect(narrate(old('vcs', 'git push --force'), tr)).toMatchObject({
      text: 'Sunucudaki geçmişin üzerine yazıyor',
      tone: 'risk',
    });
    expect(narrate(old('web', 'example.org'), tr)?.text).toBe('İnternetten bir sayfa okuyor');
  });

  it('a project task is told by what it runs when the caller can look it up', () => {
    const task = (_runner: 'npm' | 'make', name: string) => (name === 'ci' ? 'vitest run' : undefined);
    expect(narrate(bash('npm run ci', 'b', 'run'), { lang: 'tr', task })?.text).toBe('Testleri çalıştırıyor');
    expect(narrate(bash('npm run ci', 'b', 'run'), tr)?.text).toBe('Bir proje görevini çalıştırıyor');
  });
});

describe('[BRM-ANLATICI] other events (docs/08 §4)', () => {
  const cases: Array<[SeyirEvent, string | undefined, string | undefined, string | undefined]> = [
    [
      done('x', T0, { ok: false, exitCode: 2 }),
      'Komut hata verdi (çıkış kodu 2)',
      'The command failed (exit code 2)',
      'bad',
    ],
    [done('x', T0, { ok: false, interrupted: true }), 'İşlem yarıda kesildi', 'The step was interrupted', 'bad'],
    [done('x', T0, { ok: false }), 'Bu adım başarısız oldu', 'This step failed', 'bad'],
    [
      done('x', T0, { ok: false, exitCode: 1, testSummary: { passed: 21, failed: 3, total: 24 } }),
      '3 test başarısız oldu (21 geçti)',
      '3 tests failed (21 passed)',
      'bad',
    ],
    [done('x'), undefined, undefined, undefined],
    [
      ev('permission.requested', { tool: 'Bash', target: 'npm publish' }),
      'Devam etmek için iznini bekliyor',
      'Waiting for your permission to continue',
      'wait',
    ],
    [ev('permission.denied', { tool: 'Bash' }), 'İzin verilmedi', 'Permission was refused', 'info'],
    [
      ev('notification', { type: 'permission_prompt', message: 'needs permission' }),
      'Devam etmek için iznini bekliyor',
      'Waiting for your permission to continue',
      'wait',
    ],
    [ev('notification', { type: 'idle_prompt', message: 'waiting' }), undefined, undefined, undefined],
    [
      ev('turn.completed', { backgroundTasks: 0 }),
      'Bu turu bitirdi, sıra sende',
      'Finished this turn; it is your move',
      'good',
    ],
    [
      ev('turn.completed', { backgroundTasks: 2 }),
      'Arka planda çalışan işler var, onları bekliyor',
      'Waiting for work running in the background',
      'wait',
    ],
    [ev('turn.failed', { error: 'rate_limit' }), 'Kullanım sınırına takıldı', 'Hit the usage limit', 'bad'],
    [
      ev('turn.failed', { error: 'server_error' }),
      'Hizmet yoğun ya da arızalı olduğu için durdu',
      'Stopped: the service is busy or failing',
      'bad',
    ],
    [
      ev('compact.started', { trigger: 'auto' }),
      'Konuşmayı özetleyip yer açıyor',
      'Summarizing the conversation to free up space',
      'info',
    ],
    [
      ev('subagent.started', { subagentId: 'a1', subagentType: 'Explore' }),
      'Yardımcı ajan çalışmaya başladı',
      'A helper agent started working',
      'work',
    ],
    [ev('subagent.stopped', { subagentId: 'a1' }), 'Yardımcı ajan işini bitirdi', 'A helper agent finished', 'good'],
    [
      ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }),
      'Oturum başladı',
      'The session started',
      'info',
    ],
    [ev('session.ended', { reason: 'exit' }), 'Oturum kapandı', 'The session ended', 'info'],
    [ev('prompt.submitted', { length: 5, preview: 'hello' }), undefined, undefined, undefined],
  ];
  it.each(cases.map((c, i) => [i, ...c] as const))('#%s', (_i, e, textTr, textEn, tone) => {
    expect(narrate(e, tr)?.text).toBe(textTr);
    expect(narrate(e, en)?.text).toBe(textEn);
    expect(narrate(e, tr)?.tone).toBe(tone);
  });
});

describe('[BRM-ANLATICI] simple and expert voices', () => {
  it('the simple voice gives the sentence; the expert voice adds the path or command', () => {
    const e = edit('/Users/demo/shop/api/orders.ts', 'w');
    expect(narrate(e, { lang: 'tr', voice: 'simple' })).toMatchObject({
      text: 'Sunucu tarafındaki bir işlevi düzenliyor',
      detail: 'orders.ts',
    });
    expect(narrate(e, { lang: 'tr', voice: 'expert' })?.text).toBe(
      'Sunucu tarafındaki bir işlevi düzenliyor · orders.ts',
    );
    const b = bash('pytest -q tests/', 'b', 'test');
    expect(narrate(b, { lang: 'en', voice: 'expert' })?.text).toBe('Running the tests · pytest -q tests/');
  });

  it('no sentence carries a path, a command or an id', () => {
    const e = bash('rm -rf /Users/demo/shop/dist', 'b', 'run');
    expect(narrate(e, tr)?.text).not.toContain('/');
    expect(narrate(e, tr)?.text).not.toContain('rm');
  });
});

describe('[BRM-ANLATICI] grouping and merging (docs/08 §5)', () => {
  const events = [
    ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0),
    ev('prompt.submitted', { length: 26, preview: 'Sipariş iadesi ucunu ekle' }, T0 + 1000),
    read('src/a.ts', 'r1', T0 + 2000),
    done('r1', T0 + 2100),
    read('src/b.ts', 'r2', T0 + 2200),
    done('r2', T0 + 2300),
    read('src/c.ts', 'r3', T0 + 2400),
    done('r3', T0 + 2500),
    edit('api/refunds.ts', 'w1', T0 + 3000),
    done('w1', T0 + 3500),
    bash('npm test', 'b1', 'test', T0 + 4000),
    done('b1', T0 + 9000, { ok: false, exitCode: 1 }),
    bash('npm test', 'b2', 'test', T0 + 10_000),
    ev('prompt.submitted', { length: 4, preview: 'Devam' }, T0 + 20_000),
    read('src/d.ts', 'r4', T0 + 21_000),
  ];

  it('turns open at each request; repeated lines merge and count; finishes complete their start', () => {
    const feed = buildFeed(events, tr);
    expect(feed.map((t) => t.prompt)).toEqual([undefined, 'Sipariş iadesi ucunu ekle', 'Devam']);
    expect(feed[0]?.lines.map((l) => l.text)).toEqual(['Oturum başladı']);
    const turn = feed[1]?.lines ?? [];
    expect(turn.map((l) => l.text)).toEqual([
      'Kodu okuyor (3 dosya)',
      'Sunucu tarafındaki bir işlevi düzenliyor',
      'Testleri çalıştırıyor',
      'Komut hata verdi (çıkış kodu 1)',
      'Testleri çalıştırıyor',
    ]);
    expect(turn[0]).toMatchObject({ count: 3, open: 0, at: T0 + 2000, lastAt: T0 + 2400, endAt: T0 + 2500 });
    expect(turn[2]).toMatchObject({ count: 1, open: 0, failed: 1, endAt: T0 + 9000 });
    expect(turn[4]).toMatchObject({ open: 1 });
    expect(turn[4]?.endAt).toBeUndefined();
    expect(feed[2]?.lines[0]).toMatchObject({ text: 'Kodu okuyor', open: 1 });
  });

  it('a merged line in the expert voice lists up to three names', () => {
    const feed = buildFeed(events, { lang: 'en', voice: 'expert' });
    expect(feed[1]?.lines[0]?.text).toBe('Reading the code (3 files) · a.ts, b.ts, c.ts');
    expect(feed[1]?.lines[2]?.text).toBe('Running the tests · npm test');
  });

  it('a permission request and its notification are one line; commands are counted in times', () => {
    const feed = buildFeed(
      [
        bash('git status', 'g1', 'vcs', T0),
        done('g1', T0 + 10),
        bash('git diff', 'g2', 'vcs', T0 + 20),
        done('g2', T0 + 30),
        ev('permission.requested', { tool: 'Bash', target: 'git push' }, T0 + 40),
        ev('notification', { type: 'permission_prompt', message: 'needs permission' }, T0 + 41),
      ],
      tr,
    );
    expect(feed[0]?.lines.map((l) => l.text)).toEqual([
      'Değişikliklere bakıyor (2 kez)',
      'Devam etmek için iznini bekliyor',
    ]);
  });

  it('a subagent keeps its own lines and does not break the main agent merge', () => {
    const sub = (e: SeyirEvent): SeyirEvent => ({ ...e, agentId: 'a1' });
    const feed = buildFeed([read('a.ts', 'm1', T0), sub(read('x.ts', 's1', T0 + 1)), read('b.ts', 'm2', T0 + 2)], tr);
    expect(feed[0]?.lines.map((l) => [l.text, l.agentId])).toEqual([
      ['Kodu okuyor (2 dosya)', undefined],
      ['Kodu okuyor', 'a1'],
    ]);
  });

  it('pages go back from the newest turn', () => {
    const feed = buildFeed(events, tr);
    const last = feedPage(feed, { limit: 2 });
    expect(last.items.map((t) => t.prompt)).toEqual(['Sipariş iadesi ucunu ekle', 'Devam']);
    expect(last.next).toBe(feed[1]?.id);
    const first = feedPage(feed, { limit: 2, before: last.next });
    expect(first.items.map((t) => t.prompt)).toEqual([undefined]);
    expect(first.next).toBeUndefined();
    expect(feedPage(feed, { limit: 2, before: 'nope' }).items).toEqual([]);
  });
});

describe('[BRM-ANLATICI] the now card', () => {
  const base = [
    ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0),
    ev('prompt.submitted', { length: 4, preview: 'test' }, T0 + 1000),
    bash('npm test', 'b1', 'test', T0 + 2000),
  ];

  it('the newest unfinished step, with the phase word', () => {
    const s = reduceSession(base, T0 + 5000);
    const card = nowCard(buildFeed(base, tr), s, T0 + 5000, tr);
    expect(card).toMatchObject({ text: 'Testleri çalıştırıyor', tone: 'work', since: T0 + 2000, actor: 'ana ajan' });
  });

  it('a wait for permission and the end of a turn are told from the state', () => {
    const waiting = [...base, ev('permission.requested', { tool: 'Bash', target: 'npm test' }, T0 + 3000)];
    const s1 = reduceSession(waiting, T0 + 4000);
    expect(nowCard(buildFeed(waiting, tr), s1, T0 + 4000, tr)).toMatchObject({
      text: 'İznini bekliyor',
      tone: 'wait',
    });
    const turned = [...base, done('b1', T0 + 3000), ev('turn.completed', { backgroundTasks: 0 }, T0 + 3100)];
    const s2 = reduceSession(turned, T0 + 4000);
    expect(nowCard(buildFeed(turned, en), s2, T0 + 4000, en)).toMatchObject({ text: 'Your move', tone: 'good' });
  });

  it('subagents at work have their own line', () => {
    const events = [
      ...base,
      ev('subagent.started', { subagentId: 'a1', subagentType: 'Explore' }, T0 + 2100),
      { ...read('src/x.ts', 's1', T0 + 2200), agentId: 'a1' },
    ];
    const s = reduceSession(events, T0 + 3000);
    const card = nowCard(buildFeed(events, tr), s, T0 + 3000, tr);
    expect(card.subagents).toEqual([
      {
        id: 'a1',
        key: 'narrator.read.default',
        text: 'Kodu okuyor',
        actor: 'yardımcı ajan (Explore)',
        since: T0 + 2200,
        depth: 0,
      },
    ]);
  });

  it('nested subagents form a tree of at most three levels; deeper ones are counted', () => {
    // a1 → a2 → a3 → a4 → a5, plus b1 beside a1; a2's child c1 lost its parent when a2 ended
    const start = (id: string, at: number) => ev('subagent.started', { subagentId: id, agentId: id }, at);
    const parent = (id: string, of: string, at: number) =>
      ev(
        'usage.request',
        {
          agentId: id,
          parentAgentId: of,
          model: 'm',
          inputTokens: 1,
          outputTokens: 1,
          cacheReadTokens: 0,
          cacheWriteTokens: 0,
        },
        at,
        { channel: 'otel' },
      );
    const events = [
      ...base,
      start('a1', T0 + 2100),
      start('b1', T0 + 2150),
      start('a2', T0 + 2200),
      parent('a2', 'a1', T0 + 2210),
      start('a3', T0 + 2300),
      parent('a3', 'a2', T0 + 2310),
      start('a4', T0 + 2400),
      parent('a4', 'a3', T0 + 2410),
      start('a5', T0 + 2500),
      parent('a5', 'a4', T0 + 2510),
      start('x1', T0 + 2600),
      parent('x1', 'x2', T0 + 2610),
      start('x2', T0 + 2620),
      parent('x2', 'x1', T0 + 2630),
    ];
    const s = reduceSession(events, T0 + 3000);
    const card = nowCard(buildFeed(events, tr), s, T0 + 3000, tr);
    expect(card.subagents.map((a) => [a.id, a.depth])).toEqual([
      ['a1', 0],
      ['a2', 1],
      ['a3', 2],
      ['b1', 0],
      // two subagents naming each other reach no root: the first starts its own tree
      ['x1', 0],
      ['x2', 1],
    ]);
    expect(card.moreSubagents).toBe(2);

    // a2 ends: a3 moves up under a1 and its own child comes into view
    const later = [...events, ev('subagent.stopped', { subagentId: 'a2' }, T0 + 2700)];
    const s2 = reduceSession(later, T0 + 3000);
    const card2 = nowCard(buildFeed(later, tr), s2, T0 + 3000, tr);
    expect(card2.subagents.map((a) => [a.id, a.depth]).slice(0, 4)).toEqual([
      ['a1', 0],
      ['a3', 1],
      ['a4', 2],
      ['b1', 0],
    ]);
    expect(card2.moreSubagents).toBe(1);
    expect(card2).toSatisfy((c: unknown) => NowCard.safeParse(c).success);
  });
});

describe('[BRM-ANLATICI] session summary (docs/07 §6)', () => {
  it('counts changed files by role, test runs, installs, commits, tokens, waits and what needs a look', () => {
    const events: SeyirEvent[] = [
      ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0),
      ev('prompt.submitted', { length: 10, preview: 'iade ekle' }, T0 + 1000),
      edit('/Users/demo/shop/api/refunds.py', 'w1', T0 + 2000),
      done('w1', T0 + 2100),
      edit('/Users/demo/shop/api/orders.py', 'w2', T0 + 2200),
      done('w2', T0 + 2300),
      edit('/Users/demo/shop/tests/test_refunds.py', 'w3', T0 + 2400),
      done('w3', T0 + 2500),
      edit('/Users/demo/shop/.env', 'w4', T0 + 2600),
      done('w4', T0 + 2700),
      edit('/Users/demo/shop/src/util.py', 'w5', T0 + 2800),
      done('w5', T0 + 2900),
      bash('uv add httpx pydantic-settings', 'i1', 'install', T0 + 3000),
      done('i1', T0 + 3100),
      bash('pytest -q', 't1', 'test', T0 + 4000),
      done('t1', T0 + 5000, { ok: false, exitCode: 1, testSummary: { passed: 3, failed: 1, total: 4 } }),
      bash('pytest -q', 't2', 'test', T0 + 6000),
      done('t2', T0 + 7000, { testSummary: { passed: 4, failed: 0, total: 4 } }),
      bash('curl -s localhost:8000/health', 'h1', 'web', T0 + 7100),
      done('h1', T0 + 7200, { ok: false, exitCode: 7 }),
      ev('permission.requested', { tool: 'Bash', target: 'git push --force' }, T0 + 8000),
      bash('git push --force', 'p1', 'vcs', T0 + 68_000),
      done('p1', T0 + 69_000),
      bash('git add -A && git commit -m "iade"', 'c1', 'vcs', T0 + 70_000),
      done('c1', T0 + 71_000),
      ev('turn.completed', { backgroundTasks: 0 }, T0 + 72_000),
    ];
    const s = reduceSession(events, T0 + 80_000);
    const report = summarizeSession(events, s, tr);
    expect(report.lines).toEqual([
      '5 dosya değişti (sunucu tarafı: 2, gizli ayar: 1, test: 1, diğer kod: 1)',
      'Testler 2 kez çalıştırıldı; son sonuç: başarılı',
      '2 kütüphane kuruldu: httpx, pydantic-settings',
      '1 commit atıldı',
      'Bir kez iznin beklendi (1 dk)',
    ]);
    expect(report.attention).toBe(
      'Dikkat: .env dosyası düzenlendi; 1 riskli komut istendi; 1 komut hata verdi ve yeniden denenmedi.',
    );
    const english = summarizeSession(events, s, en);
    expect(english.lines[0]).toBe('5 files changed (server side: 2, secrets: 1, tests: 1, other code: 1)');
    expect(english.header).toMatch(/^In this session \(.+ of active work, 1 turn\):$/);
  });

  it('an empty session says so', () => {
    const events = [ev('session.started', { source: 'startup', cwd: '/Users/demo/shop' }, T0)];
    expect(summarizeSession(events, reduceSession(events, T0), tr).lines).toEqual([
      'Bu oturumda henüz bir şey olmadı.',
    ]);
  });
});

describe('[BRM-ANLATICI] units', () => {
  it('durations, counts, amounts and lists read naturally in both languages', () => {
    expect(formatDuration(40_000, 'tr')).toBe('40 sn');
    expect(formatDuration(72 * 60_000, 'tr')).toBe('1 sa 12 dk');
    expect(formatDuration(60 * 60_000, 'en')).toBe('1 h');
    expect(formatDuration(5 * 60_000, 'en')).toBe('5 min');
    // From a day on, days and hours; the minutes are dropped as seconds are above a minute.
    expect(formatDuration((23 * 60 + 59) * 60_000, 'tr')).toBe('23 sa 59 dk');
    expect(formatDuration(24 * 3_600_000, 'tr')).toBe('1 gün');
    expect(formatDuration((76 * 60 + 15) * 60_000, 'tr')).toBe('3 gün 4 sa');
    expect(formatDuration((76 * 60 + 15) * 60_000, 'en')).toBe('3 d 4 h');
    expect(formatCount(950, 'tr')).toBe('950');
    expect(formatCount(18_400, 'tr')).toBe('18 bin');
    expect(formatCount(1_800_000, 'tr')).toBe('1,8 milyon');
    expect(formatCount(1_800_000, 'en')).toBe('1.8 million');
    expect(formatUsd(4.2, 'tr')).toBe('4,20 $');
    expect(formatUsd(4.2, 'en')).toBe('$4.20');
    expect(formatList(['a', 'b', 'c'], 'tr')).toBe('a, b ve c');
    expect(formatList(['a'], 'en')).toBe('a');
  });
});
