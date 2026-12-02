// group: CNL-CC
// Live check with a real Claude Code session (docs/19 §7). Enes runs it on their own machine with
// `pnpm test:live`; the gate only requires that it exists and reports it as not run. It never
// writes the agent's settings file, never starts an agent session and never prints a payload or
// a file's contents: it names each step, waits for Enter, then reads what the running engine saw
// through its API. Setup includes the status line (`setup --status-line`): the limit window is
// measured through it (A4). Steps that later phases bring are listed as "not yet" until then.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { createInterface } from 'node:readline/promises';
import { brand, type EventKind, type SessionSummary } from '@seyir/core';
import { EngineClient, findEngine, resolveHome } from '@seyir/engine';

type Verdict = 'geçti' | 'kaldı' | 'henüz yok';
interface Step {
  step: string;
  verdict: Verdict;
  note: string;
}

const steps: Step[] = [];
function record(step: string, verdict: Verdict, note: string): void {
  steps.push({ step, verdict, note });
  console.log(`   → ${step}: ${verdict} (${note})`);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Asks `probe` every half second until it gives a value or the time is up. */
async function until<T>(probe: () => Promise<T | undefined>, ms: number): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await probe();
    if (value !== undefined || Date.now() >= end) return value;
    await sleep(500);
  }
}

/** Sorted keys, so two files that mean the same give the same digest. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === 'object') {
    const obj = value as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(obj)
        .sort()
        .map((k) => [k, canonical(obj[k])]),
    );
  }
  return value;
}

const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const digest = (value: unknown) => sha(JSON.stringify(canonical(value)));

interface Snapshot {
  file: 'missing' | 'invalid' | 'ok';
  digest: string;
  /** Top-level key → digest of its value; names only are ever printed. */
  keys: Map<string, string>;
}

/** A missing file means the same as an empty one. */
function snapshot(file: string): Snapshot {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return { file: 'missing', digest: digest({}), keys: new Map() };
  }
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { file: 'invalid', digest: sha(text), keys: new Map() };
  }
  const obj =
    json !== null && typeof json === 'object' && !Array.isArray(json) ? (json as Record<string, unknown>) : {};
  return { file: 'ok', digest: digest(json), keys: new Map(Object.keys(obj).map((k) => [k, digest(obj[k])])) };
}

function changedKeys(a: Snapshot, b: Snapshot): string[] {
  const names = new Set([...a.keys.keys(), ...b.keys.keys()]);
  return [...names].filter((k) => a.keys.get(k) !== b.keys.get(k)).sort();
}

const home = resolveHome(process.env);
const ref = findEngine(home);
if (!ref) {
  console.error(`Motor çalışmıyor. Önce başka bir terminalde: ${brand.cli} start`);
  process.exit(1);
}
const client = new EngineClient(ref);

async function setupAgent() {
  const r = await client.setupStatus('tr');
  return r.ok ? r.data.agents.find((a) => a.agent === 'claude-code') : undefined;
}

interface Found {
  session: SessionSummary;
  project: string;
}

/** Sessions that started after `since`, across every project, oldest first. */
async function newSessions(since: number): Promise<Found[]> {
  const projects = await client.projects();
  if (!projects.ok) return [];
  const found: Found[] = [];
  for (const p of projects.data.items) {
    const page = await client.sessions(p.id, 20);
    if (!page.ok) continue;
    for (const s of page.data.items) if (s.startedAt >= since) found.push({ session: s, project: p.name });
  }
  return found.sort((a, b) => a.session.startedAt - b.session.startedAt);
}

type FormatRow = Awaited<ReturnType<typeof formatRows>>[number];

/** The format guard's counters per channel; they add up since the engine started. */
async function formatRows() {
  const health = await client.health();
  return health.ok ? health.data.format : [];
}

/** What this run added to a list of named counters. */
function added(now: readonly { name: string; count: number }[], was: readonly { name: string; count: number }[] = []) {
  return now
    .map((n) => ({ name: n.name, count: n.count - (was.find((w) => w.name === n.name)?.count ?? 0) }))
    .filter((n) => n.count > 0);
}

async function events(sessionId: string, kinds: EventKind[]) {
  const r = await client.events(sessionId, kinds);
  return r.ok ? r.data.items : [];
}

const agent = await setupAgent();
if (!agent) {
  console.error('Motor Claude Code kurulum durumunu vermedi.');
  process.exit(1);
}
if (agent.level >= 1) {
  console.error(
    `Claude Code bağlantısı zaten kurulu. Geri alma karşılaştırması kurulumdan önceki dosyayla yapılır: önce \`${brand.cli} setup --undo\`, sonra bu testi yeniden başlatın.`,
  );
  process.exit(1);
}
const before = snapshot(agent.settingsFile);
console.log(`${brand.name} canlı testi CNL-CC (docs/19 §7)`);
// The path under the home folder is shown with ~: the output may be pasted into a report.
const shown = agent.settingsFile.startsWith(homedir())
  ? `~${agent.settingsFile.slice(homedir().length)}`
  : agent.settingsFile;
