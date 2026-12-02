// group: PRF-ARAYUZ
// A large feed (docs/17 §10): a session of 5,000 feed lines opens in the workshop with its first
// lines drawn in under 1.5 s, every older turn can be loaded, and scrolling through all 5,000 stays
// smooth. Then a burst of 100 more calls comes in over the live stream while the page reads: every
// line shows and the socket stays open, so the slow-client limit (4 MiB) does not close a browser
// that keeps up. A map of 2,000 items (docs/17 §3): 1,500 files and 500 libraries, built by the test
// in a temporary folder, draws its layer boxes in under 1.5 s, groups its crowded layer by folder,
// and its 500-row library list scrolls smoothly.
import path from 'node:path';
import { expect, mappedSession, recordMetric, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, tempDir, writeTree } from './repo.ts';

const TURNS = 50;
const CALLS = 100;
const SESSION = '7d1e2f30-0500-4a5b-8c6d-000000000500';
const CWD = '/Users/demo/atlas';
const FIRST_DRAW_MS = 1500;
/**
 * The first open, from the click to the first line, while the engine tells the session for the
 * first time (decision 0018): the same 1.5 s as a reload; the person opens it this way first.
 */
const COLD_OPEN_MS = 1500;
/** One stream message stays under a hundredth of the 4 MiB slow-client limit (decision 0018). */
const MAX_MESSAGE_BYTES = 40 * 1024;
/** Frame budget while scrolling: the 95th percentile of frame gaps, and the longest single gap. */
const P95_FRAME_MS = 50;
const MAX_FRAME_MS = 250;

/** One turn: four kinds of call in turn, each on its own file or command, so no two neighbours merge. */
function turn(w: FlowWriter, t: number): void {
  w.prompt(`Step ${t + 1}: tidy the next module`);
  for (let i = 0; i < CALLS; i++) {
    const n = t * CALLS + i;
    switch (i % 4) {
      case 0:
        w.call('Read', { file_path: `${CWD}/src/m${n}.ts` }, { response: { type: 'text' } });
        break;
      case 1:
        w.call('Grep', { pattern: `name${n}`, path: `${CWD}/src` });
        break;
      case 2:
        w.call('Edit', { file_path: `${CWD}/src/m${n}.ts`, old_string: 'a', new_string: 'b' });
        break;
      default:
        w.call('Bash', { command: `npm run lint -- src/m${n}.ts` });
    }
  }
  w.stop();
}

function bigFlow(file: string): string {
  const w = new FlowWriter(SESSION, CWD).start();
  for (let t = 0; t < TURNS; t++) turn(w, t);
  return w.write(file);
}

/** One more turn of the same session, for the live part; its tool ids follow the big flow's. */
function burstFlow(file: string): string {
  const w = new FlowWriter(SESSION, CWD, undefined, TURNS * CALLS);
  turn(w, TURNS);
  return w.write(file);
}

