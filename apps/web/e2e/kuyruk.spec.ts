// group: ENT-AKIS, ENT-KURULUM
// The task queue, the agent's questions, level 2 and the contract section in the browser (docs/12
// §3, §5, §6, docs/17 §4–§5, decision 0028). A task written by hand is counted, waits oldest first,
// arrives and leaves by the stream when the engine changes it, and is taken back; a gap is queued
// from the task dialog and copying it sends it, after which it offers nothing more. A question asked
// with the real MCP client library shows in the workshop as text, never as markup or a link, and is
// answered by a choice or in the person's words; one whose time ran out takes no answer. Level 2 and
// the contract section are shown in full before anything is written, the connection key never.
// Every folder is temporary; no agent program runs.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { brand, t } from '@seyir/core';
import { agentClient, askUser, callApi, pageToken, shownProject } from './agent.ts';
import { expect, mappedSession, projectCard, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';
import { cleanTemp, commitAll, tempDir, writeTree } from './repo.ts';

/** A session id of this file's own. */
const session = (n: string): string => `5e4a7b10-${n}-4c3d-9e8f-${'0'.repeat(8)}${n}`;

/** A small script with a tracked `.env` (G-02) and a variable no example names (KR-C4). */
function writeProject(name: string): string {
  const root = path.join(tempDir('e2e-kuyruk'), name);
  writeTree(root, {
    'tool.py': 'import os\nAPI_URL = os.environ.get("TOOL_API_URL", "")\n\ndef add(a, b):\n    return a + b\n',
    '.env': 'MODE=demo\n',
    'README.md': '# Tool\n\nAdds two numbers.\n',
  });
  commitAll(root);
  return root;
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

/**
 * The map first, so the scan has made the map before the health page asks for its findings. A
 * project whose session ended was not scanned by itself: `scan` asks for it.
 */
async function openHealth(page: Page, name: string, scan = false): Promise<void> {
  await projectCard(page, name).click();
  await expect(page.getByTestId('workshop-page')).toBeVisible();
  await page.getByTestId('nav-map').click();
  if (scan) await page.getByTestId('map-scan').click();
  await expect(page.getByTestId('map-files')).toBeVisible({ timeout: 30_000 });
  await page.getByTestId('nav-health').click();
  await expect(page.getByTestId('health-page')).toBeVisible();
  await expect(page.getByTestId('gap-row').first()).toBeVisible();
}

const rowText = (row: Locator) => row.getByTestId('queue-task-text').textContent();

const FIRST = 'İletişim sayfası ekle: <b>ad</b> & "e-posta" alanları\n- gönderince teşekkür yaz';
const SECOND = 'Altbilgideki yılı güncelle';

test.afterAll(() => cleanTemp());

test.describe('[ENT-AKIS] the task queue and the agent questions', () => {
  test('a task written by hand is counted, waits oldest first, follows the stream and is taken back', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = writeProject('kuyruk-el');
    // The session ended: none of the project is open, so a task waits until one asks for it.
    const ended = new FlowWriter(session('0a01'), root)
      .start()
      .prompt('Look around the project')
      .stop()
      .end()
      .write(info.outputPath('ended.jsonl'));
    expect((await engine.replay(ended, 1000)).code).toBe(0);
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page, 'kuyruk-el', true);
    const projectId = shownProject(page);
    const card = page.getByTestId('queue-card');
    await expect(card.getByTestId('queue-empty')).toHaveText(t('tr', 'ui.queue.empty'));
    await expect(card.getByTestId('queue-no-session')).toHaveText(t('tr', 'ui.queue.noSession'));
    // Not connected at level 2: the agent cannot take it with its own tool; the note says where to go.
    await expect(card.getByTestId('queue-need-level2')).toBeVisible();
    await expect(card.getByTestId('queue-level2')).toHaveCount(0);
    await expect(card.getByTestId('queue-to-connection')).toHaveAttribute('href', `#/p/${projectId}/baglanti`);

    // Counted as typed; 4,000 characters at most, said before anything is sent.
    const box = card.getByTestId('queue-text');
    const counter = card.getByTestId('queue-counter');
    const add = card.getByTestId('queue-add');
    await expect(counter).toHaveText('0 / 4.000 karakter');
    await expect(add).toBeDisabled();
    await box.fill('a'.repeat(4001));
    await expect(counter).toHaveText('4.001 / 4.000 karakter');
    await expect(card.getByTestId('queue-too-long')).toHaveText(t('tr', 'ui.queue.tooLong', { max: '4.000' }));
    await expect(add).toBeDisabled();
    await box.fill('a'.repeat(4000));
    await expect(card.getByTestId('queue-too-long')).toHaveCount(0);
    await expect(add).toBeEnabled();
    await box.fill('   ');
    await expect(add).toBeDisabled();
    await box.fill(FIRST);
    await expect(counter).toHaveText(`${FIRST.length} / 4.000 karakter`);

    const posted = page.waitForRequest(
      (r) => r.url().endsWith(`/projects/${projectId}/tasks`) && r.method() === 'POST',
    );
    await add.click();
    expect((await posted).postDataJSON()).toEqual({ text: FIRST });
    await expect(card.getByTestId('queue-status')).toHaveText(t('tr', 'ui.queue.added'));
    await expect(box).toHaveValue('');
    const waiting = card.getByTestId('queue-waiting').getByTestId('queue-task');
    await expect(waiting).toHaveCount(1);
    const first = waiting.first();
    await expect(first).toHaveAttribute('data-state', 'queued');
    await expect(first).toHaveAttribute('data-origin', 'manual');
    await expect(first.getByTestId('queue-task-state')).toHaveText(t('tr', 'ui.queue.state.queued'));
    await expect(first.getByTestId('queue-task-origin')).toHaveText(t('tr', 'ui.queue.origin.manual'));
    // Shown as written: the markup is text and the line break stays.
    expect(await rowText(first)).toBe(FIRST);
    await expect(first.locator('b')).toHaveCount(0);
    await expect(card.getByTestId('queue-waiting-count')).toHaveText(t('tr', 'ui.queue.waitingCount', { count: '1' }));

    // A task the engine queues elsewhere arrives by the stream, after the older one.
    const token = await pageToken(page);
    const other = await callApi(engine, token, 'POST', `/projects/${projectId}/tasks`, { text: SECOND });
    expect(other.status).toBeLessThan(300);
    const otherId = (other.json as { id: string }).id;
    await expect(waiting).toHaveCount(2);
    expect(
      await waiting.evaluateAll((rows) =>
        rows.map((r) => r.querySelector('[data-testid="queue-task-text"]')?.textContent ?? ''),
      ),
    ).toEqual([FIRST, SECOND]);
    await expect(card.getByTestId('queue-waiting-count')).toHaveText(t('tr', 'ui.queue.waitingCount', { count: '2' }));

    // Taken back by the engine: the stream moves it out of the queue; nothing more is offered on it.
    expect((await callApi(engine, token, 'POST', `/tasks/${otherId}/cancel`, {})).status).toBeLessThan(300);
    const past = card.getByTestId('queue-past').getByTestId('queue-task');
    await expect(past).toHaveCount(1);
    await expect(past.first()).toHaveAttribute('data-state', 'cancelled');
    await expect(past.first().getByTestId('queue-task-cancelled')).toBeVisible();
    await expect(past.first().locator('button')).toHaveCount(0);
    await expect(waiting).toHaveCount(1);

    // Taken back on the page.
    const cancelled = page.waitForRequest((r) => r.url().endsWith('/cancel') && r.method() === 'POST');
    await first.getByTestId('queue-task-cancel').click();
    await cancelled;
    await expect(card.getByTestId('queue-waiting')).toHaveCount(0);
    await expect(card.getByTestId('queue-waiting-count')).toHaveCount(0);
    await expect(past).toHaveCount(2);
    await expect(card.getByTestId('queue-past').locator('button')).toHaveCount(0);

    // The engine keeps them: a reload shows both taken back.
    await page.reload();
    await expect(past).toHaveCount(2);
    expect(await past.evaluateAll((rows) => rows.map((r) => r.getAttribute('data-state')))).toEqual([
      'cancelled',
      'cancelled',
    ]);
  });

  test('a gap is queued from the task dialog; copying a waiting task sends it, and then it offers nothing', async ({
    page,
    engine,
    signIn,
  }, info) => {
    await fakeClipboard(page);
    await mappedSession(engine, info, session('0a02'), { root: writeProject('kuyruk-bulgu') });
    await signIn({ lang: 'tr', voice: 'simple' });
    await openHealth(page, 'kuyruk-bulgu');
    const card = page.getByTestId('queue-card');
    await expect(card.getByTestId('queue-empty')).toBeVisible();

    const gap = page.locator('[data-testid="gap-row"][data-rule="G-02"]');
    const findingId = await gap.getAttribute('data-id');
    await gap.getByTestId('gap-send').click();
    const dialog = page.getByTestId('task-dialog');
    const text = dialog.getByTestId('task-text');
    await expect(text).not.toHaveValue('');
    // An edit stays in the dialog: the queue drafts its own text from the same findings.
    await text.fill('Kendi metnim');
    await expect(dialog.getByTestId('task-queue-status')).toHaveText(t('tr', 'ui.task.queueNote'));
    const queued = page.waitForRequest((r) => /\/projects\/[^/]+\/tasks$/.test(r.url()) && r.method() === 'POST');
    await dialog.getByTestId('task-queue').click();
    expect((await queued).postDataJSON()).toEqual({ findingIds: [findingId], lang: 'tr' });
    await expect(dialog.getByTestId('task-queue-status')).toHaveText(t('tr', 'ui.task.queued'));
    // Already on the health page: no link to it; queued once.
    await expect(dialog.getByTestId('task-queue-open')).toHaveCount(0);
    await expect(dialog.getByTestId('task-queue')).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);

    const task = card.getByTestId('queue-waiting').getByTestId('queue-task');
    await expect(task).toHaveCount(1);
    await expect(task).toHaveAttribute('data-origin', 'finding');
    await expect(task.getByTestId('queue-task-origin')).toHaveText(t('tr', 'ui.queue.origin.finding'));
    const drafted = (await rowText(task)) ?? '';
    expect(drafted).not.toBe('');
    expect(drafted).not.toContain('Kendi metnim');
    expect(drafted).not.toMatch(/finding\.|task\./);
    await expect(card.getByTestId('queue-copy-note')).toHaveText(t('tr', 'ui.queue.copyNote'));

    // Copying counts as sending, by that route, once.
    const sent = page.waitForRequest((r) => r.url().endsWith('/sent') && r.method() === 'POST');
    await task.getByTestId('queue-task-copy').click();
    expect((await sent).postDataJSON()).toEqual({ via: 'clipboard' });
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([drafted]);
    const past = card.getByTestId('queue-past').getByTestId('queue-task');
    await expect(past).toHaveAttribute('data-state', 'sent');
    await expect(past.getByTestId('queue-task-state')).toHaveText(t('tr', 'ui.queue.state.sent'));
    const line = past.getByTestId('queue-task-sent');
    await expect(line).toHaveAttribute('data-via', 'clipboard');
    await expect(line).toContainText(t('tr', 'ui.queue.route.clipboard'));
    await expect(past.locator('button')).toHaveCount(0);
    await expect(card.getByTestId('queue-waiting')).toHaveCount(0);
  });

  test('a question asked over MCP shows as text and is answered by a choice, then in the person own words', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = writeProject('kuyruk-soru');
    await mappedSession(engine, info, session('0a03'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'kuyruk-soru').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    await expect(page.getByTestId('questions')).toHaveCount(0);
    const status = page.getByTestId('questions-status');
    await expect(status).toHaveText('');

    const client = await agentClient(engine, await pageToken(page));
    try {
      // Markup and a link in the agent's words stay words.
      const hostile = 'Hangisi önce? <img src=x onerror="window.__xss=1"> [tıkla](javascript:alert(1)) **kalın**';
      const asking = askUser(client, {
        project: root,
        question: hostile,
        options: ['Önce testler', '<b>Sonra</b> belgeler'],
      });
      const card = page.getByTestId('question-card');
      await expect(card).toHaveCount(1);
      await expect(card).toHaveAttribute('data-state', 'waiting');
      expect(await card.getByTestId('question-text').textContent()).toBe(hostile);
      await expect(card.locator('img, a')).toHaveCount(0);
      await expect(card.getByTestId('question-option')).toHaveText(['Önce testler', '<b>Sonra</b> belgeler']);
      await expect(card.locator('b')).toHaveCount(0);
      await expect(card.getByTestId('question-left')).toHaveText(/^\d.* kaldı$/);
      await expect(status).toHaveText(t('tr', 'ui.question.waiting.one'));
      expect(await page.evaluate(() => (window as unknown as { __xss?: number }).__xss)).toBeUndefined();

      const answered = page.waitForRequest((r) => r.url().endsWith('/answer') && r.method() === 'POST');
      await card.locator('[data-testid="question-option"][data-index="0"]').click();
      expect((await answered).postDataJSON()).toEqual({ answer: 'Önce testler' });
      const result = await asking;
      expect(result.state).toBe('answered');
      expect(result.answer).toBe('Önce testler');
      await expect(card).toHaveAttribute('data-state', 'answered');
      await expect(card.getByTestId('question-answer-text')).toHaveText('Önce testler');
      await expect(card.getByTestId('question-option')).toHaveCount(0);
      await expect(status).toHaveText('');
      await card.getByTestId('question-hide').click();
      await expect(card).toHaveCount(0);

      // No choices: the person's own words, 2,000 characters at most.
      const second = askUser(client, { project: root, question: 'Yedek alınsın mı?' });
      await expect(card).toHaveCount(1);
      await expect(card.getByTestId('question-option')).toHaveCount(0);
      const own = card.getByTestId('question-answer');
      const send = card.getByTestId('question-send');
      await expect(send).toBeDisabled();
      await own.fill('e'.repeat(2001));
      await expect(card.getByTestId('question-too-long')).toHaveText(t('tr', 'ui.question.tooLong', { max: '2.000' }));
      await expect(send).toBeDisabled();
      await own.fill('Evet, önce yedek al');
      await expect(card.getByTestId('question-too-long')).toHaveCount(0);
      await send.click();
      const done = await second;
      expect(done.state).toBe('answered');
      expect(done.answer).toBe('Evet, önce yedek al');
      await expect(card).toHaveAttribute('data-state', 'answered');
      await expect(card.getByTestId('question-answer-text')).toHaveText('Evet, önce yedek al');
    } finally {
      await client.close();
    }
  });

  test('a question whose time ran out takes no answer', async ({ page, engine, signIn }, info) => {
    await page.clock.install();
    const root = writeProject('kuyruk-sure');
    await mappedSession(engine, info, session('0a04'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'kuyruk-sure').click();
    await expect(page.getByTestId('building-floors')).toBeVisible();
    const client = await agentClient(engine, await pageToken(page));
    // Left waiting: the client is closed at the end, and the engine answers a waiting call as it stops.
    const asking = askUser(client, { project: root, question: 'Hangi renk?', options: ['Mavi', 'Yeşil'] }).catch(
      () => undefined,
    );
    try {
      const card = page.getByTestId('question-card');
      await expect(card).toHaveAttribute('data-state', 'waiting');
      // Ten minutes is the limit (docs/12 §3); past it the card says so and offers nothing.
      await page.clock.fastForward('10:01');
      await expect(card).toHaveAttribute('data-state', 'expired');
      await expect(card.getByTestId('question-expired')).toContainText(t('tr', 'ui.question.expired'));
      await expect(card.getByTestId('question-option')).toHaveCount(0);
      await expect(card.getByTestId('question-answer')).toHaveCount(0);
      await expect(card.getByTestId('question-left')).toHaveCount(0);
      await card.getByTestId('question-hide').click();
      await expect(card).toHaveCount(0);
    } finally {
      await client.close();
      // Closing the client ends the call it left waiting.
      await asking;
    }
  });
});

