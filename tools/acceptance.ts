// The acceptance report (docs/23 §6, docs/24 §4, PLAN A13.7): `pnpm gate A13` writes
// raporlar/kabul.md from the traceability tables of docs/24 and the gate's own test results. Each
// feature and principle gets a state, its evidence (the files that prove it and how many of their
// tests passed) and its known limit. Plan finding P2 at the A13 gate.
//
// States (docs/24 §4):
// - tamam: every proving file ran, none failed, and no live test is part of the proof;
// - kısmi: the proof leans on a live test that was not run, or a file has no result;
// - yok: a proving test failed, or nothing passed.
import fs from 'node:fs';
import path from 'node:path';

/** The short prefixes of docs/24 §1 and the folders they stand for. */
export const PREFIXES: Readonly<Record<string, string>> = {
  core: 'packages/core/src/',
  adp: 'packages/adapters/src/',
  map: 'packages/mapper/test/',
  eng: 'packages/engine/test/',
  cli: 'apps/cli/test/',
  web: 'apps/web/src/',
  e2e: 'apps/web/e2e/',
  live: 'tools/live/',
};

export interface TraceRow {
  /** `Ö-01` or `İ-01`. */
  id: string;
  title: string;
  groups: string[];
  /** Repository-relative paths, forward slashes; a `*` is left for the caller to expand. */
  files: string[];
}

export interface Outcome {
  passed: number;
  failed: number;
  skipped: number;
}

export type State = 'tamam' | 'kısmi' | 'yok';

export interface AcceptanceRow {
  id: string;
  title: string;
  state: State;
  evidence: string[];
  why: string[];
}

const FILE_REF = /`(?:([a-z0-9]+):)?([A-Za-z0-9_.*/-]+\.(?:test|spec)\.tsx?)`/g;
const GROUP = /\b[A-Z0-9]{3}-[A-Z0-9]+(?:-[A-Z0-9]+)*\b/g;

function cells(line: string): string[] {
  return line
    .split('|')
    .slice(1, -1)
    .map((c) => c.trim());
}

function filesIn(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(FILE_REF)) {
    const pre = m[1];
    const rest = m[2] ?? '';
    if (pre !== undefined && PREFIXES[pre] === undefined) continue;
    const file = pre === undefined ? rest : `${PREFIXES[pre]}${rest}`;
    if (!out.includes(file)) out.push(file);
  }
  return out;
}

function section(doc: string, heading: string): string[] {
  const lines = doc.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith(heading));
  if (start < 0) return [];
  const end = lines.findIndex((l, i) => i > start && l.startsWith('## '));
  return lines.slice(start + 1, end < 0 ? undefined : end).filter((l) => l.startsWith('| ') && !l.startsWith('| ---'));
}

/** The rows of docs/24 §2 (features) and §3 (principles); header rows are left out. */
export function traceRows(doc: string): { features: TraceRow[]; principles: TraceRow[] } {
  const features = section(doc, '## 2.')
    .map(cells)
    .filter((c) => /^Ö-\d+$/.test(c[0] ?? ''))
    .map((c) => ({
      id: c[0] ?? '',
      title: c[1] ?? '',
      groups: [...(c[4] ?? '').matchAll(GROUP)].map((m) => m[0]),
      files: filesIn(c[5] ?? ''),
    }));
  const principles = section(doc, '## 3.')
    .map(cells)
    .filter((c) => /^İ-\d+ /.test(c[0] ?? ''))
    .map((c) => {
      const [id = '', ...name] = (c[0] ?? '').split(' ');
      return {
        id,
        title: name.join(' '),
        groups: [...new Set([...(c[1] ?? '').matchAll(GROUP)].map((m) => m[0]))],
        files: filesIn(c[1] ?? ''),
      };
    });
  return { features, principles };
}

