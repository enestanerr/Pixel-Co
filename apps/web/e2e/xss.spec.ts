// group: GUV-XSS
// Text that comes from the agent or the project (a folder name, a request, a command, a path, the
// user's own settings file, a finding's file and excerpt) is printed as text, never read as markup
// (docs/20 TH-07): nothing runs, no element is made from it, and the text itself shows as written.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { repoRoot } from './engine.ts';
import { expect, mappedSession, projectCard, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, tempDir } from './repo.ts';

const FOLDER = '<img src=x onerror=window.__xss=1>';
const PROMPT = '<script>window.__xss=2</script> fix "it" & <b>now</b>';
const COMMAND = 'echo "<svg onload=window.__xss=3>"';
const RISKY = 'rm -rf "<img src=z onerror=window.__xss=4>"';
const STOP = '<iframe src="javascript:window.__xss=5"></iframe>';
const SETTING = '"><img src=s onerror=window.__xss=6>';
// A scanned project's own words: a library, a script and an app named like markup, a README line.
const LIBRARY = '<img src=m onerror=window.__xss=8>';
const SCRIPT = '<svg onload=window.__xss=9>';
const APP = '<b>web</b>';
// A README line is kept only when it runs, installs, tests or builds: `dev` names the task, so the
// markup rides along as an argument and the whole line reaches the run list.
const README_LINE = 'npm run dev -- "<iframe src=javascript:window.__xss=10>"';
// A route path of the project's server, shown in the API lens, the side panel, the code viewer and a search.
const ROUTE = '/<img src=r onerror=window.__xss=11>';
// A finding's own words: the files it is in (a file name cannot hold "<" on every system, so they
// hold the escaped form, which must show as written and not turn into a tag) and the excerpt of a
// line: two files importing each other (a gap of the scorecard, its evidence the import line) and a
// sensitive file git tracks (a risk, its evidence its name).
const RING_FILE = 'src/&lt;b&gt;a.js';
const SECRET_FILE = '.env.&lt;b&gt;x';
const EXCERPT = '<img src=e onerror=window.__xss=12>';
const OTHER_FILE = 'src/&lt;i&gt;b.js';
/** An import's excerpt is its statement, the comment after it cut: either file's import of the other. */
const RING_IMPORT = /^const [ab] = require\('\.\/&lt;[bi]&gt;[ab]\.js'\);$/;

/**
 * Nothing ran and nothing was built from the strings above. The page's own pictures (the workshop's
 * building and portraits, marked `data-art`) are left out; none of the strings above writes that
 * mark, and an image carrying a handler is still caught by `[onload]` and `[onerror]`.
 */
async function expectInert(page: Page, label: string): Promise<void> {
  const state = await page.evaluate(() => ({
    ran: (window as unknown as { __xss?: unknown }).__xss ?? null,
    made: [
      ...document.querySelectorAll(
        '#root img:not([src="/favicon.svg"]):not([data-art]), #root script, #root iframe, #root b, #root [onload], #root [onerror]',
      ),
    ].map((el) => el.outerHTML.slice(0, 80)),
  }));
  expect(state, label).toEqual({ ran: null, made: [] });
}

test.use({ agentSettings: { theme: SETTING } });
test.afterAll(() => cleanTemp());