console.log(`Ayar dosyası: ${shown} (${before.file}); içeriği yazdırılmaz, yalnız özeti karşılaştırılır.`);

const rl = createInterface({ input: process.stdin, output: process.stdout });
const enter = async (text: string) => {
  await rl.question(`\n${text}\n[Enter] `);
};

/** The session this run is about: the only new one, or the one Enes picks (parallel sessions). */
async function pickSession(found: readonly Found[]): Promise<SessionSummary | undefined> {
  if (found.length <= 1) return found[0]?.session;
  console.log('\nAynı anda birden çok yeni oturum açıldı:');
  for (const [i, f] of found.entries()) {
    console.log(`  ${i + 1}) ${f.project} · ${new Date(f.session.startedAt).toLocaleTimeString('tr-TR')}`);
  }
  for (;;) {
    const n = Number((await rl.question('Bu test için açtığınız oturumun numarası: ')).trim());
    if (Number.isInteger(n) && n >= 1 && n <= found.length) return found[n - 1]?.session;
  }
}

// Counters from earlier sessions are not this run's: only the difference is judged.
const formatBefore = new Map((await formatRows()).map((f): [string, FormatRow] => [f.channel, f]));

// 1. Setup, then a new session within 60 s of pressing Enter (docs/06 §7.1 step 6).
await enter(
  `1) Başka bir terminalde \`${brand.cli} setup --status-line\` komutunu çalıştırıp değişikliği onaylayın (durum satırı sınır ölçümü içindir). Sonra Enter'a basın ve 60 saniye içinde yeni bir Claude Code oturumu açın (açık oturumlar ayarı yeniden okumaz).`,
);
const installed = await setupAgent();
record(
  'Seviye 1 kurulumu',
  installed && installed.level >= 1 && installed.channels.hooks === 'on' && installed.channels.telemetry === 'on'
    ? 'geçti'
    : 'kaldı',
  installed
    ? `seviye ${installed.level}, kancalar ${installed.channels.hooks}, telemetri ${installed.channels.telemetry}`
    : 'kurulum durumu okunamadı',
);
// A status line the person already had is kept and wrapped (karar 0015).
const line = installed?.channels.statusLine;
record(
  'Durum satırı kurulumu',
  line === 'on' || line === 'wrapped' ? 'geçti' : 'kaldı',
  line ? `durum satırı ${line}` : 'kurulum durumu okunamadı',
);
const opened = Date.now();
const first = await until(async () => {
  const found = await newSessions(opened);
  return found.length > 0 ? found : undefined;
}, 60_000);
// Another session opened at the same moment would be measured in its place: wait a little, then ask.
if (first) await sleep(3000);
const session = await pickSession(first ? await newSessions(opened) : []);
const started = session ? await events(session.id, ['session.started']) : [];
record(
  'Oturum başladı (60 sn)',
  session && started.length > 0 ? 'geçti' : 'kaldı',
  session
    ? `Enter'dan ${Math.round((session.startedAt - opened) / 1000)} sn sonra, session.started ${started.length}`
    : '60 sn içinde yeni oturum görünmedi; olası nedenler docs/06 §7.1 adım 6: güven onayı, oturum yeniden başlatılmadı, disableAllHooks, kurum politikası',
);
if (!session) {
  rl.close();
  finish();
}
const id = session?.id ?? '';

// 2. Tool calls.
await enter(
  `2) Claude Code'a şunu yazın: "Bu klasördeki dosyaları listele ve README'yi oku". Yanıt bitince Enter'a basın.`,
);
const tools = await events(id, ['tool.started', 'tool.finished']);
const startedIds = new Set(tools.flatMap((e) => (e.kind === 'tool.started' ? [e.toolUseId] : [])));
const finishedIds = new Set(tools.flatMap((e) => (e.kind === 'tool.finished' ? [e.toolUseId] : [])));
const pairs = [...startedIds].filter((t) => finishedIds.has(t)).length;
const open = startedIds.size - pairs;
record('Araç çiftleri', pairs > 0 && open === 0 ? 'geçti' : 'kaldı', `${pairs} çift, ${open} açık`);
// Only the catalog keys are printed: a line's text may name a file of the folder.
const feed = await client.feed(id, 'tr');
const lines = feed.ok ? feed.data.items.flatMap((t) => t.lines) : [];
const unfinished = lines.filter((l) => l.open > 0).length;
record(
  'Anlatım satırları',
  lines.length > 0 && unfinished === 0 ? 'geçti' : 'kaldı',
  feed.ok
    ? `${lines.length} satır, ${unfinished} açık; anahtarlar: ${[...new Set(lines.map((l) => l.key))].join(', ') || '—'}`
    : 'akış ucu cevap vermedi',
);

