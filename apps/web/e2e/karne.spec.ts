// group: U2U-KARNE
// The health page and the security lens (docs/11 §3–§5, docs/17 §4, decision 0025) against a small
// Python script the test writes and commits. Its problems are planted plainly and asserted by rule,
// never by counts other checks decide: git tracks its `.env` (G-02, critical), it reads a variable no
// example file names (KR-C4), it has no test (KR-T2) and nothing to deploy (Dağıtım not relevant).
// The gap list shows each finding's severity, sentence, evidence and state; a task text is drafted,
// edited, copied (to a stand-in clipboard) and marked sent, and the prompt-box link is the editor's
// address with the text encoded; a finding is closed with a reason, stands in its own tab and opens
// again. Opening the editor link (held back, so nothing leaves the page) marks the task sent; after
// a session writes the file and a scan finds the problem gone, the finding closes by itself and names
// that session, while the sent one stays "sent, still open". The scorecard has eight bars, the
// weakest first in the simple voice, and a second scan draws the history without a reload. The
// security lens lists the seven areas in order and never says "safe"; a project with no risk gets the
// best-case sentence and the list of what was not looked at, with its link to the outside requests.
// A risk mark on the map opens the finding, and a sensitive file's evidence is never asked for. Keys
// and axe as the other specs do. The vulnerability lookup asks once before it turns on.
import path from 'node:path';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { brand, catalogs, SCORE_CATEGORIES, SECURITY_AREA_IDS, t } from '@seyir/core';
import { expect, type Lang, mappedSession, projectCard, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, tempDir, writeTree } from './repo.ts';

/** A session id of this file's own. */
const session = (n: string): string => `7d1e2f30-${n}-4a5b-8c6d-${'0'.repeat(8)}${n}`;

/** A sentence of a catalog another part of the product fills; the page shows `fallback` without it. */
function catalogLine(lang: Lang, key: string, fallback: string): string {
  const catalog: Readonly<Record<string, string>> = catalogs[lang];
  return Object.hasOwn(catalog, key) && catalog[key] ? (catalog[key] as string) : fallback;
}

const PROJECT = 'karne-tool';
// Put together here, so no key-shaped text sits in this file.
const KEY = ['ghp', 'A'.repeat(36)].join('_');
const REASON = 'Yalnızca örnek: değişken bu betikte isteğe bağlı';

/**
 * The script, committed with its `.env`: line 3 holds a key (masked wherever it is shown), line 4
 * reads `TOOL_API_URL`, line 6 runs its input.
 */
function writeProject(): string {
  const root = path.join(tempDir('e2e-karne'), PROJECT);
  writeTree(root, {
    'tool.py':
      'import os\nimport sys\n' +
      `TOKEN = "${KEY}"\n` +
      'API_URL = os.environ.get("TOOL_API_URL", "")\n' +
      'def run(text):\n    return eval(text)\n\n' +
      'if __name__ == "__main__":\n    print(run(sys.argv[1]))\n',
    '.env': 'MODE=demo\n',
    'README.md': '# Tool\n\nA small calculator.\n\n## Usage\n\n```bash\npython tool.py "1 + 2"\n```\n',
  });
  commitAll(root);
  return root;
}

const CLEAN = 'karne-calc';

/** A script with nothing risky in it: no key, no tracked `.env`, nothing run from a value. */
function writeCleanProject(): string {
  const root = path.join(tempDir('e2e-karne'), CLEAN);
  writeTree(root, {
    'calc.py': 'def add(a, b):\n    return a + b\n',
    'README.md': '# Calc\n\nAdds two numbers.\n',
    '.gitignore': '.env\n',
  });
  commitAll(root);
  return root;
}

/** "Not a word for it": "safe" said as a claim, in either language (docs/11 §1). */
const SAFE_WORD = /(?<!\p{L})(?:güvenli|güvende|safe|secure)(?!\p{L})/iu;

/**
 * An editor link is held back before it leaves the page (it would hand the text to another
 * program); the page's own click handler still runs. The links that were opened are kept.
 */
async function holdEditorLinks(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const opened: string[] = [];
    Object.defineProperty(window, '__opened', { value: opened });
    window.addEventListener(
      'click',
      (e) => {
        const link = e.target instanceof Element ? e.target.closest('a[href^="vscode:"]') : null;
        if (!link) return;
        e.preventDefault();
        opened.push(link.getAttribute('href') ?? '');
      },
      true,
    );
  });
}

/** The page's clipboard is a stand-in: the test must not write to the computer's own. */
async function fakeClipboard(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const copied: string[] = [];
    Object.defineProperty(window, '__copied', { value: copied });
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: (text: string) => {
          copied.push(text);
          return Promise.resolve();
        },
      },
    });
  });
}

