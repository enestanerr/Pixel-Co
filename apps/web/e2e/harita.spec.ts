// group: U2U-HARITA
// The map page against a sample project (docs/17 §3, docs/19 §5). A session heard on a live
// channel in a copy of samples/express-vite makes the engine scan it. The page shows the ten layer
// boxes in their fixed places, opens a box, lists every lens as a sorted, filtered table, shows the
// security lens's seven areas, and keeps the coverage line under every lens. An empty
// lens says it looked and found none, or, on samples/polyglot, that it has no detector for Go. The
// filter, the sort, "ajanı izle" and the trail live in the address and survive a reload. The side
// panel shows an item's facts, evidence, ties and impact (an endpoint's through the file that
// handles it); "Kodu göster" opens the read-only code viewer and "Ajana sor" builds a request it
// only shows and copies. Recorded flows that read, write and run tests make the boxes glow, move
// "ajanı izle", fill the session's trail and its diff. The numbers are the ones written by hand in
// the samples' expected.json (or worked out below from the files a test writes); the purpose
// sentence is the dictionary's own entry.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Page } from '@playwright/test';
import { LAYER_IDS, type LayerId, t } from '@seyir/core';
import { pageToken } from './agent.ts';
import { repoRoot } from './engine.ts';
import { expect, mappedSession, projectCard, takeErrors, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, lines, tempDir, writeTree } from './repo.ts';

const DICTIONARY = path.join(repoRoot, 'packages', 'mapper', 'src', 'data', 'libraries.json');

/** A session id of this file's own. */
const session = (n: string): string => `7d1e2f30-${n}-4a5b-8c6d-${'0'.repeat(8)}${n}`;

/** A file of a project by its root-relative path, as the agent names it. */
const inRoot = (root: string) => (rel: string) => path.join(root, ...rel.split('/'));

const READ = { response: { type: 'text' } };
/** A test run whose output ends in vitest's summary: one test, passed. */
const VITEST_RUN = {
  response: {
    stdout: ' Test Files  1 passed (1)\n      Tests  1 passed (1)\n',
    stderr: '',
    interrupted: false,
    isImage: false,
  },
};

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

async function openMap(page: Page, project: string): Promise<void> {
  await projectCard(page, project).click();
  await expect(page.getByTestId('building-floors')).toBeVisible();
  await page.getByTestId('nav-map').click();
  await expect(page.getByTestId('map-files')).toBeVisible();
}

/** A layer box of the drawing (the element that carries its glow). */
const box = (page: Page, layer: LayerId) => page.locator(`[data-testid="layer-box"][data-layer="${layer}"]`);

test.afterAll(() => cleanTemp());

