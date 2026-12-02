// group: CNL-MOD
// Live check of the Claude Code plugin and its mod (docs/13 §9, decision 0029). Enes runs it on
// their own machine with `pnpm test:live CNL-MOD`; the gate only requires that it exists and reports
// it as not run. It runs `claude plugin validate --strict plugin` and `claude plugin test plugin`
// itself (no shell; when `claude` is a .cmd wrapper it prints the two commands to run by hand), then
// walks Enes through the band in a terminal session, the pane in VS Code (and that it shows the whole
// text "Send now" sends), the hooks arriving through the plugin's settings and the band without the
// engine. It never prints a payload or a token.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';
import { brand, type SessionSummary } from '@seyir/core';
import { EngineClient, findEngine, resolveHome } from '@seyir/engine';
import { root } from '../lib.ts';

type Verdict = 'geçti' | 'kaldı' | 'henüz yok';
const steps: { step: string; verdict: Verdict; note: string }[] = [];
function record(step: string, verdict: Verdict, note: string): void {
  steps.push({ step, verdict, note });
  console.log(`   → ${step}: ${verdict} (${note})`);
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const PLUGIN_DIR = path.join(root, 'plugin');

/** The hooks and `$` calls plugin/README.md lists between its markers. */
function listedTouches(): string[] {
  const readme = readFileSync(path.join(PLUGIN_DIR, 'README.md'), 'utf8');
  const block = readme.slice(readme.indexOf('<!-- mod-touches:start -->'), readme.indexOf('<!-- mod-touches:end -->'));
  const hooks = [...block.matchAll(/^- `([a-zA-Z.]+)`/gm)].map((m) => m[1] ?? '');
  const calls = [...block.matchAll(/`\$\.([a-z]+\.[a-zA-Z]+)`/g)].map((m) => m[1] ?? '');
  return [...new Set([...hooks, ...calls])].filter((t) => t !== '');
}

/** Runs `claude <args>` without a shell; undefined when it cannot be started that way. */
function claude(args: string[]): { status: number | null; output: string } | undefined {
  const r = spawnSync('claude', args, { cwd: root, encoding: 'utf8', timeout: 180_000 });
  if (r.error) return undefined;
  return { status: r.status, output: `${r.stdout ?? ''}\n${r.stderr ?? ''}` };
}

console.log(`${brand.name} canlı testi CNL-MOD (docs/13 §9)`);
const rl = createInterface({ input: process.stdin, output: process.stdout });
const enter = async (text: string) => {
  await rl.question(`\n${text}\n[Enter] `);
};
async function yes(text: string): Promise<boolean> {
  for (;;) {
    const a = (await rl.question(`${text} (e/h) `)).trim().toLowerCase();
    if (a === 'e' || a === 'h') return a === 'e';
  }
}

// 1. validate --strict: exit 0, and every hook and call the README lists appears in its report.
const validate = claude(['plugin', 'validate', '--strict', 'plugin']);
if (validate === undefined) {
  await enter(
    `1) \`claude\` kabuksuz başlatılamadı (.cmd sarmalayıcısı olabilir). Depo kökünde elle çalıştırın:\n   claude plugin validate --strict plugin\n   Çıktıyı okuyun, sonra Enter'a basın.`,
  );
  const ok = await yes('   Çıkış kodu 0 ve uyarı yok mu?');
  record('validate --strict', ok ? 'geçti' : 'kaldı', ok ? 'elle çalıştırıldı, Enes onayladı' : 'Enes hata gördü');
} else {
  const missing = listedTouches().filter((t) => !validate.output.includes(t));
  record(
    'validate --strict',
    validate.status === 0 ? 'geçti' : 'kaldı',
    validate.status === 0 ? 'çıkış 0' : `çıkış ${validate.status ?? 'zaman aşımı'}`,
  );
  record(
    "README'deki liste raporda",
    missing.length === 0 ? 'geçti' : 'kaldı',
    missing.length === 0 ? 'her kanca ve çağrı raporda geçiyor' : `raporda yok: ${missing.join(', ')}`,
  );
  console.log(validate.output);
}
const same = await yes(
  "   validate'in listelediği kancalar ve çağrılar plugin/README.md'deki 'What the mod touches' listesiyle aynı mı (fazlası yok)?",
);
record('Liste fazlasız', same ? 'geçti' : 'kaldı', same ? 'Enes karşılaştırdı' : 'Enes fark gördü');

// 2. The plugin's own tests under Claude Code's kit (plugin/test/*.test.tsx).
const tests = claude(['plugin', 'test', 'plugin']);
if (tests === undefined) {
  await enter(`2) Depo kökünde elle çalıştırın:\n   claude plugin test plugin\n   Bitince Enter'a basın.`);
  const ok = await yes('   Bütün testler geçti mi?');
  record('plugin test', ok ? 'geçti' : 'kaldı', ok ? 'elle çalıştırıldı, Enes onayladı' : 'Enes hata gördü');
} else {
  record('plugin test', tests.status === 0 ? 'geçti' : 'kaldı', `çıkış ${tests.status ?? 'zaman aşımı'}`);
  if (tests.status !== 0) console.log(tests.output);
}

// 3. Install (level 3), then a terminal session: the hooks arrive through the plugin's user_config.
const home = resolveHome(process.env);
const ref = findEngine(home);
if (!ref) {
  console.error(`Motor çalışmıyor. Önce başka bir terminalde: ${brand.cli} start`);
  rl.close();
  finish();
}
const client = new EngineClient(ref);

async function newSessions(since: number): Promise<SessionSummary[]> {
  const projects = await client.projects();
  if (!projects.ok) return [];
  const found: SessionSummary[] = [];
  for (const p of projects.data.items) {
    const page = await client.sessions(p.id, 20);
    if (page.ok) found.push(...page.data.items.filter((s) => s.startedAt >= since));
  }
  return found;
}

await enter(
  `3) Başka bir terminalde \`${brand.cli} setup --level 3\` ile eklentiyi kurup onaylayın. Sonra Enter'a basın ve 60 saniye içinde bir proje klasöründe yeni bir Claude Code oturumu açın (terminalde).`,
);
const opened = Date.now();
let seen: SessionSummary[] = [];
for (let waited = 0; waited < 60_000 && seen.length === 0; waited += 1000) {
  seen = await newSessions(opened);
  if (seen.length === 0) await sleep(1000);
}
record(
  'Kancalar eklentiden geliyor',
  seen.length > 0 ? 'geçti' : 'kaldı',
  seen.length > 0
    ? 'yeni oturum motorda göründü'
    : '60 sn içinde oturum görünmedi: kanca adresindeki eklenti ayarları (user_config) açılıyor mu',
);
await enter("   Oturumda bir şey sorun (ör. 'bu klasörde ne var?'), yanıt bitince Enter'a basın.");
const bandShown = await yes('   İstemin üstünde bant görünüyor mu (işaret, cümle, Atölye bağlantısı)?');
record('Bant terminalde', bandShown ? 'geçti' : 'kaldı', bandShown ? 'Enes gördü' : 'Enes görmedi');
const once = await yes('   Atölye bu oturumu tek oturum olarak mı gösteriyor (iki kanca kümesi tekilleşmiş)?');
record('Kancalar tekil', once ? 'geçti' : 'kaldı', once ? 'Enes gördü' : 'Enes çift kayıt gördü');

// 4. VS Code: the pane through the command (VS Code draws no band above the prompt).
await enter(
  `4) VS Code'da Claude Code panelinde yeni bir oturum açın ve \`/${brand.pluginName}\` yazın. Pano açılınca dört sekmeye (Şimdi, Plan, Yakıt, Dikkat) bakın, sonra Enter'a basın.`,
);
const paneShown = await yes("   Pano VS Code'da açıldı ve sekmeler çalışıyor mu?");
record("Pano VS Code'da", paneShown ? 'geçti' : 'kaldı', paneShown ? 'Enes gördü' : 'Enes görmedi');
await enter(
  "   Atölye'den bu projeye kısa bir görev ekleyin, panoda Dikkat sekmesine geçin, 'Şimdi gönder'e basın ve oturumun boşalmasını bekleyin. Sonra Enter'a basın.",
);
const wholeText = await yes(
  '   Dikkat sekmesi görevin gidecek metninin tamamını (iletme cümlesi dahil, kesilmeden) gösterdi ve oturuma giden metin tam olarak o muydu?',
);
record(
  'Pano gidecek metni gösteriyor',
  wholeText ? 'geçti' : 'kaldı',
  wholeText ? 'Enes karşılaştırdı' : 'Enes fark gördü',
);

// 5. Without the engine: the band's own line, then back.
await enter(
  `5) Motoru durdurun (\`${brand.cli} stop\`), terminaldeki oturumda bir araç çalıştıran bir şey sorun, 30 saniye bekleyip Enter'a basın.`,
);
const downShown = await yes(
  `   Bant '${brand.name} cevap vermiyor' ve ajanın kaç kez araç kullandığını gösteriyor mu?`,
);
record('Motorsuz bant', downShown ? 'geçti' : 'kaldı', downShown ? 'Enes gördü' : 'Enes görmedi');
await enter(`   Motoru yeniden başlatın (\`${brand.cli} start\`), 30 saniye bekleyip Enter'a basın.`);
const back = await yes('   Bant yeniden özeti gösteriyor mu?');
record('Motor dönünce bant', back ? 'geçti' : 'kaldı', back ? 'Enes gördü' : 'Enes görmedi');

rl.close();
finish();

function finish(): never {
  console.log('\nSonuç (kapı raporuna olduğu gibi yapıştırılabilir):\n');
  console.log('| Adım | Sonuç | Not |');
  console.log('| --- | --- | --- |');
  for (const s of steps) console.log(`| ${s.step} | ${s.verdict} | ${s.note} |`);
  process.exit(steps.some((s) => s.verdict === 'kaldı') ? 1 : 0);
}
