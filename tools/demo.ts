// The README's recorded demo (docs/21 §7, A13.6). `node tools/demo.ts` builds the workshop, starts
// an engine in temporary folders and records, from a headless browser, what a person sees on the
// first open: the empty projects page, the demo button, then the workshop while the demo session
// plays. The demo is the product's own (the workshop's button, `alt-ajan-izin.jsonl` at twice the
// speed), a hand-made sample with no one's real session in it. Once per language it writes
// docs/media/demo-<lang>.webm and a still from the middle of the session, while the agent is at
// work, docs/media/workshop-<lang>.png.
// No window opens and nothing leaves the machine.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium, type Page } from '@playwright/test';
import type { Lang } from '@seyir/core';
import { startEngine } from '../apps/web/e2e/engine.ts';
import { buildWeb, root } from './lib.ts';

const OUT = path.join(root, 'docs', 'media');
const SIZE = { width: 1280, height: 720 };
/** The demo flow spans 45 s and the engine plays it at twice the speed; a little more for the last turn. */
const PLAYING_MS = 25_000;
/** The still: halfway through the flow, while the agent is at work. */
const STILL_AT_MS = 12_000;
const HOLD_MS = 3_000;

async function pause(page: Page, ms: number): Promise<void> {
  await page.waitForTimeout(ms);
}

async function record(lang: Lang): Promise<{ video: string; still: string }> {
  const engine = await startEngine();
  const browser = await chromium.launch();
  const videos = fs.mkdtempSync(path.join(os.tmpdir(), 'demo-video-'));
  const errors: string[] = [];
  try {
    const context = await browser.newContext({
      viewport: SIZE,
      recordVideo: { dir: videos, size: SIZE },
      locale: lang === 'tr' ? 'tr-TR' : 'en-US',
      colorScheme: 'light',
    });
    await context.addInitScript((l) => {
      localStorage.setItem('lang', l);
      localStorage.setItem('voice', 'simple');
      localStorage.setItem('firstRun', 'done');
    }, lang);
    const page = await context.newPage();
    page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
    page.on('console', (m) => {
      if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
    });
    await page.goto(await engine.link());
    await page.getByTestId('projects-empty').waitFor();
    await pause(page, 2_500);
    await page.getByTestId('demo-play').click();
    await page.getByTestId('workshop-page').waitFor();
    await pause(page, STILL_AT_MS);
    const still = path.join(OUT, `workshop-${lang}.png`);
    await page.screenshot({ path: still });
    await pause(page, PLAYING_MS - STILL_AT_MS + HOLD_MS);
    const video = page.video();
    await context.close();
    if (!video) throw new Error('the browser recorded no video');
    const file = path.join(OUT, `demo-${lang}.webm`);
    await video.saveAs(file);
    if (errors.length > 0) throw new Error(`the page logged errors:\n${errors.join('\n')}`);
    return { video: file, still };
  } finally {
    await browser.close();
    await engine.stop();
    fs.rmSync(videos, { recursive: true, force: true });
  }
}

async function main(): Promise<number> {
  const web = buildWeb(true);
  if (web.status !== 0) {
    process.stderr.write(web.output);
    return web.status;
  }
  fs.mkdirSync(OUT, { recursive: true });
  for (const lang of ['tr', 'en'] as const) {
    const made = await record(lang);
    for (const f of [made.video, made.still]) {
      process.stdout.write(`${path.relative(root, f)} · ${(fs.statSync(f).size / 1024).toFixed(0)} KB\n`);
    }
  }
  return 0;
}

if (import.meta.main) process.exitCode = await main();
