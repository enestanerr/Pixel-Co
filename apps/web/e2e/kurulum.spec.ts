// group: U2U-KURULUM
// The first run and the level 1 wizard (docs/17 §6, docs/06 §7): the change to the agent's
// settings is shown before anything is written, nothing is written without the approve button,
// the user's own settings stay, the wizard then waits for the agent's first event (step 6, "test"),
// and the connection comes off in one step. The settings file is in the test's temporary agent
// folder; the real one is never touched.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { callApi, pageToken } from './agent.ts';
import { expect, flow, takeErrors, test } from './fixtures.ts';

const OWN = { theme: 'dark', permissions: { allow: ['Bash(npm test)'] } };

const settingsText = (dir: string): string => readFileSync(path.join(dir, 'settings.json'), 'utf8');
const settings = (dir: string): Record<string, unknown> => JSON.parse(settingsText(dir)) as Record<string, unknown>;

/** Every hook in the settings that sends to this engine. */
function ourHooks(engine: { agentDir: string; port: number }): string[] {
  const hooks = (settings(engine.agentDir).hooks ?? {}) as Record<string, Array<{ hooks?: Array<{ url?: string }> }>>;
  return Object.values(hooks)
    .flat()
    .flatMap((group) => group.hooks ?? [])
    .map((h) => h.url ?? '')
    .filter((url) => url.startsWith(`http://127.0.0.1:${engine.port}/`));
}

/** The guard's hooks in the settings: the ones that ask this engine before a tool runs or a prompt goes. */
function guardHooks(engine: { agentDir: string; port: number }): string[] {
  return ourHooks(engine)
    .filter((url) => url.startsWith(`http://127.0.0.1:${engine.port}/guard/`))
    .sort();
}

async function openConnection(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/baglanti';
  });
  await expect(page.getByTestId('connection-page')).toBeVisible();
}

test.use({ agentSettings: OWN });

