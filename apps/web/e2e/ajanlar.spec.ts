// group: U2U-KURULUM, U2U-IZLE
// The other agents in the Workshop (docs/16 §1, decision 0032 annexes 11, 12): the table of what each
// agent gives, the Codex card with the same shown-then-approved plan, write, check and undo as the
// first agent's, and the sessions of two agents in one project, each with its badge and the lines for
// what its agent does not give. Codex's folder is in the test's stand-in user home (the engine's
// environment carries no CODEX_HOME or GEMINI_CLI_HOME); the person's own folders are never touched.
// Every expected text is written by hand from the catalogs and docs/16 §1.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
import { pageToken } from './agent.ts';
import type { Engine } from './engine.ts';
import { repoRoot } from './engine.ts';
import { expect, projectCard, test } from './fixtures.ts';

async function openConnection(page: Page): Promise<void> {
  await page.evaluate(() => {
    location.hash = '#/baglanti';
  });
  await expect(page.getByTestId('connection-page')).toBeVisible();
}

const fixture = (...parts: string[]): unknown =>
  JSON.parse(readFileSync(path.join(repoRoot, 'fixtures', ...parts), 'utf8')) as unknown;

/** A hook body of a fixture, moved to this test's folder and session, with no transcript to read. */
function body(source: unknown, cwd: string, session: string): Record<string, unknown> {
  const { transcript_path: _none, ...rest } = source as Record<string, unknown>;
  return { ...rest, cwd, session_id: session };
}