test.describe('[PRF-ARAYUZ] a 5,000-line feed', () => {
  test.setTimeout(600_000);

  test('first lines in under 1.5 s, every turn loadable, scrolling smooth', async ({ page, engine, signIn }, info) => {
    const replay = await engine.replay(bigFlow(info.outputPath('big.jsonl')), 1000);
    expect(replay.code, replay.err).toBe(0);
    await signIn({ lang: 'tr', voice: 'simple' });
    // The first open: the engine tells the 5,000 lines for the first time here (T3, A3 audit).
    const coldStart = Date.now();
    await page.locator('a[data-testid^="project-"]').filter({ hasText: 'atlas' }).click();
    await page.waitForFunction(() => document.querySelector('[data-testid="feed-line"]') !== null, null, {
      polling: 'raf',
    });
    const coldOpen = Date.now() - coldStart;

    // The socket the reloaded page opens; it must stay open through the live burst below. Its
    // messages are counted while the burst plays (T4, A3 audit).
    const sockets: Array<{ closed: boolean }> = [];
    const frames = { counting: false, count: 0, bytes: 0, largest: 0 };
    page.on('websocket', (ws) => {
      const s = { closed: false };
      sockets.push(s);
      ws.on('close', () => {
        s.closed = true;
      });
      ws.on('framereceived', (f) => {
        if (!frames.counting) return;
        const size = typeof f.payload === 'string' ? Buffer.byteLength(f.payload) : f.payload.length;
        frames.count++;
        frames.bytes += size;
        frames.largest = Math.max(frames.largest, size);
      });
    });

    // A fresh load of the workshop, timed from the start of navigation to the frame that has lines.
    await page.reload();
    await page.waitForFunction(() => document.querySelector('[data-testid="feed-line"]') !== null, null, {
      polling: 'raf',
    });
    const firstDraw = await page.evaluate(() => performance.now());
    const firstPage = await page.getByTestId('feed-line').count();

    while ((await page.getByTestId('feed-older').count()) > 0) {
      const before = await page.getByTestId('feed-turn').count();
      await page.getByTestId('feed-older').click();
      await expect.poll(() => page.getByTestId('feed-turn').count()).toBeGreaterThan(before);
    }
    // The part before the first request is a turn of its own ("the session started").
    await expect(page.getByTestId('feed-turn')).toHaveCount(TURNS + 1);
    const lines = await page.getByTestId('feed-line').count();
    // A line per call, a "your move" line per turn, and the session's start.
    expect(lines).toBe(TURNS * (CALLS + 1) + 1);

    // Scroll the whole feed, one step per frame, and keep the gap between frames. The box must
    // really scroll: one that does not overflow would give 240 empty frames (T3, A3 audit).
    const scroll = await page.getByTestId('feed-scroll').evaluate(async (box) => {
      const out: number[] = [];
      const steps = 240;
      const overflow = box.scrollHeight - box.clientHeight;
      const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
      // Each step is a share of the height as it is now: turns drawn on the way change it.
      let last = await frame();
      for (let i = 1; i <= steps; i++) {
        box.scrollTop = Math.round(((box.scrollHeight - box.clientHeight) * i) / steps);
        const now = await frame();
        out.push(now - last);
        last = now;
      }
      // The last turns drawn may still add height; a few more frames reach the end.
      for (let i = 0; i < 10 && box.scrollTop + box.clientHeight < box.scrollHeight - 2; i++) {
        box.scrollTop = box.scrollHeight;
        await frame();
      }
      return {
        gaps: out,
        overflow,
        height: box.clientHeight,
        atEnd: box.scrollTop + box.clientHeight >= box.scrollHeight - 2,
      };
    });
    expect(scroll.overflow).toBeGreaterThan(scroll.height * 20);
    expect(scroll.atEnd).toBe(true);
    const gaps = scroll.gaps;
    const sorted = [...gaps].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const max = sorted[sorted.length - 1] ?? 0;

    // The live burst: 202 hook calls (each call starts and finishes, then the turn ends) while the
    // page reads. The engine joins a session's changes for 100 ms into one message, so far fewer
    // messages arrive; how many, and how large, is measured here.
    frames.counting = true;
    const burst = await engine.replay(burstFlow(info.outputPath('burst.jsonl')), 1000);
    expect(burst.code, burst.err).toBe(0);
    await expect(page.getByTestId('feed-turn')).toHaveCount(TURNS + 2);
    await expect(page.getByTestId('feed-line')).toHaveCount(lines + CALLS + 1);
    frames.counting = false;
    expect(sockets.map((s) => s.closed)).toEqual([false]);
    expect(frames.count).toBeGreaterThan(0);
    // The slow-client limit is 4 MiB of queued messages; one message stays far below it.
    expect(frames.largest).toBeLessThan(MAX_MESSAGE_BYTES);

    recordMetric('PRF-ARAYUZ', {
      lines,
      coldOpenMs: coldOpen,
      burstMessages: frames.count,
      burstBytes: frames.bytes,
      burstLargestBytes: frames.largest,
      firstPageLines: firstPage,
      firstDrawMs: Math.round(firstDraw),
      scrollP95Ms: Math.round(p95),
      scrollMaxMs: Math.round(max),
      liveLines: CALLS + 1,
      sockets: sockets.length,
      map: 'A6',
    });
    expect(coldOpen).toBeLessThan(COLD_OPEN_MS);
    expect(firstDraw).toBeLessThan(FIRST_DRAW_MS);
    expect(p95).toBeLessThan(P95_FRAME_MS);
    expect(max).toBeLessThan(MAX_FRAME_MS);
  });
});

/** The large map: 1,499 code files in 15 folders, a manifest, and the manifest's 500 libraries. */
const MAP_CODE_FILES = 1499;
const MAP_LIBRARIES = 500;

test.afterAll(() => cleanTemp());