test.describe('[U2U-KURULUM] first run and the connection wizard', () => {
  test('first run: voice, history, live watching shown before it is written, then the demo offer', async ({
    page,
    engine,
    signIn,
  }) => {
    const before = settingsText(engine.agentDir);
    await signIn({ firstRun: true });
    await expect(page.getByTestId('first-step')).toHaveText('Adım 1 / 4');
    await page.getByTestId('first-lang-tr').click();
    await page.getByTestId('first-simple').click();

    await expect(page.getByTestId('first-step')).toHaveText('Adım 2 / 4');
    await expect(page.getByTestId('first-import-result')).toHaveText('Bulunan: 0 proje, 0 oturum');
    await page.getByTestId('first-import-next').click();

    await expect(page.getByTestId('first-step')).toHaveText('Adım 3 / 4');
    await page.getByTestId('first-live-yes').click();
    await page.getByTestId('wizard-statusline').check();
    await page.getByTestId('wizard-plan').click();
    const view = page.getByTestId('wizard-plan-view');
    await expect(view).toBeVisible();
    await expect(view.locator('pre')).toContainText('"hooks"');
    await expect(view.locator('pre')).toContainText('"statusLine"');
    // Shown, not written.
    expect(settingsText(engine.agentDir)).toBe(before);

    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('wizard-done')).toContainText('Ayarlar yazıldı.');
    await expect(page.getByTestId('wizard-done')).toContainText('Önceki hâli:');
    // Written is not yet connected: the wizard waits for the first event.
    await expect(page.getByTestId('wizard-check')).toContainText('İlk olayı bekliyorum.');
    const after = settings(engine.agentDir);
    expect(after.theme).toBe('dark');
    expect(after.permissions).toEqual(OWN.permissions);
    expect(ourHooks(engine).length).toBeGreaterThan(0);
    expect(after.statusLine).toBeDefined();

    await page.getByTestId('first-live-next').click();
    await expect(page.getByTestId('first-step')).toHaveText('Adım 4 / 4');
    // No session was found, so the recorded demo is offered; it can be skipped.
    await expect(page.getByTestId('first-demo')).toBeVisible();
    await page.getByTestId('first-finish').click();
    await expect(page.getByTestId('projects-empty')).toBeVisible();

    // The first run is over: signing in again lands on the projects.
    await page.goto(await engine.link());
    await expect(page.getByTestId('projects-page')).toBeVisible();
  });

  test('the first run plays the demo when asked, and the demo session reaches the workshop', async ({
    page,
    signIn,
  }) => {
    await signIn({ firstRun: true, lang: 'tr' });
    await page.getByTestId('first-simple').click();
    await page.getByTestId('first-import-next').click();
    await page.getByTestId('first-live-later').click();
    await page.getByTestId('first-demo').click();
    await expect(page.getByTestId('workshop-page')).toBeVisible();
    await expect(page.getByTestId('feed-line').first()).toBeVisible();
  });

  test('nothing is written without approval, and a file changed meanwhile is not overwritten', async ({
    page,
    engine,
    signIn,
    pageErrors,
  }) => {
    const file = path.join(engine.agentDir, 'settings.json');
    const before = settingsText(engine.agentDir);
    await signIn({ lang: 'tr' });
    await openConnection(page);
    // The desktop app's update card needs its bridge: a browser has none, so no card (A13.4).
    await expect(page.getByTestId('desktop-updates')).toHaveCount(0);
    await expect(page.getByTestId('level-0')).toHaveAttribute('aria-current', 'step');

    await page.getByTestId('wizard-plan').click();
    await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
    await page.getByTestId('wizard-cancel').click();
    await expect(page.getByTestId('wizard-plan-view')).toHaveCount(0);
    expect(settingsText(engine.agentDir)).toBe(before);

    await page.getByTestId('wizard-plan').click();
    await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
    const { writeFileSync } = await import('node:fs');
    const edited = `${JSON.stringify({ ...OWN, model: 'opus' }, null, 2)}\n`;
    writeFileSync(file, edited);
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('wizard-failed')).toContainText(
      'Dosya bu arada değişti; değişikliği yeniden hazırla.',
    );
    expect(settingsText(engine.agentDir)).toBe(edited);
    // The refused write is logged by the browser as a failed request; that one is provoked here.
    expect(takeErrors(pageErrors, /status of 409/)).toBe(1);

    await page.getByTestId('wizard-retry').click();
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    expect(settings(engine.agentDir).model).toBe('opus');
  });

  test('after writing, the wizard waits for the first event and then says it is connected', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr' });
    await openConnection(page);
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    // The wizard gave way to the connected card; the check stays in view.
    await expect(page.getByTestId('wizard-check')).toContainText('yeni bir oturum aç');
    await expect(page.getByTestId('wizard-check-ok')).toHaveCount(0);

    const run = await engine.replay(flow('hata-duzeltme'), 50);
    expect(run.code).toBe(0);
    await expect(page.getByTestId('wizard-check-ok')).toHaveText('Bağlandı: Claude Code ilk olayı gönderdi.');
    await expect(page.getByTestId('wizard-check')).toHaveCount(0);
  });

  test('when no event comes for a minute, the usual reasons are listed', async ({ page, signIn }) => {
    await page.clock.install();
    await signIn({ lang: 'tr' });
    await openConnection(page);
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    // The wizard gives way to the connected card, whose check starts its minute anew: the clock moves
    // only once that card is in place, or on a slow machine it would move before the minute begins.
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('wizard-check')).toBeVisible();
    // A minute is the limit (docs/06 §7 step 6): at 59 seconds nothing is said, at 61 the reasons are
    // there (T10, A3 audit). Each reason says when it applies and what to do.
    await page.clock.fastForward(59_000);
    await expect(page.getByTestId('wizard-check-late')).toHaveCount(0);
    await page.clock.fastForward(2_000);
    const late = page.getByTestId('wizard-check-late');
    await expect(late).toContainText('Bir dakikadır olay gelmedi. Şunlara bak:');
    await expect(late.locator('li')).toHaveText([
      'Oturum ayarlar yazılmadan önce açıldıysa: Claude Code içinde yeni bir oturum aç; kancalar yeni oturumda yüklenir.',
      'Proje klasörüne güven onayı vermediysen: klasörü Claude Code içinde aç ve onayı ver.',
      'Ayarlarda disableAllHooks açıksa kancalar çalışmaz: bu satırı kaldır.',
      'Kurum politikası yalnız yönetilen kancalara izin veriyorsa: yöneticine sor.',
    ]);
  });

  test('connected without the status line: it is added later in the same wizard, already ticked', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr' });
    await openConnection(page);
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    expect(settings(engine.agentDir).statusLine).toBeUndefined();

    await page.getByTestId('connection-add-statusline').click();
    await expect(page.getByTestId('wizard-statusline')).toBeChecked();
    const before = settingsText(engine.agentDir);
    await page.getByTestId('wizard-plan').click();
    await expect(page.getByTestId('wizard-plan-view').locator('pre')).toContainText('"statusLine"');
    // Shown, not written.
    expect(settingsText(engine.agentDir)).toBe(before);

    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('wizard-done')).toContainText('Ayarlar yazıldı.');
    const after = settings(engine.agentDir);
    expect(after.statusLine).toBeDefined();
    expect(after.theme).toBe('dark');
    expect(after.permissions).toEqual(OWN.permissions);
    await expect(page.getByTestId('channel-statusLine')).toContainText('açık');

    // Opened again, the page has nothing more to add.
    await page.reload();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('connection-add-statusline')).toHaveCount(0);
  });

  test('the connection comes off in one step and leaves the user own settings', async ({ page, engine, signIn }) => {
    await signIn({ lang: 'tr' });
    await openConnection(page);
    await page.getByTestId('wizard-plan').click();
    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-1')).toHaveAttribute('aria-current', 'step');
    await expect(page.getByTestId('channel-hooks')).toContainText('açık');
    expect(ourHooks(engine).length).toBeGreaterThan(0);

    await page.getByTestId('connection-undo').click();
    await page.getByTestId('wizard-plan').click();
    const view = page.getByTestId('wizard-plan-view');
    await expect(view.locator('pre .text-bad').first()).toBeVisible();
    // Shown, not yet removed.
    expect(ourHooks(engine).length).toBeGreaterThan(0);

    await page.getByTestId('wizard-apply').click();
    await expect(page.getByTestId('level-0')).toHaveAttribute('aria-current', 'step');
    expect(ourHooks(engine)).toEqual([]);
    const after = settings(engine.agentDir);
    expect(after.theme).toBe('dark');
    expect(after.permissions).toEqual(OWN.permissions);
  });
});

