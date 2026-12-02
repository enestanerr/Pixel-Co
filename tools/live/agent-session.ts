// The steps the live checks of the other agents share (CNL-CODEX, CNL-GEMINI; docs/16 §6, docs/19 §7,
// decision 0032). Enes runs them on their own machine with `pnpm test:live CNL-CODEX` or `CNL-GEMINI`;
// the gate only requires that they exist and reports them as not run. A check never writes the agent's
// settings itself (Enes does, with `setup --agent`), never starts an agent session and never prints a
// payload, a prompt, a tool answer or a file's contents: it names each step, waits for Enter, then
// reads what the running engine saw through its API.
import { createInterface } from 'node:readline/promises';
import { brand, type EventKind, type SessionSummary, type SetupAgentKind } from '@seyir/core';
import { EngineClient, findEngine, resolveHome } from '@seyir/engine';

type Verdict = 'geçti' | 'kaldı' | 'henüz yok' | 'atlandı';
interface Step {
  step: string;
  verdict: Verdict;
  note: string;
}

export interface AgentLive {
  group: 'CNL-CODEX' | 'CNL-GEMINI';
  agent: Exclude<SetupAgentKind, 'claude-code'>;
  /** The agent's name as its maker writes it. */
  name: string;
  /** What Enes does in the agent before its hooks run, if anything (Codex: the /hooks window). */
  approve?: string;
  /** Where the usage of each request comes from, for the note when it does not come. */
  usageFrom: string;
  /** Whether the agent gives a limit percentage (docs/16 §1). */
  limits: boolean;
  /** The tool the agent writes a file with, for the note (Codex: `apply_patch`). */
  editTool: string;
  /**
   * Whether to offer the shell profile check (Codex runs a hook through a shell that reads the person's
   * profile: decision 0032 annex 13, security finding 6).
   */
  profileCheck?: boolean;
}

/** The file the agent is asked to write and then delete, in the folder Enes opens the session in. */
const TRY_FILE = 'canli-deneme.txt';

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