test.describe('[U2U-HARITA] map page', () => {
  test('layers, libraries, environment and coverage of a sample project', async ({ page, engine, signIn }, info) => {
    await mappedSession(engine, info, '7d1e2f30-0077-4a5b-8c6d-000000000077', { sample: 'express-vite' });
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'express-vite').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-page')).toHaveAttribute('data-lens', 'architecture');
    await expect(page.getByTestId('map-files')).toHaveText('42 dosya');

    // Ten boxes in the fixed order; together they hold every file of the inventory.
    const boxes = page.getByTestId('layer-grid').getByTestId('layer-box');
    await expect(boxes).toHaveCount(10);
    const names = LAYER_IDS.map((id) => t('tr', `ui.layer.${id}`));
    for (const [i, name] of names.entries()) await expect(boxes.nth(i)).toContainText(name);
    const counts = await page.getByTestId('layer-grid').locator('[data-testid$="-files"]').allInnerTexts();
    expect(counts).toHaveLength(10);
    expect(counts.reduce((sum, c) => sum + Number.parseInt(c, 10), 0)).toBe(42);

    // A box opens to its files and closes again.
    const box = page.getByTestId('layer-grid').locator('button').first();
    const inBox = Number.parseInt(await box.locator('[data-testid$="-files"]').innerText(), 10);
    await box.click();
    await expect(box).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('layer-files-list').locator('li')).toHaveCount(inBox);
    await page.getByTestId('layer-files-close').click();
    await expect(page.getByTestId('layer-files')).toHaveCount(0);
    await expect(page.getByTestId('map-run-list')).toContainText('pnpm run dev');
    await expect(page.getByTestId('map-coverage')).toContainText('çözülemeyen içe aktarma: 0');
    await expect(page.getByTestId('map-coverage')).toContainText('typescript 21');

    // Libraries: 18 declared; express from the lock file, imported by 5 files.
    await page.getByTestId('lens-libraries').click();
    await expect(page.getByTestId('map-page')).toHaveAttribute('data-lens', 'libraries');
    await expect(page.getByTestId('lib-row')).toHaveCount(18);
    await expect(page.getByTestId('lib-count')).toContainText('18 kütüphane');
    const express = page
      .getByTestId('lib-row')
      .filter({ has: page.getByTestId('lib-name').getByText('express', { exact: true }) });
    await expect(express.getByTestId('lib-version')).toHaveText('4.21.2');
    await expect(express).toContainText(t('tr', 'ui.lib.exact'));
    await expect(express.getByTestId('lib-used')).toHaveText('5');
    const dictionary = JSON.parse(readFileSync(DICTIONARY, 'utf8')) as Record<string, Record<string, { tr: string }>>;
    await expect(express.getByTestId('lib-purpose')).toHaveText(dictionary.npm?.express?.tr ?? 'missing');
    await expect(page.getByTestId('map-coverage')).toBeVisible();

    // Environment: 7 names, no values; every name the code reads is in an example file.
    await page.getByTestId('lens-env').click();
    await expect(page.getByTestId('env-row')).toHaveCount(7);
    await expect(page.getByTestId('env-values-note')).toHaveText(t('tr', 'ui.env.values'));
    await expect(page.getByTestId('env-missing')).toHaveCount(0);
    await expect(page.getByTestId('env-unused')).toHaveCount(0);
    await expect(page.getByTestId('env-exposed')).toHaveCount(0);
    const vite = page.getByTestId('env-row').filter({ has: page.getByTestId('env-name').getByText('VITE_API_URL') });
    await expect(vite.getByTestId('env-flags')).toContainText(t('tr', 'ui.env.client'));
    await expect(vite.getByTestId('env-used')).toContainText('apps/web/src/api/client.ts');
    const db = page.getByTestId('env-row').filter({ has: page.getByTestId('env-name').getByText('DATABASE_URL') });
    await expect(db.getByTestId('env-declared')).toContainText('.env.example');
    await expect(db.getByTestId('env-declared')).toContainText('docker-compose.yml');
    // apps/server/Dockerfile is a docker stack, whose ENV and ARG D-15 does not read: the lens names
    // it under its table (lenses/env.ts ENV_READS); TypeScript and the compose file it reads. This
    // test is in the simple voice.
    const envNotRead = page.getByTestId('env-not-read');
    await expect(envNotRead).toHaveAttribute('data-empty', 'false');
    await expect(envNotRead).toHaveText(
      'Şununla yazılan kodun içine bakamıyorum: docker. Listede bunlardan gelen hiçbir şey yok.',
    );
    await expect(page.getByTestId('map-coverage')).toBeVisible();

    // The address keeps the lens; the API lens lists the endpoints; a lens without a detector says so.
    expect(new URL(page.url()).hash).toMatch(/\/harita\?mercek=env$/);
    await page.reload();
    await expect(page.getByTestId('lens-env-view')).toBeVisible();
    await page.getByTestId('lens-api').click();
    await expect(page.getByTestId('lens-api-view')).toBeVisible();
    await expect(page.getByTestId('api-row')).toHaveCount(8);
    await expect(page.getByTestId('api-not-read')).toHaveCount(0);
    await expect(page.getByTestId('map-coverage')).toBeVisible();
    // The security lens: its seven areas (docs/11 §3.3); the karne spec reads them in detail.
    await page.getByTestId('lens-security').click();
    await expect(page.getByTestId('lens-security-view').getByTestId('sec-area')).toHaveCount(7);
    await expect(page.getByTestId('map-coverage')).toBeVisible();
    await page.getByTestId('lens-architecture').click();
    expect(new URL(page.url()).hash).toMatch(/\/harita$/);
  });

  test('a project whose folder is gone says the scan could not be made', async ({ page, engine, signIn }, info) => {
    const flowFile = new FlowWriter('7d1e2f30-0078-4a5b-8c6d-000000000078', '/Users/demo/gone')
      .start()
      .prompt('Anything')
      .stop()
      .write(info.outputPath('gone.jsonl'));
    expect((await engine.replay(flowFile, 1000)).code).toBe(0);
    await signIn({ lang: 'en', voice: 'simple' });
    await projectCard(page, 'gone').click();
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-failed')).toHaveText(t('en', 'ui.map.failed'));
    await expect(page.getByTestId('map-scan')).toHaveText(t('en', 'ui.map.scanFirst'));
    await expect(page.getByTestId('map-coverage')).toHaveCount(0);
  });

  test('every lens is a table that sorts and filters; the simple voice names roles and hides the technical columns', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await mappedSession(engine, info, session('0080'), { sample: 'express-vite' });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'express-vite');
    const coverage = page.getByTestId('map-coverage');

    // The API: eight endpoints, each named with its role. By the path, then the method, in Turkish
    // order (a space before a slash): the list's own order and its reverse.
    await page.getByTestId('lens-api').click();
    await expect(page.getByTestId('api-count')).toHaveText('uç nokta: 8');
    await expect(page.getByTestId('api-row')).toHaveCount(8);
    await expect(page.getByTestId('api-handler')).toHaveCount(0);
    await expect(page.getByTestId('api-file')).toHaveCount(0);
    const byPath = [
      'GET /api/notes',
      'POST /api/notes',
      'DELETE /api/notes/:id',
      'GET /api/users',
      'POST /api/users',
      'GET /api/users/:id',
      'GET /health',
      'GET /health/db',
    ];
    const sort = page.getByTestId('api-sort-endpoint');
    await expect(page.locator('th', { has: sort })).toHaveAttribute('aria-sort', 'none');
    await sort.click();
    await expect(page.locator('th', { has: sort })).toHaveAttribute('aria-sort', 'ascending');
    await expect(page.getByTestId('api-endpoint')).toHaveText(byPath.map((e) => `${e} — sunucu ucu`));
    await sort.click();
    await expect(page.locator('th', { has: sort })).toHaveAttribute('aria-sort', 'descending');
    await expect(page.getByTestId('api-endpoint')).toHaveText(byPath.map((e) => `${e} — sunucu ucu`).reverse());

    // The tables an endpoint reads and writes, and its tests (none in this sample).
    const endpoint = (name: string) =>
      page.getByTestId('api-row').filter({ has: page.getByTestId('api-endpoint').getByText(`${name} — sunucu ucu`) });
    await expect(endpoint('GET /api/notes').getByTestId('api-data')).toHaveText('okur: notes');
    await expect(endpoint('POST /api/notes').getByTestId('api-data')).toHaveText('yazar: notes');
    await expect(endpoint('DELETE /api/notes/:id').getByTestId('api-data')).toHaveText('yazar: notes');
    await expect(endpoint('GET /api/users').getByTestId('api-data')).toHaveText('okur: users');
    await expect(endpoint('GET /api/users/:id').getByTestId('api-data')).toHaveText('okur: users');
    await expect(endpoint('POST /api/users').getByTestId('api-data')).toHaveText('yazar: users');
    await expect(endpoint('GET /health').getByTestId('api-data')).toHaveText('tablo bulunmadı');
    await expect(endpoint('GET /health/db').getByTestId('api-data')).toHaveText('tablo bulunmadı');
    await expect(page.getByTestId('api-tests')).toHaveText(Array.from({ length: 8 }, () => 'test yok'));

    // The expert voice gives the bare names and the handler's file and line.
    await page.getByTestId('voice-expert').click();
    await expect(page.getByTestId('api-endpoint')).toHaveText([...byPath].reverse());
    await expect(page.getByTestId('api-handler')).toHaveCount(8);
    await expect(
      page
        .getByTestId('api-row')
        .filter({ has: page.getByTestId('api-endpoint').getByText('GET /api/notes', { exact: true }) })
        .getByTestId('api-file'),
    ).toHaveText('apps/server/src/routes/notes.ts:7');
    await page.getByTestId('voice-simple').click();

    // Every word typed must be in the row; nothing typed keeps all.
    const filter = page.getByTestId('api-filter');
    await filter.fill('users');
    await expect(page.getByTestId('api-row')).toHaveCount(3);
    await expect(page.getByTestId('api-shown')).toHaveText('3/8 satır');

    // The filter and the sort live in the address (docs/17 §8): a reload and the back button keep
    // them. The three users endpoints, by the path in reverse.
    const usersDesc = ['GET /api/users/:id', 'POST /api/users', 'GET /api/users'].map((e) => `${e} — sunucu ucu`);
    const hash = () => new URL(page.url()).hash;
    expect(hash()).toContain('suz-api=users');
    expect(hash()).toContain('sira-api=-endpoint');
    await page.reload();
    await expect(filter).toHaveValue('users');
    await expect(page.locator('th', { has: sort })).toHaveAttribute('aria-sort', 'descending');
    await expect(page.getByTestId('api-endpoint')).toHaveText(usersDesc);
    await page.getByTestId('lens-data').click();
    await expect(page.getByTestId('lens-data-view')).toBeVisible();
    await page.goBack();
    await expect(page.getByTestId('lens-api-view')).toBeVisible();
    await expect(filter).toHaveValue('users');
    await expect(page.getByTestId('api-endpoint')).toHaveText(usersDesc);
    await filter.fill('users post');
    await expect(page.getByTestId('api-endpoint')).toHaveText(['POST /api/users — sunucu ucu']);
    await filter.fill('zzz');
    await expect(page.getByTestId('api-row')).toHaveCount(0);
    await expect(page.getByTestId('api-nomatch')).toHaveText('Süzgece uyan satır yok.');
    await expect(page.getByTestId('api-shown')).toHaveText('0/8 satır');
    await filter.fill('');
    await expect(page.getByTestId('api-row')).toHaveCount(8);
    expect(hash()).not.toContain('suz-api');
    await expect(coverage).toBeVisible();

    // An address with values the page cannot use: a sort that is not a column id, a table the page
    // does not have, "izle" and "iz" not 1. They are ignored; the list is whole and unsorted.
    const at = new URL(page.url());
    const mapPath = at.hash.slice(0, at.hash.indexOf('?'));
    at.hash = `${mapPath}?mercek=api&sira-api=Endpoint&sira-data=-nope&suz-nope=x&izle=evet&iz=2`;
    await page.goto(at.toString());
    await expect(page.getByTestId('api-row')).toHaveCount(8);
    await expect(filter).toHaveValue('');
    await expect(page.locator('th', { has: sort })).toHaveAttribute('aria-sort', 'none');
    await expect(page.getByTestId('map-follow')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('map-trail')).toHaveCount(0);

    // Data: two tables, row security off in both, who reads and writes them, one foreign key drawn
    // between the two boxes and said in words; no table is missing from the map.
    await page.getByTestId('lens-data').click();
    await expect(page.getByTestId('data-count')).toHaveText('tablo: 2');
    // "sira-data=-nope" names no column of this table: nothing is sorted.
    await expect(page.locator('th', { has: page.getByTestId('data-sort-table') })).toHaveAttribute('aria-sort', 'none');
    await page.getByTestId('data-sort-table').click();
    await expect(page.getByTestId('data-table')).toHaveText([
      'notes — veritabanı tablosu',
      'users — veritabanı tablosu',
    ]);
    const table = (name: string) =>
      page
        .getByTestId('data-row')
        .filter({ has: page.getByTestId('data-table').getByText(`${name} — veritabanı tablosu`) });
    await expect(table('notes').getByTestId('data-columns')).toHaveText('6');
    await expect(table('users').getByTestId('data-columns')).toHaveText('4');
    await expect(page.getByTestId('data-rls')).toHaveText(['kapalı', 'kapalı']);
    await expect(table('notes').getByTestId('data-used')).toHaveText('okuyan: 1yazan: 2');
    await expect(table('users').getByTestId('data-used')).toHaveText('okuyan: 2yazan: 1');
    await expect(page.getByTestId('data-mismatch')).toHaveCount(0);
    await expect(page.getByTestId('data-relation')).toHaveText(['notes.user_id → users.id']);
    await expect(page.getByTestId('er-table')).toHaveCount(2);
    await expect(page.getByTestId('er-stub')).toHaveCount(0);
    await expect(coverage).toBeVisible();

    // Tests: one vitest suite in apps/server with one test file and one test; no run seen yet; every
    // endpoint untested.
    await page.getByTestId('lens-tests').click();
    await expect(page.getByTestId('suite-name')).toHaveText(['vitest — test takımı']);
    await expect(page.getByTestId('suite-dir')).toHaveText(['apps/server']);
    await expect(page.getByTestId('suite-files')).toHaveText(['1']);
    await expect(page.getByTestId('suite-tests')).toHaveText(['1']);
    await expect(page.getByTestId('tests-no-run')).toHaveText('Ajan bu projede henüz test çalıştırmadı.');
    await expect(page.getByTestId('tests-untested-endpoint')).toHaveCount(8);
    await expect(coverage).toBeVisible();

    // The interface: no page routes, the dev command; the model lens: nothing calls a model. Both
    // are read by their detectors here (TypeScript and JavaScript are read in full), so an empty
    // list says it looked and found none, not that it cannot read (docs/10 §10).
    await page.getByTestId('lens-ui').click();
    await expect(page.getByTestId('page-empty')).toHaveText(t('tr', 'ui.uil.noPages'));
    await expect(page.getByTestId('page-not-read')).toHaveCount(0);
    await expect(page.getByTestId('ui-dev-list')).toContainText('pnpm run dev');
    await page.getByTestId('lens-model').click();
    await expect(page.getByTestId('model-empty')).toHaveText('Aradım, model çağrısı bulamadım.');
    await expect(page.getByTestId('model-not-read')).toHaveCount(0);
    await expect(page.getByTestId('prompt-empty')).toBeVisible();
    await expect(page.getByTestId('model-names-empty')).toBeVisible();
    await expect(coverage).toBeVisible();
    await page.getByTestId('lens-security').click();
    await expect(page.getByTestId('lens-security-view').getByTestId('sec-area')).toHaveCount(7);
    await expect(coverage).toBeVisible();
  });

  test('a lens says what it cannot read: Go is only counted, so the API lens has no detector for it', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // samples/polyglot: five Go files (main.go, internal/handlers/health.go, items.go, items_test.go,
    // internal/store/memory.go) that the map only counts (docs/10 §3), go.mod declaring the Go web
    // framework github.com/go-chi/chi/v5, a Dockerfile, and Python scripts that define no endpoint.
    // No endpoint detector reads Go or chi, so the empty API lens may hide Go routes: it must not
    // say "none" (docs/10 §10). The list names the counted languages with their files first, then
    // the stacks, then the libraries by their own names, without a count (lenses/common.ts
    // notReadOf). The environment lens has rows from Python; Go's os.Getenv reads and a Dockerfile's
    // ENV and ARG are not among them (D-15 reads neither), so it names go and the docker stack.
    await mappedSession(engine, info, session('0090'), { sample: 'polyglot' });
    await signIn({ lang: 'tr', voice: 'expert' });
    await openMap(page, 'polyglot');
    const emptyNote = 'Liste bu yüzden boş olabilir; boş olması orada hiçbir şey olmadığını göstermez.';

    await page.getByTestId('lens-api').click();
    await expect(page.getByTestId('lens-api-view')).toBeVisible();
    await expect(page.getByTestId('api-empty')).toHaveCount(0);
    const api = page.getByTestId('api-not-read');
    await expect(api).toHaveAttribute('data-empty', 'true');
    await expect(api).toHaveText(
      `Şunları okuyan bir dedektörüm yok: go (5 dosya) ve github.com/go-chi/chi/v5. ${emptyNote}`,
    );
    // The simple voice says it without the technical words.
    await page.getByTestId('voice-simple').click();
    await expect(api).toHaveText(
      `Şununla yazılan kodun içine bakamıyorum: go (5 dosya) ve github.com/go-chi/chi/v5. ${emptyNote}`,
    );
    await page.getByTestId('voice-expert').click();

    // A lens with rows names what it cannot read under its table.
    await page.getByTestId('lens-env').click();
    await expect(page.getByTestId('env-row')).toHaveCount(4);
    const env = page.getByTestId('env-not-read');
    await expect(env).toHaveAttribute('data-empty', 'false');
    await expect(env).toHaveText(
      'Şunları okuyan bir dedektörüm yok: go (5 dosya) ve docker. Listede bunlardan gelen hiçbir şey yok.',
    );
    await expect(page.getByTestId('map-coverage')).toBeVisible();
  });

  test('the side panel: facts, evidence, ties and impact; the code viewer; a request for the agent; search', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await fakeClipboard(page);
    await mappedSession(engine, info, session('0081'), { sample: 'express-vite' });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'express-vite');
    const panel = page.getByTestId('map-panel');
    await expect(panel.getByTestId('map-panel-empty')).toHaveText(t('tr', 'ui.panel.empty'));

    // GET /api/notes: where its handler starts, the lines it was found by, the file that handles it
    // and the table it reads.
    await page.getByTestId('lens-api').click();
    await page.getByTestId('api-endpoint').getByText('GET /api/notes — sunucu ucu').click();
    await expect(panel.getByTestId('map-panel-title')).toHaveText('GET /api/notes — sunucu ucu');
    expect(new URL(page.url()).hash).toContain('oge=');
    await expect(page.locator('[data-testid="api-row"].bg-work-bg')).toHaveCount(1);
    await expect(panel.getByTestId('map-panel-where')).toHaveText('Yerapps/server/src/routes/notes.ts:7');
    // Its impact (docs/17 §3) is that of the file that handles it, which the panel names: notes.ts
    // is imported by app.ts, which index.ts and the health test import.
    await expect(panel.getByTestId('map-panel-impact-via')).toHaveText(
      'Bunu işleyen dosya değişirse: apps/server/src/routes/notes.ts',
    );
    await expect(panel.getByTestId('map-panel-impact-line')).toHaveText('doğrudan: 1 · dolaylı: 2');
    const evidence = panel.getByTestId('map-panel-evidence-item');
    await expect(evidence.filter({ hasText: 'apps/server/src/routes/notes.ts:7' })).toContainText(
      "router.get('/', async (_req, res, next) => {",
    );
    await expect(evidence.filter({ hasText: 'apps/server/src/app.ts:17' })).toContainText(
      "app.use('/api/notes', notesRouter);",
    );
    await expect(panel.locator('[data-edge="out:reads"]')).toHaveText('okur: notes — veritabanı tablosu');
    await expect(panel.locator('[data-edge="out:handles"]')).toHaveCount(1);

    // The code viewer: all 46 lines of the handler's file, line 7 marked, nothing to page through.
    await panel.getByTestId('map-show-code').click();
    const viewer = page.getByTestId('code-viewer');
    await expect(viewer.getByTestId('code-readonly')).toHaveText(t('tr', 'ui.code.readOnly'));
    await expect(viewer.getByTestId('code-range')).toHaveText('satır 1–46 · toplam 46');
    await expect(viewer.getByTestId('code-line')).toHaveCount(46);
    const marked = viewer.locator('[data-testid="code-line"][aria-current="true"]');
    await expect(marked).toHaveAttribute('data-line', '7');
    await expect(marked).toHaveText("7router.get('/', async (_req, res, next) => {");
    await expect(viewer.getByTestId('code-earlier')).toHaveCount(0);
    await expect(viewer.getByTestId('code-later')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('code-viewer')).toHaveCount(0);
    await expect(panel.getByTestId('map-show-code')).toBeFocused();

    // "Ajana sor": the request is shown and copied; the page sends nothing anywhere.
    const sent: string[] = [];
    page.on('request', (r) => {
      if (r.method() !== 'GET') sent.push(`${r.method()} ${r.url()}`);
    });
    await panel.getByTestId('map-ask').click();
    const asked =
      'Şu öğeye bak: GET /api/notes — sunucu ucu, apps/server/src/routes/notes.ts, satır 7. Hangi isteği ' +
      'cevapladığını, çağıranı denetleyip denetlemediğini, hangi tabloları okuyup yazdığını ve testi olup ' +
      'olmadığını açıkla. Hiçbir dosyayı değiştirme; yalnız oku ve kısaca anlat.';
    await expect(panel.getByTestId('map-ask-text')).toHaveText(asked);
    await expect(panel.getByTestId('map-ask-note')).toContainText('hiçbir şey göndermez ve hiçbir ajanı başlatmaz');
    await expect(panel.getByTestId('map-ask-copied')).toHaveText('Kopyalandı; ajanın penceresine yapıştır');
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([asked]);
    expect(sent).toEqual([]);

    // The file that handles it: imported by app.ts, which index.ts and the health test import.
    await panel.locator('[data-edge="out:handles"]').getByTestId('map-panel-neighbor').click();
    await expect(panel.getByTestId('map-panel-item')).toHaveAttribute(
      'data-item',
      'file:apps/server/src/routes/notes.ts',
    );
    await expect(panel.getByTestId('map-panel-impact-line')).toHaveText('doğrudan: 1 · dolaylı: 2');
    await expect(panel.getByTestId('map-panel-impact-via')).toHaveCount(0);
    await expect(panel.getByTestId('map-ask-text')).toHaveCount(0);

    // Search: choosing the users table on the drawing opens the data layer; two endpoints read it
    // and one writes it.
    await page.getByTestId('lens-architecture').click();
    await page.getByTestId('map-search').fill('users');
    const option = page.locator('[data-testid="map-search-option"][data-item="table:users"]');
    await expect(option).toContainText('users — veritabanı tablosu');
    await option.click();
    await expect(page.getByTestId('map-search-results')).toBeHidden();
    await expect(panel.getByTestId('map-panel-title')).toHaveText('users — veritabanı tablosu');
    await expect(page.getByTestId('layer-data')).toHaveAttribute('aria-expanded', 'true');
    await expect(panel.locator('[data-edge="in:reads"]')).toHaveCount(2);
    await expect(panel.locator('[data-edge="in:writes"]')).toHaveCount(1);
    // By the keys alone: the only match is chosen with Enter.
    await page.getByTestId('map-search').fill('health.test');
    await expect(page.getByTestId('map-search-option')).toHaveCount(1);
    await page.getByTestId('map-search').press('Enter');
    await expect(panel.getByTestId('map-panel-item')).toHaveAttribute(
      'data-item',
      'file:apps/server/test/health.test.ts',
    );
    await expect(page.getByTestId('layer-test')).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('map-search').fill('zzz-nothing');
    await expect(page.getByTestId('map-search-status')).toHaveText('Eşleşen öğe yok.');
  });

  test('follow the agent: each heat reading moves to the hottest item; a write outshines a read; a hand stops it', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = await mappedSession(engine, info, session('0082'), { sample: 'express-vite' });
    const file = inRoot(root);
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'express-vite');
    const follow = page.getByTestId('map-follow');
    const status = page.getByTestId('map-follow-status');
    await follow.click();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toHaveText(t('tr', 'ui.map.followIdle'));
    // Following is kept in the address (docs/17 §8): a reload is still following.
    expect(new URL(page.url()).hash).toMatch(/[?&]izle=1(&|$)/);
    await page.reload();
    await expect(follow).toHaveAttribute('aria-pressed', 'true');
    await expect(status).toHaveText(t('tr', 'ui.map.followIdle'));

    // A read of the database code and a test run: the data box opens on the file, the test box
    // glows dashed for the command.
    const reads = new FlowWriter(session('0083'), root)
      .start()
      .prompt('Read the database code and run the tests')
      .call('Read', { file_path: file('apps/server/src/db.ts') }, READ)
      .call('Bash', { command: 'npx vitest run' }, VITEST_RUN)
      .write(info.outputPath('reads.jsonl'));
    expect((await engine.replay(reads, 1000)).code).toBe(0);
    await expect(status).toHaveText('İzleniyor: apps/server/src/db.ts');
    await expect(page.getByTestId('layer-data')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('map-panel-item')).toHaveAttribute('data-item', 'file:apps/server/src/db.ts');
    await expect(page.getByTestId('map-panel-heat')).toContainText('Ajan bu öğeyi az önce okudu.');
    await expect(page.getByTestId('layer-data-heat')).toHaveText('okuyor');
    await expect(page.getByTestId('layer-test-heat')).toHaveText('komut çalışıyor');
    await expect(box(page, 'test')).toHaveClass(/\bglow-run\b/);

    // A write a moment later is the hottest now: the view moves to it, in the write's colour.
    const writes = new FlowWriter(session('0084'), root)
      .start()
      .prompt('Change the app')
      .call('Edit', { file_path: file('apps/server/src/app.ts'), old_string: 'cors', new_string: 'cors' })
      .write(info.outputPath('writes.jsonl'));
    expect((await engine.replay(writes, 1000)).code).toBe(0);
    await expect(status).toHaveText('İzleniyor: apps/server/src/app.ts');
    await expect(page.getByTestId('layer-api')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByTestId('layer-data')).toHaveAttribute('aria-expanded', 'false');
    await expect(page.getByTestId('map-panel-item')).toHaveAttribute('data-item', 'file:apps/server/src/app.ts');
    await expect(page.getByTestId('map-panel-heat')).toContainText('Ajan bu öğeyi az önce yazdı.');
    await expect(box(page, 'api')).toHaveClass(/\bglow-write\b/);
    await expect(page.getByTestId('layer-api-heat')).toHaveText('yazıyor');
    await expect(box(page, 'data')).toHaveClass(/\bglow\b/);
    await expect(box(page, 'data')).not.toHaveClass(/\bglow-write\b/);
    await expect(page.getByTestId('layer-data-heat')).toHaveText('okuyor');
    await expect(
      page
        .locator('[data-testid="layer-files-list"] li[data-item="file:apps/server/src/app.ts"]')
        .getByTestId('layer-file-heat'),
    ).toHaveText('yazıyor');

    // The glow pulses, but not for someone who asked for less motion.
    const pulse = () => box(page, 'api').evaluate((el) => getComputedStyle(el, '::after').animationName);
    expect(await pulse()).toBe('glow-pulse');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(await pulse()).toBe('none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    // A drag on an empty corner of the drawing stops following.
    const grid = await page.getByTestId('layer-grid').boundingBox();
    if (!grid) throw new Error('the drawing has no box');
    await page.mouse.move(grid.x + 6, grid.y + 6);
    await page.mouse.down();
    await page.mouse.move(grid.x + 66, grid.y + 46, { steps: 6 });
    await page.mouse.up();
    await expect(status).toHaveText(t('tr', 'ui.map.followStopped'));
    await expect(follow).toHaveAttribute('aria-pressed', 'false');
    expect(new URL(page.url()).hash).not.toContain('izle=');
  });

  test('two agents at work in one project: the map and each warm item name their agents (docs/16 §6)', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = await mappedSession(engine, info, session('0090'), { sample: 'express-vite' });
    const file = inRoot(root);
    await signIn({ lang: 'en', voice: 'simple' });
    await openMap(page, 'express-vite');
    await page.getByTestId('map-follow').click();
    const reads = new FlowWriter(session('0091'), root)
      .start()
      .prompt('Read the database code')
      .call('Read', { file_path: file('apps/server/src/db.ts') }, READ)
      .write(info.outputPath('reads.jsonl'));
    expect((await engine.replay(reads, 1000)).code).toBe(0);
    await expect(page.getByTestId('map-panel-item')).toHaveAttribute('data-item', 'file:apps/server/src/db.ts');
    // One agent at work: no agent marks anywhere.
    await expect(page.getByTestId('map-panel-heat')).toBeVisible();
    await expect(page.getByTestId('map-heat-agents')).toHaveCount(0);
    await expect(page.getByTestId('map-panel-heat-agents')).toHaveCount(0);

    // Codex, in the same folder, changes the same file through its hooks.
    const token = await pageToken(page);
    const codex = JSON.parse(
      readFileSync(path.join(repoRoot, 'fixtures', 'codex', '0.171.0', 'hook-bodies.json'), 'utf8'),
    ) as Record<string, Record<string, unknown>>;
    const send = async (body: Record<string, unknown>) => {
      const res = await fetch(`${engine.url}/ingest/codex/hooks`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ ...body, cwd: root, session_id: 'codex-map-1' }),
      });
      await res.body?.cancel();
      return res.status;
    };
    const { transcript_path: _none, ...start } = codex.SessionStart ?? {};
    expect(await send(start)).toBe(204);
    const patch = '*** Begin Patch\n*** Update File: apps/server/src/db.ts\n@@\n-a\n+b\n*** End Patch\n';
    expect(await send({ ...codex.PreToolUsePatch, tool_input: { command: patch } })).toBe(204);

    const legend = page.getByTestId('map-heat-agents');
    await expect(legend).toContainText('Agents at work now:');
    await expect(legend.locator('[data-agent]')).toHaveCount(2);
    await expect(legend.locator('[data-agent="claude-code"]')).toHaveText('Claude Code');
    await expect(legend.locator('[data-agent="codex"]')).toHaveText('Codex CLI');
    // Each agent's mark is a shape with its name, not a colour alone.
    await expect(legend.getByRole('img', { name: 'Codex CLI' })).toBeVisible();
    // Claude Code read the file and Codex wrote it: the panel names both.
    await expect(page.getByTestId('map-panel-heat')).toContainText('The agent wrote this item a moment ago.');
    await expect(page.getByTestId('map-panel-heat-agents')).toHaveText('Touched by: Claude CodeCodex CLI');
  });

  test('the session trail: the layers and items it touched, files off the map, its last test run and its changes', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = await mappedSession(engine, info, session('0085'), { sample: 'express-vite' });
    const file = inRoot(root);
    // README once, the health test twice, a note the map does not hold, the tests run; then 101
    // generated files nobody scanned and, last, the first migration.
    const w = new FlowWriter(session('0086'), root)
      .start()
      .prompt('Look at the tests and the schema')
      .call('Read', { file_path: file('README.md') }, READ)
      .call('Read', { file_path: file('apps/server/test/health.test.ts') }, READ)
      .call('Read', { file_path: file('apps/server/test/health.test.ts') }, READ)
      .call('Read', { file_path: file('notes/todo.md') }, READ)
      .call('Bash', { command: 'npx vitest run' }, VITEST_RUN);
    for (let i = 0; i <= 100; i++) {
      w.call('Write', { file_path: file(`gen/f${String(i).padStart(3, '0')}.txt`), content: 'x' });
    }
    w.call(
      'Edit',
      { file_path: file('apps/server/migrations/001_init.sql'), old_string: 'TEXT', new_string: 'TEXT' },
      { stepMs: 5000 },
    );
    expect((await engine.replay(w.write(info.outputPath('trail.jsonl')), 1000)).code).toBe(0);
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'express-vite');

    await page.getByTestId('map-trail-toggle').click();
    await expect(page.getByTestId('map-trail-toggle')).toHaveAttribute('aria-pressed', 'true');
    // The open trail is kept in the address (docs/17 §8): a reload shows it again.
    expect(new URL(page.url()).hash).toMatch(/[?&]iz=1(&|$)/);
    await page.reload();
    await expect(page.getByTestId('map-trail-toggle')).toHaveAttribute('aria-pressed', 'true');
    const trail = page.getByTestId('map-trail');
    await expect(trail.getByTestId('trail-live')).toHaveText('sürüyor');
    await expect(trail.getByTestId('trail-layers').locator('li')).toHaveCount(3);
    await expect(trail.getByTestId('trail-layer-test')).toHaveText('Test okuma: 2 · yazma: 0 · komut: 1');
    await expect(trail.getByTestId('trail-layer-docs')).toHaveText('Belge okuma: 1 · yazma: 0');
    await expect(trail.getByTestId('trail-layer-data')).toHaveText('Veri okuma: 0 · yazma: 1');
    await expect(page.getByTestId('layer-test-trail')).toHaveText('okuma: 2 · yazma: 0 · komut: 1');
    await expect(page.getByTestId('layer-docs-trail')).toHaveText('okuma: 1 · yazma: 0');
    await expect(page.getByTestId('layer-data-trail')).toHaveText('okuma: 0 · yazma: 1');
    // The migration holds both tables: three items for one write.
    const items = trail.getByTestId('trail-item');
    await expect(items).toHaveCount(5);
    await expect(items.first()).toHaveText('apps/server/test/health.test.ts');
    expect((await items.allTextContents()).sort()).toEqual([
      'README.md',
      'apps/server/migrations/001_init.sql',
      'apps/server/test/health.test.ts',
      'notes',
      'users',
    ]);
    await expect(trail.getByTestId('trail-unmapped')).toHaveText(
      'Haritada olmayan dosya: 102 (silinmiş, yok sayılan ya da henüz taranmamış).',
    );
    await items.filter({ hasText: 'notes' }).click();
    await expect(page.getByTestId('map-panel-title')).toHaveText('notes — veritabanı tablosu');

    // Its changes: no commit to compare with (said once), more files than one list holds, the
    // migration written last on top; no file has counts or a note of its own.
    await trail.getByTestId('trail-diff').click();
    const diff = page.getByTestId('diff-viewer');
    await expect(diff.getByTestId('diff-nobase')).toHaveText(t('tr', 'ui.diff.noBase'));
    await expect(diff.getByTestId('diff-more')).toHaveText(
      'Oturum bir listeye sığandan çok dosya yazdı; en son yazılanlar gösteriliyor.',
    );
    await expect(diff.getByTestId('diff-outside')).toHaveCount(0);
    await expect(diff.getByTestId('diff-file')).toHaveCount(100);
    const first = diff.getByTestId('diff-file').first();
    await expect(first).toHaveAttribute('data-path', 'apps/server/migrations/001_init.sql');
    await expect(first.getByTestId('diff-file-writes')).toHaveText('yazma: 1');
    await expect(diff.getByTestId('diff-file-counts')).toHaveCount(0);
    await expect(diff.getByTestId('diff-note')).toHaveCount(0);
    await expect(diff.getByTestId('diff-toggle')).toHaveCount(0);
    await diff.getByTestId('diff-viewer-close').click();
    await expect(page.getByTestId('diff-viewer')).toHaveCount(0);
    await expect(trail.getByTestId('trail-diff')).toBeFocused();

    // The test run the session made is the tests lens's last run.
    await page.getByTestId('lens-tests').click();
    await expect(page.getByTestId('tests-run-result')).toHaveText('geçti');
    await expect(page.getByTestId('tests-run')).toContainText('geçen: 1');
    await expect(page.getByTestId('tests-run')).toContainText('toplam: 1');
  });

  test('what a session changed against the last commit, read-only, opened from the workshop', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = path.join(tempDir('e2e-diff'), 'notes-git');
    writeTree(root, {
      'package.json': `${JSON.stringify({ name: 'notes-git', dependencies: { express: '4.21.2' } })}\n`,
      'README.md': '# Notes\n\nA small notes server.\n',
      'src/app.js':
        "const express = require('express');\nconst db = require('./db');\nmodule.exports = { app: express(), db };\n",
      'src/db.js': 'const pool = {};\nconst max = 10;\nmodule.exports = { pool, max };\n',
      'src/rewrite.js': lines(600, (n) => `const a${n} = ${n};`),
    });
    commitAll(root);
    // Since the commit: one line changed, two files added (one longer than a file's 2,000-line
    // limit), one rewritten through and through, one deleted, one left as it was.
    writeTree(root, {
      'src/db.js': 'const pool = {};\nconst max = 20;\nmodule.exports = { pool, max };\n',
      'src/cache.js': 'const cache = new Map();\nmodule.exports = cache;\n',
      'src/big.js': lines(2100, (n) => `exports.v${n} = ${n};`),
      'src/rewrite.js': lines(600, (n) => `const b${n} = ${n * 2};`),
    });
    rmSync(path.join(root, 'README.md'));
    await mappedSession(engine, info, session('0087'), { root });
    const file = inRoot(root);
    // Each write 2 s after the one before (2 ms in the replay), so the newest-first order is sure.
    const step = { stepMs: 2000 };
    const w = new FlowWriter(session('0088'), root)
      .start()
      .prompt('Tidy the server')
      .call('Edit', { file_path: file('src/db.js'), old_string: '10', new_string: '15' }, step)
      .call('Edit', { file_path: file('src/db.js'), old_string: '15', new_string: '20' }, step)
      .call('Write', { file_path: file('src/cache.js'), content: 'x' }, step)
      .call('Write', { file_path: file('src/big.js'), content: 'x' }, step)
      .call('Write', { file_path: file('src/rewrite.js'), content: 'x' }, step)
      .call('Edit', { file_path: file('README.md'), old_string: 'small', new_string: 'tiny' }, step)
      .call('Write', { file_path: file('src/app.js'), content: 'x' }, step)
      .call('Write', { file_path: file('.env'), content: 'x' }, step)
      .call('Write', { file_path: '/Users/demo/elsewhere/notes.txt', content: 'x' }, step)
      .write(info.outputPath('changes.jsonl'));
    expect((await engine.replay(w, 1000)).code).toBe(0);

    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'notes-git').click();
    await page.getByTestId('workshop-diff').click();
    const diff = page.getByTestId('diff-viewer');
    await expect(diff.getByTestId('diff-readonly')).toHaveText(t('tr', 'ui.diff.readOnly'));
    await expect(diff.getByTestId('diff-file')).toHaveCount(7);
    expect(
      await diff.getByTestId('diff-file').evaluateAll((els) => els.map((e) => e.getAttribute('data-path'))),
    ).toEqual(['.env', 'src/app.js', 'README.md', 'src/rewrite.js', 'src/big.js', 'src/cache.js', 'src/db.js']);
    await expect(diff.getByTestId('diff-nobase')).toHaveCount(0);
    await expect(diff.getByTestId('diff-more')).toHaveCount(0);
    await expect(diff.getByTestId('diff-outside')).toHaveText(
      'Proje klasörünün dışına yazılan dosya: 1. Bunlar listelenmez ve okunmaz.',
    );
    const entry = (p: string) => diff.locator(`[data-testid="diff-file"][data-path="${p}"]`);
    const notes = (p: string) =>
      entry(p)
        .getByTestId('diff-note')
        .evaluateAll((els) => els.map((e) => e.getAttribute('data-note')));
    const counts = (p: string) => entry(p).getByTestId('diff-file-counts').locator('[aria-hidden="true"]');
    const open = async (p: string) => {
      await entry(p).getByTestId('diff-toggle').click();
      await expect(entry(p).getByTestId('diff-toggle')).toHaveAttribute('aria-expanded', 'true');
    };
    const ops = (p: string, op: 'add' | 'remove' | 'same') =>
      entry(p).locator(`[data-testid="diff-line"][data-op="${op}"]`);

    // The private file is never read: said as a risk, without counts.
    expect(await notes('.env')).toEqual(['ui.code.refused.sensitive']);
    await expect(entry('.env').getByTestId('diff-note')).toHaveClass(/\btext-bad\b/);
    await expect(entry('.env').getByTestId('diff-file-counts')).toHaveCount(0);
    // Written with the same text it had.
    expect(await notes('src/app.js')).toEqual(['ui.diff.same']);
    await expect(counts('src/app.js')).toHaveText('+0 −0');
    await expect(entry('src/app.js').getByTestId('diff-toggle')).toHaveCount(0);
    // Gone from the disk: its three lines removed.
    expect(await notes('README.md')).toEqual(['ui.diff.deleted']);
    await expect(counts('README.md')).toHaveText('+0 −3');
    await open('README.md');
    await expect(ops('README.md', 'remove')).toHaveText(['-# Notes', '-', '-A small notes server.']);
    await expect(ops('README.md', 'add')).toHaveCount(0);
    // 1,200 edits are past the work limit of 1,000: compared coarsely, whole.
    expect(await notes('src/rewrite.js')).toEqual(['ui.diff.coarse']);
    await expect(counts('src/rewrite.js')).toHaveText('+600 −600');
    // New, and cut at the file's line limit; the counts still cover all 2,100 lines.
    expect(await notes('src/big.js')).toEqual(['ui.diff.new', 'ui.diff.truncated']);
    await expect(counts('src/big.js')).toHaveText('+2.100 −0');
    await open('src/big.js');
    await expect(ops('src/big.js', 'add')).toHaveCount(2000);
    await expect(ops('src/big.js', 'add').last()).toHaveText('+exports.v2000 = 2000;');
    expect(await notes('src/cache.js')).toEqual(['ui.diff.new']);
    await expect(counts('src/cache.js')).toHaveText('+2 −0');
    // One line changed, written twice.
    expect(await notes('src/db.js')).toEqual([]);
    await expect(counts('src/db.js')).toHaveText('+1 −1');
    await expect(entry('src/db.js').getByTestId('diff-file-writes')).toHaveText('yazma: 2');
    await expect(entry('src/db.js').getByTestId('diff-file-counts')).toContainText(
      'eklenen satır: 1, silinen satır: 1',
    );
    await open('src/db.js');
    await expect(ops('src/db.js', 'remove')).toHaveText(['-const max = 10;']);
    await expect(ops('src/db.js', 'add')).toHaveText(['+const max = 20;']);
    await expect(ops('src/db.js', 'same')).toHaveText([' const pool = {};', ' module.exports = { pool, max };']);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('diff-viewer')).toHaveCount(0);
  });

  test('the code viewer shows a secret masked and says in words why a file is not shown', async ({
    page,
    engine,
    signIn,
    pageErrors,
  }, info) => {
    const root = path.join(tempDir('e2e-code'), 'keys-shop');
    // Put together here, so no key-shaped text sits in this file.
    const key = ['sk', 'ant', 'api03', 'AbCdEfGhIjKlMnOp'].join('-');
    writeTree(root, {
      'package.json': `${JSON.stringify({ name: 'keys-shop' })}\n`,
      'src/client.js': `const key = '${key}';\nmodule.exports = { key };\n`,
      'assets/logo.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]),
    });
    await mappedSession(engine, info, session('0089'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'keys-shop');
    const panel = page.getByTestId('map-panel');

    await page.getByTestId('map-search').fill('client.js');
    await page.locator('[data-testid="map-search-option"][data-item="file:src/client.js"]').click();
    await panel.getByTestId('map-show-code').click();
    const viewer = page.getByTestId('code-viewer');
    await expect(viewer.getByTestId('code-line')).toHaveCount(2);
    await expect(viewer.getByTestId('code-line').first()).toContainText('«gizli»');
    await expect(viewer).not.toContainText(key);
    await expect(viewer).not.toContainText('AbCdEfGh');
    await viewer.getByTestId('code-viewer-close').click();

    // A picture is listed but not read; asked for, the route refuses it, and the viewer says why.
    await page.getByTestId('map-search').fill('logo');
    await page.locator('[data-testid="map-search-option"][data-item="file:assets/logo.png"]').click();
    await expect(panel.getByTestId('map-panel-facts')).toContainText('ikili dosya');
    await panel.getByTestId('map-show-code').click();
    await expect(page.getByTestId('code-refused')).toHaveText(t('tr', 'ui.code.refused.binary'));
    await expect(page.getByTestId('code-line')).toHaveCount(0);
    expect(takeErrors(pageErrors, /403/)).toBeGreaterThan(0);
  });

  test('the data lens reads the SQLite files read-only: tables, pages of rows, a hidden column, a masked secret', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = path.join(tempDir('e2e-db'), 'db-shop');
    const key = ['sk', 'ant', 'api03', 'AbCdEfGhIjKlMnOp'].join('-');
    writeTree(root, {
      'package.json': `${JSON.stringify({ name: 'db-shop' })}\n`,
      'src/index.js': 'module.exports = {};\n',
    });
    mkdirSync(path.join(root, 'data'), { recursive: true });
    mkdirSync(path.join(root, 'prisma'), { recursive: true });
    const shop = path.join(root, 'data', 'shop.sqlite');
    const dev = path.join(root, 'prisma', 'dev.db');
    {
      const db = new DatabaseSync(shop);
      db.exec(
        'CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT NOT NULL, password_hash TEXT, note TEXT);' +
          'CREATE TABLE orders (id INTEGER PRIMARY KEY, user_id INTEGER, total INTEGER);' +
          'CREATE VIEW recent AS SELECT id FROM orders WHERE id > 55;',
      );
      const user = db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)');
      user.run(1, 'Ada', 'h4sh-ada', null);
      user.run(2, 'Bora', 'h4sh-bora', `key ${key}`);
      user.run(3, 'Cem', 'h4sh-cem', 'plain');
      const order = db.prepare('INSERT INTO orders VALUES (?, ?, ?)');
      for (let i = 1; i <= 60; i++) order.run(i, (i % 3) + 1, i * 10);
      db.close();
      const other = new DatabaseSync(dev);
      other.exec('CREATE TABLE notes (id INTEGER PRIMARY KEY, body TEXT)');
      other.close();
    }
    const before = { shop: readFileSync(shop), dev: readFileSync(dev) };
    await mappedSession(engine, info, session('0090'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openMap(page, 'db-shop');
    await page.getByTestId('lens-data').click();

    // Two files, named by their file alone in the simple voice; the first is open, and read-only.
    const lens = page.getByTestId('db-lens');
    await expect(lens.getByTestId('db-read-only')).toHaveText('Salt okunur');
    await expect(lens.getByTestId('db-file')).toHaveText(['shop.sqlite', 'dev.db']);
    await expect(lens.getByTestId('db-file').first()).toHaveAttribute('aria-pressed', 'true');

    // Its tables and its view by name, each table with its rows counted; the first table is open.
    const table = (name: string) => lens.locator(`[data-testid="db-table"][data-table="${name}"]`);
    await expect(lens.getByTestId('db-table')).toHaveCount(3);
    await expect(table('orders')).toContainText('60');
    await expect(table('recent')).toContainText('görünüm');
    await expect(table('users')).toContainText('3');
    await expect(table('orders')).toHaveAttribute('aria-current', 'true');

    // Sixty orders, fifty to a page.
    await expect(lens.getByTestId('db-row')).toHaveCount(50);
    await expect(lens.getByTestId('db-range')).toHaveText('1–50 / 60');
    await expect(lens.getByTestId('db-prev')).toBeDisabled();
    await lens.getByTestId('db-next').click();
    await expect(lens.getByTestId('db-row')).toHaveCount(10);
    await expect(lens.getByTestId('db-range')).toHaveText('51–60 / 60');
    await expect(lens.getByTestId('db-next')).toBeDisabled();
    await expect(lens.getByTestId('db-row').first().locator('td')).toHaveText(['51', '1', '510']);

    // Users: the column named like a secret is never shown, the key in a note is masked, an empty
    // cell says NULL.
    await table('users').click();
    await expect(table('users')).toHaveAttribute('aria-current', 'true');
    const grid = lens.getByTestId('db-grid');
    await expect(lens.getByTestId('db-row')).toHaveCount(3);
    await expect(grid.locator('thead th')).toHaveCount(4);
    await expect(lens.getByTestId('db-row').nth(0).locator('td').nth(2)).toHaveText('••••gizli');
    await expect(lens.getByTestId('db-row').nth(0).locator('td').nth(3)).toHaveText('NULL');
    await expect(lens.getByTestId('db-row').nth(1).locator('td').nth(3)).toHaveText('key «gizli»');
    await expect(grid).not.toContainText('h4sh');
    await expect(grid).not.toContainText('AbCdEfGh');
    await expect(lens.getByTestId('db-range')).toHaveText('1–3 / 3');

    // A view shows its columns alone: it is the project's own query, and it is not run.
    await table('recent').click();
    await expect(lens.getByTestId('db-view')).toHaveText('Görünüm projenin kendi sorgusudur; çalıştırılmaz.');
    await expect(lens.getByTestId('db-view-columns').locator('thead th')).toHaveCount(1);
    await expect(lens.getByTestId('db-row')).toHaveCount(0);

    // The other file: one table with no rows.
    await lens.getByTestId('db-file').nth(1).click();
    await expect(lens.getByTestId('db-file').nth(1)).toHaveAttribute('aria-pressed', 'true');
    await expect(table('notes')).toHaveAttribute('aria-current', 'true');
    await expect(lens.getByTestId('db-no-rows')).toHaveText('Bu tabloda satır yok.');
    await expect(lens.getByTestId('db-range')).toHaveText('0–0 / 0');

    // The expert voice names the files by their paths.
    await page.getByTestId('voice-expert').click();
    await expect(lens.getByTestId('db-file')).toHaveText(['data/shop.sqlite', 'prisma/dev.db']);

    // Nothing in the project changed: the same bytes, and no journal beside either file.
    expect(readFileSync(shop).equals(before.shop)).toBe(true);
    expect(readFileSync(dev).equals(before.dev)).toBe(true);
    for (const file of [shop, dev]) {
      expect(existsSync(`${file}-wal`)).toBe(false);
      expect(existsSync(`${file}-shm`)).toBe(false);
      expect(existsSync(`${file}-journal`)).toBe(false);
    }
  });
});