/** Posts one hook body to an agent's intake path, as its forwarder does. */
async function hook(engine: Engine, token: string, agent: string, payload: unknown): Promise<number> {
  const res = await fetch(`${engine.url}/ingest/${agent}/hooks`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  await res.body?.cancel();
  return res.status;
}

const APPROVE = 'In Codex CLI, type /hooks and approve the new hooks; no live feed comes until you do.';

test.describe('[U2U-KURULUM] what each agent gives, and Codex set up through its card', () => {
  test('the table says what each agent gives, with an icon and a word', async ({ page, signIn }) => {
    await signIn({ lang: 'en' });
    await openConnection(page);
    const table = page.getByTestId('capability-table');
    await expect(table).toBeVisible();
    await expect(page.getByTestId('capability-col-claude-code')).toHaveText('Claude Code');
    await expect(page.getByTestId('capability-col-codex')).toHaveText('Codex CLI');
    await expect(page.getByTestId('capability-col-gemini-cli')).toHaveText('Gemini CLI');
    await expect(page.getByTestId('capability-col-unknown')).toHaveText('Connected tool');
    // docs/16 §1: Codex has no band and no guard; Gemini no limit percentage; the MCP-only tool MCP alone.
    const cell = (row: string, agent: string) => page.getByTestId(`capability-${row}-${agent}`);
    await expect(cell('inSessionUi', 'codex')).toHaveText('Not given');
    await expect(cell('inSessionUi', 'codex')).toHaveAttribute('data-given', 'no');
    await expect(cell('guard', 'codex')).toHaveText('Not given');
    await expect(cell('limits', 'codex')).toHaveText('Given');
    await expect(cell('limits', 'gemini-cli')).toHaveText('Not given');
    // docs/16 §4: Gemini deletes its sessions after 30 days; the others keep theirs.
    await expect(cell('history', 'gemini-cli')).toHaveText('Last 30 days');
    await expect(cell('history', 'codex')).toHaveText('Given');
    await expect(cell('hooks', 'unknown')).toHaveText('Not given');
    await expect(cell('mcp', 'unknown')).toHaveText('Given');
    await expect(cell('guard', 'claude-code')).toHaveText('Given');
    // Neither agent is on this computer: no card of its own.
    await expect(page.getByTestId('agent-card-codex')).toHaveCount(0);
    await expect(page.getByTestId('agent-card-gemini-cli')).toHaveCount(0);
  });

  test('Codex found: its hooks are shown, written on approval, checked, and taken out', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const codex = path.join(engine.userHome, '.codex');
    mkdirSync(codex, { recursive: true });
    const hooksFile = path.join(codex, 'hooks.json');
    await signIn({ lang: 'en' });
    await openConnection(page);
    const card = page.getByTestId('agent-card-codex');
    await expect(card).toBeVisible();
    await expect(card.getByTestId('agent-level-codex')).toHaveAttribute('data-level', '0');
    await expect(card.getByTestId('wizard-statusline')).toHaveCount(0);

    await card.getByTestId('wizard-plan').click();
    await expect(card.getByTestId('wizard-plan-view')).toBeVisible();
    await expect(card.getByTestId('wizard-change')).toContainText('hooks.json');
    await expect(card.getByTestId('wizard-after')).toContainText(APPROVE);
    // Shown, not written.
    expect(existsSync(hooksFile)).toBe(false);

    await card.getByTestId('wizard-apply').click();
    await expect(card.getByTestId('wizard-done')).toBeVisible();
    await expect(card.getByTestId('wizard-done-after')).toContainText(APPROVE);
    const written = readFileSync(hooksFile, 'utf8');
    expect(JSON.parse(written)).toHaveProperty('hooks');
    expect(written).toContain('hook codex');
    const token = await pageToken(page);
    expect(written).not.toContain(token);
    await expect(card.getByTestId('agent-level-codex')).toHaveAttribute('data-level', '1');

    // The check waits for Codex's first hook event, then says it came.
    await expect(card.getByTestId('wizard-check')).toBeVisible();
    const start = fixture('codex', '0.171.0', 'hook-bodies.json') as Record<string, unknown>;
    const folder = info.outputPath('codex-check');
    mkdirSync(folder, { recursive: true });
    expect(await hook(engine, token, 'codex', body(start.SessionStart, folder, 'codex-check-1'))).toBe(204);
    await expect(card.getByTestId('wizard-check-ok')).toHaveText('Connected: Codex CLI sent its first event.');

    await page.reload();
    await expect(card.getByTestId('agent-undo-codex')).toBeVisible();
    // Its first event came: the card does not say it is still waiting for one.
    await expect(card.getByTestId('agent-no-event-codex')).toHaveCount(0);
    await card.getByTestId('agent-undo-codex').click();
    await card.getByTestId('wizard-plan').click();
    await expect(card.getByTestId('wizard-plan-view')).toBeVisible();
    await card.getByTestId('wizard-apply').click();
    await expect(card.getByTestId('wizard-done')).toContainText('The connection was removed.');
    expect(existsSync(hooksFile) ? readFileSync(hooksFile, 'utf8') : '').not.toContain('hook codex');
    await expect(card.getByTestId('agent-level-codex')).toHaveAttribute('data-level', '0');
  });

  test('a connected agent that has sent nothing yet is said to be waiting; a channel it lacks is no row', async ({
    page,
    engine,
    signIn,
  }) => {
    mkdirSync(path.join(engine.userHome, '.codex'), { recursive: true });
    await signIn({ lang: 'en' });
    await openConnection(page);
    const card = page.getByTestId('agent-card-codex');
    // Codex writes no telemetry (decision 0032 item 1): its card has a hooks row and no telemetry row.
    await expect(card.getByTestId('agent-channel-codex-hooks')).toBeVisible();
    await expect(card.getByTestId('agent-channel-codex-telemetry')).toHaveCount(0);
    await card.getByTestId('wizard-plan').click();
    await card.getByTestId('wizard-apply').click();
    await expect(card.getByTestId('wizard-done')).toBeVisible();
    // The open wizard waits for the event itself; the card says it on the next visit.
    await expect(card.getByTestId('agent-no-event-codex')).toHaveCount(0);
    await page.reload();
    await expect(card.getByTestId('agent-no-event-codex')).toHaveText(
      'Connected, but Codex CLI has not sent an event yet.',
    );
    await expect(card.getByTestId('agent-level-codex')).toContainText(
      "Hooks and the agent's own usage records (they stay on this computer): live feed, usage, alerts.",
    );
  });

  test('an agent whose records stop being recognised may have been updated, and its card says so', async ({
    page,
    engine,
    signIn,
  }) => {
    mkdirSync(path.join(engine.userHome, '.codex'), { recursive: true });
    await signIn({ lang: 'en' });
    const token = await pageToken(page);
    await openConnection(page);
    const card = page.getByTestId('agent-card-codex');
    await expect(card).toBeVisible();
    await expect(page.getByTestId('agent-format-low-codex')).toHaveCount(0);
    // docs/06 §8: under 80% recognised over at least 20 records. A tool call of an installed event without
    // the tool fields it always had, as an update might send it, 20 times: 0 of 20. (An event it does not
    // install never reaches the guard: it is dropped first, decision 0032 item 5.)
    for (let i = 0; i < 20; i++) {
      const odd = { hook_event_name: 'PreToolUse', session_id: `codex-new-${i}` };
      expect(await hook(engine, token, 'codex', odd)).toBe(204);
    }
    await page.reload();
    await expect(card.getByTestId('agent-format-low-codex')).toHaveText(
      'Codex CLI may have been updated; some information may be missing.',
    );
    // The records were Codex's: the first agent's card has no warning.
    await expect(page.getByTestId('agent-format-low-claude-code')).toHaveCount(0);
  });
});