/** Expands one `*` folder step against the disk: `packages/adapters/src/*\/private.test.ts`. */
export function expand(file: string, base: string): string[] {
  const star = file.indexOf('*');
  if (star < 0) return [file];
  const dir = file.slice(0, file.lastIndexOf('/', star) + 1);
  const rest = file.slice(file.indexOf('/', star) + 1);
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(path.join(base, dir), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    return [];
  }
  return names.map((n) => `${dir}${n}/${rest}`).filter((f) => fs.existsSync(path.join(base, f)));
}

/** Tests that need a real agent or Claude Code itself: never run by the gate (docs/19 §2). */
export function notRunByGate(file: string): boolean {
  return file.startsWith('tools/live/') || file.startsWith('plugin/test/');
}

/** One row's state from the gate's outcomes. `limits` adds the known limit by id. */
export function judge(
  row: TraceRow,
  outcomes: ReadonlyMap<string, Outcome>,
  limits: Readonly<Record<string, string>> = {},
): AcceptanceRow {
  const evidence: string[] = [];
  const why: string[] = [];
  let failed = false;
  let passed = 0;
  let partial = false;
  for (const f of row.files) {
    if (notRunByGate(f)) {
      evidence.push(`\`${f}\` (çalıştırılmadı)`);
      partial = true;
      continue;
    }
    const o = outcomes.get(f);
    if (o === undefined) {
      evidence.push(`\`${f}\` (sonuç yok)`);
      why.push(`sonuç yok: ${f}`);
      partial = true;
      continue;
    }
    evidence.push(`\`${f}\` (${o.passed}${o.failed > 0 ? `, ${o.failed} kaldı` : ''})`);
    passed += o.passed;
    if (o.failed > 0 || o.skipped > 0) failed = true;
  }
  const live = row.groups.filter((g) => g.startsWith('CNL-'));
  if (live.length > 0) {
    why.push(`canlı test çalıştırılmadı: ${live.join(', ')}`);
    partial = true;
  } else if (row.files.some(notRunByGate)) {
    why.push('canlı test çalıştırılmadı');
  }
  if (failed) why.unshift('kalan ya da atlanan test var');
  if (passed === 0 && !failed) why.unshift('geçen test yok');
  const limit = limits[row.id];
  if (limit !== undefined) why.push(limit);
  const state: State = failed || passed === 0 ? 'yok' : partial ? 'kısmi' : 'tamam';
  return { id: row.id, title: row.title, state, evidence, why };
}

/** Known limits by feature, from the documents that state them; shown beside the state. */
export const KNOWN_LIMITS: Readonly<Record<string, string>> = {
  'Ö-01': 'kayıt dosyası biçimi içtir, yalnız geçmiş için okunur (İ-04)',
  'Ö-12': 'isabet gerçek bir oturumla ölçülmedi (ILERLEME §7, A4)',
  'Ö-13': 'isabet gerçek bir oturumla ölçülmedi (ILERLEME §7, A4); `cost_usd` liste fiyatıyla tahmin',
  'Ö-14': 'sınır yüzdesi yalnız Claude Code verdiğinde; abonelikte ve ilk cevaptan sonra',
  'Ö-24': 'çözümleyicisi olmayan dillerin okumaları görünmez, mercek "okunamadı" der (ILERLEME §7, A5)',
  'Ö-36': 'bir güvenlik sınırı değildir, kalıplarla çalışır (docs/20 TH-24); Codex ve Gemini için yok',
  'Ö-43': 'npx ile çalışırken durum satırı ve kanca komutu kurulmaz (karar 0033 madde 31)',
  'Ö-44': 'Codex ve Gemini için emniyet kemeri yok; Codex kullanımı tahmin (karar 0032)',
  'Ö-45':
    'yalnız Windows x64; imzasız (SmartScreen uyarır); güncelleme adresi yok; motor dosyaları asar dışında (TH-25); uygulamada silme düğmesi yok (karar 0033)',
};

function table(rows: readonly AcceptanceRow[]): string[] {
  return [
    '| No | Ad | Durum | Kanıt (dosya ve geçen test sayısı) | Not ve bilinen sınır |',
    '| --- | --- | --- | --- | --- |',
    ...rows.map((r) => `| ${r.id} | ${r.title} | ${r.state} | ${r.evidence.join(', ')} | ${r.why.join('; ') || '—'} |`),
  ];
}

