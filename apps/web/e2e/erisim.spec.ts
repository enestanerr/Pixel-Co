// group: ERS-ARAYUZ
// Accessibility (docs/17 §9): an automatic scan (axe, WCAG 2.1 A and AA) of every page in the
// light and the dark scheme finds nothing, and the workshop can be toured with the keyboard alone:
// every control is reached in reading order, shows its focus and carries a test id. The map is
// scanned with the agent's glows on it, under every lens, with rows tinted by a read or a write,
// with the side panel, the code viewer, the database lens's row grid and the diff viewer open; then the project's health page,
// the preview's journey of the screenshots its tests left and
// a task text. The agent's question, the task queue, level 2 and the contract section are scanned
// too (A8), and the preview bench (A10); the guard, budget, checkpoint, report and alert-button parts
// (A11). On the map, focus never lands behind the coverage line kept at the bottom of the
// window (WCAG 2.2, 2.4.11). The karne spec scans the health page and the security lens in detail.
import { cpSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { agentClient, askUser, pageToken } from './agent.ts';
import { solidPng, writeShot } from './bench.ts';
import { repoRoot } from './engine.ts';
import { expect, flow, mappedSession, projectCard, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, tempDir } from './repo.ts';

async function axeProblems(page: Page, label: string): Promise<string[]> {
  // New lines fade in for 180 ms; contrast is measured once they have arrived. One look is not
  // enough: lines fetched a moment later start fading after it, and axe then measured them half
  // drawn (1 run in 16, A5 gate). The page must stay still for 300 ms, longer than one fade. A row
  // can still come in while axe reads the page (the feed beside the building, 1 run in 3), so the
  // scan itself runs with less motion asked for: the colours measured are the ones that stay.
  await page.emulateMedia({ reducedMotion: 'reduce' });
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
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  return result.violations.map(
    (v) => `${label}: ${v.id} (${v.impact ?? '?'}) ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`,
  );
}

async function go(page: Page, hash: string, testId: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.getByTestId(testId)).toBeVisible();
}

function alertsFlow(file: string): string {
  return new FlowWriter('7d1e2f30-00a1-4a5b-8c6d-0000000000a1', '/Users/demo/garden')
    .start()
    .prompt('Clean the build folder and check the settings')
    .call('Read', { file_path: '/Users/demo/garden/.env' }, { response: { type: 'text' } })
    .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
    .call('Bash', { command: 'npm run build' }, { error: 'Exit code 1\nerror: missing script' })
    .stop()
    .write(file);
}

test.afterAll(() => cleanTemp());