test.describe('[PRF-ARAYUZ] a 2,000-item map', () => {
  test.setTimeout(300_000);

  test('layer boxes drawn in under 1.5 s, the crowded layer by folder, a 500-row lens scrolling smooth', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = path.join(tempDir('e2e-perf'), 'atlas-map');
    const files: Record<string, string> = {
      'package.json': `${JSON.stringify({
        name: 'atlas-map',
        dependencies: Object.fromEntries(
          Array.from({ length: MAP_LIBRARIES }, (_, i) => [`lib-${String(i).padStart(3, '0')}`, '1.0.0']),
        ),
      })}\n`,
    };
    for (let i = 0; i < MAP_CODE_FILES; i++) {
      const folder = `src/area-${String(Math.floor(i / 100)).padStart(2, '0')}`;
      files[`${folder}/f-${String(i).padStart(4, '0')}.js`] = `export const v${i} = ${i};\n`;
    }
    writeTree(root, files);
    await mappedSession(engine, info, '7d1e2f30-0501-4a5b-8c6d-000000000501', { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await page.locator('a[data-testid^="project-"]').filter({ hasText: 'atlas-map' }).click();
    await expect(page.getByTestId('building-floors')).toBeVisible({ timeout: 120_000 });
    await page.getByTestId('nav-map').click();
    // 1,499 code files and the manifest; with the 500 libraries, 2,000 items.
    await expect(page.getByTestId('map-files')).toHaveText('1.500 dosya');
    await page.getByTestId('lens-libraries').click();
    await expect(page.getByTestId('lib-count')).toContainText('500 kütüphane');
    await page.getByTestId('lens-architecture').click();
    await expect(page.getByTestId('layer-service-files')).toHaveText('1.499 dosya');
    await expect(page.getByTestId('layer-service-folders')).toHaveText('klasör: 15');

    // A fresh load of the map, timed from the start of navigation to the frame with all ten boxes
    // shown (the drawing keeps a box hidden until it is measured and placed).
    await page.reload();
    await page.waitForFunction(
      () => {
        const boxes = [...document.querySelectorAll('[data-testid="layer-box"]')];
        return boxes.length === 10 && boxes.every((b) => getComputedStyle(b).visibility === 'visible');
      },
      null,
      { polling: 'raf' },
    );
    const firstDraw = await page.evaluate(() => performance.now());

    // The crowded layer opens to its folders; a folder to its 100 files.
    await page.getByTestId('layer-service').click();
    await expect(page.getByTestId('layer-clustered')).toBeVisible();
    await expect(page.getByTestId('layer-folder')).toHaveCount(15);
    await page.getByTestId('layer-folder').first().click();
    await expect(page.getByTestId('layer-folder-title')).toContainText('src/area-00');
    await expect(page.getByTestId('layer-files-list').locator('li')).toHaveCount(100);

    // The library list: 500 rows scrolled through inside their box.
    await page.getByTestId('lens-libraries').click();
    await expect(page.getByTestId('lib-row')).toHaveCount(MAP_LIBRARIES);
    // One step per frame through the whole height; the gap between frames is kept.
    const scroll = await page.getByTestId('lib-scroll').evaluate(async (box) => {
      const gaps: number[] = [];
      const steps = 240;
      const overflow = box.scrollHeight - box.clientHeight;
      const frame = () => new Promise<number>((r) => requestAnimationFrame(r));
      let last = await frame();
      for (let i = 1; i <= steps; i++) {
        box.scrollTop = Math.round(((box.scrollHeight - box.clientHeight) * i) / steps);
        const now = await frame();
        gaps.push(now - last);
        last = now;
      }
      return {
        gaps,
        overflow,
        height: box.clientHeight,
        atEnd: box.scrollTop + box.clientHeight >= box.scrollHeight - 2,
      };
    });
    expect(scroll.overflow).toBeGreaterThan(scroll.height * 10);
    expect(scroll.atEnd).toBe(true);
    const sorted = [...scroll.gaps].sort((a, b) => a - b);
    const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
    const max = sorted[sorted.length - 1] ?? 0;

    recordMetric('PRF-ARAYUZ', {
      part: 'map',
      mapItems: MAP_CODE_FILES + 1 + MAP_LIBRARIES,
      mapFirstDrawMs: Math.round(firstDraw),
      mapRows: MAP_LIBRARIES,
      mapScrollP95Ms: Math.round(p95),
      mapScrollMaxMs: Math.round(max),
    });
    expect(firstDraw).toBeLessThan(FIRST_DRAW_MS);
    expect(p95).toBeLessThan(P95_FRAME_MS);
    expect(max).toBeLessThan(MAX_FRAME_MS);
  });
});
