// group: U2U-DIL
// Every page in both languages, at 1280 and 1024 wide (docs/17 §10): no text runs out of its box
// or is cut off, no catalog key or placeholder shows, the page never scrolls sideways, and an
// English page carries no Turkish words of ours.
import path from 'node:path';
import type { Page } from '@playwright/test';
import { t } from '@seyir/core';
import { expect, flow, type Lang, mappedSession, projectCard, test } from './fixtures.ts';
import { FlowWriter } from './flows.ts';

interface Problem {
  page: string;
  what: string;
}

/** Everything wrong with the text of the page as it stands. */
async function textProblems(page: Page, label: string, lang: Lang): Promise<Problem[]> {
  const found = await page.evaluate((lang) => {
    const out: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > window.innerWidth + 1) out.push(`page scrolls sideways (${doc.scrollWidth}px)`);
    if (doc.lang !== lang) out.push(`html lang is ${doc.lang}`);
    const describe = (el: Element) =>
      `${el.tagName.toLowerCase()}[${el.getAttribute('data-testid') ?? ''}] "${(el.textContent ?? '').trim().slice(0, 60)}"`;
    for (const el of document.body.querySelectorAll('*')) {
      if (!(el instanceof HTMLElement) || el.closest('[aria-hidden="true"]')) continue;
      const style = getComputedStyle(el);
      if (style.display === 'inline' || style.display === 'contents' || style.visibility === 'hidden') continue;
      const box = el.getBoundingClientRect();
      // Not drawn, or drawn for screen readers only (a 1px box).
      if (el.getClientRects().length === 0 || (box.width <= 1 && box.height <= 1)) continue;
      const hasText = [...el.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && (n.textContent ?? '').trim());
      if (!hasText) continue;
      // Scroll boxes (the feed, a diff) keep everything in them reachable; anything else must fit.
      const scrolls = (v: string) => v === 'auto' || v === 'scroll';
      let inScrollBox = false;
      for (let p = el.parentElement; p && !inScrollBox; p = p.parentElement) {
        const ps = getComputedStyle(p);
        inScrollBox = scrolls(ps.overflowX) || scrolls(ps.overflowY);
      }
      if (inScrollBox && style.overflowX === 'visible') continue;
      const wide = el.scrollWidth > el.clientWidth + 1 && !scrolls(style.overflowX);
      const tall = el.scrollHeight > el.clientHeight + 1 && !scrolls(style.overflowY) && style.overflowY !== 'visible';
      if (wide || tall) out.push(`cut or overflowing: ${describe(el)}`);
    }
    const text = document.body.innerText;
    for (const m of text.matchAll(
      /\b(?:ui|narrator|common|glossary|cli|finding|score|task)\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g,
    )) {
      out.push(`catalog key shown: ${m[0]}`);
    }
    for (const m of text.matchAll(/\{[A-Za-z]+\}/g)) out.push(`placeholder shown: ${m[0]}`);
    if (lang === 'en') {
      for (const m of text.matchAll(/[^\s]*[çğıöşüÇĞİÖŞÜ][^\s]*/g))
        out.push(`Turkish word on an English page: ${m[0]}`);
    }
    return out;
  }, lang);
  return found.map((what) => ({ page: label, what }));
}

async function go(page: Page, hash: string, testId: string): Promise<void> {
  await page.evaluate((h) => {
    location.hash = h;
  }, hash);
  await expect(page.getByTestId(testId)).toBeVisible();
}

const SIZES = [
  { width: 1280, height: 800 },
  { width: 1024, height: 768 },
] as const;
const LANGS: Lang[] = ['tr', 'en'];

