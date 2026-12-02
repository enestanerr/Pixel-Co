// group: U2U-ONIZLEME, GUV-ONIZLEME
// The preview bench in the browser (docs/14, docs/17 §5, decision 0030). A small Vite project in a
// temporary folder, its `dev` script running the repository's own Vite on a free port: it is started
// from the page after its command and folder are shown, its page shows in the frame (another origin
// than the Workshop's, with exactly the four sandbox permissions), the address bar refuses the
// Workshop's own API, a changed file shows in the frame, a checkpoint is taken with the engine's
// headless system browser, the file changes again, a second checkpoint is taken, and the two are
// compared with the changed region framed. Screenshots come with the token in a header, never in an
// address. Every folder is temporary; the engine stops the server it started. A second test takes two
// checkpoints of a small git project (A11.4): what each keeps, the files between them, one file's
// lines and the way back, which the page only shows. A third follows the journey (decision 0045): a
// turn that ends while the app runs leaves a frame, and an app the bench cannot run shows the
// screenshots its tests left, from the first step to now.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { PREVIEW_SANDBOX, t } from '@seyir/core';
import { pageToken } from './agent.ts';
import { checkpoint, freePort, html, solidPng, VITE_BIN, writeSample, writeShot } from './bench.ts';
import { expect, mappedSession, projectCard, takeErrors, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, tempDir, writeTree } from './repo.ts';

const SESSION = '0a10c0de-0a10-4c3d-9e8f-00000000a010';

test.afterAll(() => cleanTemp());