test.describe('[ERS-ARAYUZ] accessibility', () => {
  for (const scheme of ['light', 'dark'] as const) {
    test(`no axe violations on any page, ${scheme} scheme`, async ({ page, engine, signIn }, info) => {
      await page.emulateMedia({ colorScheme: scheme });
      expect((await engine.replay(flow('hata-duzeltme'), 1000)).code).toBe(0);
      expect((await engine.replay(flow('alt-ajan-izin'), 1000)).code).toBe(0);
      expect((await engine.replay(alertsFlow(info.outputPath('alerts.jsonl')), 1000)).code).toBe(0);
      await signIn({ lang: 'tr', voice: 'simple' });
      const problems: string[] = [];
      const scan = async (label: string) => problems.push(...(await axeProblems(page, label)));

      await expect(page.locator('a[data-testid^="project-"]')).toHaveCount(3);
      await scan('projects');
      await projectCard(page, 'garden').click();
      await expect(page.getByTestId('attention-strip')).toBeVisible();
      await page.getByTestId('feed-detail').first().click();
      await scan('workshop with alerts and a detail open');
      await page.getByTestId('alert-bell').click();
      await scan('alert menu');
      await page.keyboard.press('Escape');
      await page.getByTestId('voice-expert').click();
      await page.getByTestId('events-toggle').click();
      await scan('workshop, expert voice');
      await page.getByTestId('voice-simple').click();

      await page.getByTestId('nav-home').click();
      await projectCard(page, 'shop').click();
      await expect(page.getByTestId('now-last-summary')).toBeVisible();
      await expect(page.getByTestId('feed-line-text').first()).toBeVisible();
      await scan('workshop, ended session');
      // The preview bench of a project with no app running (A10): candidates or "nothing to show", the
      // empty frame and the timeline.
      await page.getByTestId('nav-preview').click();
      await expect(page.getByTestId('preview-page').first()).toBeVisible();
      await scan('preview');
      await page.getByTestId('nav-history').click();
      await page.locator('[data-testid^="history-open-"]').first().click();
      await expect(page.getByTestId('history-summary-header')).toBeVisible();
      await scan('history');
      await go(page, '#/baglanti', 'connection-page');
      await page.getByTestId('wizard-plan').click();
      await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
      await page.getByTestId('outbound-advisories-on').click();
      await expect(page.getByTestId('outbound-advisories-ask')).toBeVisible();
      await scan('connection, the outside requests asking');
      await go(page, '#/ilk', 'first-run');
      await scan('first run');
      await page.getByTestId('first-simple').click();
      await page.getByTestId('first-import-next').click();
      await scan('first run, live watching');

      expect(problems).toEqual([]);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`no axe violations on the map, ${scheme} scheme`, async ({ page, engine, signIn }, info) => {
      await page.emulateMedia({ colorScheme: scheme });
      // A copy of the sample with a commit, and one route changed since, so the diff viewer has
      // added and removed lines to show.
      const root = path.join(tempDir('e2e-axe'), 'express-vite');
      cpSync(path.join(repoRoot, 'samples', 'express-vite'), root, { recursive: true });
      // A SQLite file, so the data lens shows its row grid: a key column, a hidden one and an empty cell.
      mkdirSync(path.join(root, 'data'), { recursive: true });
      const db = new DatabaseSync(path.join(root, 'data', 'app.sqlite'));
      db.exec('CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, password_hash TEXT, note TEXT)');
      db.prepare('INSERT INTO users VALUES (?, ?, ?, ?)').run(1, 'Ada', 'h4sh', null);
      db.close();
      // Two screenshots its tests left, so the preview's journey shows its stage and strip (decision 0045).
      writeShot(root, 'e2e/__screenshots__/home.png', solidPng(320, 200, [40, 110, 200]), Date.UTC(2026, 10, 20, 9));
      writeShot(root, 'e2e/__screenshots__/notes.png', solidPng(320, 200, [30, 160, 60]), Date.UTC(2026, 10, 20, 10));
      commitAll(root);
      const notes = path.join(root, 'apps', 'server', 'src', 'routes', 'notes.ts');
      writeFileSync(notes, readFileSync(notes, 'utf8').replace('ORDER BY created_at DESC', 'ORDER BY created_at ASC'));
      await mappedSession(engine, info, `7d1e2f30-007b-4a5b-8c6d-0000000000${scheme === 'light' ? '7b' : '7c'}`, {
        root,
      });
      // The agent reads, writes and runs the tests: every kind of glow, and tinted rows in the API
      // lens (the users endpoints read, the notes endpoints written).
      const file = (rel: string) => path.join(root, ...rel.split('/'));
      const touchId = scheme === 'light' ? '008c' : '008d';
      const touches = new FlowWriter(`7d1e2f30-${touchId}-4a5b-8c6d-00000000${touchId}`, root)
        .start()
        .prompt('Sort the notes the other way')
        .call('Read', { file_path: file('apps/server/src/db.ts') }, { response: { type: 'text' } })
        .call('Read', { file_path: file('apps/server/src/routes/users.ts') }, { response: { type: 'text' } })
        .call('Edit', { file_path: file('apps/server/src/app.ts'), old_string: 'cors', new_string: 'cors' })
        .call('Edit', { file_path: file('apps/server/src/routes/notes.ts'), old_string: 'DESC', new_string: 'ASC' })
        .call('Bash', { command: 'npx vitest run' })
        .write(info.outputPath('touches.jsonl'));
      expect((await engine.replay(touches, 1000)).code).toBe(0);
      await signIn({ lang: 'tr', voice: 'simple' });
      const problems: string[] = [];
      const scan = async (label: string) => problems.push(...(await axeProblems(page, label)));
      await projectCard(page, 'express-vite').click();
      await expect(page.getByTestId('building-floors')).toBeVisible();
      await scan('workshop with the building');
      // A floor opened in its window (decision 0043).
      await page.getByTestId('building-floors').getByRole('button').first().click();
      await expect(page.getByTestId('floor-dialog')).toBeVisible();
      await scan('workshop, a floor opened');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('floor-dialog')).toHaveCount(0);
      await page.getByTestId('nav-map').click();
      await page.getByTestId('map-trail-toggle').click();
      await expect(page.getByTestId('trail-items')).toBeVisible();
      await expect(page.getByTestId('layer-api-heat')).toBeVisible();
      await expect(page.locator('[data-testid="layer-box"].glow-run')).toHaveCount(1);
      await page.getByTestId('layer-grid').locator('button').first().click();
      await expect(page.getByTestId('layer-files-list')).toBeVisible();
      await scan('map, architecture with heat, the trail and a box open');
      for (const lens of ['libraries', 'env', 'api', 'data', 'model', 'ui', 'tests', 'security'] as const) {
        await page.getByTestId(`lens-${lens}`).click();
        await expect(page.getByTestId(`lens-${lens}-view`)).toBeVisible();
        if (lens === 'api') {
          // Text on a tinted row keeps its contrast, on a selected row too.
          await expect(page.locator('[data-testid="api-row"].row-write')).toHaveCount(3);
          await expect(page.locator('[data-testid="api-row"].row-read')).toHaveCount(3);
          await page.getByTestId('api-endpoint').getByText('GET /api/notes — sunucu ucu').click();
          await expect(page.getByTestId('map-panel-heat')).toBeVisible();
          await scan('map, api lens with tinted rows and the side panel');
          await page.getByTestId('map-show-code').click();
          await expect(page.getByTestId('code-line').first()).toBeVisible();
          await scan('code viewer');
          await page.getByTestId('code-viewer-close').click();
          await expect(page.getByTestId('code-viewer')).toHaveCount(0);
        } else {
          if (lens === 'data') await expect(page.getByTestId('db-row')).toHaveCount(1);
          await scan(`map, ${lens} lens`);
        }
      }
      await page.getByTestId('trail-diff').click();
      const changed = page.locator('[data-testid="diff-file"][data-path="apps/server/src/routes/notes.ts"]');
      await changed.getByTestId('diff-toggle').click();
      await expect(changed.locator('[data-testid="diff-line"][data-op="add"]')).toHaveCount(1);
      await scan('diff viewer with a file open');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('diff-viewer')).toHaveCount(0);
      // The health page of the same project: the scorecard and its gaps, and a task text open.
      await page.getByTestId('nav-health').click();
      await expect(page.getByTestId('gap-row').first()).toBeVisible();
      await scan('health');
      await page.getByTestId('gap-send').first().click();
      await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
      await scan('health, the task dialog');
      await page.keyboard.press('Escape');
      // The preview's journey of those screenshots: the stage, the slider and the strip.
      await page.getByTestId('nav-preview').click();
      await expect(page.getByTestId('journey-image')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('journey-thumb')).toHaveCount(2);
      await scan('preview, the journey of the test screenshots');
      expect(problems).toEqual([]);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`no axe violations on an agent question, the task queue, level 2 and the contract section, ${scheme} scheme`, async ({
      page,
      engine,
      signIn,
    }, info) => {
      test.setTimeout(180_000);
      await page.emulateMedia({ colorScheme: scheme });
      const n = scheme === 'light' ? 'e1' : 'e2';
      const root = await mappedSession(engine, info, `7d1e2f30-00${n}-4a5b-8c6d-0000000000${n}`, {
        sample: 'express-vite',
      });
      await signIn({ lang: 'tr', voice: 'simple' });
      const problems: string[] = [];
      const scan = async (label: string) => problems.push(...(await axeProblems(page, label)));
      await projectCard(page, 'express-vite').click();
      await expect(page.getByTestId('building-floors')).toBeVisible();

      // The agent's question in the workshop, waiting and then answered (A8, docs/12 §3).
      const client = await agentClient(engine, await pageToken(page));
      try {
        const asking = askUser(client, { project: root, question: 'Önce hangisi?', options: ['Testler', 'Belgeler'] });
        const card = page.getByTestId('question-card');
        await expect(card).toHaveAttribute('data-state', 'waiting');
        await scan('workshop, a waiting question');
        await card.locator('[data-testid="question-option"][data-index="1"]').click();
        await expect(card).toHaveAttribute('data-state', 'answered');
        expect((await asking).state).toBe('answered');
        await scan('workshop, an answered question');
      } finally {
        await client.close();
      }

      // The task queue on the health page: one task waiting, one taken back.
      await page.getByTestId('nav-map').click();
      await expect(page.getByTestId('map-files')).toBeVisible();
      await page.getByTestId('nav-health').click();
      await expect(page.getByTestId('gap-row').first()).toBeVisible();
      const queue = page.getByTestId('queue-card');
      for (const text of ['Altbilgideki yılı güncelle', 'İletişim sayfası ekle']) {
        await queue.getByTestId('queue-text').fill(text);
        await queue.getByTestId('queue-add').click();
        await expect(queue.getByTestId('queue-text')).toHaveValue('');
      }
      await queue.getByTestId('queue-waiting').getByTestId('queue-task-cancel').last().click();
      await expect(queue.getByTestId('queue-past').getByTestId('queue-task')).toHaveCount(1);
      await scan('health, the task queue');

      // Level 2 and the contract section, each shown before it is written.
      await go(page, '#/baglanti', 'connection-page');
      await page.getByTestId('wizard-plan').click();
      await page.getByTestId('wizard-apply').click();
      await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
      await page.getByTestId('connection-up').click();
      await page.getByTestId('wizard-plan').click();
      await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
      await scan('connection, level 2 shown');
      await page.getByTestId('contract-add').click();
      await expect(page.getByTestId('contract-plan-view')).toBeVisible();
      await scan('connection, the contract section shown');
      expect(problems).toEqual([]);
    });
  }

  for (const scheme of ['light', 'dark'] as const) {
    test(`no axe violations on the guard, the budget, a checkpoint, the reports and the alert buttons, ${scheme} scheme`, async ({
      page,
      engine,
      signIn,
    }, info) => {
      test.setTimeout(240_000);
      await page.emulateMedia({ colorScheme: scheme });
      const n = scheme === 'light' ? 'f5' : 'f6';
      expect((await engine.replay(alertsFlow(info.outputPath('alerts.jsonl')), 1000)).code).toBe(0);
      const root = path.join(tempDir('e2e-axe-cp'), 'nokta-axe');
      mkdirSync(root, { recursive: true });
      writeFileSync(
        path.join(root, 'index.html'),
        '<!doctype html><html lang="tr"><title>Nokta</title><h1>Bir</h1></html>\n',
      );
      commitAll(root);
      await mappedSession(engine, info, `7d1e2f30-00${n}-4a5b-8c6d-0000000000${n}`, { root });
      await signIn({ lang: 'tr', voice: 'simple' });
      const problems: string[] = [];
      const scan = async (label: string) => problems.push(...(await axeProblems(page, label)));

      // The Connection page: a rule set to Stop, the hook warning and its plan shown; a budget form open.
      await go(page, '#/baglanti', 'connection-page');
      const guard = page.getByTestId('connection-guard');
      await guard.getByTestId('guard-level-E-01-stop').click();
      await expect(guard.getByTestId('guard-status')).toHaveText('Kaydedildi.');
      await expect(guard.getByTestId('guard-hook-need')).toBeVisible();
      await guard.getByTestId('guard-hook-install').click();
      await expect(guard.getByTestId('guard-plan-view')).toBeVisible();
      const budget = page.getByTestId('connection-budget');
      await budget.getByTestId('budget-add').click();
      await budget.getByTestId('budget-limit').fill('2');
      await budget.getByTestId('budget-kind').selectOption('dayCost');
      await budget.getByTestId('budget-save').click();
      await expect(budget.getByTestId('budget-threshold')).toHaveCount(1);
      await budget.getByTestId('budget-add').click();
      await budget.getByTestId('budget-kind').selectOption('windowPct');
      await expect(budget.getByTestId('budget-window')).toBeVisible();
      await scan('connection, the guard hook shown and a budget form open');
      await page.getByTestId('voice-expert').click();
      await expect(guard.getByTestId('guard-rule-E-08-when')).toBeVisible();
      await scan('connection, the guard rules in the expert voice');
      await page.getByTestId('voice-simple').click();

      // The attention strip with the allowance asked.
      await page.getByTestId('nav-home').click();
      await projectCard(page, 'garden').click();
      const strip = page.getByTestId('attention-strip');
      await strip.getByTestId('alert-allow-U-08').click();
      await expect(strip.getByTestId('alert-allow-question')).toBeVisible();
      await scan('workshop, the allowance asked');

      // The report buttons on History.
      await page.getByTestId('nav-history').click();
      await page.getByTestId('history-reports').getByTestId('report-expert').check();
      await scan('history, the reports');

      // Two checkpoints of a git project: what one keeps, and the files between them with one file open.
      await page.getByTestId('nav-home').click();
      await projectCard(page, 'nokta-axe').click();
      await page.getByTestId('nav-map').click();
      await expect(page.getByTestId('map-files')).toBeVisible({ timeout: 30_000 });
      await page.getByTestId('nav-preview').click();
      const timeline = page.getByTestId('preview-timeline');
      const detail = timeline.getByTestId('timeline-detail');
      for (const [label, body] of [
        ['Bir', null],
        ['İki', '<!doctype html><html lang="tr"><title>Nokta</title><h1>İki</h1></html>\n'],
      ] as const) {
        if (body) writeFileSync(path.join(root, 'index.html'), body);
        await timeline.getByTestId('checkpoint-label').fill(label);
        await timeline.getByTestId('checkpoint-take').click();
        const item = timeline.getByTestId('timeline-item').filter({ hasText: label });
        await expect(item).toHaveCount(1);
        await expect(item).not.toHaveAttribute('data-shots', 'pending', { timeout: 90_000 });
        // The git record follows in the background: the next change waits until this point holds it.
        await expect(detail).toHaveAttribute('data-id', (await item.getAttribute('data-id')) ?? '');
        await expect(detail.getByTestId('checkpoint-git-state')).toBeVisible({ timeout: 60_000 });
      }
      await expect(timeline.getByTestId('checkpoint-parts')).toBeVisible();
      await scan('preview, a checkpoint and what it keeps');
      for (const label of ['Bir', 'İki']) {
        await timeline.getByTestId('timeline-item').filter({ hasText: label }).getByTestId('timeline-compare').check();
      }
      await timeline.getByTestId('compare-view-files').click();
      const files = timeline.getByTestId('checkpoint-files');
      await expect(files).toHaveAttribute('data-base', 'git', { timeout: 60_000 });
      await expect(files.getByTestId('checkpoint-file')).toHaveCount(1);
      await timeline.getByTestId('checkpoint-file-toggle').first().click();
      await expect(timeline.getByTestId('checkpoint-file-lines')).toBeVisible();
      await scan('preview, the files between two checkpoints');
      expect(problems).toEqual([]);
    });
  }

  test('keyboard focus on the map never hides behind the coverage line kept at the bottom', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await mappedSession(engine, info, '7d1e2f30-007d-4a5b-8c6d-00000000007d', { sample: 'express-vite' });
    // A short window, so most of the page lies below the fold and focus has to scroll to it.
    await page.setViewportSize({ width: 1024, height: 480 });
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'express-vite').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    await page.getByTestId('nav-map').click();
    const hidden: string[] = [];
    let stops = 0;
    for (const lens of ['architecture', 'libraries', 'env', 'api', 'data', 'tests'] as const) {
      await page.getByTestId(`lens-${lens}`).click();
      await expect(page.getByTestId(`lens-${lens}-view`)).toBeVisible();
      if (lens === 'architecture') await page.getByTestId('layer-grid').locator('button').first().click();
      // From the lens tab to the end of the page; the tour ends where focus leaves the page.
      await page.getByTestId(`lens-${lens}`).focus();
      const seen = new Set<string>();
      for (let i = 0; i < 60; i++) {
        await page.keyboard.press('Tab');
        const stop = await page.evaluate(() => {
          const el = document.activeElement;
          const foot = document.querySelector('[data-testid="map-coverage"]');
          if (!(el instanceof HTMLElement) || el === document.body || !foot) return null;
          const box = el.getBoundingClientRect();
          const line = foot.getBoundingClientRect();
          // A control with room above the line is wholly above it; a taller one shows its top.
          const ok = box.height <= line.top ? box.top >= -1 && box.bottom <= line.top + 1 : box.top < line.top;
          return { id: `${el.getAttribute('data-testid') ?? el.tagName.toLowerCase()}@${box.top + scrollY}`, ok };
        });
        if (!stop || seen.has(stop.id)) break;
        seen.add(stop.id);
        stops += 1;
        if (!stop.ok) hidden.push(`${lens}: ${stop.id}`);
      }
    }
    // The tours did reach the controls under the fold (a scan button, the layer boxes, the tables).
    expect(stops).toBeGreaterThan(10);
    expect(hidden).toEqual([]);
  });

  test('the workshop by keyboard alone: reading order, visible focus, every control reached', async ({
    page,
    engine,
    signIn,
  }, info) => {
    expect((await engine.replay(alertsFlow(info.outputPath('alerts.jsonl')), 1000)).code).toBe(0);
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'garden').click();
    // A fresh load, so the tour starts at the top of the page and not where the click was.
    await page.reload();
    await expect(page.getByTestId('attention-strip')).toBeVisible();
    await expect(page.getByTestId('feed-line').first()).toBeVisible();

    interface Stop {
      id: string;
      top: number;
      left: number;
      right: number;
      ring: boolean;
    }
    const stops: Stop[] = [];
    for (let i = 0; i < 80; i++) {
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
          right: box.right,
          ring,
        };
      });
      if (!stop || stops.some((s) => s.id === stop.id && s.top === stop.top && s.left === stop.left)) break;
      stops.push(stop);
    }

    // Every control on the page was reached, each with a test id and a visible ring.
    const controls = await page.evaluate(() =>
      [...document.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select, [tabindex]')]
        .filter((el) => el instanceof HTMLElement && el.getClientRects().length > 0 && el.tabIndex >= 0)
        .map((el) => el.getAttribute('data-testid') ?? `<${el.tagName.toLowerCase()}> without a test id`),
    );
    const reached = stops.map((s) => s.id);
    expect(reached.filter((id) => id.includes('without a test id'))).toEqual([]);
    expect([...new Set(controls)].filter((id) => !reached.includes(id))).toEqual([]);
    expect(stops.filter((s) => !s.ring).map((s) => s.id)).toEqual([]);
    expect(await page.locator('[tabindex]:not([tabindex="0"]):not([tabindex="-1"])').count()).toBe(0);

    // Reading order: down a column, along a row, or on to the next column; never back up and left.
    const backwards = stops.slice(1).flatMap((s, i) => {
      const prev = stops[i] as Stop;
      const up = s.top < prev.top - 4;
      const left = s.right <= prev.left;
      return up && left ? [`${prev.id} → ${s.id}`] : [];
    });
    expect(backwards).toEqual([]);

    // The keys do what a click does.
    await page.getByTestId('feed-filter-errors').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('feed-filter-errors')).toHaveAttribute('aria-pressed', 'true');
    // Only the failed build and its error stay.
    await expect(page.getByTestId('feed-line-text')).toHaveText([
      'Projeyi derliyor',
      'Komut hata verdi (çıkış kodu 1)',
    ]);
    await page.getByTestId('feed-filter-all').focus();
    await page.keyboard.press('Space');
    const detail = page.getByTestId('feed-detail').first();
    await detail.focus();
    await page.keyboard.press('Enter');
    await expect(detail).toHaveAttribute('aria-expanded', 'true');
    await page.getByTestId('alert-bell').focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('alert-menu')).toBeVisible();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('alert-menu')).toHaveCount(0);
    await expect(page.getByTestId('alert-bell')).toBeFocused();
  });
});