test.describe('[U2U-DIL] every page in both languages, nothing cut', () => {
  for (const lang of LANGS) {
    for (const size of SIZES) {
      test(`${lang} at ${size.width}px`, async ({ page, engine, signIn, browser }) => {
        await page.setViewportSize(size);
        for (const name of ['hata-duzeltme', 'alt-ajan-izin', 'ozellik-ekleme']) {
          expect((await engine.replay(flow(name), 1000)).code).toBe(0);
        }
        await signIn({ lang, voice: 'simple' });
        const problems: Problem[] = [];
        const check = async (label: string) => problems.push(...(await textProblems(page, label, lang)));

        await expect(page.locator('a[data-testid^="project-"]')).toHaveCount(2);
        await check('projects');

        await projectCard(page, 'notes').click();
        await expect(page.getByTestId('feed-line').first()).toBeVisible();
        await check('workshop, open session');
        await page.getByTestId('feed-detail').first().click();
        await page.getByTestId('alert-bell').click();
        await expect(page.getByTestId('alert-menu')).toBeVisible();
        await check('workshop, detail and alert menu open');
        await page.getByTestId('alert-bell').click();
        await page.getByTestId('voice-expert').click();
        await page.getByTestId('events-toggle').click();
        await expect(page.getByTestId('events-list').locator('li').first()).toBeVisible();
        await check('workshop, expert voice and raw events');
        await page.getByTestId('voice-simple').click();

        await page.getByTestId('nav-home').click();
        await projectCard(page, 'shop').click();
        await expect(page.getByTestId('now-ended')).toBeVisible();
        await check('workshop, ended sessions');

        await page.getByTestId('nav-history').click();
        await expect(page.getByTestId('history-page')).toBeVisible();
        await page.locator('[data-testid^="history-open-"]').first().click();
        await expect(page.getByTestId('history-summary-header')).toBeVisible();
        await check('history with a summary');

        await go(page, '#/baglanti', 'connection-page');
        await page.getByTestId('wizard-statusline').check();
        await page.getByTestId('wizard-plan').click();
        await expect(page.getByTestId('wizard-plan-view')).toBeVisible();
        await check('connection with the change shown');

        await go(page, '#/ilk', 'first-run');
        await check('first run, step 1');
        await page.getByTestId('first-simple').click();
        await expect(page.getByTestId('first-import-result')).toBeVisible();
        await check('first run, history');
        await page.getByTestId('first-import-next').click();
        await page.getByTestId('first-live-yes').click();
        await check('first run, live watching');
        await page.getByTestId('first-live-next').click();
        await expect(page.getByTestId('first-end')).toBeVisible();
        await check('first run, end');

        // Without a token, and with a used sign-in link.
        const other = await browser.newPage({ viewport: size, locale: lang === 'tr' ? 'tr-TR' : 'en-GB' });
        await other.addInitScript((l) => localStorage.setItem('lang', l), lang);
        await other.goto(`${engine.url}/#/`);
        await expect(other.getByTestId('no-token')).toBeVisible();
        problems.push(...(await textProblems(other, 'no token', lang)));
        await other.goto(`${engine.url}/#/auth?t=used-or-made-up`);
        await expect(other.getByTestId('signin')).toContainText(lang === 'tr' ? 'süresi geçmiş' : 'expired');
        problems.push(...(await textProblems(other, 'sign-in failed', lang)));
        await other.close();

        expect(problems).toEqual([]);
      });
    }
  }
});