test.describe('[ENT-KURULUM] level 2 and the contract section', () => {
  test('level 2 is shown before it is written with its key hidden; the contract section is added and removed', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = writeProject('kuyruk-sozlesme');
    await mappedSession(engine, info, session('0a05'), { root });
    await signIn({ lang: 'tr', voice: 'simple' });
    const token = await pageToken(page);
    await page.evaluate(() => {
      location.hash = '#/baglanti';
    });
    await expect(page.getByTestId('connection-page')).toBeVisible();
    // Every level can be set up in this version: none says it comes later. The plugin has not asked.
    await expect(page.getByTestId('connection-steps')).not.toContainText(t('tr', 'ui.connection.later'));
    await expect(page.getByTestId('channel-plugin')).toHaveAttribute('data-state', 'off');
    await expect(page.getByTestId('channel-plugin-meaning')).toHaveText(t('tr', 'ui.channel.plugin.off'));
    await expect(page.getByTestId('channel-plugin-version')).toHaveCount(0);
    const mcp = page.getByTestId('channel-mcp');
    await expect(mcp).toHaveAttribute('data-state', 'off');
    await expect(page.getByTestId('channel-mcp-meaning')).toHaveText(
      t('tr', 'ui.channel.mcp.off', { app: brand.name }),
    );

    // Level 1 first; then the way up is offered.
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('connection-up-note')).toBeVisible();
    await expect(page.getByTestId('contract-need-level2')).toBeVisible();
    await page.getByTestId('connection-up').click();
    const wizard = page.getByTestId('wizard-setup');
    await expect(wizard).toHaveAttribute('data-level', '2');
    await expect(wizard.getByTestId('wizard-statusline')).toHaveCount(0);
    const planned = page.waitForResponse((r) => r.url().includes('/setup/plan') && r.request().method() === 'POST');
    await page.getByTestId('wizard-plan').click();
    const planResponse = await planned;
    expect(planResponse.request().postDataJSON()).toMatchObject({ level: 2 });
    const planText = await planResponse.text();
    const plan = JSON.parse(planText) as { changes: Array<{ file: string; diff: string }> };
    const view = page.getByTestId('wizard-plan-view');
    await expect(view).toBeVisible();
    await expect(view.getByTestId('wizard-diff').first()).toBeVisible();
    // The key is hidden in every difference and note, on the page and in what the engine sent it.
    await expect(view).toContainText('«gizli»');
    expect(planText).not.toContain(token);
    expect(await page.locator('body').textContent()).not.toContain(token);
    // The entry's file, not written yet.
    const mcpFile = plan.changes.find((c) => c.diff.includes('«gizli»'))?.file ?? '';
    expect(mcpFile).not.toBe('');
    expect(existsSync(mcpFile) ? readFileSync(mcpFile, 'utf8') : '').not.toContain(token);

    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('wizard-done')).toContainText('Seviye 2 yazıldı.');
    await expect(page.getByTestId('level-2')).toHaveAttribute('aria-current', 'step');
    await expect(mcp).toHaveAttribute('data-state', 'on');
    // Written for real, key and all, while the page never showed it.
    expect(readFileSync(mcpFile, 'utf8')).toContain(token);
    expect(await page.locator('body').textContent()).not.toContain(token);
    await page.reload();
    await expect(page.getByTestId('connection-level2-on')).toBeVisible();
    await expect(page.getByTestId('connection-up')).toHaveCount(0);
    await expect(page.getByTestId('contract-need-level2')).toHaveCount(0);

    // Level 3 is offered next. Its plan is only shown and cancelled: this engine sees the real PATH,
    // so nothing here ever approves it.
    await expect(page.getByTestId('connection-up3-note')).toBeVisible();
    await page.getByTestId('connection-up3').click();
    const third = page.getByTestId('wizard-setup');
    await expect(third).toHaveAttribute('data-level', '3');
    await expect(third.getByTestId('wizard-statusline')).toHaveCount(0);
    const planned3 = page.waitForResponse((r) => r.url().includes('/setup/plan') && r.request().method() === 'POST');
    await page.getByTestId('wizard-plan').click();
    const plan3 = await planned3;
    expect(plan3.request().postDataJSON()).toMatchObject({ level: 3 });
    const text3 = await plan3.text();
    expect(text3).not.toContain(token);
    const shown3 = JSON.parse(text3) as { blocked?: unknown; commands?: Array<{ stdin?: string[] }> };
    expect(shown3.blocked).toBeUndefined();
    expect(shown3.commands?.[2]?.stdin).toEqual(['port', 'token']);
    await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
    // the values the configure command reads are named in words, never shown
    await expect(page.getByTestId('wizard-command-stdin')).toHaveText(
      'Komut satırında görünmeden verilir: port, bağlantı anahtarı',
    );
    expect(await page.locator('body').textContent()).not.toContain(token);
    await page.getByTestId('wizard-cancel').click();
    await expect(page.getByTestId('wizard-setup')).toHaveCount(0);
    await expect(page.getByTestId('connection-up3')).toBeVisible();

    // The contract section: the project is the only one; its difference first, nothing written yet.
    const contract = page.getByTestId('connection-contract');
    await expect(contract.getByTestId('contract-project')).toHaveValue(/.+/);
    await expect(contract.getByTestId('contract-root')).toContainText('kuyruk-sozlesme');
    const asked = page.waitForResponse((r) => r.url().includes('/contract/plan') && r.request().method() === 'POST');
    await contract.getByTestId('contract-add').click();
    const added = (await (await asked).json()) as { changes: Array<{ file: string; created: boolean }> };
    const file = added.changes[0]?.file ?? '';
    expect(added.changes[0]?.created).toBe(true);
    const heading = t('tr', 'contract.heading', { app: brand.name });
    await expect(contract.getByTestId('contract-diff')).toContainText(heading);
    await expect(contract.getByTestId('contract-summary')).toBeVisible();
    expect(existsSync(file)).toBe(false);
    await contract.getByTestId('contract-apply').click();
    await expect(contract.getByTestId('contract-done')).toContainText(t('tr', 'ui.contract.written'));
    expect(readFileSync(file, 'utf8')).toContain(heading);

    // Removed the same way; the file held nothing else, so it goes too.
    await contract.getByTestId('contract-again').click();
    await contract.getByTestId('contract-remove').click();
    await expect(contract.getByTestId('contract-plan-view').locator('pre .text-bad').first()).toBeVisible();
    expect(existsSync(file)).toBe(true);
    await contract.getByTestId('contract-apply').click();
    await expect(contract.getByTestId('contract-done')).toContainText(t('tr', 'ui.contract.removed'));
    await expect(contract.getByTestId('contract-done')).toContainText(t('tr', 'ui.contract.fileRemoved', { file }));
    expect(existsSync(file)).toBe(false);
  });
});
