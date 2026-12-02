// group: CNL-MCP
// Live check of the MCP server with a real Claude Code session (docs/12 §9, docs/19 §7). Enes runs
// it on their own machine with `pnpm test:live CNL-MCP`; the gate only requires that it exists and
// reports it as not run. It never writes the agent's settings, never starts an agent session and
// never prints a payload, a tool answer or a file's contents: it names each step, waits for Enter,
// then reads what the running engine saw through its API. Three things are checked: the server
// shows as connected in the session, the agent calls `project_map`, and after `plan_report` the
// project's plan comes from the agent and shows in the workshop.
import { createInterface } from 'node:readline/promises';
import { brand, type EventKind, ProjectPlanReport, type SessionSummary } from '@seyir/core';
import { EngineClient, engineUrl, findEngine, resolveHome } from '@seyir/engine';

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

const home = resolveHome(process.env);
const ref = findEngine(home);
if (!ref) {
  console.error(`Motor çalışmıyor. Önce başka bir terminalde: ${brand.cli} start`);
  process.exit(1);
}
const client = new EngineClient(ref);

/** The tool names the agent gives this server's tools (`mcp__<server>__<tool>`). */
const toolName = (tool: string) => `mcp__${brand.mcpServerName}__${tool}`;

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

async function events(sessionId: string, kinds: EventKind[]) {
  const r = await client.events(sessionId, kinds);
  return r.ok ? r.data.items : [];
}

/** The project's plan as the workshop reads it (`GET /projects/:id/plan`). */
async function planOf(projectId: string): Promise<ProjectPlanReport | undefined> {
  if (!ref) return undefined;
  try {
    const res = await fetch(`${engineUrl(ref.port)}/api/v1/projects/${encodeURIComponent(projectId)}/plan`, {
      headers: { authorization: `Bearer ${ref.token}` },
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return undefined;
    const parsed = ProjectPlanReport.safeParse(await res.json());
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

console.log(`${brand.name} canlı testi CNL-MCP (docs/12 §9)`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const enter = async (text: string) => {
  await rl.question(`\n${text}\n[Enter] `);
};
/** A yes or no from Enes, for what only the agent's screen shows. */
async function yes(text: string): Promise<boolean> {
  for (;;) {
    const a = (await rl.question(`${text} (e/h) `)).trim().toLowerCase();
    if (a === 'e' || a === 'h') return a === 'e';
  }
}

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

// 1. Level 2 setup: the MCP entry (docs/06 §6), then a new session within 60 s of pressing Enter.
await enter(
  `1) MCP kaydı kurulu değilse başka bir terminalde \`${brand.cli} setup\` ile seviye 2'yi kurup onaylayın. Sonra Enter'a basın ve 60 saniye içinde bir proje klasöründe yeni bir Claude Code oturumu açın (açık oturumlar MCP kaydını yeniden okumaz).`,
);
const agent = await setupAgent();
record(
  'Seviye 2 kurulumu (MCP kaydı)',
  agent?.channels.mcp === 'on' ? 'geçti' : 'kaldı',
  agent ? `seviye ${agent.level}, MCP kaydı ${agent.channels.mcp ?? 'bilinmiyor'}` : 'kurulum durumu okunamadı',
);
const opened = Date.now();
const first = await until(async () => {
  const found = await newSessions(opened);
  return found.length > 0 ? found : undefined;
}, 60_000);
if (first) await sleep(3000);
const session = await pickSession(first ? await newSessions(opened) : []);
record(
  'Oturum başladı (60 sn)',
  session ? 'geçti' : 'kaldı',
  session
    ? `Enter'dan ${Math.round((session.startedAt - opened) / 1000)} sn sonra`
    : '60 sn içinde yeni oturum görünmedi: kancalar bağlı mı (seviye 1), oturum kurulumdan sonra mı açıldı',
);
if (!session) {
  rl.close();
  finish();
}
const id = session?.id ?? '';
const projectId = session?.projectId ?? '';

// 2. The server shows as connected: only the agent's own screen says so.
await enter(
  `2) Claude Code'da \`/mcp\` yazın ve sunucu listesine bakın; \`${brand.mcpServerName}\` sunucusu bağlı (connected) görünmeli. Listeyi kapatıp Enter'a basın.`,
);
const connected = await yes(`   \`${brand.mcpServerName}\` bağlı görünüyor mu?`);
record('Sunucu bağlı görünür', connected ? 'geçti' : 'kaldı', connected ? 'Enes gördü' : 'Enes görmedi');

// 3. The agent reads the map through the server (its hooks name the tool it called).
await enter(
  `3) Claude Code'a şunu yazın: "project_map aracıyla bu projenin haritasına bak ve projeyi bana iki cümleyle anlat." Araç izni sorulursa izin verin. Yanıt bitince Enter'a basın.`,
);
const mapCalls = await until(async () => {
  const tools = await events(id, ['tool.started', 'tool.finished']);
  const startedIds = tools.flatMap((e) =>
    e.kind === 'tool.started' && e.tool === toolName('project_map') ? [e.toolUseId] : [],
  );
  const finished = tools.filter((e) => e.kind === 'tool.finished' && startedIds.includes(e.toolUseId));
  return finished.length > 0
    ? { started: startedIds.length, ok: finished.filter((e) => e.kind === 'tool.finished' && e.ok).length }
    : undefined;
}, 20_000);
record(
  'Ajan project_map çağırdı',
  mapCalls && mapCalls.ok > 0 ? 'geçti' : 'kaldı',
  mapCalls ? `${mapCalls.started} çağrı, ${mapCalls.ok} başarılı` : `${toolName('project_map')} çağrısı görülmedi`,
);

// 4. The agent reports a plan; the project's plan now comes from the agent (A8.11).
await enter(
  `4) Claude Code'a şunu yazın: "Bu projeye kısa bir README bölümü eklemek için üç adımlı bir plan yap, plan_report ile bildir ve ilk adımı step_update ile başlat; dosyalara dokunma." Yanıt bitince Enter'a basın.`,
);
const plan = await until(async () => {
  const p = await planOf(projectId);
  return p?.plan?.source === 'mcp' ? p : undefined;
}, 20_000);
record(
  'plan_report sonrası plan',
  plan?.plan && plan.plan.steps.length > 0 ? 'geçti' : 'kaldı',
  plan?.plan
    ? `kaynak ${plan.plan.source}, ${plan.plan.steps.length} adım, ${plan.plan.steps.filter((s) => s.status === 'active').length} etkin`
    : 'projenin planı ajandan gelmiyor',
);
await enter(
  "   Tarayıcıda Atölye'yi açıp bu projenin sayfasına bakın: plan ve adımları görünmeli. Sonra Enter'a basın.",
);
const shown = await yes("   Atölye'de plan görünüyor mu?");
record("Plan Atölye'de görünür", shown ? 'geçti' : 'kaldı', shown ? 'Enes gördü' : 'Enes görmedi');

rl.close();
finish();

function finish(): never {
  console.log('\nSonuç (kapı raporuna olduğu gibi yapıştırılabilir):\n');
  console.log('| Adım | Sonuç | Not |');
  console.log('| --- | --- | --- |');
  for (const s of steps) console.log(`| ${s.step} | ${s.verdict} | ${s.note} |`);
  process.exit(steps.some((s) => s.verdict === 'kaldı') ? 1 : 0);
}