test.describe('[U2U-ONIZLEME] the preview bench with a sample Vite project', () => {
  test('start, frame, change, two checkpoints and their comparison', async ({
    page,
    engine,
    signIn,
    pageErrors,
  }, info) => {
    test.setTimeout(300_000);
    const port = freePort();
    const root = writeSample(port);
    const origin = `http://127.0.0.1:${port}`;
    await mappedSession(engine, info, SESSION, { root });

    // Every request the page makes, to check no screenshot address carries the token.
    const urls: string[] = [];
    const shotAuth: string[] = [];
    page.on('request', (r) => {
      urls.push(r.url());
      if (/\/checkpoints\/[^/]+\/shots\/[^/?]+\.png|\/journey\/frames\//.test(r.url()))
        shotAuth.push(r.headers().authorization ?? '');
    });

    await signIn({ lang: 'tr', voice: 'expert' });
    await projectCard(page, 'onizleme-vite').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    // The map first: what the project can show is read from it.
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-files')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('nav-preview').click();
    const bench = page.getByTestId('preview-page');
    await expect(bench).toHaveAttribute('data-kind', 'app');
    await expect(page).toHaveURL(/#\/p\/[^/]+\/onizleme$/);

    // Nothing runs: the frame is empty, the strip says so in words, the command and folder are shown.
    const server = page.getByTestId('preview-server');
    await expect(server.getByTestId('preview-strip')).toHaveAttribute('data-state', 'off');
    await expect(server.getByTestId('preview-strip-word')).toHaveText(t('tr', 'ui.preview.state.off'));
    await expect(page.getByTestId('preview-frame-empty')).toBeVisible();
    await expect(page.getByTestId('preview-frame')).toHaveCount(0);
    const willRun = server.getByTestId('preview-will-run');
    await expect(willRun.getByTestId('preview-will-run-command')).toContainText('run dev');
    await expect(willRun.getByTestId('preview-will-run-cwd')).toContainText('onizleme-vite');
    // What `npm run dev` runs, read before approving (decision 0030 item 18): the script's own body.
    await expect(willRun.getByTestId('preview-will-run-line')).toHaveCount(1);
    await expect(willRun.getByTestId('preview-will-run-line')).toContainText(
      `dev: node "${VITE_BIN}" --host 127.0.0.1 --port ${port} --strictPort`,
    );

    // Start: the engine runs it and the frame opens the app's own origin.
    const started = page.waitForRequest((r) => r.url().includes('/preview/start') && r.method() === 'POST');
    await server.getByTestId('preview-start').click();
    const body = (await started).postDataJSON() as { planId?: unknown; candidateId?: unknown };
    expect(typeof body.planId).toBe('string');
    expect(body.candidateId).toBe('script:dev');
    const strip = server.getByTestId('preview-strip');
    await expect(strip).not.toHaveAttribute('data-state', /^(off|starting)$/, { timeout: 90_000 });
    const state = await strip.getAttribute('data-state');
    // When it does not come up, the expert view's output lines say why.
    const output = state === 'running' ? '' : (await server.getByTestId('preview-output').allInnerTexts()).join('\n');
    expect(`${state}\n${output}`).toBe('running\n');
    await expect(server.getByTestId('preview-origin')).toHaveText(t('tr', 'ui.preview.address', { origin }));
    await expect(server.getByTestId('preview-stop')).toHaveText(t('tr', 'ui.preview.stop'));

    const frameEl = page.getByTestId('preview-frame');
    await expect(frameEl).toHaveAttribute('sandbox', PREVIEW_SANDBOX);
    const src = (await frameEl.getAttribute('src')) ?? '';
    expect(new URL(src).origin).toBe(origin);
    expect(new URL(src).origin).not.toBe(engine.url);
    const frame = page.frameLocator('[data-testid="preview-frame"]');
    await expect(frame.locator('#title')).toHaveText('İlk sürüm', { timeout: 30_000 });

    // The address bar refuses the Workshop's own API and leaves the frame where it was.
    const address = page.getByTestId('preview-address');
    await address.fill(`${engine.url}/api/v1/projects`);
    await page.getByTestId('preview-go').click();
    await expect(page.getByTestId('preview-address-refused')).toHaveText(
      t('tr', 'ui.preview.addressRefused', { origin }),
    );
    await expect(frameEl).toHaveAttribute('src', src);
    await address.fill('/index.html');
    await page.getByTestId('preview-go').click();
    await expect(page.getByTestId('preview-address-refused')).toHaveCount(0);
    await expect(page.getByTestId('preview-frame')).toHaveAttribute('src', `${origin}/index.html`);
    await expect(frame.locator('#title')).toHaveText('İlk sürüm');

    // A changed file shows in the frame.
    writeFileSync(path.join(root, 'index.html'), html('İkinci sürüm, başlık değişti'));
    await expect(frame.locator('#title')).toHaveText('İkinci sürüm, başlık değişti', { timeout: 30_000 });

    // A turn of the session ends while the app runs: the journey takes its first frame with the
    // engine's headless browser, and the card shows it as now.
    const journey = page.getByTestId('journey');
    await expect(journey.getByTestId('journey-live')).toBeVisible({ timeout: 30_000 });
    const turn = new FlowWriter(SESSION, root, 1_795_176_100_000)
      .prompt('Başlığı değiştir')
      .stop()
      .write(info.outputPath('turn-2.jsonl'));
    expect((await engine.replay(turn, 1000)).code).toBe(0);
    const stage = journey.getByTestId('journey-image');
    await expect(stage).toHaveAttribute('data-key', /^f:\d{13}-[0-9a-f]{8}$/, { timeout: 90_000 });
    await expect.poll(() => stage.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(1280);
    await expect(journey.getByTestId('journey-chip')).toHaveText(t('tr', 'ui.journey.now'));
    await expect(journey.getByTestId('journey-thumb')).toHaveCount(1);

    const first = await checkpoint(page, 'Birinci nokta');

    // Changed again, visibly: a wide coloured block under the title.
    writeFileSync(
      path.join(root, 'index.html'),
      html('Üçüncü sürüm', '<div id="block" style="width:600px;height:240px;background:#c81e1e"></div>'),
    );
    await expect(frame.locator('#block')).toBeVisible({ timeout: 30_000 });
    const second = await checkpoint(page, 'İkinci nokta');
    expect(second).not.toBe(first);

    // The point just taken is open; the first one opened instead shows its own screenshot. Then the
    // two compared, the change framed.
    const timeline = page.getByTestId('preview-timeline');
    await expect(timeline.getByTestId('timeline-detail')).toHaveAttribute('data-id', second);
    await timeline
      .getByTestId('timeline-item')
      .filter({ hasText: 'Birinci nokta' })
      .getByTestId('timeline-open')
      .click();
    await expect(timeline.getByTestId('timeline-detail')).toHaveAttribute('data-id', first);
    await expect(timeline.getByTestId('timeline-step')).toBeVisible();
    await expect(timeline.getByTestId('timeline-shot-image')).toBeVisible({ timeout: 30_000 });
    for (const label of ['Birinci nokta', 'İkinci nokta']) {
      await timeline.getByTestId('timeline-item').filter({ hasText: label }).getByTestId('timeline-compare').check();
    }
    const compare = timeline.getByTestId('compare');
    await expect(compare.getByTestId('compare-count')).toBeVisible({ timeout: 30_000 });
    const regions = Number(await compare.getByTestId('compare-count').getAttribute('data-count'));
    expect(regions).toBeGreaterThan(0);
    await expect(compare.getByTestId('compare-side').getByTestId('compare-region')).toHaveCount(regions * 2);
    await compare.getByTestId('compare-mode-slider').click();
    await expect(compare.getByTestId('compare-slider')).toBeVisible();
    await expect(compare.getByTestId('compare-stack').getByTestId('compare-region')).toHaveCount(regions);

    // Screenshots went with the token in the header, never in an address.
    const token = await pageToken(page);
    expect(shotAuth.length).toBeGreaterThan(0);
    for (const a of shotAuth) expect(a).toBe(`Bearer ${token}`);
    expect(urls.filter((u) => u.includes(token))).toEqual([]);

    // Stop: the engine stops the server it started; the frame goes.
    await server.getByTestId('preview-stop').click();
    await expect(server.getByTestId('preview-strip')).toHaveAttribute('data-state', 'off', { timeout: 30_000 });
    await expect(page.getByTestId('preview-frame')).toHaveCount(0);
    // The app's own page may have reported its lost dev server before the frame went.
    takeErrors(pageErrors, /ERR_CONNECTION_REFUSED|server connection lost/);
  });
});

/** Takes a checkpoint from the timeline and waits until its screenshots are no longer on their way. */
async function takePoint(page: Page, label: string): Promise<string> {
  const timeline = page.getByTestId('preview-timeline');
  await timeline.getByTestId('checkpoint-label').fill(label);
  await timeline.getByTestId('checkpoint-take').click();
  await expect(timeline.getByTestId('checkpoint-status')).toHaveText(t('tr', 'ui.preview.checkpoint.taken'));
  const item = timeline.getByTestId('timeline-item').filter({ hasText: label });
  await expect(item).toHaveCount(1);
  await expect(item).not.toHaveAttribute('data-shots', 'pending', { timeout: 90_000 });
  return (await item.getAttribute('data-id')) ?? '';
}

/** `git status --porcelain` of a folder, the test's own environment without any GIT_ variable. */
function gitStatus(root: string): string {
  const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith('GIT_')));
  return execFileSync('git', ['-C', root, 'status', '--porcelain'], { encoding: 'utf8', env }).replace(/\r\n/g, '\n');
}

test.describe('[U2U-ONIZLEME] what a checkpoint keeps, and the files between two', () => {
  test('a clean point and a point with changes: the git record in words, the files between, the way back', async ({
    page,
    engine,
    signIn,
  }, info) => {
    test.setTimeout(240_000);
    const root = path.join(tempDir('e2e-cp'), 'nokta-sitesi');
    writeTree(root, { 'index.html': html('Birinci başlık'), 'style.css': 'h1 { color: #222222; }\n' });
    commitAll(root);
    await mappedSession(engine, info, '0a10c0de-0a11-4c3d-9e8f-00000000a011', { root });
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));

    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'nokta-sitesi').click();
    await page.getByTestId('nav-map').click();
    await expect(page.getByTestId('map-files')).toBeVisible({ timeout: 30_000 });
    await page.getByTestId('nav-preview').click();
    await expect(page.getByTestId('preview-page')).toHaveAttribute('data-kind', 'static');
    const timeline = page.getByTestId('preview-timeline');

    // Nothing changed since the commit: the point names that commit.
    const first = await takePoint(page, 'Temiz nokta');
    const detail = timeline.getByTestId('timeline-detail');
    await expect(detail).toHaveAttribute('data-id', first);
    const parts = detail.getByTestId('checkpoint-parts');
    await expect(parts.getByTestId('checkpoint-git-state')).toHaveAttribute('data-kind', 'clean');
    await expect(parts.getByTestId('checkpoint-git-state')).toHaveText(
      'Son git kaydından beri değişiklik yoktu. Nokta o kaydı gösteriyor.',
    );
    await expect(parts.getByTestId('checkpoint-untracked')).toHaveCount(0);
    // Every part is there or named as missing.
    for (const part of ['scores', 'map', 'usage'] as const) {
      await expect(parts.getByTestId(`checkpoint-${part}`)).toBeVisible();
    }

    // A tracked file changed and a new one never added: the point holds the change, and says the new
    // file is not in it.
    const changed = html('İkinci başlık');
    writeFileSync(path.join(root, 'index.html'), changed);
    writeFileSync(path.join(root, 'notlar.txt'), 'taslak\n');
    const second = await takePoint(page, 'Değişen nokta');
    await expect(detail).toHaveAttribute('data-id', second);
    await expect(parts.getByTestId('checkpoint-git-state')).toHaveAttribute('data-kind', 'stash');
    // The point did not touch the files: it only added its own record to the git folder.
    await expect(parts.getByTestId('checkpoint-git-state')).toContainText(
      'dosyalarına dokunmadan o hâli kendi kaydına aldı ve projenin git klasörüne ekledi.',
    );
    await expect(parts.getByTestId('checkpoint-untracked')).toHaveText(
      "Git'e hiç eklenmemiş bir dosya bu kayda girmedi. Bu noktaya dönersen onun o anki hâli geri gelmez.",
    );

    // The two compared: the screenshots first, then the files between them.
    for (const label of ['Temiz nokta', 'Değişen nokta']) {
      await timeline.getByTestId('timeline-item').filter({ hasText: label }).getByTestId('timeline-compare').check();
    }
    await expect(timeline.getByTestId('compare-both')).toHaveAttribute('data-view', 'shots');
    const asked = page.waitForRequest((r) => r.url().includes(`/checkpoints/${first}/diff/${second}`));
    await timeline.getByTestId('compare-view-files').click();
    await asked;
    const files = timeline.getByTestId('checkpoint-files');
    await expect(files).toHaveAttribute('data-base', 'git');
    await expect(files.getByTestId('checkpoint-file')).toHaveCount(1);
    const row = files.getByTestId('checkpoint-file');
    await expect(row).toHaveAttribute('data-path', 'index.html');
    await expect(row).toHaveAttribute('data-status', 'modified');
    await expect(row.getByTestId('checkpoint-file-status')).toHaveText('değişti');
    const one = page.waitForRequest((r) => r.url().includes('path=index.html'));
    await row.getByTestId('checkpoint-file-toggle').click();
    await one;
    const lines = row.getByTestId('checkpoint-file-lines');
    await expect(lines.locator('[data-testid="diff-line"][data-op="remove"]')).toContainText('Birinci başlık');
    await expect(lines.locator('[data-testid="diff-line"][data-op="add"]')).toContainText('İkinci başlık');

    // The way back is given to copy; nothing goes back by itself. The simple voice offers only the
    // request to copy; its text, the command and what the command writes over are expert detail.
    const restore = files.getByTestId('checkpoint-restore');
    await expect(restore.getByTestId('checkpoint-restore-simple')).toBeVisible();
    await expect(restore.getByTestId('checkpoint-copy-prompt')).toBeVisible();
    await expect(restore.getByTestId('checkpoint-restore-prompt')).toHaveCount(0);
    await expect(restore.getByTestId('checkpoint-restore-command')).toHaveCount(0);
    await page.getByTestId('voice-expert').click();
    await expect(restore.getByTestId('checkpoint-restore-never')).toBeVisible();
    await expect(restore.getByTestId('checkpoint-restore-simple')).toHaveCount(0);
    await expect(restore.getByTestId('checkpoint-restore-prompt')).toContainText(
      'Bitince bana `git status` çıktısını göster.',
    );
    await expect(restore.getByTestId('checkpoint-restore-command')).toContainText('git restore --source=');
    await expect(restore.getByTestId('checkpoint-restore-keeps')).toHaveText(
      "Dikkat: bu komut, son commit'ten beri yapılan değişikliklerin üzerine yazar; onlar geri gelmez. Git'in izlediği ama o noktada olmayan dosyaları siler. Yalnız git'e hiç eklenmemiş dosyalar kalır.",
    );
    expect(readFileSync(path.join(root, 'index.html'), 'utf8')).toBe(changed);
    expect(gitStatus(root)).toBe(' M index.html\n?? notlar.txt\n');
    const token = await pageToken(page);
    expect(urls.filter((u) => u.includes(token))).toEqual([]);
  });
});