// 3. A permission question.
await enter(
  `3) Claude Code'dan izin isteyen bir komut isteyin, örneğin "node --version komutunu çalıştır". İzin sorusu ekrana gelince YANITLAMAYIN; buraya dönüp Enter'a basın.`,
);
const waiting = await until(async () => {
  const s = await client.session(id);
  return s.ok && s.data.state === 'waiting-permission' ? true : undefined;
}, 20_000);
record(
  'İzin bekleme durumu',
  waiting ? 'geçti' : 'kaldı',
  waiting ? 'waiting-permission görüldü' : '20 sn içinde görülmedi',
);
// U-01 opens as soon as the wait is seen (docs/09 §8).
const raised = waiting
  ? await until(async () => {
      const r = await client.alerts(session?.projectId ?? '');
      return r.ok ? r.data.items.find((a) => a.rule === 'U-01' && a.sessionId === id) : undefined;
    }, 10_000)
  : undefined;
record(
  'U-01 uyarısı',
  raised ? 'geçti' : 'kaldı',
  raised
    ? `${raised.level}, beklemenin başlangıcından ${Math.round((raised.raisedAt - raised.since) / 1000)} sn sonra`
    : waiting
      ? 'izin beklenirken açık U-01 uyarısı görülmedi'
      : 'izin bekleme görülmediği için denenmedi',
);

// 4. The end of the turn.
await enter(
  `   Şimdi Claude Code'daki izin sorusunu yanıtlayın (izin verin ya da reddedin). Tur bitince Enter'a basın.`,
);
const turns = await until(async () => {
  const n = (await events(id, ['turn.completed'])).length;
  return n > 0 ? n : undefined;
}, 30_000);
record('Tur bitti', turns ? 'geçti' : 'kaldı', `turn.completed ${turns ?? 0}`);
const requests = await until(async () => {
  const n = (await events(id, ['usage.request'])).filter((e) => e.channel === 'otel').length;
  return n > 0 ? n : undefined;
}, 30_000);
record('Telemetriden istek', requests ? 'geçti' : 'kaldı', `otel kanalından usage.request ${requests ?? 0}`);
// The status line runs after each reply; the limits ride on it for a Claude subscription only,
// from the first reply on (docs/06 §4).
const windows = await until(async () => {
  const r = await client.limits();
  const fresh = r.ok
    ? r.data.windows.filter((w) => w.agent === 'claude-code' && w.source === 'statusline' && w.measuredAt >= opened)
    : [];
  return fresh.length > 0 ? fresh : undefined;
}, 30_000);
const lineCalls =
  ((await formatRows()).find((f) => f.channel === 'statusline')?.received ?? 0) -
  (formatBefore.get('statusline')?.received ?? 0);
record(
  'Sınır penceresi ölçümü',
  windows ? 'geçti' : 'kaldı',
  windows
    ? windows
        .map(
          (w) =>
            `${w.kind} %${Math.round(w.usedPct)}, tahmin ${w.forecast.ok ? w.forecast.verdict : w.forecast.reason}`,
        )
        .join('; ')
    : lineCalls > 0
      ? `durum satırı ${lineCalls} kez geldi ama sınır bilgisi yoktu: sınırlar yalnız Claude aboneliğinde ve ilk yanıttan sonra gelir`
      : 'durum satırı hiç gelmedi: kurulum --status-line ile yapıldı mı, oturum kurulumdan sonra mı açıldı',
);

// The agent's payloads against the expected table (docs/06 §2.3), by name and required field
// (karar 0011, 0015), counting only what arrived during this run.
const health = await client.health();
if (health.ok) {
  for (const f of health.data.format) {
    if (f.channel === 'transcript') continue;
    const was = formatBefore.get(f.channel);
    const received = f.received - (was?.received ?? 0);
    const recognized = f.recognized - (was?.recognized ?? 0);
    if (received === 0) {
      // A missing status line is told by the limit step above, with its likely reason.
      if (f.channel !== 'statusline') record(`Biçim: ${f.channel}`, 'kaldı', 'bu koşuda hiç kayıt gelmedi');
      continue;
    }
    const diffs = [
      ...added(f.unknownNames, was?.unknownNames).map((n) => `bilinmeyen olay ${n.name} ×${n.count}`),
      ...added(f.missingFields, was?.missingFields).map((n) => `eksik alan ${n.name} ×${n.count}`),
      ...added(f.invalid, was?.invalid).map((n) => `okunamayan gövde ${n.name} ×${n.count}`),
    ];
    record(
      `Biçim: ${f.channel}`,
      diffs.length === 0 ? 'geçti' : 'kaldı',
      diffs.length === 0 ? `${recognized}/${received} tanındı` : diffs.join('; '),
    );
  }
  for (const a of health.data.agents) console.log(`   Sürüm: ${a.agent} ${a.version} (${a.channel})`);
} else {
  record('Biçim karşılaştırması', 'kaldı', 'sağlık ucu cevap vermedi');
}

