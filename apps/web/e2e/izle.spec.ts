// group: U2U-IZLE
// A recorded flow played into a running engine shows up in the workshop while it plays (docs/17
// §10): the now card moves through its states, the feed matches the hand-written expectations,
// the attention strip asks for the user, the fuel card shows the measured tokens, the building puts
// the agent where it works and the guide says the same in words; voice and language change the
// words, not the facts.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { brand, t } from '@seyir/core';
import { callApi, pageToken } from './agent.ts';
import { expect, expectedFeed, flow, type Lang, mappedSession, projectCard, shownFeed, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';

/** The expected feed as the workshop shows it: a header per turn, oldest turn first. */
async function expectedShown(name: string, lang: Lang) {
  const expected = await expectedFeed(name, lang);
  return expected.feed.map((turn) => ({
    header: turn.prompt === null ? t(lang, 'narrator.turn.start') : `▸ “${turn.prompt}”`,
    lines: turn.lines,
  }));
}

async function openProject(page: Page, name: string): Promise<void> {
  await projectCard(page, name).click();
  await expect(page.getByTestId('workshop-page')).toBeVisible();
  // The pointer stays where the card was, now over the "şu an" line: a glossary word under it would
  // open its explanation, which is hover behaviour (dil.spec.ts), not the sentence read here.
  await page.mouse.move(0, 0);
}

/** Whether the agent's feet are inside the floor's picture: where the building draws it. */
async function standsOn(page: Page, floor: string): Promise<boolean> {
  const agent = await page.getByTestId('building-agent').boundingBox();
  const row = await page.getByTestId(`floor-${floor}`).boundingBox();
  if (!agent || !row) return false;
  const feet = agent.y + agent.height;
  return feet > row.y && feet <= row.y + row.height + 1 && agent.x >= row.x && agent.x <= row.x + row.width;
}

/** Every distinct sentence the now card showed until `done` settles. */
async function watchNow(page: Page, done: Promise<unknown>): Promise<string[]> {
  const seen: string[] = [];
  let over = false;
  void done.finally(() => {
    over = true;
  });
  while (!over) {
    const text = await page
      .getByTestId('now-text')
      .textContent({ timeout: 500 })
      .catch(() => null);
    const value = text?.trim();
    if (value && seen[seen.length - 1] !== value) seen.push(value);
    await page.waitForTimeout(80);
  }
  return seen;
}

test.describe('[U2U-IZLE] the workshop follows a recorded flow', () => {
  test('a failing build and its fix: states, feed and fuel as expected; a short turn asks for nothing', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    const playing = engine.replay(flow('hata-duzeltme'), 4);
    await openProject(page, 'notes');
    const seen = await watchNow(page, playing);
    expect((await playing).code).toBe(0);

    // The card moved: some work was shown live before the turn ended on the user's move.
    expect(seen.length, `now card showed: ${seen.join(' → ')}`).toBeGreaterThan(1);
    expect(seen).toContain('Projeyi derliyor');
    await expect(page.getByTestId('now-text')).toHaveText(t('tr', 'narrator.state.waiting-user'));

    await expect.poll(() => shownFeed(page)).toEqual(await expectedShown('hata-duzeltme', 'tr'));
    const failed = page.getByTestId('feed-line').filter({ hasText: 'Komut hata verdi' });
    await expect(failed).toHaveAttribute('data-tone', 'bad');

    // U-02 is for turns longer than a minute (docs/09 §5); this one was short, so the strip stays away.
    await expect(page.getByTestId('attention-strip')).toHaveCount(0);

    // The fuel is the side column's third tab (decision 0037).
    await page.getByTestId('workshop-tab-fuel').click();
    await expect(page.getByTestId('fuel-tokens')).toHaveText('6.650 belirteç');
    await expect(page.getByTestId('fuel-cost')).toContainText('0,05');
  });

  test('a permission wait raises the alert while it lasts; the end closes it and leaves a summary', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    const playing = engine.replay(flow('alt-ajan-izin'), 4);
    await openProject(page, 'shop');

    const wait = page.getByTestId('attention-strip').getByTestId('alert-U-01');
    await expect(wait).toContainText('İznini bekliyor');
    await expect(page.getByTestId('now-text')).toHaveText(t('tr', 'narrator.state.waiting-permission'));
    expect((await playing).code).toBe(0);

    await expect(page.getByTestId('attention-strip')).toHaveCount(0);
    await expect(page.getByTestId('now-ended')).toBeVisible();
    // No other session is open in the project: the page says this one ended, with no link.
    await expect(page.getByTestId('workshop-ended')).toHaveText('Bu oturum bitti.');
    await expect(page.getByTestId('workshop-open-session')).toHaveCount(0);
    const expected = await expectedFeed('alt-ajan-izin', 'tr');
    const summary = page.getByTestId('now-last-summary');
    await expect(summary).toContainText(/Bu oturumda \(.+ etkin çalışma, 1 tur\):/);
    // Durations shrink with the replay speed; counts and money do not.
    await expect(summary).toContainText(expected.summary.lines[0] ?? '');
    await expect.poll(() => shownFeed(page)).toEqual(await expectedShown('alt-ajan-izin', 'tr'));
  });

  test('the expert voice and English change the words, not the facts', async ({ page, engine, signIn }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(flow('hata-duzeltme'), 1000)).code).toBe(0);
    await openProject(page, 'notes');
    await expect.poll(() => shownFeed(page)).toEqual(await expectedShown('hata-duzeltme', 'tr'));
    await expect(page.getByTestId('events-drawer')).toHaveCount(0);
    await expect(page.getByTestId('feed-detail').first()).toBeVisible();

    await page.getByTestId('voice-expert').click();
    // The expert voice adds what each line was about: the model, the command, the error, the file
    // (T10, A3 audit). Written by hand from the flow's hooks.
    await expect
      .poll(() => shownFeed(page))
      .toEqual([
        { header: t('tr', 'narrator.turn.start'), lines: ['Oturum başladı · claude-sonnet-5-5'] },
        {
          header: '▸ “The build fails, please fix it”',
          lines: [
            'Projeyi derliyor · npm run build',
            "Komut hata verdi (çıkış kodu 2) · Exit code 2\nsrc/note.ts(14,7): error TS2322: Type 'string' is not assignable to type 'number'.",
            'Kodu okuyor · note.ts',
            'Kod yazıyor · note.ts',
            'Projeyi derliyor · npm run build',
            'Bu turu bitirdi, sıra sende',
          ],
        },
      ]);
    // Asked while the feed's lines are on screen, so the missing buttons are missing from real lines.
    await expect(page.getByTestId('feed-detail')).toHaveCount(0);
    await expect(page.getByTestId('events-drawer')).toBeVisible();
    // The agent measured this cost itself: no table date to name.
    await page.getByTestId('workshop-tab-fuel').click();
    await expect(page.getByTestId('fuel-list')).toHaveText('(liste fiyatı)');
    await expect(page.getByTestId('fuel-kinds')).toBeVisible();
    await page.getByTestId('events-toggle').click();
    await expect(page.getByTestId('events-list').locator('li').first()).toBeVisible();

    await page.getByTestId('voice-simple').click();
    await page.getByTestId('lang-en').click();
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    await expect(page.getByTestId('fuel-tokens')).toHaveText('6,650 tokens');
    await page.getByTestId('workshop-tab-feed').click();
    await expect.poll(() => shownFeed(page)).toEqual(await expectedShown('hata-duzeltme', 'en'));
    await expect(page.getByTestId('now-text')).toHaveText(t('en', 'narrator.state.waiting-user'));
  });

  test('an ended session says so and leads to the session still open', async ({ page, engine, signIn }, info) => {
    const ENDED = '7d1e2f30-00e4-4a5b-8c6d-0000000000e4';
    const OPEN = '7d1e2f30-00e5-4a5b-8c6d-0000000000e5';
    const ended = new FlowWriter(ENDED, '/Users/demo/garden')
      .start()
      .prompt('Water the tests')
      .stop()
      .end()
      .write(info.outputPath('ended.jsonl'));
    const open = new FlowWriter(OPEN, '/Users/demo/garden', 1_795_176_100_000)
      .start()
      .prompt('Now the docs')
      .stop()
      .write(info.outputPath('open.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(ended, 1000)).code).toBe(0);
    expect((await engine.replay(open, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    await expect(page.getByTestId('workshop-page')).toHaveAttribute('data-session', OPEN);
    await expect(page.getByTestId('workshop-ended')).toHaveCount(0);

    // An ended session is reached from the history.
    await page.getByTestId('nav-history').click();
    await page.getByTestId(`history-open-${ENDED}`).click();
    await page.getByTestId('history-open-workshop').click();
    await expect(page.getByTestId('workshop-page')).toHaveAttribute('data-session', ENDED);
    await expect(page.getByTestId('workshop-ended')).toContainText('Bu oturum bitti.');
    await page.getByTestId('workshop-open-session').click();
    await expect(page.getByTestId('workshop-page')).toHaveAttribute('data-session', OPEN);
    await expect(page.getByTestId('workshop-ended')).toHaveCount(0);
  });

  test('the building puts the agent on the floor it worked on, sends it to the gate to ask, and the guide says the same', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // A project made here: one component, a package file, no tests and no README. So the frontend
    // floor stands, and the test and docs floors are scaffolded for KR-T2 and KR-B1 (docs/11 §3).
    const root = info.outputPath('shed');
    mkdirSync(path.join(root, 'src', 'components'), { recursive: true });
    writeFileSync(
      path.join(root, 'package.json'),
      `${JSON.stringify({ name: 'shed', version: '1.0.0', private: true, dependencies: { react: '18.3.1' } }, null, 2)}\n`,
    );
    writeFileSync(
      path.join(root, 'src', 'components', 'ToolCard.tsx'),
      'export function ToolCard({ name }: { name: string }) {\n  return <article>{name}</article>;\n}\n',
    );
    // With less motion the agent is simply where it belongs: no walk or ride to wait for.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await signIn({ lang: 'tr', voice: 'simple' });
    await mappedSession(engine, info, '7d1e2f30-0103-4a5b-8c6d-000000000103', { root });
    const SESSION = '7d1e2f30-0104-4a5b-8c6d-000000000104';
    const start = 1_795_176_100_000;
    const card = path.join(root, 'src', 'components', 'ToolCard.tsx');
    const work = new FlowWriter(SESSION, root, start)
      .start()
      .prompt('Show the tool name in bold')
      .statusLine({ five_hour: { usedPct: 62, resetsAt: Math.round((start + 2 * 3_600_000) / 1000) } })
      .call('Read', { file_path: card }, { response: { type: 'text' } })
      .call('Edit', { file_path: card, old_string: '{name}', new_string: '<b>{name}</b>' })
      .write(info.outputPath('work.jsonl'));
    expect((await engine.replay(work, 1000)).code).toBe(0);
    await openProject(page, 'shed');

    // The component it changed is on the frontend floor: the agent stands there, and the guide and
    // the floor's own name say so.
    const where = page.getByTestId('guide-agent-where');
    await expect(where).toHaveText('Arayüz katında', { timeout: 15_000 });
    await expect.poll(() => standsOn(page, 'frontend')).toBe(true);
    await expect(page.getByTestId('floor-frontend')).toHaveAccessibleName(/ajan burada/);
    await expect(page.getByTestId('floor-frontend')).not.toHaveAttribute('data-scaffold', 'true');

    // Pressed, the floor opens in a window of its own (decision 0043): the agent at work there, what
    // this session did on the floor (one read and one edit of the card, by the flow above), and the
    // way on to the map. Escape closes it and gives the keyboard back to the floor.
    await page.getByTestId('floor-frontend').click();
    const opened = page.getByTestId('floor-dialog');
    await expect(opened).toBeVisible();
    await expect(opened.getByTestId('floor-dialog-member')).toHaveCount(1);
    await expect(opened.getByTestId('floor-dialog-member')).toContainText('Ana ajan');
    await expect(opened.getByTestId('floor-dialog-counts')).toHaveText('okuma: 1 · yazma: 1');
    await expect(opened.getByTestId('floor-dialog-go')).toHaveText('Haritada aç');
    await expect(opened.getByTestId('floor-dialog-go')).toHaveAttribute('href', /frontend/);
    await page.keyboard.press('Escape');
    await expect(opened).toHaveCount(0);
    await expect(page.getByTestId('floor-frontend')).toBeFocused();
    // A floor nobody works on says so; a missing floor leads on to its gap.
    await page.getByTestId('floor-test').click();
    await expect(opened.getByTestId('floor-dialog-nobody')).toHaveText('Şu an bu katta kimse çalışmıyor.');
    await expect(opened.getByTestId('floor-dialog-go')).toHaveText('Eksiği gör');
    await opened.getByTestId('floor-dialog-close').click();
    await expect(opened).toHaveCount(0);

    // The live strip beside the building: the session's newest steps, newest on top.
    await expect(page.getByTestId('live-strip').getByTestId('live-line').first()).toBeVisible();

    // The missing floors: drawn under scaffolding, named so, and listed in the guide with a link to
    // their gap, top floor first.
    for (const [layer, gap] of [
      ['test', 'KR-T2'],
      ['docs', 'KR-B1'],
    ] as const) {
      await expect(page.getByTestId(`floor-${layer}`)).toHaveAttribute('data-scaffold', 'true');
      await expect(page.getByTestId(`floor-${layer}`)).toHaveAccessibleName(/eksik, iskele kurulu/);
      await expect(page.getByTestId(`guide-missing-${layer}`)).toHaveAttribute('href', new RegExp(`${gap}`));
    }
    // Each chip starts with its scaffold mark, hidden from screen readers.
    await expect(page.getByTestId('guide-missing').locator('a')).toHaveText([/Test$/, /Belge$/]);

    // The limit beside it is the status line's reading; the work left is unknown without a plan,
    // and the button opens the progress tab on the request.
    const limit = page.getByTestId('glance-limit');
    await expect(limit).toContainText('%62');
    await expect(limit.locator('[data-source]')).toHaveText('Ölçüm');
    const eta = page.getByTestId('glance-eta');
    await expect(eta.getByTestId('glance-eta-text')).toHaveText('Plan yok; kalan iş bilinmiyor.');
    await expect(eta.locator('[data-source]')).toHaveText('Bilinmiyor');
    await eta.getByTestId('glance-eta-go').click();
    await expect(page.getByTestId('progress-copy')).toBeFocused();

    // It asks to run a command: it goes down to the security gate in the lobby to wait.
    const ask = new FlowWriter(SESSION, root, start + 60_000, 2)
      .permission('Bash', { command: 'npm install', description: 'Install packages' })
      .write(info.outputPath('ask.jsonl'));
    expect((await engine.replay(ask, 1000)).code).toBe(0);
    await expect(where).toHaveText('güvenlikte, izin bekliyor');
    await expect.poll(() => standsOn(page, 'lobby')).toBe(true);
    await expect(page.getByTestId('floor-lobby')).toHaveAccessibleName(/ajan burada izin bekliyor/);
    await expect(page.getByTestId('building-bubble')).toHaveAttribute('data-bubble', 'permission');

    await page.getByTestId('lang-en').click();
    await expect(where).toHaveText('at security, waiting for permission');
    await expect(page.getByTestId('floor-lobby')).toHaveAccessibleName(/the agent waits here for permission/);
    await expect(page.getByTestId('guide-missing').locator('a')).toHaveText([/Tests$/, /Docs$/]);

    // Allowed, the command runs and the turn ends: the agent leaves the gate for the floor it last
    // worked on, which is still warm; the guide no longer says it waits.
    const answered = new FlowWriter(SESSION, root, start + 120_000, 3)
      .call('Bash', { command: 'npm install', description: 'Install packages' })
      .stop()
      .write(info.outputPath('answered.jsonl'));
    expect((await engine.replay(answered, 1000)).code).toBe(0);
    await expect(where).toHaveText('on Frontend');
    await expect.poll(() => standsOn(page, 'frontend')).toBe(true);
  });

  test('a cost from the price table says so and names the date of the table', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // The same flow without the agent's own cost: the engine prices the calls from its table
    // (T10, A3 audit). The table's date is the one the adapter ships (2026-11-20).
    interface OtlpLine {
      endpoint: string;
      body: {
        resourceLogs: Array<{ scopeLogs: Array<{ logRecords: Array<{ attributes: Array<{ key: string }> }> }> }>;
      };
    }
    const { readFile, writeFile } = await import('node:fs/promises');
    const lines = (await readFile(flow('hata-duzeltme'), 'utf8')).split('\n').filter((l) => l.trim() !== '');
    const priced = lines.map((l) => {
      const o = JSON.parse(l) as OtlpLine;
      if (o.endpoint !== '/ingest/otlp/v1/logs') return l;
      for (const r of o.body.resourceLogs.flatMap((rl) => rl.scopeLogs).flatMap((sl) => sl.logRecords)) {
        r.attributes = r.attributes.filter((a) => a.key !== 'cost_usd' && a.key !== 'cost_usd_micros');
      }
      return JSON.stringify(o);
    });
    const file = info.outputPath('priced.jsonl');
    await writeFile(file, `${priced.join('\n')}\n`);

    await signIn({ lang: 'tr', voice: 'expert' });
    expect((await engine.replay(file, 1000)).code).toBe(0);
    await openProject(page, 'notes');
    await page.getByTestId('workshop-tab-fuel').click();
    await expect(page.getByTestId('fuel-list')).toHaveText('(liste fiyatı, 20 Kasım 2026 tarihli tablo)');
    await expect(page.getByTestId('fuel-cost')).toContainText('~');
    // The pace over the last ten minutes, priced from the table too; its basis on hover. The flow
    // has limit windows, so a subscription: the hour is what it would cost without one.
    const pace = page.getByTestId('fuel-pace');
    await expect(pace).toHaveText(/^dakikada .+ belirteç · aboneliğin dışında olsaydı saatte ~.+ \$$/);
    await expect(pace.locator('[title]')).toHaveAttribute(
      'title',
      /^son 10 dk içindeki \d+ model çağrısına göre, etkin /,
    );
    // The limit is the account's, and the card says so.
    await expect(page.getByTestId('fuel-limit-all')).toHaveText(
      'Bu bilgisayardaki ve başka cihazlardaki bütün kullanımın dahil',
    );
    await page.getByTestId('lang-en').click();
    await expect(page.getByTestId('fuel-list')).toHaveText('(list price, table dated 20 November 2026)');
  });

  test('a risky command and a sensitive file reach the attention strip, most pressing first', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const file = new FlowWriter('7d1e2f30-00e2-4a5b-8c6d-0000000000e2', '/Users/demo/garden')
      .start()
      .prompt('Clean the build folder and check the settings')
      .call('Read', { file_path: '/Users/demo/garden/.env' }, { response: { type: 'text' } })
      .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
      .stop()
      .write(info.outputPath('alerts.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(file, 1000)).code).toBe(0);
    await openProject(page, 'garden');

    const strip = page.getByTestId('attention-strip');
    await expect(strip.getByTestId('alert-U-08')).toContainText('Riskli komut');
    await expect(strip.getByTestId('alert-U-09')).toContainText('Hassas bir dosyaya dokundu');
    const order = await strip
      .locator('[data-testid^="alert-U-"]')
      .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-testid')));
    expect(order).toEqual(['alert-U-08', 'alert-U-09']);
    await expect(page.getByTestId('alert-count')).toHaveText('2');

    await strip.getByTestId('alert-dismiss-U-08').click();
    await expect(strip.getByTestId('alert-U-08')).toHaveCount(0);
    await expect(page.getByTestId('alert-count')).toHaveText('1');
    // A dismissed alert stays dismissed after the page is opened again.
    await page.reload();
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-09')).toBeVisible();
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-08')).toHaveCount(0);
  });

  test('notifications: one per alert of a level the person keeps on, none while the page is in front', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // The browser's notifications are replaced by a counter (T9, A3 audit); the person has
    // allowed them and is in another window until the test says otherwise.
    await page.addInitScript(() => {
      const w = window as unknown as { __shown: unknown[]; __focused: boolean };
      w.__shown = [];
      w.__focused = false;
      class Counted {
        static permission = 'granted';
        static requestPermission = async () => 'granted';
        onclick: (() => void) | null = null;
        constructor(title: string, opts: NotificationOptions = {}) {
          w.__shown.push({ title, silent: opts.silent === true, tag: opts.tag ?? '' });
        }
        close() {}
      }
      Object.defineProperty(window, 'Notification', { value: Counted, configurable: true });
      document.hasFocus = () => w.__focused;
    });
    const shown = () =>
      page.evaluate(
        () => (window as unknown as { __shown: Array<{ title: string; silent: boolean; tag: string }> }).__shown,
      );
    const risky = (id: string, name: string) =>
      new FlowWriter(id, '/Users/demo/garden')
        .start()
        .prompt('Clean the build folder and check the settings')
        .call('Read', { file_path: '/Users/demo/garden/.env' }, { response: { type: 'text' } })
        .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
        .stop()
        .write(info.outputPath(name));
    await signIn({ lang: 'tr', voice: 'simple' });
    await expect(page.getByTestId('stream-live')).toBeVisible();

    // A risky command (attention) and a sensitive file (info): by default only the first notifies.
    const GARDEN = '7d1e2f30-00e2-4a5b-8c6d-0000000000e2';
    expect((await engine.replay(risky(GARDEN, 'one.jsonl'), 1000)).code).toBe(0);
    await expect.poll(async () => (await shown()).map((n) => n.tag)).toEqual([`${GARDEN}:U-08:1`]);
    expect((await shown())[0]).toMatchObject({ silent: false });
    expect((await shown())[0]?.title.startsWith('Riskli komut')).toBe(true);

    // A permission wait (urgent) notifies, with sound.
    expect((await engine.replay(flow('alt-ajan-izin'), 4)).code).toBe(0);
    await expect.poll(async () => (await shown()).filter((n) => n.tag.endsWith(':U-01:1')).length).toBe(1);
    expect((await shown()).find((n) => n.tag.endsWith(':U-01:1'))).toMatchObject({
      title: 'İznini bekliyor; ajanın penceresinden cevap ver',
      silent: false,
    });

    // With the page in front, the strip says it and no notification is shown.
    await page.evaluate(() => {
      (window as unknown as { __focused: boolean }).__focused = true;
    });
    const before = (await shown()).length;
    const LATER = '7d1e2f30-00e3-4a5b-8c6d-0000000000e3';
    expect((await engine.replay(risky(LATER, 'two.jsonl'), 1000)).code).toBe(0);
    await projectCard(page, 'garden').click();
    // Both garden sessions are open, each with its risky command.
    // The page's list was read as the second alert was raised: it must not lose it (live.ts).
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-08')).toHaveCount(2);
    expect(await shown()).toHaveLength(before);
    expect((await shown()).some((n) => n.tag.includes(':U-09:'))).toBe(false);
  });

  test("the usage limit's alert belongs to the account: every project shows it, one dismissal closes it", async ({
    page,
    engine,
    signIn,
  }, info) => {
    const start = 1_795_176_000_000;
    // The five-hour window is 86% used and resets three hours after the flow starts.
    const resetsAt = Math.round((start + 3 * 3_600_000) / 1000);
    const notes = new FlowWriter('7d1e2f30-00e5-4a5b-8c6d-0000000000e5', '/Users/demo/notes', start)
      .start()
      .prompt('Sort the notes')
      .stop()
      .write(info.outputPath('notes.jsonl'));
    const garden = new FlowWriter('7d1e2f30-00e4-4a5b-8c6d-0000000000e4', '/Users/demo/garden', start)
      .start()
      .prompt('Tidy the garden notes')
      .statusLine({ five_hour: { usedPct: 86, resetsAt } })
      .stop()
      .write(info.outputPath('garden.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(notes, 1000)).code).toBe(0);
    expect((await engine.replay(garden, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    const strip = page.getByTestId('attention-strip');
    await expect(strip.getByTestId('alert-U-04')).toContainText('5 saatlik sınır dolmak üzere');
    await expect(strip.getByTestId('alert-U-04')).toHaveAttribute('data-level', 'attention');
    // It belongs to no session: there is none to show.
    await expect(strip.getByTestId('alert-show-U-04')).toHaveCount(0);
    // One reading is too few for a time: the fuel card says so under the bar. Fuel is a tab of
    // the side column (decision 0037).
    await page.getByTestId('workshop-tab-fuel').click();
    await expect(page.getByTestId('limit-forecast-five_hour')).toHaveText('Tahmin için biraz daha çalışması gerekiyor');
    await expect(page.getByTestId('limit-five_hour')).toContainText('sıfırlanmaya');
    await page.getByTestId('lang-en').click();
    await expect(strip.getByTestId('alert-U-04')).toContainText('5-hour limit: nearly used up');

    await page.getByTestId('project-picker').selectOption({ label: 'notes' });
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-04')).toBeVisible();
    await page.getByTestId('attention-strip').getByTestId('alert-dismiss-U-04').click();
    await expect(page.getByTestId('attention-strip')).toHaveCount(0);
    await page.getByTestId('project-picker').selectOption({ label: 'garden' });
    await expect(page.getByTestId('workshop-page')).toBeVisible();
    await expect(page.getByTestId('alert-U-04')).toHaveCount(0);
  });

  test('notification settings: a sound per level and quiet hours, kept after a reload', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // Notifications are counted, allowed, and the person is in another window (as above).
    await page.addInitScript(() => {
      const w = window as unknown as { __shown: unknown[] };
      w.__shown = [];
      class Counted {
        static permission = 'granted';
        static requestPermission = async () => 'granted';
        onclick: (() => void) | null = null;
        constructor(title: string, opts: NotificationOptions = {}) {
          w.__shown.push({ title, silent: opts.silent === true, tag: opts.tag ?? '' });
        }
        close() {}
      }
      Object.defineProperty(window, 'Notification', { value: Counted, configurable: true });
      document.hasFocus = () => false;
    });
    const shown = () =>
      page.evaluate(() => (window as unknown as { __shown: Array<{ silent: boolean; tag: string }> }).__shown);
    const risky = (id: string, name: string) =>
      new FlowWriter(id, '/Users/demo/garden')
        .start()
        .prompt('Clean the build folder')
        .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
        .stop()
        .write(info.outputPath(name));
    // The page's clock stands at 23:30 in its own zone (Europe/Istanbul), whatever the time of the
    // run; timers still run (A4 audit, T8).
    await page.clock.setFixedTime(new Date('2026-11-21T23:30:00+03:00'));
    await signIn({ lang: 'tr', voice: 'simple' });
    await expect(page.getByTestId('stream-live')).toBeVisible();

    await page.getByTestId('alert-bell').click();
    const menu = page.getByTestId('alert-menu');
    await expect(menu.getByTestId('notify-sound-attention')).toBeChecked();
    // Information does not notify by default, so it has no sound to choose.
    await expect(menu.getByTestId('notify-sound-info')).toBeDisabled();
    await expect(menu.getByTestId('notify-quiet')).not.toBeChecked();
    await expect(menu.getByTestId('notify-quiet-from')).toBeDisabled();
    await expect(menu.getByTestId('notify-quiet-from')).toHaveValue('22:00');
    await expect(menu.getByTestId('notify-quiet-to')).toHaveValue('08:00');

    // Attention without sound, and quiet hours from 23:00 to 07:00: past midnight, 23:30 is in them.
    await menu.getByTestId('notify-sound-attention').uncheck();
    await menu.getByTestId('notify-quiet').check();
    await menu.getByTestId('notify-quiet-from').fill('23:00');
    await menu.getByTestId('notify-quiet-to').fill('07:00');
    await expect(menu).toContainText('Bu saatlerde bildirim de ses de yok');

    await page.reload();
    await page.getByTestId('alert-bell').click();
    await expect(menu.getByTestId('notify-sound-attention')).not.toBeChecked();
    await expect(menu.getByTestId('notify-quiet')).toBeChecked();
    await expect(menu.getByTestId('notify-quiet-from')).toHaveValue('23:00');
    await expect(menu.getByTestId('notify-quiet-to')).toHaveValue('07:00');

    // In quiet hours a risky command reaches the strip and notifies no one.
    await page.keyboard.press('Escape');
    await expect(menu).toHaveCount(0);
    const QUIET = '7d1e2f30-00e6-4a5b-8c6d-0000000000e6';
    expect((await engine.replay(risky(QUIET, 'quiet.jsonl'), 1000)).code).toBe(0);
    await page.getByTestId('project-picker').selectOption({ label: 'garden' });
    await expect(page.getByTestId('attention-strip').getByTestId('alert-U-08')).toBeVisible();

    // Quiet hours off: the next one notifies, without sound. It is the only one shown, so the
    // first, which came before it, never notified.
    await page.getByTestId('alert-bell').click();
    await menu.getByTestId('notify-quiet').uncheck();
    const LATER = '7d1e2f30-00e7-4a5b-8c6d-0000000000e7';
    expect((await engine.replay(risky(LATER, 'later.jsonl'), 1000)).code).toBe(0);
    await expect.poll(async () => (await shown()).map((n) => n.tag)).toEqual([`${LATER}:U-08:1`]);
    expect((await shown())[0]).toMatchObject({ silent: true });
  });

  test('the progress card counts the to-do list, says the time left with its basis and follows each step', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const SESSION = '7d1e2f30-00e6-4a5b-8c6d-0000000000e6';
    const start = 1_795_176_000_000;
    const run = { command: 'npm test' };
    const first = new FlowWriter(SESSION, '/Users/demo/garden', start)
      .start()
      .prompt('Plant the beds')
      .task('1', 'Dig the beds')
      .task('2', 'Sow the seeds')
      .task('3', 'Water the rows')
      .task('4', 'Write the log')
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('1', 'Dig the beds')
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('2', 'Sow the seeds')
      .write(info.outputPath('first.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(first, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    await page.getByTestId('workshop-tab-progress').click();
    const card = page.getByTestId('progress-card');
    // Two of four items done, none at work: half the weight.
    await expect(card.getByTestId('progress-steps')).toHaveText('2 / 4 adım · %50');
    // Played a thousand times faster, each finished item took a fraction of a second.
    await expect(card.getByTestId('progress-forecast')).toHaveText('Kalan: bir dakikadan az');
    await expect(card.getByTestId('progress-basis')).toHaveText('(etkin çalışma; kaba tahmin, biten 2 adıma göre)');
    // What "active work" leaves out is on hover (docs/09 §1.4).
    await expect(card.getByTestId('progress-basis')).toHaveAttribute(
      'title',
      'Etkin çalışma: ajanın gerçekten çalıştığı süre; senin onayını ya da cevabını beklediği süre sayılmaz.',
    );
    await expect(card.getByTestId('progress-source')).toHaveText('Kaynak: görev listesi');
    const steps = card.getByTestId('progress-step');
    await expect(steps).toHaveText(['Dig the beds', 'Sow the seeds', 'Water the rows', 'Write the log']);
    expect(await steps.evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))).toEqual([
      'done',
      'done',
      'pending',
      'pending',
    ]);
    await expect(card.getByRole('img', { name: 'bitti' })).toHaveCount(2);
    await expect(card.getByTestId('progress-more')).toHaveCount(0);

    // The third item is done while the page is open: the stream brings the plan.
    const second = new FlowWriter(SESSION, '/Users/demo/garden', start + 600_000, 2)
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('3', 'Water the rows')
      .write(info.outputPath('second.jsonl'));
    expect((await engine.replay(second, 1000)).code).toBe(0);
    await expect(card.getByTestId('progress-steps')).toHaveText('3 / 4 adım · %75');
    await expect(card.getByTestId('progress-basis')).toHaveText('(etkin çalışma; kaba tahmin, biten 3 adıma göre)');
    await expect(card.getByRole('img', { name: 'bitti' })).toHaveCount(3);

    await page.getByTestId('lang-en').click();
    await expect(card.getByTestId('progress-steps')).toHaveText('3 / 4 steps · 75%');
    await expect(card.getByTestId('progress-forecast')).toHaveText('Left: under a minute');
    await expect(card.getByTestId('progress-source')).toHaveText('From: the task list');
  });

  test('without a plan the card says what to ask the agent, and copies the request', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // The page's clipboard is a stand-in: the test must not write to the computer's own.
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
    const notes = new FlowWriter('7d1e2f30-00e7-4a5b-8c6d-0000000000e7', '/Users/demo/notes')
      .start()
      .prompt('Sort the notes')
      .stop()
      .write(info.outputPath('notes.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(notes, 1000)).code).toBe(0);
    await openProject(page, 'notes');
    await page.getByTestId('workshop-tab-progress').click();
    const card = page.getByTestId('progress-card');
    await expect(card.getByTestId('progress-empty')).toContainText('Plan yok. Ajandan plan çıkarmasını iste');
    const request = t('tr', 'ui.progress.request');
    await expect(card.getByTestId('progress-request')).toHaveText(request);
    await expect(card.getByTestId('progress-copied')).toHaveText('');
    await card.getByTestId('progress-copy').click();
    await expect(card.getByTestId('progress-copied')).toHaveText('Kopyalandı; ajanın penceresine yapıştır');
    expect(await page.evaluate(() => (window as unknown as { __copied: string[] }).__copied)).toEqual([request]);
    // The confirmation goes away again.
    await expect(card.getByTestId('progress-copied')).toHaveText('', { timeout: 8000 });
    await page.getByTestId('lang-en').click();
    await expect(card.getByTestId('progress-copy')).toHaveText('Copy the request');
  });

  test('where the page may not copy, it says so and the request stays to select', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // A stand-in clipboard that refuses, as a browser does without the permission.
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'clipboard', {
        configurable: true,
        value: { writeText: () => Promise.reject(new Error('not allowed')) },
      });
    });
    const notes = new FlowWriter('7d1e2f30-00e9-4a5b-8c6d-0000000000e9', '/Users/demo/notes')
      .start()
      .prompt('Sort the notes')
      .stop()
      .write(info.outputPath('notes.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(notes, 1000)).code).toBe(0);
    await openProject(page, 'notes');
    await page.getByTestId('workshop-tab-progress').click();
    const card = page.getByTestId('progress-card');
    await card.getByTestId('progress-copy').click();
    await expect(card.getByTestId('progress-copied')).toHaveText('Kopyalanamadı; metni seçip kendin kopyala');
    await expect(card.getByTestId('progress-request')).toHaveText(t('tr', 'ui.progress.request'));
  });

  test('a plan from plan mode lists its steps, says why no time is given and what to ask', async ({
    page,
    engine,
    signIn,
  }, info) => {
    // The person accepted a two-step plan in plan mode; nothing says which step is done (docs/09 §3.3).
    const planned = new FlowWriter('7d1e2f30-00ea-4a5b-8c6d-0000000000ea', '/Users/demo/garden')
      .start()
      .prompt('Plan the garden')
      .call('ExitPlanMode', { plan: '1. Dig the beds\n2. Sow the seeds' })
      .stop()
      .write(info.outputPath('planned.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(planned, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    await page.getByTestId('workshop-tab-progress').click();
    const card = page.getByTestId('progress-card');
    await expect(card.getByTestId('progress-forecast')).toHaveText(
      'Bu planda hangi adımın bittiği görünmüyor; süre tahmini veremem',
    );
    // Listed, not followed: no count or bar, and no state on the steps.
    await expect(card.getByTestId('progress-steps')).toHaveCount(0);
    const steps = card.getByTestId('progress-step');
    // Each is marked with a dash, not a state icon.
    await expect(steps).toHaveCount(2);
    await expect(steps).toContainText(['Dig the beds', 'Sow the seeds']);
    await expect(steps.getByRole('img')).toHaveCount(0);
    expect(await steps.evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))).toEqual([
      'listed',
      'listed',
    ]);
    // What to ask so the steps can be followed, ready to copy.
    await expect(card.getByTestId('progress-request')).toHaveText(t('tr', 'ui.forecast.untrackedAsk'));
    await expect(card.getByTestId('progress-copy')).toBeVisible();
    await expect(card.getByTestId('progress-source')).toHaveText('Kaynak: plan modu');
    await page.getByTestId('lang-en').click();
    await expect(card.getByTestId('progress-forecast')).toHaveText(
      'This plan does not show which steps are done, so I cannot estimate the time',
    );
  });

  test('History says how well the forecasts held: a step forecast settles once its task is done', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const SESSION = '7d1e2f30-00e8-4a5b-8c6d-0000000000e8';
    const start = 1_795_176_000_000;
    const run = { command: 'npm test' };
    const first = new FlowWriter(SESSION, '/Users/demo/garden', start)
      .start()
      .prompt('Plant the beds')
      .task('1', 'Dig the beds')
      .task('2', 'Sow the seeds')
      .task('3', 'Water the rows')
      .task('4', 'Write the log')
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('1', 'Dig the beds')
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('2', 'Sow the seeds')
      .write(info.outputPath('first.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(first, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    await page.getByTestId('workshop-tab-progress').click();
    const card = page.getByTestId('progress-card');
    // Worked out with two items done, the plan forecasts the third and keeps that forecast.
    await expect(card.getByTestId('progress-steps')).toHaveText('2 / 4 adım · %50');
    const second = new FlowWriter(SESSION, '/Users/demo/garden', start + 600_000, 2)
      .call('Bash', run, { tookMs: 60_000 })
      .taskDone('3', 'Water the rows')
      .write(info.outputPath('second.jsonl'));
    expect((await engine.replay(second, 1000)).code).toBe(0);
    await expect(card.getByTestId('progress-steps')).toHaveText('3 / 4 adım · %75');

    await page.getByTestId('nav-history').click();
    const accuracy = page.getByTestId('history-accuracy');
    // One forecast has an outcome; a share is given from five on. No limit reading came in.
    const steps = accuracy.getByTestId('accuracy-steps');
    await expect(steps).toHaveText('Sonucu belli tahmin: 1; ölçüm 5 tahminde başlar');
    await expect(steps).toHaveAttribute('title', `${t('tr', 'ui.accuracy.howSteps')} ${t('tr', 'ui.accuracy.how')}`);
    await expect(accuracy.getByTestId('accuracy-limits')).toHaveText('Sonucu belli olan tahmin henüz yok');
    await expect(accuracy.getByTestId('accuracy-steps-narrow')).toHaveCount(0);

    await page.getByTestId('lang-en').click();
    await expect(accuracy).toContainText('How well my forecasts held');
    await expect(steps).toHaveText('Forecasts with an outcome: 1; measuring starts at 5');
    await expect(accuracy.getByTestId('accuracy-limits')).toHaveText('No forecast has an outcome yet');
  });

  test('a risky command is allowed for its session, and a budget stop is passed this once', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const SESSION = '7d1e2f30-00f1-4a5b-8c6d-0000000000f1';
    const start = 1_795_176_000_000;
    const resetsAt = Math.round((start + 3 * 3_600_000) / 1000);
    await signIn({ lang: 'tr', voice: 'simple' });
    const token = await pageToken(page);
    // A stop threshold at half the five-hour window, set before the session comes.
    const set = await fetch(`${engine.url}/api/v1/settings`, {
      method: 'PATCH',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        budget: { thresholds: [{ id: 'window-1', kind: 'windowPct', limit: 50, action: 'stop', window: 'five_hour' }] },
      }),
    });
    expect(set.ok).toBe(true);
    const file = new FlowWriter(SESSION, '/Users/demo/garden', start)
      .start()
      .prompt('Clean the build folder')
      .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
      .statusLine({ five_hour: { usedPct: 55, resetsAt } })
      .stop()
      .write(info.outputPath('allow.jsonl'));
    expect((await engine.replay(file, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    const strip = page.getByTestId('attention-strip');

    // The budget: 55% of the window against a limit of 50 stops the next prompt, until passed once.
    const budget = strip.getByTestId('alert-U-12');
    await expect(budget).toBeVisible();
    // The alert names the threshold and that it is a stop threshold, which only the guard hook enforces.
    await expect(budget).toContainText(
      'Durdurma eşiği doldu (5 saatlik sınır); koruma kancası kuruluysa sonraki istek durur',
    );
    const status = async () =>
      (await callApi(engine, token, 'GET', `/budget?session=${SESSION}`)).json as {
        blocking: boolean;
        items: Array<{ thresholdId: string; effectiveLimit: number; pct: number }>;
      };
    expect((await status()).blocking).toBe(true);
    await budget.getByTestId('alert-continue-U-12').click();
    await expect(budget.getByTestId('alert-continue-question')).toHaveText(
      "Bu oturumun sınırı, ilk sınırın %20'si kadar yükselir; sonra isteğini yeniden gönder. Yükselen sınır da dolarsa sonraki istek yine durur; gerekirse yeniden basabilirsin.",
    );
    const continued = page.waitForRequest((r) => r.url().endsWith('/api/v1/budget/continue') && r.method() === 'POST');
    await budget.getByTestId('alert-continue-confirm').click();
    expect((await continued).postDataJSON()).toEqual({ sessionId: SESSION });
    await expect(budget.getByTestId('alert-continue-done')).toHaveText(
      'Tamam: bu oturumun sınırı yükseltildi. İsteğini yeniden gönderebilirsin.',
    );
    // A fifth of 50 more: 60, and 55 of 60 is 91%: the next prompt goes.
    const after = await status();
    expect(after.blocking).toBe(false);
    expect(after.items.find((i) => i.thresholdId === 'window-1')).toMatchObject({ effectiveLimit: 60, pct: 91 });

    // The risky command: asked first, cancelled, asked again and allowed for this session only.
    const risky = strip.getByTestId('alert-U-08');
    await risky.getByTestId('alert-allow-U-08').click();
    await expect(risky.getByTestId('alert-allow-question')).toHaveText(
      'Bu oturumda aynı adım için bu kural bir daha uyarmaz, sormaz ve durdurmaz. Claude Code yine kendi izin ayarlarına uyar.',
    );
    await risky.getByTestId('alert-allow-cancel').click();
    await expect(risky.getByTestId('alert-allow-question')).toHaveCount(0);
    await risky.getByTestId('alert-allow-U-08').click();
    const allowed = page.waitForRequest((r) => r.url().endsWith('/api/v1/guard/allow') && r.method() === 'POST');
    await risky.getByTestId('alert-allow-confirm').click();
    expect((await allowed).postDataJSON()).toEqual({ sessionId: SESSION, rule: 'E-01', target: 'rm -rf build' });
    await expect(risky.getByTestId('alert-allow-done')).toHaveText('Tamam: bu oturumda bu adım için kural susturuldu.');
    const guard = (await callApi(engine, token, 'GET', '/guard')).json as {
      allowed: Array<{ sessionId: string; rule: string; target: string }>;
    };
    expect(guard.allowed.map((a) => ({ sessionId: a.sessionId, rule: a.rule, target: a.target }))).toEqual([
      { sessionId: SESSION, rule: 'E-01', target: 'rm -rf build' },
    ]);
  });

  test('reports download with the token in a header; without the expert detail they name no command', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const SESSION = '7d1e2f30-00f2-4a5b-8c6d-0000000000f2';
    const file = new FlowWriter(SESSION, '/Users/demo/garden')
      .start()
      .prompt('Clean the build folder')
      .call('Bash', { command: 'rm -rf build', description: 'Remove the build folder' })
      .stop()
      .write(info.outputPath('report.jsonl'));
    await signIn({ lang: 'tr', voice: 'simple' });
    expect((await engine.replay(file, 1000)).code).toBe(0);
    await openProject(page, 'garden');
    const token = await pageToken(page);
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.getByTestId('nav-history').click();
    const card = page.getByTestId('history-reports');
    await expect(card.getByTestId('report-expert')).not.toBeChecked();

    const asked = page.waitForRequest((r) => r.url().endsWith('/reports') && r.method() === 'POST');
    const downloading = page.waitForEvent('download');
    await card.getByTestId('report-session-md').click();
    const req = await asked;
    expect(req.postDataJSON()).toEqual({
      kind: 'session',
      format: 'md',
      expert: false,
      lang: 'tr',
      sessionId: SESSION,
    });
    expect(req.headers().authorization).toBe(`Bearer ${token}`);
    const md = await downloading;
    expect(md.suggestedFilename()).toMatch(/^[a-z0-9][a-z0-9-]{0,99}\.md$/);
    const mdText = readFileSync(await md.path(), 'utf8');
    expect(mdText.length).toBeGreaterThan(0);
    expect(mdText).not.toContain(token);
    expect(mdText).not.toContain('rm -rf build');
    await expect(card.getByTestId('report-status')).toHaveText(`İndirildi: ${md.suggestedFilename()}`);

    // The project report comes as one HTML file; it names no command either.
    const downloadingHtml = page.waitForEvent('download');
    await card.getByTestId('report-project-html').click();
    const html = await downloadingHtml;
    expect(html.suggestedFilename()).toMatch(/^[a-z0-9][a-z0-9-]{0,99}\.html$/);
    const htmlText = readFileSync(await html.path(), 'utf8');
    expect(htmlText).not.toContain(token);
    expect(htmlText).not.toContain('rm -rf build');

    // A reply of the wrong type is not saved, and the page says so in words.
    await page.route('**/api/v1/reports', (route) =>
      route.fulfill({ status: 200, contentType: 'text/plain', body: 'not a report' }),
    );
    await card.getByTestId('report-day-md').click();
    await expect(card.getByTestId('report-error')).toHaveText('Gelen dosya beklenen türde değil; indirilmedi.');
    await page.unroute('**/api/v1/reports');
    // The token was never in an address.
    expect(urls.filter((u) => u.includes(token))).toEqual([]);
  });

  test('the records export as one file with the token in a header; deleting is named only in the expert voice', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const SESSION = '7d1e2f30-00f2-4a5b-8c6d-0000000000f3';
    const file = new FlowWriter(SESSION, '/Users/demo/orchard')
      .start()
      .prompt('List the files')
      .stop()
      .write(info.outputPath('data.jsonl'));
    await signIn({ lang: 'en', voice: 'simple' });
    expect((await engine.replay(file, 1000)).code).toBe(0);
    await expect(projectCard(page, 'orchard')).toBeVisible();
    const token = await pageToken(page);
    const urls: string[] = [];
    page.on('request', (r) => urls.push(r.url()));
    await page.evaluate(() => {
      location.hash = '#/baglanti';
    });
    const card = page.getByTestId('data-card');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('data-delete-how')).toHaveCount(0);

    const asked = page.waitForRequest((r) => r.url().endsWith('/api/v1/data/export') && r.method() === 'POST');
    const downloading = page.waitForEvent('download');
    await card.getByTestId('data-export').click();
    const req = await asked;
    expect(req.postDataJSON()).toEqual({});
    expect(req.headers().authorization).toBe(`Bearer ${token}`);
    const got = await downloading;
    expect(got.suggestedFilename()).toMatch(/^[a-z]+-data-\d{4}-\d{2}-\d{2}\.json$/);
    const text = readFileSync(await got.path(), 'utf8');
    const body = JSON.parse(text) as { format: number; projects: { name: string }[]; sessions: unknown[] };
    expect(body.format).toBe(1);
    expect(body.projects.map((p) => p.name)).toEqual(['orchard']);
    expect(body.sessions).toHaveLength(1);
    expect(text).not.toContain(token);
    await expect(card.getByTestId('data-export-done')).toHaveText(`File ready: ${got.suggestedFilename()}`);
    expect(urls.filter((u) => u.includes(token))).toEqual([]);

    await page.getByTestId('voice-expert').click();
    await expect(card.getByTestId('data-delete-how')).toHaveText(
      `To delete, stop ${brand.name} first (${brand.cli} stop), then type ${brand.cli} data delete; add --project <folder> for one project.`,
    );
  });
});