test.describe('[U2U-ONIZLEME] the journey of an app the bench cannot run', () => {
  test('the screenshots its tests left, from the first step to now: the stage, the strip, the slider and the time-lapse', async ({
    page,
    engine,
    signIn,
  }, info) => {
    test.setTimeout(120_000);
    // A small desktop app in Python: nothing the bench can run, three screenshots its tests left an
    // hour apart, and an icon that is no screenshot.
    const root = path.join(tempDir('e2e-journey'), 'masaustu-not');
    writeTree(root, {
      'main.py': 'import tkinter as tk\n\nwindow = tk.Tk()\nwindow.title("Notlar")\nwindow.mainloop()\n',
      'requirements.txt': '\n',
    });
    const T = Date.UTC(2026, 10, 20, 9, 0, 0);
    const shots = [
      { rel: 'tests/screenshots/main-window.png', png: solidPng(200, 125, [200, 30, 30]), at: T },
      { rel: 'tests/screenshots/settings.png', png: solidPng(240, 150, [30, 160, 60]), at: T + 3_600_000 },
      { rel: 'test-results/save-flow/after-save.png', png: solidPng(320, 200, [40, 110, 200]), at: T + 7_200_000 },
    ];
    for (const s of shots) writeShot(root, s.rel, s.png, s.at);
    writeShot(root, 'assets/icon.png', solidPng(16, 16, [0, 0, 0]), T);
    await mappedSession(engine, info, '0a10c0de-0a12-4c3d-9e8f-00000000a012', { root });
    const urls: string[] = [];
    const auth: string[] = [];
    page.on('request', (r) => {
      urls.push(r.url());
      if (r.url().includes('/journey/shot?')) auth.push(r.headers().authorization ?? '');
    });

    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'masaustu-not').click();
    await page.getByTestId('nav-preview').click();
    await expect(page.getByTestId('preview-page')).toHaveAttribute('data-kind', 'none');
    await expect(page.getByTestId('preview-nothing')).toBeVisible();
    const journey = page.getByTestId('journey');
    const stage = journey.getByTestId('journey-image');
    const keyOf = (i: number) => `s:${shots[i]?.at}:${shots[i]?.png.length}:${shots[i]?.rel}`;

    // Now first: the newest screenshot on the stage; the strip from the first step to now.
    await expect(stage).toHaveAttribute('data-key', keyOf(2));
    await expect.poll(() => stage.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(320);
    await expect(journey.getByTestId('journey-chip')).toHaveText('Şimdi');
    const thumbs = journey.getByTestId('journey-thumb');
    await expect(thumbs).toHaveCount(3);
    await expect(thumbs.nth(0)).toContainText('İlk adım');
    await expect(thumbs.nth(2)).toContainText('Şimdi');
    await expect(thumbs.nth(2)).toHaveAttribute('aria-current', 'true');
    // One source, nothing taken here: no switch and no recording sign; paths and counts are expert detail.
    await expect(journey.getByTestId('journey-source')).toHaveCount(0);
    await expect(journey.getByTestId('journey-live')).toHaveCount(0);
    await expect(journey.getByTestId('journey-path')).toHaveCount(0);
    await expect(journey.getByTestId('journey-count')).toHaveCount(0);

    // The first step from the strip, the next one with the keyboard on the slider.
    await thumbs.nth(0).click();
    await expect(stage).toHaveAttribute('data-key', keyOf(0));
    await expect(journey.getByTestId('journey-chip')).toHaveText('İlk adım');
    await expect(thumbs.nth(0)).toHaveAttribute('aria-current', 'true');
    await journey.getByTestId('journey-range').focus();
    await page.keyboard.press('ArrowRight');
    await expect(stage).toHaveAttribute('data-key', keyOf(1));
    await expect(journey.getByTestId('journey-chip')).toHaveCount(0);
    await expect.poll(() => stage.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(240);

    // The time-lapse plays on to now and stops there.
    await journey.getByTestId('journey-play').click();
    await expect(stage).toHaveAttribute('data-key', keyOf(2), { timeout: 10_000 });
    await expect(journey.getByTestId('journey-play')).toHaveAttribute('aria-label', 'Oynat');
    await expect(journey.getByTestId('journey-chip')).toHaveText('Şimdi');

    // The expert voice names the file and the place.
    await page.getByTestId('voice-expert').click();
    await expect(journey.getByTestId('journey-path')).toHaveText('test-results/save-flow/after-save.png');
    await expect(journey.getByTestId('journey-count')).toHaveText('3 / 3');

    // The screenshots went with the token in the header, never in an address; the icon was never asked for.
    const token = await pageToken(page);
    expect(auth.length).toBeGreaterThan(0);
    for (const a of auth) expect(a).toBe(`Bearer ${token}`);
    expect(urls.filter((u) => u.includes(token))).toEqual([]);
    expect(urls.filter((u) => u.includes('icon.png'))).toEqual([]);
  });
});