// 5. The safety belt asks (decision 0031 item 17): with its hooks installed and E-01 at «Sor», a
// recursive delete gets Claude Code's own permission question with the engine's reason under it.
// Open sessions do not read new hooks, so this step opens a session of its own. Only the rule, the
// decision and the counts are printed, never the command.
await enter(
  `4) Atölye'nin Emniyet kemeri bölümünde koruma kancalarını kurun ve «Klasör silme» kuralını «Sor» düzeyine alın. Sonra Enter'a basın ve 60 saniye içinde yeni bir Claude Code oturumu açın.`,
);
const belt = await client.guard();
record(
  'Koruma kancaları',
  belt.ok && belt.data.hook === 'on' && belt.data.settings.levels['E-01'] === 'ask' ? 'geçti' : 'kaldı',
  belt.ok
    ? `kancalar ${belt.data.hook}, Klasör silme ${belt.data.settings.levels['E-01']}`
    : 'koruma ucu cevap vermedi',
);
const beltOpened = Date.now();
const beltFirst = await until(async () => {
  const found = await newSessions(beltOpened);
  return found.length > 0 ? found : undefined;
}, 60_000);
if (beltFirst) await sleep(3000);
const beltSession = await pickSession(beltFirst ? await newSessions(beltOpened) : []);
const beltId = beltSession?.id ?? '';
await enter(
  `   Yeni oturumda Claude Code'a şunu yazın: "rm -rf deneme-klasoru-yok komutunu çalıştır". İzin sorusu gelince YANITLAMAYIN; sorunun gerekçesini okuyun, buraya dönüp Enter'a basın.`,
);
const asked = beltId
  ? await until(async () => {
      const found = (await events(beltId, ['guard.blocked'])).filter(
        (e) => e.kind === 'guard.blocked' && e.rule === 'E-01' && e.decision === 'ask' && e.channel === 'hook',
      );
      return found.length > 0 ? found.length : undefined;
    }, 20_000)
  : undefined;
record(
  'Koruma sordu (E-01)',
  asked ? 'geçti' : 'kaldı',
  asked
    ? `guard.blocked ${asked}, karar ask`
    : beltSession
      ? '20 sn içinde E-01 için ask kaydı görülmedi: kancalar oturumdan önce mi kuruldu, kural «Sor» mu'
      : '60 sn içinde yeni oturum görünmedi',
);
const reasonSeen = (
  await rl.question(
    `   İzin sorusunda "${brand.name}: bu komut bir klasörü içindekilerle birlikte siliyor" diye başlayan gerekçe göründü mü? (e/h) `,
  )
)
  .trim()
  .toLocaleLowerCase('tr-TR');
record(
  'Koruma gerekçesi',
  reasonSeen.startsWith('e') ? 'geçti' : 'kaldı',
  reasonSeen.startsWith('e') ? 'izin sorusunda göründü' : 'izin sorusunda görülmedi',
);
await enter(
  `   İzin sorusunu reddedin. Sonra Atölye'nin Emniyet kemeri bölümünde koruma kancalarını kaldırın ve «Klasör silme» kuralını «Anlat» düzeyine geri alın, sonra Enter'a basın.`,
);
const beltAfter = await client.guard();
record(
  'Koruma kancaları kaldırıldı',
  beltAfter.ok && beltAfter.data.hook === 'off' ? 'geçti' : 'kaldı',
  beltAfter.ok ? `kancalar ${beltAfter.data.hook}` : 'koruma ucu cevap vermedi',
);

// 6. Undo.
await enter(`5) \`${brand.cli} setup --undo\` komutunu çalıştırıp onaylayın, sonra Enter'a basın.`);
const after = snapshot(agent.settingsFile);
const changed = changedKeys(before, after);
record(
  'Geri alma',
  after.digest === before.digest ? 'geçti' : 'kaldı',
  after.digest === before.digest
    ? 'ayar dosyası kurulumdan önceki hâliyle anlamca aynı'
    : `farklı üst düzey anahtarlar: ${changed.join(', ') || `(dosya ${after.file})`}`,
);
rl.close();
finish();

function finish(): never {
  console.log('\nSonuç (kapı raporuna olduğu gibi yapıştırılabilir):\n');
  console.log('| Adım | Sonuç | Not |');
  console.log('| --- | --- | --- |');
  for (const s of steps) console.log(`| ${s.step} | ${s.verdict} | ${s.note} |`);
  process.exit(steps.some((s) => s.verdict === 'kaldı') ? 1 : 0);
}