/** The map first, so the scan has made the map before the page asks for the map's findings. */
async function openMap(page: Page, name = PROJECT): Promise<void> {
  await projectCard(page, name).click();
  await expect(page.getByTestId('building-floors')).toBeVisible();
  await page.getByTestId('nav-map').click();
  await expect(page.getByTestId('map-files')).toBeVisible();
}

async function openHealth(page: Page): Promise<void> {
  await openMap(page);
  await page.getByTestId('nav-health').click();
  await expect(page.getByTestId('health-page')).toBeVisible();
  await expect(page.getByTestId('gap-row').first()).toBeVisible();
}

const row = (page: Page, rule: string) => page.locator(`[data-testid="gap-row"][data-rule="${rule}"]`);

/** The text a prompt-box link carries: what follows its `prompt=`, decoded. */
function linkText(href: string | null): string {
  const at = (href ?? '').indexOf('?prompt=');
  return at < 0 ? '' : decodeURIComponent((href ?? '').slice(at + '?prompt='.length));
}

async function axeProblems(page: Page, label: string): Promise<string[]> {
  // As erisim.spec: the page must stay still for 300 ms, longer than one fade.
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        let stillSince = performance.now();
        const look = () => {
          const now = performance.now();
          const moving = document
            .getAnimations()
            .some((a) => a.playState === 'running' && a.effect?.getTiming().iterations !== Infinity);
          if (moving) stillSince = now;
          if (now - stillSince >= 300) resolve();
          else requestAnimationFrame(look);
        };
        requestAnimationFrame(look);
      }),
  );
  const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
  return result.violations.map(
    (v) => `${label}: ${v.id} (${v.impact ?? '?'}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

test.afterAll(() => cleanTemp());

test.describe('[U2U-KARNE] the health page and the security lens', () => {
  test('the gap list; a task text drafted, edited, copied and marked sent; the prompt-box link', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await fakeClipboard(page);
    await mappedSession(engine, info, session('00c1'), { root: writeProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page);

    // The tracked `.env`: critical, open, a small job, its path the evidence (never its content).
    const tracked = row(page, 'G-02');
    await expect(tracked).toHaveCount(1);
    await expect(tracked.getByTestId('gap-severity')).toHaveText(t('tr', 'ui.sev.critical'));
    await expect(tracked.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.open'));
    await expect(tracked.getByTestId('gap-effort')).toHaveText(t('tr', 'ui.effort.small'));
    await expect(tracked.getByTestId('gap-title')).not.toHaveText(/^$|finding\./);
    await expect(tracked.getByTestId('gap-evidence-item')).toHaveText('.env:1.env');
    await expect(tracked).not.toContainText('MODE=demo');
    // The variable no example file names: weight 2, so low; a small job; where it is read.
    const unnamed = row(page, 'KR-C4');
    await expect(unnamed.getByTestId('gap-severity')).toHaveText(t('tr', 'ui.sev.low'));
    await expect(unnamed.getByTestId('gap-effort')).toHaveText(t('tr', 'ui.effort.small'));
    await expect(unnamed.getByTestId('gap-evidence-item').first()).toContainText('tool.py:4');
    await expect(unnamed.getByTestId('gap-excerpt').first()).toContainText('os.environ.get("TOOL_API_URL"');
    // No test: weight 3, so medium; about the whole project, it says so instead of a file.
    const untested = row(page, 'KR-T2');
    await expect(untested.getByTestId('gap-severity')).toHaveText(t('tr', 'ui.sev.medium'));
    await expect(untested.getByTestId('gap-effort')).toHaveText(t('tr', 'ui.effort.medium'));
    await expect(untested.getByTestId('gap-no-evidence')).toHaveText(t('tr', 'ui.finding.noEvidence'));
    await expect(untested.getByTestId('gap-show')).toHaveCount(0);
    // Most severe first: critical, then medium, then low.
    const rules = await page.getByTestId('gap-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-rule')));
    expect(rules.indexOf('G-02')).toBeLessThan(rules.indexOf('KR-T2'));
    expect(rules.indexOf('KR-T2')).toBeLessThan(rules.indexOf('KR-C4'));
    await expect(page.getByTestId('health-tab-open')).toHaveAttribute('aria-current', 'page');

    // "Kanıtı göster": a sensitive file is never asked for; the read opens at its line, the key masked.
    await tracked.getByTestId('gap-show').click();
    const viewer = page.getByTestId('code-viewer');
    await expect(viewer.getByTestId('code-refused')).toHaveText(t('tr', 'ui.code.refused.sensitive'));
    await expect(viewer.getByTestId('code-line')).toHaveCount(0);
    await viewer.getByTestId('code-viewer-close').click();
    await expect(viewer).toHaveCount(0);
    await unnamed.getByTestId('gap-show').click();
    const marked = viewer.locator('[data-testid="code-line"][aria-current="true"]');
    await expect(marked).toHaveAttribute('data-line', '4');
    await expect(viewer.locator('[data-testid="code-line"][data-line="3"]')).toContainText('«gizli»');
    await expect(viewer).not.toContainText(KEY);
    await viewer.getByTestId('code-viewer-close').click();
    await expect(viewer).toHaveCount(0);

    // "Ajana gönder": the engine's draft, editable; the link carries what the box holds.
    const drafted = page.waitForRequest((r) => r.url().endsWith('/tasks/draft') && r.method() === 'POST');
    await unnamed.getByTestId('gap-send').click();
    expect((await drafted).postDataJSON()).toEqual({ ids: [await unnamed.getAttribute('data-id')], lang: 'tr' });
    const dialog = page.getByTestId('task-dialog');
    const box = dialog.getByTestId('task-text');
    await expect(box).not.toHaveValue('');
    await expect(box).not.toHaveValue(/score\.|task\.|finding\./);
    await expect(dialog.getByTestId('task-note')).toHaveText(t('tr', 'ui.task.note', { app: brand.name }));
    const prompt = dialog.getByTestId('task-prompt');
    await expect(prompt).toHaveAttribute('href', /^vscode:\/\/[a-z.-]+\/open\?prompt=/);
    expect(linkText(await prompt.getAttribute('href'))).toBe(await box.inputValue());
    const edited = 'Görev: `tool.py` için `.env.example` yaz & "sına"\n- tool.py:4';
    await box.fill(edited);
    expect(linkText(await prompt.getAttribute('href'))).toBe(edited);
    // Encoded, "ş" is six characters: 1400 of them do not fit the link's 8000, so only copying is left.
    await box.fill('ş'.repeat(1400));
    await expect(prompt).toHaveCount(0);
    await expect(dialog.getByTestId('task-too-long')).toHaveText(t('tr', 'ui.task.tooLong'));
    await box.fill('  ');
    await expect(dialog.getByTestId('task-copy')).toBeDisabled();
    await expect(dialog.getByTestId('task-empty')).toHaveText(t('tr', 'ui.task.empty'));
    await box.fill(edited);
    await expect(prompt).toHaveCount(1);
    const sent = page.waitForResponse((r) => r.url().endsWith('/findings/sent') && r.request().method() === 'POST');
    await dialog.getByTestId('task-copy').click();
    await expect(dialog.getByTestId('task-status')).toHaveText(t('tr', 'ui.progress.copied'));
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([edited]);
    expect((await sent).ok()).toBe(true);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(unnamed.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.sent'));
    await expect(unnamed.getByTestId('gap-sent-at')).toBeVisible();
    await expect(tracked.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.open'));

    // "En önemli 3 eksiği gönder": one draft of the first three gaps, in the list's order.
    const top = (
      await page.getByTestId('gap-row').evaluateAll((rows) => rows.map((r) => r.getAttribute('data-id')))
    ).slice(0, 3);
    const three = page.waitForRequest((r) => r.url().endsWith('/tasks/draft') && r.method() === 'POST');
    await page.getByTestId('health-send-top').click();
    expect((await three).postDataJSON()).toEqual({ ids: top, lang: 'tr' });
    await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('task-dialog')).toHaveCount(0);
  });

  test('closing a finding needs a reason; it stands in its own tab and opens again', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await mappedSession(engine, info, session('00c2'), { root: writeProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page);
    // A gap of the whole project: its id is the same in every project, so the page names the project.
    const unnamed = row(page, 'KR-C4');
    await unnamed.getByTestId('gap-dismiss').click();
    const form = unnamed.getByTestId('gap-dismiss-form');
    await expect(form).toContainText(t('tr', 'ui.finding.dismissWhy'));
    await expect(form.getByTestId('gap-dismiss-confirm')).toBeDisabled();
    await form.getByTestId('gap-dismiss-reason').fill('   ');
    await expect(form.getByTestId('gap-dismiss-confirm')).toBeDisabled();
    await form.getByTestId('gap-dismiss-reason').fill(REASON);
    const dismissed = page.waitForRequest((r) => r.url().includes('/dismiss?') && r.method() === 'POST');
    await form.getByTestId('gap-dismiss-confirm').click();
    expect(new URL((await dismissed).url()).searchParams.get('project')).toMatch(/.+/);
    await expect(unnamed).toHaveCount(0);
    await expect(page.getByTestId('health-tab-dismissed')).toHaveText(t('tr', 'ui.health.tab.dismissed', { count: 1 }));

    // Its own tab, in the address; with the reason and "Geri aç".
    await page.getByTestId('health-tab-dismissed').click();
    expect(new URL(page.url()).hash).toMatch(/\/saglik\?sekme=kapatilan$/);
    await page.reload();
    const closed = row(page, 'KR-C4');
    await expect(closed.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.dismissed'));
    await expect(closed.getByTestId('gap-dismissed-at')).toContainText(`Gerekçe: ${REASON}`);
    await expect(closed.getByTestId('gap-send')).toHaveCount(0);
    await expect(closed.getByTestId('gap-dismiss')).toHaveCount(0);
    await closed.getByTestId('gap-reopen').click();
    await expect(page.getByTestId('gap-empty')).toHaveText(t('tr', 'ui.health.noDismissed'));
    await page.getByTestId('health-tab-open').click();
    await expect(row(page, 'KR-C4').getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.open'));
    await expect(page.getByTestId('health-tab-resolved')).toHaveText(t('tr', 'ui.health.tab.resolved', { count: 0 }));
  });

  test('the scorecard: eight bars with their sentences, deployment not relevant, the weakest first; the history', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = writeProject();
    await mappedSession(engine, info, session('00c3'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page);
    const name = (id: string) => catalogLine('tr', `score.cat.${id}`, id);
    const bars = page.getByTestId('health-category');
    await expect(bars).toHaveCount(8);
    await expect(page.getByTestId('health-no-overall')).toHaveText(
      `${t('tr', 'ui.health.noOverall')} ${t('tr', 'ui.health.weakestFirst')}`,
    );
    // A script has nothing to deploy: grey, "bu proje için geçerli değil", no bar.
    const deploy = page.locator('[data-testid="health-category"][data-category="D"]');
    await expect(deploy).toHaveAttribute('data-na', 'true');
    await expect(deploy.getByTestId('health-category-text')).toHaveText(
      t('tr', 'ui.health.categoryNa', { name: name('D') }),
    );
    await expect(deploy.locator('meter')).toHaveCount(0);
    // Every other bar: "<name>: <score> — <sentence>", the score in its meter.
    const shown = await bars.evaluateAll((items) =>
      items.map((li) => ({
        id: li.getAttribute('data-category') ?? '',
        text: li.querySelector('[data-testid="health-category-text"]')?.textContent ?? '',
        score: li.querySelector('meter')?.getAttribute('value') ?? null,
      })),
    );
    for (const s of shown.filter((x) => x.id !== 'D')) {
      const head = `${name(s.id)}: ${s.score} — `;
      expect(s.text.startsWith(head), s.text).toBe(true);
      expect(s.text.length, s.text).toBeGreaterThan(head.length);
      expect(s.text).not.toContain('score.');
    }
    // The simple voice: the two weakest first, then the rest in the catalog's order.
    const scores = shown.filter((x) => x.score !== null).map((x) => Number(x.score));
    const [first, second, ...rest] = scores;
    expect(first).toBeLessThanOrEqual(second as number);
    expect(second).toBeLessThanOrEqual(Math.min(...rest));
    const after = shown.slice(2).map((x) => x.id);
    expect(after).toEqual(SCORE_CATEGORIES.filter((id) => after.includes(id)));
    // The expert voice keeps the catalog's order and lists the criteria.
    await page.getByTestId('voice-expert').click();
    await expect(bars.first()).toHaveAttribute('data-category', 'C');
    expect(await bars.evaluateAll((items) => items.map((li) => li.getAttribute('data-category')))).toEqual([
      ...SCORE_CATEGORIES,
    ]);
    await page
      .locator('[data-testid="health-category"][data-category="T"]')
      .getByTestId('health-criteria-toggle')
      .click();
    await expect(page.locator('[data-testid="health-criterion"][data-id="KR-T2"]')).toHaveAttribute(
      'data-state',
      'fail',
    );
    await page.getByTestId('voice-simple').click();

    // One reading draws no line. A test file changes the Test bar; after the next scan there are two.
    await expect(page.getByTestId('health-history')).toHaveCount(0);
    writeTree(root, { 'test_tool.py': 'from tool import run\n\n\ndef test_run():\n    assert run("1 + 1") == 2\n' });
    await page.getByTestId('nav-map').click();
    await page.getByTestId('map-scan').click();
    await expect(page.getByTestId('map-scanning')).toHaveCount(0, { timeout: 30_000 });
    await page.getByTestId('nav-health').click();
    // The engine checks again a moment after the map changed and says so when it is done
    // (findings.changed): the page reads the scorecard again by itself, with no reload.
    const testLine = page.locator('[data-testid="health-history-line"][data-category="T"]');
    await expect(testLine).toHaveCount(1, { timeout: 30_000 });
    const label = (await testLine.getByTestId('health-history-chart').getAttribute('aria-label')) ?? '';
    const m = new RegExp(`^${name('T')}: (\\d+) → (\\d+), 2 ölçüm$`).exec(label);
    expect(m, label).not.toBeNull();
    expect(Number(m?.[2])).toBeGreaterThan(Number(m?.[1]));
    await expect(page.locator('[data-testid="health-history-line"][data-category="D"]')).toHaveCount(0);
  });

  test('the security lens: seven areas in order, never "safe"; a finding opens over the map', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await fakeClipboard(page);
    await mappedSession(engine, info, session('00c4'), { root: writeProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page);
    await page.getByTestId('lens-security').click();
    const view = page.getByTestId('lens-security-view');
    await expect(view).toBeVisible();
    const areas = view.getByTestId('sec-area');
    await expect(areas).toHaveCount(7);
    expect(await areas.evaluateAll((items) => items.map((a) => a.getAttribute('data-area')))).toEqual([
      ...SECURITY_AREA_IDS,
    ]);
    // Open risks are counted per severity; the tracked `.env` is a critical one among the secrets.
    await expect(view.getByTestId('sec-headline')).toContainText(new RegExp(`\\d+ ${t('tr', 'ui.sev.critical')}`));
    await expect(view.getByTestId('sec-early')).toHaveText(t('tr', 'ui.sec.early'));
    const secrets = view.locator('[data-testid="sec-area"][data-area="secrets"]');
    await expect(secrets.getByTestId('sec-area-sentence')).toHaveText(
      new RegExp(`^${t('tr', 'ui.sec.area.secrets')}: (1 ciddi sorun|\\d+ ciddi sorun)`),
    );
    const tracked = secrets.getByTestId('sec-risks').locator('[data-testid="sec-finding"][data-id^="G-02:"]');
    await expect(tracked).toHaveCount(1);
    await expect(tracked.getByTestId('sec-finding-severity')).toHaveText(t('tr', 'ui.sev.critical'));
    // Each area has its safeguards and its risks side by side.
    for (const id of SECURITY_AREA_IDS) {
      const area = view.locator(`[data-testid="sec-area"][data-area="${id}"]`);
      await expect(area.getByTestId('sec-safeguards')).toBeVisible();
      await expect(area.getByTestId('sec-risks')).toBeVisible();
    }
    await expect(view).not.toContainText(SAFE_WORD);
    // A finding's sentence shows it over the map.
    await tracked.getByTestId('sec-finding-open').click();
    await expect(page.getByTestId('finding-dialog').getByTestId('finding-severity')).toHaveText(
      t('tr', 'ui.sev.critical'),
    );
    expect(new URL(page.url()).hash).toMatch(/[?&]bulgu=G-02%3A[0-9a-f]{16}$/);
  });

  test('a risk mark on the map opens the finding; the address keeps it; sensitive evidence stays closed', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await fakeClipboard(page);
    await mappedSession(engine, info, session('00c8'), { root: writeProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page);
    // On the architecture: the file carries the risk mark; the mark shows its most severe finding.
    await page.getByTestId('map-search').fill('.env');
    await page.locator('[data-testid="map-search-option"][data-item="file:.env"]').click();
    const mark = page.locator('[data-testid="risk-mark"][data-risk-item="file:.env"]');
    await expect(mark).toHaveText(/^risk: \d+$/);
    await expect(mark).toHaveAttribute('data-finding', /^G-02:/);
    await expect(
      page.getByTestId('map-panel-findings').locator('[data-testid="map-panel-finding"][data-finding^="G-02:"]'),
    ).toHaveCount(1);
    await mark.click();
    const dialog = page.getByTestId('finding-dialog');
    await expect(dialog.getByTestId('finding-severity')).toHaveText(t('tr', 'ui.sev.critical'));
    // The address keeps it, a reload too.
    expect(new URL(page.url()).hash).toMatch(/[?&]bulgu=G-02%3A[0-9a-f]{16}$/);
    await page.reload();
    await expect(dialog.getByTestId('finding-evidence-item')).toHaveText('.env:1.env');
    // Its evidence is a sensitive file: the viewer says why and asks the engine for nothing.
    let asked = false;
    page.on('request', (r) => {
      if (new URL(r.url()).pathname.endsWith('/file')) asked = true;
    });
    await dialog.getByTestId('finding-show').click();
    const viewer = page.getByTestId('code-viewer');
    await expect(viewer.getByTestId('code-refused')).toHaveText(t('tr', 'ui.code.refused.sensitive'));
    expect(asked).toBe(false);
    await viewer.getByTestId('code-viewer-close').click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(new URL(page.url()).hash).not.toContain('bulgu=');
    // Sent to an agent from the map, the dialog stays under the draft. The reload closed the
    // layer the search had opened, so the file is looked up again.
    await page.getByTestId('map-search').fill('.env');
    await page.locator('[data-testid="map-search-option"][data-item="file:.env"]').click();
    await mark.click();
    await dialog.getByTestId('finding-send').click();
    await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
    await page.getByTestId('task-dialog-close').click();
    await expect(page.getByTestId('task-dialog')).toHaveCount(0);
    await expect(dialog).toBeVisible();
    await dialog.getByTestId('finding-dialog-close').click();
    await expect(dialog).toHaveCount(0);
  });

  test('a project with no risk: the best-case sentence, never "safe"; what was not looked at links to the switch', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await mappedSession(engine, info, session('00cb'), { root: writeCleanProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, CLEAN);
    await page.getByTestId('lens-security').click();
    const view = page.getByTestId('lens-security-view');
    await expect(view.getByTestId('sec-area')).toHaveCount(7);
    await expect(view.getByTestId('sec-headline')).toHaveText(t('tr', 'ui.sec.best'));
    await expect(view).not.toContainText(SAFE_WORD);
    // Outside requests are off, so the packages were not asked about: said, with where to turn it on.
    const unasked = view.locator('[data-testid="sec-not-checked"][data-rule="G-14"][data-why="outbound-off"]');
    await expect(unasked).toHaveCount(1);
    await expect(unasked).toHaveText(
      `${catalogLine('tr', 'finding.G-14.notChecked', 'G-14')}: ${t('tr', 'ui.sec.why.outbound-off')} · ${t('tr', 'ui.sec.outboundLink')}`,
    );
    // The other language says the same.
    await page.getByTestId('lang-en').click();
    await expect(view.getByTestId('sec-headline')).toHaveText(t('en', 'ui.sec.best'));
    await expect(unasked).toHaveText(
      `${catalogLine('en', 'finding.G-14.notChecked', 'G-14')}: ${t('en', 'ui.sec.why.outbound-off')} · ${t('en', 'ui.sec.outboundLink')}`,
    );
    await expect(view).not.toContainText(SAFE_WORD);
    await unasked.getByTestId('sec-outbound-link').click();
    expect(new URL(page.url()).hash).toMatch(/\/baglanti$/);
    await expect(page.getByTestId('connection-outbound')).toBeVisible();
  });

  test('the editor link marks the task sent; a scan after a session wrote the file closes the finding and names the session', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await holdEditorLinks(page);
    const root = writeProject();
    await mappedSession(engine, info, session('00c9'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page);
    const tracked = row(page, 'G-02');
    const run = row(page, 'G-10');
    await expect(run).toHaveCount(1);
    await expect(run.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.open'));

    // The editor link: the page's own handler marks it sent; the link itself goes nowhere.
    await tracked.getByTestId('gap-send').click();
    const dialog = page.getByTestId('task-dialog');
    await expect(dialog.getByTestId('task-text')).not.toHaveValue('');
    const prompt = dialog.getByTestId('task-prompt');
    const link = await prompt.getAttribute('href');
    const sent = page.waitForResponse((r) => r.url().endsWith('/findings/sent') && r.request().method() === 'POST');
    await prompt.click();
    expect((await sent).ok()).toBe(true);
    expect(await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened)).toEqual([link]);
    expect(page.context().pages()).toHaveLength(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(tracked.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.sent'));

    // A session edits the script and the line that ran its input is gone; the key and the `.env` stay.
    const writer = session('00ca');
    const edits = new FlowWriter(writer, root)
      .start()
      .prompt('Stop running the input')
      .call('Edit', {
        file_path: path.join(root, 'tool.py'),
        old_string: 'return eval(text)',
        new_string: 'return float(text)',
      })
      .stop()
      .write(info.outputPath('edits.jsonl'));
    expect((await engine.replay(edits, 1000)).code).toBe(0);
    writeTree(root, {
      'tool.py':
        'import os\nimport sys\n' +
        `TOKEN = "${KEY}"\n` +
        'API_URL = os.environ.get("TOOL_API_URL", "")\n' +
        'def run(text):\n    return float(text)\n\n' +
        'if __name__ == "__main__":\n    print(run(sys.argv[1]))\n',
    });
    await page.getByTestId('nav-map').click();
    await page.getByTestId('map-scan').click();
    await expect(page.getByTestId('map-scanning')).toHaveCount(0, { timeout: 30_000 });
    await page.getByTestId('nav-health').click();
    // The check runs a moment after the scan and says so: the row leaves the open list by itself.
    await expect(run).toHaveCount(0, { timeout: 30_000 });
    // Sent and still there after the scan: it stays "sent, still open".
    await expect(tracked.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.sent'));
    await expect(tracked.getByTestId('gap-sent-at')).toBeVisible();

    // Closed by itself, in its own tab, with the session that wrote the file.
    await page.getByTestId('health-tab-resolved').click();
    const closed = row(page, 'G-10');
    await expect(closed.getByTestId('gap-state')).toHaveText(t('tr', 'ui.finding.state.resolved'));
    const by = closed.getByTestId('gap-resolved-session');
    await expect(by).toHaveText(t('tr', 'ui.finding.resolvedBy', { session: writer.slice(0, 8) }));
    expect(await by.getAttribute('href')).toMatch(new RegExp(`/gecmis\\?oturum=${writer}$`));
    await expect(closed.getByTestId('gap-send')).toHaveCount(0);
  });

  test('the outside requests: each says what goes out; the vulnerability lookup asks once before it turns on', async ({
    page,
    signIn,
  }) => {
    // No project at all: with the query on, there is no package to ask about.
    await signIn({ lang: 'tr', voice: 'simple' });
    await page.evaluate(() => {
      location.hash = '#/baglanti';
    });
    const card = page.getByTestId('connection-outbound');
    await expect(card).toBeVisible();
    // The model narrator is a B stage: it has no row (PLAN, docs/25 B1).
    await expect(card.locator('[data-testid^="outbound-"][data-on]')).toHaveCount(3);
    for (const key of ['describe', 'updates'] as const) {
      const item = card.getByTestId(`outbound-${key}`);
      await expect(item.getByTestId(`outbound-${key}-state`)).toHaveText(t('tr', 'ui.outbound.notYet'));
      await expect(item.locator('button')).toHaveCount(0);
    }
    const advisories = card.getByTestId('outbound-advisories');
    await expect(advisories).toHaveAttribute('data-on', 'false');
    await expect(advisories.getByTestId('outbound-advisories-state')).toHaveText(t('tr', 'ui.outbound.off'));
    await expect(advisories.getByTestId('outbound-advisories-goes')).toHaveText(t('tr', 'ui.outbound.advisories.goes'));
    await expect(advisories.getByTestId('outbound-advisories-stays')).toHaveText(
      t('tr', 'ui.outbound.advisories.stays'),
    );
    await expect(page.getByTestId('connection-local')).toHaveText(t('tr', 'ui.connection.local', { app: brand.name }));
    await advisories.getByTestId('outbound-advisories-on').click();
    await expect(advisories.getByTestId('outbound-advisories-ask')).toContainText(t('tr', 'ui.outbound.confirm'));
    await advisories.getByTestId('outbound-advisories-cancel').click();
    await expect(advisories).toHaveAttribute('data-on', 'false');
    const patched = page.waitForRequest((r) => r.url().endsWith('/api/v1/settings') && r.method() === 'PATCH');
    await advisories.getByTestId('outbound-advisories-on').click();
    await advisories.getByTestId('outbound-advisories-confirm').click();
    expect((await patched).postDataJSON()).toEqual({ outbound: { advisories: true } });
    await expect(advisories).toHaveAttribute('data-on', 'true');
    await expect(advisories.getByTestId('outbound-advisories-state')).toHaveText(t('tr', 'ui.outbound.on'));
    await expect(page.getByTestId('connection-local')).toHaveText(t('tr', 'ui.connection.localAdvisories'));
    // The engine keeps it: a reload shows it on; turning it off asks nothing.
    await page.reload();
    await expect(advisories).toHaveAttribute('data-on', 'true');
    await advisories.getByTestId('outbound-advisories-off').click();
    await expect(advisories).toHaveAttribute('data-on', 'false');
    await expect(advisories.getByTestId('outbound-advisories-ask')).toHaveCount(0);
  });

  test('the health page by keyboard alone: every control reached with a test id and a visible ring', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await mappedSession(engine, info, session('00c5'), { root: writeProject() });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page);
    // A fresh load, so the tour starts at the top of the page.
    await page.reload();
    await expect(page.getByTestId('gap-row').first()).toBeVisible();
    interface Stop {
      id: string;
      top: number;
      left: number;
      ring: boolean;
    }
    const stops: Stop[] = [];
    for (let i = 0; i < 600; i++) {
      await page.keyboard.press('Tab');
      const stop = await page.evaluate(() => {
        const el = document.activeElement;
        if (!(el instanceof HTMLElement) || el === document.body) return null;
        const box = el.getBoundingClientRect();
        const style = getComputedStyle(el);
        const ring =
          (style.outlineStyle !== 'none' && Number.parseFloat(style.outlineWidth) > 0) || style.boxShadow !== 'none';
        return {
          id: el.getAttribute('data-testid') ?? `<${el.tagName.toLowerCase()}> without a test id`,
          top: box.top + window.scrollY,
          left: box.left,
          ring,
        };
      });
      if (!stop || stops.some((s) => s.id === stop.id && s.top === stop.top && s.left === stop.left)) break;
      stops.push(stop);
    }
    const controls = await page.evaluate(() =>
      [
        ...document.querySelectorAll(
          'a[href], button:not([disabled]), input:not([disabled]), textarea, select, summary, [tabindex]',
        ),
      ]
        .filter((el) => el instanceof HTMLElement && el.getClientRects().length > 0 && el.tabIndex >= 0)
        .map((el) => el.getAttribute('data-testid') ?? `<${el.tagName.toLowerCase()}> without a test id`),
    );
    const reached = stops.map((s) => s.id);
    expect(reached).toContain('gap-send');
    expect(reached.filter((id) => id.includes('without a test id'))).toEqual([]);
    expect([...new Set(controls)].filter((id) => !reached.includes(id))).toEqual([]);
    expect(stops.filter((s) => !s.ring).map((s) => s.id)).toEqual([]);

    // The keys do what a click does; closing the dialog gives focus back to the button.
    const send = row(page, 'KR-C4').getByTestId('gap-send');
    await send.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('task-dialog')).toHaveCount(0);
    await expect(send).toBeFocused();
    await row(page, 'KR-T2').getByTestId('gap-dismiss').focus();
    await page.keyboard.press('Space');
    await expect(row(page, 'KR-T2').getByTestId('gap-dismiss-reason')).toBeVisible();
  });

  for (const scheme of ['light', 'dark'] as const) {
    test(`no axe violations on the health page, the security lens and the finding dialog, ${scheme} scheme`, async ({
      page,
      engine,
      signIn,
    }, info) => {
      // Eight full-page scans, each a few seconds on this machine.
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: scheme });
      await fakeClipboard(page);
      await mappedSession(engine, info, session(scheme === 'light' ? '00c6' : '00c7'), { root: writeProject() });
      await signIn({ lang: 'tr', voice: 'simple' });
      const problems: string[] = [];
      const scan = async (label: string) => problems.push(...(await axeProblems(page, label)));
      await openHealth(page);
      await scan('health, open gaps');
      await row(page, 'KR-C4').getByTestId('gap-dismiss').click();
      await scan('health, closing a gap');
      await row(page, 'KR-C4').getByTestId('gap-dismiss-reason').fill(REASON);
      await row(page, 'KR-C4').getByTestId('gap-dismiss-confirm').click();
      await expect(row(page, 'KR-C4')).toHaveCount(0);
      await row(page, 'G-02').getByTestId('gap-send').click();
      await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
      await scan('health, the task dialog');
      await page.keyboard.press('Escape');
      await page.getByTestId('voice-expert').click();
      await page
        .locator('[data-testid="health-category"][data-category="T"]')
        .getByTestId('health-criteria-toggle')
        .click();
      await scan('health, expert voice with criteria');
      await page.getByTestId('voice-simple').click();
      await page.getByTestId('health-tab-dismissed').click();
      await expect(row(page, 'KR-C4')).toBeVisible();
      await scan('health, closed by you');
      expect(problems).toEqual([]);

      await page.getByTestId('nav-map').click();
      await page.getByTestId('map-search').fill('.env');
      await page.locator('[data-testid="map-search-option"][data-item="file:.env"]').click();
      await page.locator('[data-testid="risk-mark"][data-risk-item="file:.env"]').click();
      await expect(page.getByTestId('finding-dialog').getByTestId('finding-evidence')).toBeVisible();
      await scan('map, finding dialog');
      await page.keyboard.press('Escape');
      const mapAt = new URL(page.url()).hash;
      await page.evaluate(() => {
        location.hash = '#/baglanti';
      });
      await page.getByTestId('outbound-advisories-on').click();
      await expect(page.getByTestId('outbound-advisories-ask')).toBeVisible();
      await scan('connection, the outside requests asking');
      expect(problems).toEqual([]);

      // The connection page stands outside the project; the map is opened again by its address.
      await page.getByTestId('outbound-advisories-cancel').click();
      await page.evaluate((hash) => {
        location.hash = hash;
      }, mapAt);
      await page.getByTestId('lens-security').click();
      await expect(page.getByTestId('lens-security-view')).toBeVisible();
      await scan('map, security lens');
      expect(problems).toEqual([]);
    });
  }
});