test.describe('[U2U-IZLE] sessions of two agents in one project', () => {
  test('each session names its agent and says what that agent does not give', async ({
    page,
    engine,
    signIn,
  }, info) => {
    const root = info.outputPath('two-agents');
    mkdirSync(root, { recursive: true });
    writeFileSync(path.join(root, 'README.md'), '# Two agents\n');
    await signIn({ lang: 'en' });
    const token = await pageToken(page);
    const codex = fixture('codex', '0.171.0', 'hook-bodies.json') as Record<string, unknown>;
    const gemini = fixture('gemini-cli', '0.70.0', 'hooks.json') as unknown[];
    for (const b of [codex.SessionStart, codex.PreToolUseBash]) {
      expect(await hook(engine, token, 'codex', body(b, root, 'codex-two-1'))).toBe(204);
    }
    // Gemini last: the workshop opens on the newest open session.
    for (const b of [gemini[0], gemini[1]]) {
      expect(await hook(engine, token, 'gemini-cli', body(b, root, 'gemini-two-1'))).toBe(204);
    }

    await page.reload();
    await projectCard(page, 'two-agents').click();
    await expect(page.getByTestId('workshop-page')).toBeVisible();
    await expect(page.getByTestId('now-agent')).toHaveText('Gemini CLI');
    const tabs = page.getByTestId('session-tabs');
    await expect(tabs.locator('[data-testid^="session-tab-agent-"][data-agent="codex"]')).toHaveText('Codex CLI');
    await expect(tabs.locator('[data-testid^="session-tab-agent-"][data-agent="gemini-cli"]')).toHaveText('Gemini CLI');

    // docs/16 §1: Gemini gives no limit percentage, no band, no guard.
    const missing = page.getByTestId('agent-missing');
    await expect(missing).toContainText('Not available in Gemini CLI sessions:');
    await expect(page.getByTestId('agent-missing-limits')).toContainText('Limit percentage');
    await expect(page.getByTestId('agent-missing-inSessionUi')).toContainText("Band and pane in the agent's screen");
    await expect(page.getByTestId('agent-missing-guard')).toContainText('Safety belt');
    await expect(page.getByTestId('agent-missing-hooks')).toHaveCount(0);
    // The fuel is the side column's third tab (decision 0037); it stays open across the sessions.
    await page.getByTestId('workshop-tab-fuel').click();
    await expect(page.getByTestId('fuel-agent-no-limits')).toHaveText('Gemini CLI does not give a limit percentage');
    await expect(page.getByTestId('fuel-connect-status')).toHaveCount(0);

    // Codex gives a limit percentage from its own files: none has come yet, and the status line is not offered.
    await tabs.locator('[data-agent="codex"]').click();
    await expect(page.getByTestId('now-agent')).toHaveText('Codex CLI');
    await expect(page.getByTestId('agent-missing-limits')).toHaveCount(0);
    await expect(page.getByTestId('agent-missing-guard')).toContainText('Safety belt');
    await expect(page.getByTestId('fuel-no-limits-yet')).toHaveText('No limit data from Codex CLI yet');
    await expect(page.getByTestId('fuel-connect-status')).toHaveCount(0);
  });
});