export async function runAgentLive(spec: AgentLive): Promise<never> {
  const steps: Step[] = [];
  const record = (step: string, verdict: Verdict, note: string) => {
    steps.push({ step, verdict, note });
    console.log(`   → ${step}: ${verdict} (${note})`);
  };
  const finish = (): never => {
    console.log('\nSonuç (kapı raporuna olduğu gibi yapıştırılabilir):\n');
    console.log('| Adım | Sonuç | Not |');
    console.log('| --- | --- | --- |');
    for (const s of steps) console.log(`| ${s.step} | ${s.verdict} | ${s.note} |`);
    process.exit(steps.some((s) => s.verdict === 'kaldı') ? 1 : 0);
  };

  const ref = findEngine(resolveHome(process.env));
  if (!ref) {
    console.error(`Motor çalışmıyor. Önce başka bir terminalde: ${brand.cli} start`);
    process.exit(1);
  }
  const client = new EngineClient(ref);
  const status = async () => {
    const r = await client.setupStatus('tr');
    return r.ok ? r.data.agents.find((a) => a.agent === spec.agent) : undefined;
  };
  /** This agent's sessions that started after `since`, across every project, oldest first. */
  const newSessions = async (since: number): Promise<SessionSummary[]> => {
    const projects = await client.projects();
    if (!projects.ok) return [];
    const found: SessionSummary[] = [];
    for (const p of projects.data.items) {
      const page = await client.sessions(p.id, 20);
      if (!page.ok) continue;
      for (const s of page.data.items) if (s.agent === spec.agent && s.startedAt >= since) found.push(s);
    }
    return found.sort((a, b) => a.startedAt - b.startedAt);
  };
  const events = async (sessionId: string, kinds: EventKind[]) => {
    const r = await client.events(sessionId, kinds);
    return r.ok ? r.data.items : [];
  };
  /** The format guard's record of this agent's channel (decision 0032 annex 4, 13): counts only. */
  const format = async (channel: 'hook' | 'transcript') => {
    const r = await client.health();
    return r.ok ? r.data.format.find((f) => f.agent === spec.agent && f.channel === channel) : undefined;
  };
  const rateNote = (f: { rate?: number; window: number; missingFields: unknown[]; unknownNames: unknown[] }) =>
    `%${Math.round((f.rate ?? 0) * 100)} tanındı (son ${f.window} kayıt; ${f.missingFields.length} eksik alan türü, ${f.unknownNames.length} bilinmeyen olay adı)`;

  console.log(`${brand.name} canlı testi ${spec.group} (docs/16 §6)`);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const enter = async (text: string) => {
    await rl.question(`\n${text}\n[Enter] `);
  };
  const yes = async (text: string): Promise<boolean> => {
    for (;;) {
      const a = (await rl.question(`${text} (e/h) `)).trim().toLowerCase();
      if (a === 'e' || a === 'h') return a === 'e';
    }
  };
  const done = (): never => {
    rl.close();
    return finish();
  };

  // 1. Level 1 through the engine's plan: shown, approved, written with a backup (decision 0032 annex 11).
  await enter(
    `1) Başka bir terminalde \`${brand.cli} setup --agent ${spec.agent}\` yazın; gösterilen farkı okuyup onaylayın. Sonra Enter'a basın.`,
  );
  const set = await status();
  record(
    'Seviye 1 kurulumu',
    set && set.level >= 1 && set.channels.hooks === 'on' ? 'geçti' : 'kaldı',
    set ? `seviye ${set.level}, kancalar ${set.channels.hooks}` : `${spec.name} kurulum durumu okunamadı`,
  );

  // 2. A new session within 60 s of pressing Enter; the agent's own approval first, if it asks for one.
  await enter(
    `2) ${spec.approve ? `${spec.approve} ` : ''}Enter'a bastıktan sonra 60 saniye içinde bir proje klasöründe yeni bir ${spec.name} oturumu açın.`,
  );
  const opened = Date.now();
  const first = await until(async () => {
    const found = await newSessions(opened);
    return found.length > 0 ? found : undefined;
  }, 60_000);
  const session = first?.[first.length - 1];
  record(
    'Oturum başladı (60 sn)',
    session ? 'geçti' : 'kaldı',
    session
      ? `Enter'dan ${Math.round((session.startedAt - opened) / 1000)} sn sonra`
      : `60 sn içinde yeni ${spec.name} oturumu görünmedi: kancalar onaylandı mı, oturum kurulumdan sonra mı açıldı`,
  );
  if (!session) return done();

  // 3. Live feed: the tools the agent runs, each start with its finish.
  await enter(
    `3) ${spec.name}'a şunu yazın: "Bu klasördeki dosyaları listele ve README dosyasını oku; hiçbir dosyayı değiştirme." İzin sorulursa verin. Yanıt bitince Enter'a basın.`,
  );
  const tools = await until(async () => {
    const list = await events(session.id, ['tool.started', 'tool.finished']);
    const started = list.filter((e) => e.kind === 'tool.started').length;
    const finished = list.filter((e) => e.kind === 'tool.finished').length;
    return finished > 0 ? { started, finished } : undefined;
  }, 20_000);
  record(
    'Canlı akış: araç başladı ve bitti',
    tools ? 'geçti' : 'kaldı',
    tools ? `${tools.started} başlangıç, ${tools.finished} bitiş` : 'araç olayı görülmedi',
  );
  const turn = await until(async () => {
    const list = await events(session.id, ['turn.completed']);
    return list.length > 0 ? list.length : undefined;
  }, 20_000);
  record('Tur bitti', turn ? 'geçti' : 'kaldı', turn ? `${turn} tur` : 'turn.completed görülmedi');

  // 4. Usage of each request, measured (docs/16 §1).
  const usage = await until(async () => {
    const r = await client.session(session.id);
    return r.ok && r.data.usage.provenance !== 'unknown' ? r.data.usage : undefined;
  }, 30_000);
  record(
    'Kullanım görünür',
    usage ? 'geçti' : 'kaldı',
    usage ? `${usage.provenance}, ${usage.input + usage.output} belirteç` : `kullanım gelmedi (${spec.usageFrom})`,
  );

  // 4b. A file written by the agent: Codex's `apply_patch`, Gemini's own write tool (decision 0032 annex 8).
  await enter(
    `3b) ${spec.name}'a şunu yazın: "Bu klasörde ${TRY_FILE} adında bir dosya oluştur, içine yalnız deneme yaz; sonra bu dosyayı sil." İzin sorulursa verin. Yanıt bitince Enter'a basın.`,
  );
  const wrote = await until(async () => {
    const list = await events(session.id, ['tool.started']);
    const hit = list.find(
      (e) =>
        e.kind === 'tool.started' &&
        (e.category === 'create' || e.category === 'edit') &&
        [e.target ?? '', ...e.paths].some((p) => p.endsWith(TRY_FILE)),
    );
    return hit?.kind === 'tool.started' ? hit : undefined;
  }, 20_000);
  record(
    'Dosya yazma görünür',
    wrote ? 'geçti' : 'kaldı',
    wrote
      ? `${wrote.tool}, ${wrote.category}`
      : `${spec.editTool} çağrısında ${TRY_FILE} görülmedi (yamanın alanı doğrulanmadı: karar 0032 madde 16)`,
  );

  // 4c. The recognition rate of the agent's hooks (the format guard, decision 0032 annex 4).
  const hooks = await format('hook');
  record(
    'Kancaların tanınma oranı',
    hooks && hooks.rate !== undefined && !hooks.low ? 'geçti' : hooks?.rate === undefined ? 'henüz yok' : 'kaldı',
    hooks ? rateNote(hooks) : `${spec.name} kancalarından kayıt sayılmadı`,
  );

  // 5. The limit percentage: from the agent's own files, or said to be not given.
  if (spec.limits) {
    const windows = await until(async () => {
      const r = await client.limits();
      const mine = r.ok ? r.data.windows.filter((w) => w.agent === spec.agent && w.measuredAt >= opened) : [];
      return mine.length > 0 ? mine : undefined;
    }, 30_000);
    record(
      'Sınır yüzdesi',
      windows ? 'geçti' : 'henüz yok',
      windows
        ? windows.map((w) => `${w.kind} %${Math.round(w.usedPct)}`).join(', ')
        : 'abonelik yoksa ya da oturum dosyası sınır yazmadıysa beklenir',
    );
  }

  // 6. The Workshop: the badge, and what the agent does not give said as such.
  await enter(
    `4) Tarayıcıda Atölye'de bu oturumu açın. "Şimdi" kartının köşesinde ${spec.name} yazmalı; oturumun üstünde "${spec.name} oturumunda olmayanlar:" satırı olmalı.${spec.limits ? '' : ` Yakıt kartında "${spec.name} sınır yüzdesi vermiyor" yazmalı.`} Bakıp Enter'a basın.`,
  );
  const shown = await yes(`   Rozet ve "vermiyor" satırları görünüyor mu?`);
  record('Atölye: rozet ve eksikler', shown ? 'geçti' : 'kaldı', shown ? 'Enes gördü' : 'Enes görmedi');

  // 6b. A shell profile that prints (decision 0032 annex 13, security finding 6): Enes only, optional.
  if (spec.profileCheck) {
    const tried = await yes(
      `   4b) İsteğe bağlı: kabuk profilinize (Windows dışında ~/.profile, ~/.bash_profile ya da ~/.zprofile; Windows'ta cmd'nin AutoRun ayarı) geçici olarak "echo deneme" satırını ekleyip yeni bir ${spec.name} oturumunda bir dosya listeletin, sonra satırı kaldırın. Denediniz mi?`,
    );
    if (!tried) record('Profil çıktısı (güvenlik 6)', 'atlandı', 'Enes denemedi');
    else {
      const broke = await yes(`   ${spec.name} kancayla ilgili bir hata ya da uyarı gösterdi mi, ya da araç durdu mu?`);
      record(
        'Profil çıktısı (güvenlik 6)',
        broke ? 'kaldı' : 'geçti',
        broke ? 'profilin bastığı satır kancanın cevabı sayıldı: kalan risk gerçek' : 'ajan profil çıktısını yok saydı',
      );
    }
  }

  // 7. The history import of this agent's files: their recognition rate (decision 0032 annex 10).
  await enter(
    `5) ${spec.name} oturumunu kapatın. Başka bir terminalde \`${brand.cli} import\` yazın; bitince Enter'a basın.`,
  );
  const imported = await format('transcript');
  record(
    'Geçmişin tanınma oranı',
    imported && imported.rate !== undefined && !imported.low
      ? 'geçti'
      : imported?.rate === undefined
        ? 'henüz yok'
        : 'kaldı',
    imported
      ? rateNote(imported)
      : 'satır okunmadı (Gemini: kancaların izlediği oturum ve son 30 dakikada değişen sohbet içe aktarılmaz)',
  );

  // 8. Undo by name: only our entries go (docs/06 §7).
  await enter(
    `6) Başka bir terminalde \`${brand.cli} setup --agent ${spec.agent} --undo\` yazıp onaylayın. Sonra Enter'a basın.`,
  );
  const after = await status();
  record(
    'Geri alma',
    after && after.level === 0 && after.channels.hooks === 'off' ? 'geçti' : 'kaldı',
    after ? `seviye ${after.level}, kancalar ${after.channels.hooks}` : 'kurulum durumu okunamadı',
  );
  return done();
}
