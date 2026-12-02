// group: U2U-DIL
// How a message tells the person to start the app again (sade-dil finding D3 at the A13 gate): in a
// browser by the start command, inside the desktop app by quitting and opening it, since that app
// has no terminal. Expected sentences are written by hand; the product and command names come from
// brand.ts so the test does not spell them.
import { brand, t } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { formatPercent, inDesktop, restartHints } from './i18n.ts';

const app = brand.name;
const cli = brand.cli;

describe('[U2U-DIL] the way back in, by where the page runs', () => {
  it('a browser names the start command in both languages', () => {
    expect(t('tr', 'ui.error.load', restartHints('tr', false))).toBe(
      `Veri okunamadı. ${app} kapanmış olabilir: terminalde ${cli} start yaz.`,
    );
    expect(t('en', 'ui.error.load', restartHints('en', false))).toBe(
      `Could not read the data. ${app} may have stopped: run ${cli} start in a terminal.`,
    );
    expect(t('en', 'ui.auth.missing', restartHints('en', false))).toBe(
      `This tab is not signed in. Run ${cli} start in a terminal; the workshop opens in a new tab.`,
    );
  });

  it('the desktop app names no command: it says to open the app again', () => {
    expect(t('tr', 'ui.error.load', restartHints('tr', true))).toBe(
      `Veri okunamadı. ${app} durmuş olabilir: uygulamadan çıkıp yeniden aç.`,
    );
    expect(t('en', 'ui.records.failed', restartHints('en', true))).toBe(
      `Could not export. ${app} may have stopped: quit the app and open it again.`,
    );
    expect(t('tr', 'ui.auth.failed', restartHints('tr', true))).toBe(
      'Bu giriş bağlantısının süresi geçmiş ya da kullanılmış. Uygulamadan çıkıp yeniden aç.',
    );
    for (const lang of ['tr', 'en'] as const) {
      const hints = restartHints(lang, true);
      expect(String(hints.stopped)).not.toContain(`${cli} start`);
      expect(String(hints.signin)).not.toContain(`${cli} start`);
    }
  });

  it('only a page with the desktop bridge counts as the desktop app', () => {
    const g = globalThis as { window?: unknown };
    const before = g.window;
    try {
      g.window = {};
      expect(inDesktop()).toBe(false);
      g.window = { desktopBridge: {} };
      expect(inDesktop()).toBe(true);
    } finally {
      g.window = before;
    }
    expect(inDesktop()).toBe(before !== undefined && 'desktopBridge' in (before as object));
  });
});

describe('[U2U-DIL] a share as each language writes it', () => {
  it('the sign goes before the number in Turkish and after it in English', () => {
    expect(formatPercent(41, 'tr')).toBe('%41');
    expect(formatPercent(41, 'en')).toBe('41%');
    expect(formatPercent(0, 'en')).toBe('0%');
    // Grouped as each language groups: a dot in Turkish, a comma in English.
    expect(formatPercent(1250, 'tr')).toBe('%1.250');
    expect(formatPercent(1250, 'en')).toBe('1,250%');
  });
});
