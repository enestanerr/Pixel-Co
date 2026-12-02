// What every browser test shares: an engine of its own in temporary folders, a signed-in page
// with the stored choices set before the app's first script, and a page that must not log errors.
import { appendFileSync, cpSync } from 'node:fs';
import path from 'node:path';
import { test as base, expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { type Engine, repoRoot, startEngine } from './engine.ts';
import { FlowWriter } from './flows.ts';

export { expect };

export type Lang = 'tr' | 'en';
export type Voice = 'simple' | 'expert';

export interface SignInOptions {
  lang?: Lang;
  voice?: Voice;
  /** Leave the first run undone, so signing in lands on it. */
  firstRun?: boolean;
}

export const flow = (name: string): string => path.join(repoRoot, 'fixtures', 'replays', `${name}.jsonl`);

export interface ExpectedFeed {
  feed: Array<{ prompt: string | null; lines: string[] }>;
  summary: { header: string; lines: string[]; attention: string | null };
}

export async function expectedFeed(name: string, lang: Lang): Promise<ExpectedFeed> {
  const { readFile } = await import('node:fs/promises');
  const file = path.join(repoRoot, 'fixtures', 'replays', 'expected', `${name}.${lang}.json`);
  return JSON.parse(await readFile(file, 'utf8')) as ExpectedFeed;
}

/** The feed as shown, oldest turn first: each turn's header and its line sentences. */
export async function shownFeed(page: Page): Promise<Array<{ header: string; lines: string[] }>> {
  const turns = await page.getByTestId('feed-turn').evaluateAll((items) =>
    items.map((turn) => ({
      header: turn.querySelector('[data-testid="feed-turn-prompt"]')?.textContent ?? '',
      lines: [...turn.querySelectorAll('[data-testid="feed-line-text"]')].map((l) => l.textContent ?? ''),
    })),
  );
  return turns.reverse();
}

/** The card of a project on the projects page, found by its name. */
export function projectCard(page: Page, name: string): Locator {
  return page.getByTestId('projects-page').locator('a[data-testid^="project-"]').filter({ hasText: name });
}

/**
 * A session heard on a live channel in a folder, so the engine maps that folder; returns it. A
 * sample is copied outside the repository first: inside it, the folder would resolve to the
 * repository's root.
 */
export async function mappedSession(
  engine: Engine,
  info: TestInfo,
  sessionId: string,
  source: { sample: string } | { root: string },
): Promise<string> {
  let root: string;
  if ('sample' in source) {
    root = info.outputPath(source.sample);
    cpSync(path.join(repoRoot, 'samples', source.sample), root, { recursive: true });
  } else {
    root = source.root;
  }
  const file = new FlowWriter(sessionId, root)
    .start()
    .prompt('Look around the project')
    .stop()
    .write(info.outputPath(`${sessionId}.jsonl`));
  expect((await engine.replay(file, 1000)).code).toBe(0);
  return root;
}

/** Removes the logged errors a test expects (a refused request it provoked); returns how many. */
export function takeErrors(errors: string[], pattern: RegExp): number {
  let taken = 0;
  for (let i = errors.length - 1; i >= 0; i--) {
    if (pattern.test(errors[i] ?? '')) {
      errors.splice(i, 1);
      taken++;
    }
  }
  return taken;
}

/** One JSON line for the gate report's thresholds section, when the gate runs us. */
export function recordMetric(group: string, values: Record<string, number | string>): void {
  const file = process.env.GATE_METRICS_FILE;
  if (file) appendFileSync(file, `${JSON.stringify({ group, ...values })}\n`);
}

interface Fixtures {
  /** Written to the agent's settings file before the engine starts; nothing by default. */
  agentSettings: unknown;
  /** An engine of this test's own, in temporary folders. */
  engine: Engine;
  signIn: (opts?: SignInOptions) => Promise<void>;
  pageErrors: string[];
}

export const test = base.extend<Fixtures>({
  agentSettings: [undefined, { option: true }],
  engine: async ({ agentSettings, page }, use) => {
    const engine = await startEngine(agentSettings === undefined ? {} : { agentSettings });
    await use(engine);
    // The page goes first: a page left open would log its reconnect attempts as errors.
    await page.close();
    await engine.stop();
  },
  pageErrors: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
      page.on('console', (m) => {
        if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
      });
      await use(errors);
      expect(errors, 'the page logged errors or warnings').toEqual([]);
    },
    { auto: true },
  ],
  signIn: async ({ page, engine }, use) => {
    await use(async (opts = {}) => {
      // The stored choices are in place before the app's first script, once per tab: a later
      // reload keeps what the test chose on the page.
      await page.addInitScript((o) => {
        if (sessionStorage.getItem('e2e-stored') === '1') return;
        sessionStorage.setItem('e2e-stored', '1');
        if (o.lang) localStorage.setItem('lang', o.lang);
        if (o.voice) localStorage.setItem('voice', o.voice);
        if (!o.firstRun) localStorage.setItem('firstRun', 'done');
      }, opts);
      await page.goto(await engine.link());
      await expect(page.getByTestId(opts.firstRun ? 'first-run' : 'projects-page')).toBeVisible();
    });
  },
});