test.describe('[U2U-KURULUM] the guard and the budget on the Connection page', () => {
  test('a rule set to Ask says the guard hook is missing; the hook is shown, approved, written and taken out', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    await openConnection(page);
    const card = page.getByTestId('connection-guard');
    // The belt draws attention and guarantees nothing; the page says so.
    await expect(card.getByTestId('guard-limit')).toHaveText(
      'Dikkatini çeker, garanti vermez. Kurallar kalıptır ve atlatılabilir. Claude Code kendi izin ayarlarına uyar; o ayarlara göre sana sormadan da çalıştırabilir.',
    );
    const hook = card.getByTestId('guard-hook');
    await expect(hook).toHaveAttribute('data-state', 'off');
    await expect(hook.getByTestId('guard-hook-state')).toHaveText('Kurulu değil.');

    await card.getByTestId('guard-level-E-01-ask').click();
    await expect(card.getByTestId('guard-status')).toHaveText('Kaydedildi.');
    await expect(card.getByTestId('guard-rule-E-01')).toHaveAttribute('data-level', 'ask');
    const token = await pageToken(page);
    const saved = (await callApi(engine, token, 'GET', '/settings')).json as {
      guard: { levels: Record<string, string> };
    };
    expect(saved.guard.levels['E-01']).toBe('ask');
    // E-05 and E-09 ask by default: with E-01 the warning names three rules, in rule order.
    await expect(hook.getByTestId('guard-hook-need')).toHaveText(
      'Sor ya da Durdur seçili kurallar var: Klasör silme, İndirip çalıştırma ve Sır okuma ve dışarı gönderme. Koruma kancası tam kurulu değil. Kanca kurulana dek bu kurallar yalnız anlatır.',
    );

    // Shown, not written.
    const before = settingsText(engine.agentDir);
    await hook.getByTestId('guard-hook-install').click();
    const view = hook.getByTestId('guard-plan-view');
    await expect(view).toBeVisible();
    await expect(view.getByTestId('guard-summary')).toBeVisible();
    await expect(view.getByTestId('guard-diff').first()).toContainText('/guard/claude-code/pre-tool-use');
    await expect(view.getByTestId('guard-diff').first()).toContainText('/guard/claude-code/user-prompt-submit');
    expect(settingsText(engine.agentDir)).toBe(before);

    await view.getByTestId('guard-apply').click();
    await expect(hook.getByTestId('guard-done')).toContainText('Koruma kancası yazıldı.');
    await expect(hook).toHaveAttribute('data-state', 'on');
    await expect(hook.getByTestId('guard-hook-state')).toHaveText(
      'Kurulu. Sor ve Durdur düzeyleri ve bütçenin durdurma eşikleri çalışır.',
    );
    await expect(hook.getByTestId('guard-hook-need')).toHaveCount(0);
    expect(guardHooks(engine)).toEqual([
      `http://127.0.0.1:${engine.port}/guard/claude-code/pre-tool-use`,
      `http://127.0.0.1:${engine.port}/guard/claude-code/user-prompt-submit`,
    ]);
    const after = settings(engine.agentDir);
    expect(after.theme).toBe('dark');
    expect(after.permissions).toEqual(OWN.permissions);

    // Taken out the same way: shown, approved, gone; the user's own settings stay.
    await hook.getByTestId('guard-again').click();
    await hook.getByTestId('guard-hook-remove').click();
    await expect(hook.getByTestId('guard-plan-view')).toBeVisible();
    expect(guardHooks(engine)).toHaveLength(2);
    await hook.getByTestId('guard-apply').click();
    await expect(hook.getByTestId('guard-done')).toContainText('Koruma kancası kaldırıldı.');
    await expect(hook).toHaveAttribute('data-state', 'off');
    await expect(hook.getByTestId('guard-hook-need')).toBeVisible();
    expect(guardHooks(engine)).toEqual([]);
    expect(settings(engine.agentDir).permissions).toEqual(OWN.permissions);
  });

  test('the publishing branches are kept as a list the person edits', async ({ page, engine, signIn }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    await openConnection(page);
    const branches = page.getByTestId('connection-guard').getByTestId('guard-branches');
    const input = branches.getByTestId('guard-branch-input');
    await input.fill('main;rm');
    await branches.getByTestId('guard-branch-add').click();
    await expect(branches.getByTestId('guard-branch-problem')).toHaveText(
      'Dal adında yalnız harf, rakam, nokta, alt çizgi, tire ve / olabilir.',
    );
    await input.fill('release/2.0');
    await branches.getByTestId('guard-branch-add').click();
    await branches.getByTestId('guard-branches-save').click();
    await expect(branches.getByTestId('guard-branches-status')).toHaveText('Kaydedildi.');
    const token = await pageToken(page);
    const read = async () =>
      ((await callApi(engine, token, 'GET', '/settings')).json as { guard: { publishBranches: string[] } }).guard
        .publishBranches;
    const saved = await read();
    expect(saved[saved.length - 1]).toBe('release/2.0');
    await branches
      .locator('[data-testid="guard-branch"][data-branch="release/2.0"]')
      .getByTestId('guard-branch-remove')
      .click();
    await branches.getByTestId('guard-branches-save').click();
    await expect(branches.getByTestId('guard-branches-status')).toHaveText('Kaydedildi.');
    expect(await read()).toEqual(saved.slice(0, -1));
  });

  test('budget thresholds are added, edited and removed as a whole list, each with where it stands', async ({
    page,
    engine,
    signIn,
  }) => {
    await signIn({ lang: 'tr', voice: 'simple' });
    await openConnection(page);
    const card = page.getByTestId('connection-budget');
    await expect(card.getByTestId('budget-none')).toHaveText('Eşik yok; bütçe freni kapalı.');
    const token = await pageToken(page);
    const read = async () =>
      ((await callApi(engine, token, 'GET', '/settings')).json as { budget: { thresholds: unknown[] } }).budget
        .thresholds;

    await card.getByTestId('budget-add').click();
    const form = card.getByTestId('budget-form');
    await form.getByTestId('budget-kind').selectOption('dayCost');
    await form.getByTestId('budget-limit').fill('0');
    await form.getByTestId('budget-save').click();
    await expect(form.getByTestId('budget-form-problem')).toHaveText('Sınır için sıfırdan büyük bir sayı yaz.');
    await form.getByTestId('budget-limit').fill('2.5');
    await form.getByTestId('budget-action').selectOption('stop');
    await form.getByTestId('budget-save').click();
    await expect(card.getByTestId('budget-status')).toHaveText('Kaydedildi.');
    const day = card.locator('[data-testid="budget-threshold"][data-id="day-1"]');
    await expect(day.getByTestId('budget-threshold-limit')).toHaveText('Günde 2,50 $ (liste fiyatı)');
    await expect(day.getByTestId('budget-threshold-action')).toHaveText('Tur bitince durdur');
    // Nothing was spent today: known, and none of it used; the day's amount is an estimate at list price.
    await expect(day.getByTestId('budget-used')).toHaveText('Tahmini kullanım: 0,00 $ / 2,50 $ (%0)');
    expect(await read()).toEqual([{ id: 'day-1', kind: 'dayCost', limit: 2.5, action: 'stop' }]);
    // A stop threshold stops nothing without the guard hook: both cards say so, and the budget card
    // offers the same plan, shown and not written until approved; it offers no removal.
    const need =
      'Bütçede durduran bir eşik var. Koruma kancası tam kurulu değil. Kanca kurulana dek eşik dolunca yalnız uyarılır; istek durdurulmaz.';
    await expect(card.getByTestId('budget-guard-hook-need-budget')).toHaveText(need);
    await expect(page.getByTestId('connection-guard').getByTestId('guard-hook-need-budget')).toHaveText(need);
    await expect(card.getByTestId('budget-guard-hook-remove')).toHaveCount(0);
    const before = settingsText(engine.agentDir);
    await card.getByTestId('budget-guard-hook-install').click();
    const plan = card.getByTestId('budget-guard-plan-view');
    await expect(plan.getByTestId('budget-guard-diff').first()).toContainText('/guard/claude-code/user-prompt-submit');
    await plan.getByTestId('budget-guard-cancel').click();
    await expect(card.getByTestId('budget-guard-plan-view')).toHaveCount(0);
    expect(settingsText(engine.agentDir)).toBe(before);

    await card.getByTestId('budget-add').click();
    await form.getByTestId('budget-kind').selectOption('windowPct');
    await form.getByTestId('budget-window').selectOption('seven_day');
    await form.getByTestId('budget-limit').fill('80');
    await form.getByTestId('budget-save').click();
    const win = card.locator('[data-testid="budget-threshold"][data-id="window-1"]');
    await expect(win.getByTestId('budget-threshold-action')).toHaveText('Uyar');
    // No reading of that window came in: nothing is known, nothing raised.
    await expect(win.getByTestId('budget-item')).toHaveText(
      'Henüz ölçülmedi. Ölçülene dek bu eşik bir şey açmaz ve durdurmaz.',
    );
    expect(await read()).toEqual([
      { id: 'day-1', kind: 'dayCost', limit: 2.5, action: 'stop' },
      { id: 'window-1', kind: 'windowPct', limit: 80, action: 'warn', window: 'seven_day' },
    ]);

    await day.getByTestId('budget-edit').click();
    await card.getByTestId('budget-form').getByTestId('budget-limit').fill('3');
    await card.getByTestId('budget-form').getByTestId('budget-save').click();
    await expect(day.getByTestId('budget-threshold-limit')).toHaveText('Günde 3,00 $ (liste fiyatı)');
    expect(await read()).toEqual([
      { id: 'day-1', kind: 'dayCost', limit: 3, action: 'stop' },
      { id: 'window-1', kind: 'windowPct', limit: 80, action: 'warn', window: 'seven_day' },
    ]);

    await win.getByTestId('budget-remove').click();
    await expect(card.getByTestId('budget-threshold')).toHaveCount(1);
    expect(await read()).toEqual([{ id: 'day-1', kind: 'dayCost', limit: 3, action: 'stop' }]);
  });
});