test.describe('[GUV-XSS] agent and project text is shown as text', () => {
  test('a hostile folder, request, command, path and settings value stay text on every page', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const cwd = `/Users/demo/${FOLDER}`;
    const file = new FlowWriter('7d1e2f30-0055-4a5b-8c6d-000000000055', cwd)
      .start()
      .prompt(PROMPT)
      .call('Bash', { command: COMMAND })
      .call('Read', { file_path: `${cwd}/<svg onload=window.__xss=7>.ts` }, { response: { type: 'text' } })
      .call('Bash', { command: RISKY })
      .stop(STOP)
      .write(info.outputPath('hostile.jsonl'));
    expect((await engine.replay(file, 1000)).code).toBe(0);

    await signIn({ lang: 'tr', voice: 'simple' });
    const card = projectCard(page, FOLDER);
    await expect(card).toContainText(FOLDER);
    await expectInert(page, 'projects');

    await card.click();
    await expect(page.getByTestId('feed-turn-prompt').first()).toHaveText(`▸ “${PROMPT}”`);
    for (const button of await page.getByTestId('feed-detail').all()) await button.click();
    await expect(page.getByTestId('feed-card')).toContainText(COMMAND);
    await expect(page.getByTestId('feed-card')).toContainText(RISKY);
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-08')).toBeVisible();
    await page.getByTestId('alert-bell').click();
    await expectInert(page, 'workshop, details and alert menu open');
    await page.keyboard.press('Escape');

    await page.getByTestId('voice-expert').click();
    await page.getByTestId('events-toggle').click();
    await expect(page.getByTestId('events-list')).toContainText('Bash');
    await expectInert(page, 'workshop, expert voice');

    await page.getByTestId('nav-history').click();
    await expect(page.locator('[data-testid^="history-row-"]')).toHaveCount(1);
    await expect(page.getByTestId('history-summary-header')).toBeVisible();
    await expectInert(page, 'history');

    await page.evaluate(() => {
      location.hash = '#/baglanti';
    });
    await page.getByTestId('wizard-plan').click();
    await expect(page.getByTestId('wizard-diff')).toContainText(SETTING);
    await expectInert(page, 'connection');
    expect(await page.title()).not.toContain('<');
  });

  test('names and commands of a scanned project stay text on the map', async ({ page, engine, signIn }, info) => {
    const root = info.outputPath('hostile-shop');
    const write = (rel: string, body: string) => {
      const abs = path.join(root, ...rel.split('/'));
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, body);
    };
    write(
      'package.json',
      JSON.stringify({
        name: 'hostile-shop',
        scripts: { [SCRIPT]: 'node src/app.js' },
        dependencies: { [LIBRARY]: '1.0.0', express: '4.21.2' },
      }),
    );
    write('apps/web/package.json', JSON.stringify({ name: APP }));
    write('README.md', `# Shop\n\n\`\`\`bash\n${README_LINE}\n\`\`\`\n`);
    write('src/app.js', "const lib = require('./lib');\nmodule.exports = lib;\n");
    write('src/lib.js', 'module.exports = 1;\n');
    write(
      'src/server.js',
      `const express = require('express');\nconst app = express();\napp.get('${ROUTE}', (req, res) => res.send('ok'));\nmodule.exports = app;\n`,
    );
    await mappedSession(engine, info, '7d1e2f30-0056-4a5b-8c6d-000000000056', { root });

    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'hostile-shop').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-run-list')).toContainText(`npm run ${SCRIPT}`);
    await expect(page.getByTestId('map-run-list')).toContainText(README_LINE);
    await expect(page.getByTestId('map-subprojects')).toContainText(APP);
    await page.getByTestId('layer-grid').locator('button').first().click();
    await expect(page.getByTestId('layer-files-list')).toBeVisible();
    await expectInert(page, 'map, architecture');
    await page.getByTestId('lens-libraries').click();
    await expect(page.getByTestId('lib-name').filter({ hasText: LIBRARY })).toHaveCount(1);
    await expectInert(page, 'map, libraries');
    await page.getByTestId('lens-env').click();
    await expect(page.getByTestId('lens-env-view')).toBeVisible();
    await expectInert(page, 'map, environment');

    await page.getByTestId('lens-api').click();
    const route = page.getByTestId('api-endpoint').filter({ hasText: ROUTE });
    await expect(route).toHaveCount(1);
    await expectInert(page, 'map, api');
    await route.click();
    await expect(page.getByTestId('map-panel-title')).toContainText(ROUTE);
    await expect(page.getByTestId('map-panel-evidence')).toContainText(`app.get('${ROUTE}'`);
    await expectInert(page, 'map, side panel');
    await page.getByTestId('map-show-code').click();
    await expect(page.getByTestId('code-lines')).toContainText(`app.get('${ROUTE}'`);
    await expectInert(page, 'map, code viewer');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('code-viewer')).toHaveCount(0);
    await page.getByTestId('map-search').fill('onerror');
    await expect(page.getByTestId('map-search-option').filter({ hasText: ROUTE })).toHaveCount(1);
    await expectInert(page, 'map, search');
  });

  test('the file names and excerpts of findings stay text on the health page, in a task, the lens and the dialog', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // The clipboard is a stand-in; the test does not copy, but the dialog may ask for it.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.resolve() },
      });
    });
    const root = path.join(tempDir('e2e-xss'), 'hostile-findings');
    const write = (rel: string, body: string) => {
      const abs = path.join(root, ...rel.split('/'));
      mkdirSync(path.dirname(abs), { recursive: true });
      writeFileSync(abs, body);
    };
    // Line 1 of each file imports the other by its escaped name, a tag in the comment after it.
    write(RING_FILE, `const b = require('./&lt;i&gt;b.js'); // ${EXCERPT}\nmodule.exports = { b };\n`);
    write(OTHER_FILE, `const a = require('./&lt;b&gt;a.js'); // ${EXCERPT}\nmodule.exports = { a };\n`);
    write(SECRET_FILE, 'MODE=demo\n');
    commitAll(root);
    await mappedSession(engine, info, '7d1e2f30-0057-4a5b-8c6d-000000000057', { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'hostile-findings').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-files')).toBeVisible();
    const projectId = decodeURIComponent(/#\/p\/([^/]+)\//.exec(page.url())?.[1] ?? '');

    await page.getByTestId('nav-health').click();
    const ring = page.locator('[data-testid="gap-row"][data-rule="KR-Y3"]');
    await expect(ring.getByTestId('gap-evidence-item').first()).toContainText(/^src\/&lt;[bi]&gt;[ab]\.js:1/);
    await expect(ring.getByTestId('gap-excerpt').first()).toHaveText(RING_IMPORT);
    const tracked = page.locator('[data-testid="gap-row"][data-rule="G-02"]');
    await expect(tracked.getByTestId('gap-evidence-item')).toHaveText(`${SECRET_FILE}:1${SECRET_FILE}`);
    await expectInert(page, 'health page');
    await ring.getByTestId('gap-send').click();
    await expect(page.getByTestId('task-text')).not.toHaveValue('');
    await expectInert(page, 'health, the task dialog');
    await page.keyboard.press('Escape');
    await ring.getByTestId('gap-show').click();
    await expect(page.getByTestId('code-lines')).toContainText(EXCERPT);
    await expectInert(page, 'health, the code viewer');
    await page.keyboard.press('Escape');

    // A gap of the whole project shown over the map by its address.
    await page.evaluate((id) => {
      location.hash = `#/p/${encodeURIComponent(id)}/harita?bulgu=KR-Y3%3Aproject`;
    }, projectId);
    await expect(page.getByTestId('finding-dialog').getByTestId('finding-excerpt').first()).toHaveText(RING_IMPORT);
    await expectInert(page, 'map, a gap over the map');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('finding-dialog')).toHaveCount(0);

    await page.getByTestId('lens-security').click();
    const finding = page.locator('[data-testid="sec-finding"][data-id^="G-02:"]');
    await expect(finding.getByTestId('sec-evidence-item')).toHaveText(`${SECRET_FILE}:1${SECRET_FILE}`);
    await expectInert(page, 'map, security lens');
    await finding.getByTestId('sec-finding-open').click();
    await expect(page.getByTestId('finding-dialog').getByTestId('finding-evidence-item')).toHaveText(
      `${SECRET_FILE}:1${SECRET_FILE}`,
    );
    await expectInert(page, 'map, the finding dialog');
  });

  test('the workshop sources never hand a string to the browser as markup', () => {
    const src = path.join(repoRoot, 'apps', 'web', 'src');
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => /\.tsx?$/.test(f));
    const offenders = files.filter((f) =>
      /dangerouslySetInnerHTML|\.innerHTML\s*=|\.outerHTML\s*=|insertAdjacentHTML|document\.write|new Function|\beval\(/.test(
        readFileSync(path.join(src, f), 'utf8'),
      ),
    );
    expect(files.length).toBeGreaterThan(10);
    expect(offenders).toEqual([]);
  });
});