test.describe('[U2U-DIL] the map page in both languages, nothing cut', () => {
  for (const lang of LANGS) {
    test(`${lang}: every lens, the side panel, the trail and both viewers at 1280 and 1024 px`, async ({
      page,
      engine,
      signIn,
    }, info) => {
      // The page's clipboard is a stand-in: the test must not write to the computer's own.
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { writeText: () => Promise.resolve() },
        });
      });
      const root = await mappedSession(
        engine,
        info,
        `7d1e2f30-0079-4a5b-8c6d-0000000000${lang === 'tr' ? '79' : '7a'}`,
        { sample: 'express-vite' },
      );
      // The agent reads, writes and runs the tests, so the boxes glow and the trail has lines.
      const file = (rel: string) => path.join(root, ...rel.split('/'));
      const touchId = lang === 'tr' ? '008a' : '008b';
      const touches = new FlowWriter(`7d1e2f30-${touchId}-4a5b-8c6d-00000000${touchId}`, root)
        .start()
        .prompt('Read the readme and fix the app')
        .call('Read', { file_path: file('README.md') }, { response: { type: 'text' } })
        .call('Edit', { file_path: file('apps/server/src/app.ts'), old_string: 'cors', new_string: 'cors' })
        .call('Write', { file_path: file('notes/todo.md'), content: 'x' })
        .call('Bash', { command: 'npx vitest run' })
        .write(info.outputPath('touches.jsonl'));
      expect((await engine.replay(touches, 1000)).code).toBe(0);
      await signIn({ lang, voice: 'simple' });
      await projectCard(page, 'express-vite').click();
      await expect(page.getByTestId('building-floors')).toBeVisible();
      await page.getByTestId('nav-map').click();
      await expect(page.getByTestId('layer-grid')).toBeVisible();
      await page.getByTestId('map-trail-toggle').click();
      await expect(page.getByTestId('trail-unmapped')).toBeVisible();
      const problems: Problem[] = [];
      for (const size of SIZES) {
        await page.setViewportSize(size);
        const check = async (label: string) =>
          problems.push(...(await textProblems(page, `${label} at ${size.width}px`, lang)));
        await page.getByTestId('lens-architecture').click();
        await page.getByTestId('layer-grid').locator('button').first().click();
        await expect(page.getByTestId('layer-files-list')).toBeVisible();
        await check('map, architecture with a box open and the trail');
        await page.getByTestId('layer-files-close').click();
        for (const lens of ['libraries', 'env', 'api', 'data', 'model', 'ui', 'tests', 'security'] as const) {
          await page.getByTestId(`lens-${lens}`).click();
          await expect(page.getByTestId(`lens-${lens}-view`)).toBeVisible();
          await check(`map, ${lens} lens`);
        }
        // An endpoint in the side panel, with its request for the agent, then its code.
        await page.getByTestId('lens-api').click();
        await page.getByTestId('api-endpoint').first().click();
        await page.getByTestId('map-ask').click();
        await expect(page.getByTestId('map-ask-text')).toBeVisible();
        await check('map, side panel with the request for the agent');
        await page.getByTestId('map-show-code').click();
        await expect(page.getByTestId('code-line').first()).toBeVisible();
        await check('code viewer');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('code-viewer')).toHaveCount(0);
        await page.getByTestId('trail-diff').click();
        await expect(page.getByTestId('diff-file').first()).toBeVisible();
        await check('diff viewer');
        await page.keyboard.press('Escape');
        await expect(page.getByTestId('diff-viewer')).toHaveCount(0);
      }
      // The health page: the scorecard, the gaps in each tab, a task text; the outside requests.
      await page.getByTestId('nav-health').click();
      await expect(page.getByTestId('gap-row').first()).toBeVisible();
      for (const size of SIZES) {
        await page.setViewportSize(size);
        const check = async (label: string) =>
          problems.push(...(await textProblems(page, `${label} at ${size.width}px`, lang)));
        await page.getByTestId('health-tab-open').click();
        await expect(page.getByTestId('gap-row').first()).toBeVisible();
        await check('health, open gaps');
        await page.getByTestId('voice-expert').click();
        await page.getByTestId('health-criteria-toggle').first().click();
        await check('health, expert voice with criteria');
        await page.getByTestId('voice-simple').click();
        await page.getByTestId('gap-dismiss').first().click();
        await check('health, closing a gap');
        await page.getByTestId('gap-send').first().click();
        await expect(page.getByTestId('task-dialog').getByTestId('task-text')).not.toHaveValue('');
        await check('health, the task dialog');
        await page.keyboard.press('Escape');
        await page.getByTestId('health-tab-resolved').click();
        await expect(page.getByTestId('gap-empty')).toBeVisible();
        await check('health, closed gaps');
        await page.getByTestId('nav-connection').click();
        await page.getByTestId('outbound-advisories-on').click();
        await check('connection, the outside requests asking');
        await page.getByTestId('outbound-advisories-cancel').click();
        await page.getByTestId('nav-health').click();
      }
      expect(problems).toEqual([]);
    });
  }
});

test.describe('[U2U-DIL] glossary marks in the simple voice (docs/03 §3, docs/08 §6)', () => {
  test('a technical word is marked once per turn and explained on hover and on focus; the expert voice marks none', async ({
    page,
    engine,
    signIn,
  }) => {
    expect((await engine.replay(flow('hata-duzeltme'), 1000)).code).toBe(0);
    await signIn({ lang: 'tr', voice: 'simple' });
    await projectCard(page, 'notes').click();
    // The turn's lines, by hand: "Projeyi derliyor", "Komut hata verdi (çıkış kodu 2)", "Kodu
    // okuyor", "Kod yazıyor", "Projeyi derliyor" (marked once already), "Bu turu bitirdi, sıra sende".
    const turn = page.getByTestId('feed-turn').filter({ hasText: 'The build fails, please fix it' });
    const marks = turn.getByTestId('gloss');
    await expect(marks).toHaveText(['derliyor', 'çıkış kodu', 'turu']);
    expect(await marks.evaluateAll((els) => els.map((e) => e.getAttribute('data-term')))).toEqual([
      'glossary.build',
      'glossary.exitCode',
      'glossary.turn',
    ]);
    await expect(page.getByTestId('gloss-tip')).toHaveCount(0);

    await marks.first().hover();
    await expect(page.getByTestId('gloss-tip')).toHaveText(t('tr', 'glossary.build'));
    await page.mouse.move(0, 0);
    await expect(page.getByTestId('gloss-tip')).toHaveCount(0);

    await marks.nth(1).focus();
    await expect(page.getByTestId('gloss-tip')).toHaveText(t('tr', 'glossary.exitCode'));
    await expect(marks.nth(1)).toHaveAttribute('aria-describedby', /.+/);
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('gloss-tip')).toHaveCount(0);

    await page.getByTestId('voice-expert').click();
    await expect(page.getByTestId('feed-line').first()).toBeVisible();
    await expect(page.getByTestId('gloss')).toHaveCount(0);
  });
});