export interface AcceptanceInput {
  features: readonly AcceptanceRow[];
  principles: readonly AcceptanceRow[];
  /** The gate's verdict line and HEAD. */
  verdict: string;
  /** §5 of the gate report: measured thresholds and the coverage table. */
  thresholds: readonly string[];
  /** Live groups the gate names; all of them are not run. */
  live: readonly string[];
  /** ILERLEME §7 rows still open: the first four cells of each. */
  open: readonly string[];
  /** SECURITY.md "Known limits", one line each. */
  limits: readonly string[];
}

export function acceptanceReport(a: AcceptanceInput): string {
  const count = (rows: readonly AcceptanceRow[], s: State) => rows.filter((r) => r.state === s).length;
  const sum = (rows: readonly AcceptanceRow[]) =>
    `tamam ${count(rows, 'tamam')}, kısmi ${count(rows, 'kısmi')}, yok ${count(rows, 'yok')}`;
  return [
    '# Kabul raporu',
    '',
    `\`pnpm gate A13\` yazar (docs/23 §6, docs/24 §4); elle düzenlenmez. ${a.verdict}`,
    '',
    `Özellikler: ${sum(a.features)}. İlkeler: ${sum(a.principles)}. Durumlar: **tamam** her kanıt dosyası koştu ve geçti; **kısmi** kanıtın bir parçası canlı test ister ya da sonucu yok; **yok** bir test kaldı ya da hiçbiri geçmedi.`,
    '',
    '## 1. Özellikler (docs/24 §2)',
    '',
    ...table(a.features),
    '',
    '## 2. İlkeler (docs/24 §3)',
    '',
    ...table(a.principles),
    '',
    '## 3. Eşikler ve kapsama',
    '',
    ...(a.thresholds.length > 0 ? a.thresholds : ['- Ölçüm yok.']),
    '',
    '## 4. Canlı testler',
    '',
    ...(a.live.length > 0
      ? a.live.map((g) => `- ${g}: çalıştırılmadı (Enes'in makinesinde gerçek oturum ister)`)
      : ['- Canlı test grubu yok.']),
    '',
    '## 5. Açık bulgular (ILERLEME §7)',
    '',
    ...(a.open.length > 0 ? a.open.map((o) => `- ${o}`) : ['- Açık bulgu yok.']),
    '',
    '## 6. Bilinen sınırlar (SECURITY.md)',
    '',
    ...(a.limits.length > 0 ? a.limits.map((l) => `- ${l}`) : ['- Yazılı sınır yok.']),
    '',
    "## 7. Enes'in tamamlayacağı",
    '',
    '- docs/23 §3 (beş soru testi) ve §5 (dayanıklılık): yayından önce bu raporla birlikte.',
    '- Canlı testler (§4) ve DK1–DK3 doğrulama kapıları (ILERLEME §1).',
    '',
  ].join('\n');
}

/** ILERLEME §7 rows whose "when" cell does not say the finding closed. */
export function openFindings(ilerleme: string): string[] {
  return section(ilerleme, '## 7.')
    .map(cells)
    .filter((c) => c.length >= 5 && c[0] !== 'Aşama' && !/kapandı/.test(c[4] ?? ''))
    .map((c) => `${c[0]} · ${c[1]} · ${c[2]} → ${c[4]}`);
}

/** The bold titles of SECURITY.md's "Known limits" bullets. */
export function securityLimits(security: string): string[] {
  const lines = security.split(/\r?\n/);
  const start = lines.findIndex((l) => l.startsWith('## Known limits'));
  if (start < 0) return [];
  const out: string[] = [];
  for (const l of lines.slice(start + 1)) {
    if (l.startsWith('## ')) break;
    const m = /^- \*\*(.+?)\*\*/.exec(l);
    if (m?.[1]) out.push(m[1].replace(/\.$/, ''));
  }
  return out;
}
