// group: GUV-YEREL, ENT-KURULUM
// The desktop app's rules that need no Electron (docs/21 §4, docs/20 §8, decision 0033). They are what
// the main window may show, where a link leads, which permission a page gets, the tray's state and
// words, the app's settings file, and the tray's marks as PNG files. Every rule has its refusals.
// Expected values are written by hand.
import { inflateSync } from 'node:zlib';
import { brand } from '@seyir/core';
import { describe, expect, it } from 'vitest';
import { appIcon, trayMark } from './icon.ts';
import {
  allowPermission,
  appLang,
  DEFAULT_SETTINGS,
  isWorkshopUrl,
  linkTarget,
  parseSettings,
  traySessions,
  trayState,
  trayWords,
} from './policy.ts';

const PORT = 47318;

describe('[GUV-YEREL] the main window shows the workshop alone', () => {
  it('takes the workshop on 127.0.0.1 at its port, any path and the sign-in fragment', () => {
    expect(isWorkshopUrl('http://127.0.0.1:47318/', PORT)).toBe(true);
    expect(isWorkshopUrl('http://127.0.0.1:47318/#/auth?t=abc', PORT)).toBe(true);
    expect(isWorkshopUrl('http://127.0.0.1:47318/projects/x', PORT)).toBe(true);
  });

  it('refuses another port, another host name, https, a user name, file and javascript addresses', () => {
    for (const url of [
      'http://127.0.0.1:47319/',
      'http://localhost:47318/',
      'http://[::1]:47318/',
      'https://127.0.0.1:47318/',
      'http://user@127.0.0.1:47318/',
      'http://user:pw@127.0.0.1:47318/',
      'file:///C:/Windows/win.ini',
      'javascript:alert(1)',
      'https://example.com/',
      'not a url',
    ]) {
      expect(isWorkshopUrl(url, PORT), url).toBe(false);
    }
  });
});

describe('[GUV-YEREL] where a link leads', () => {
  it("the project's app on the loopback opens in the preview window, IPv4 and IPv6", () => {
    expect(linkTarget('http://127.0.0.1:5173/about?x=1', PORT)).toEqual({
      kind: 'preview',
      origin: 'http://127.0.0.1:5173',
      url: 'http://127.0.0.1:5173/about?x=1',
    });
    expect(linkTarget('http://[::1]:3000/', PORT)).toEqual({
      kind: 'preview',
      origin: 'http://[::1]:3000',
      url: 'http://[::1]:3000/',
    });
  });

  it("a page outside opens in the person's browser", () => {
    expect(linkTarget('https://osv.dev/vulnerability/GHSA-1', PORT)).toEqual({
      kind: 'external',
      url: 'https://osv.dev/vulnerability/GHSA-1',
    });
    expect(linkTarget('http://example.com/docs', PORT)).toEqual({ kind: 'external', url: 'http://example.com/docs' });
  });

  it('the workshop itself, other loopback names, a user name and other schemes are refused', () => {
    for (const url of [
      'http://127.0.0.1:47318/',
      'http://localhost:5173/',
      'http://app.localhost:5173/',
      'http://127.0.0.2:5173/',
      'http://0.0.0.0:5173/',
      // The IPv4 loopback written as IPv6, and the any-address of IPv6 (test audit U11).
      'http://[::ffff:127.0.0.1]:5173/',
      'http://[::ffff:7f00:1]:5173/',
      'http://[::]:5173/',
      'http://127.0.0.1/',
      'https://127.0.0.1:5173/',
      'http://user@127.0.0.1:5173/',
      'https://user:pw@example.com/',
      'file:///C:/Users/x/.env',
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      'ftp://example.com/',
      'mailto:a@example.com',
      '',
    ]) {
      expect(linkTarget(url, PORT), url).toEqual({ kind: 'refused' });
    }
  });
});

describe('[GUV-YEREL] permissions', () => {
  it('the workshop may notify and write to the clipboard', () => {
    expect(allowPermission('notifications', 'http://127.0.0.1:47318/', PORT)).toBe(true);
    expect(allowPermission('clipboard-sanitized-write', 'http://127.0.0.1:47318/x', PORT)).toBe(true);
  });

  it('every other permission, and every permission of another page, is refused', () => {
    for (const p of ['media', 'geolocation', 'openExternal', 'clipboard-read', 'fileSystem', 'hid', 'serial']) {
      expect(allowPermission(p, 'http://127.0.0.1:47318/', PORT), p).toBe(false);
    }
    expect(allowPermission('notifications', 'http://127.0.0.1:5173/', PORT)).toBe(false);
    expect(allowPermission('notifications', 'https://example.com/', PORT)).toBe(false);
    expect(allowPermission('notifications', '', PORT)).toBe(false);
  });
});

describe('[ENT-KURULUM] the tray', () => {
  it('stopped wins; a waiting session makes it wait; else it runs', () => {
    expect(trayState({ openSessions: 2, waiting: 1, sessions: [] }, true)).toBe('stopped');
    expect(trayState({ openSessions: 2, waiting: 1, sessions: [] }, false)).toBe('waiting');
    expect(trayState({ openSessions: 2, waiting: 0, sessions: [] }, false)).toBe('running');
    expect(trayState(undefined, false)).toBe('running');
  });

  it('says the state in words, with the session count only when the engine gave it', () => {
    expect(trayWords('tr', 'running', { openSessions: 3, waiting: 0, sessions: [] })).toEqual([
      `${brand.name} çalışıyor`,
      'Açık oturum: 3',
    ]);
    expect(trayWords('en', 'waiting', { openSessions: 3, waiting: 2, sessions: [] })).toEqual([
      'Sessions waiting for you: 2',
      'Open sessions: 3',
    ]);
    expect(trayWords('tr', 'running', undefined)).toEqual([`${brand.name} çalışıyor`]);
    expect(trayWords('en', 'stopped', { openSessions: 3, waiting: 0, sessions: [] })).toEqual([
      `${brand.name} has stopped: quit and open it again`,
    ]);
  });

  it('lists each open session by its project, the waiting ones as waiting; past eight, one line counts the rest', () => {
    const line = (project: string, waiting = false) => ({ project, waiting });
    expect(
      traySessions('tr', { openSessions: 2, waiting: 1, sessions: [line('orchard', true), line('kiln')] }),
    ).toEqual(['orchard: seni bekliyor', 'kiln: çalışıyor']);
    const ten = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j'].map((p) => line(p));
    expect(traySessions('en', { openSessions: 10, waiting: 0, sessions: ten })).toEqual([
      'a: working',
      'b: working',
      'c: working',
      'd: working',
      'e: working',
      'f: working',
      'g: working',
      'h: working',
      'More sessions: 2',
    ]);
    expect(traySessions('en', undefined)).toEqual([]);
    expect(traySessions('en', { openSessions: 0, waiting: 0, sessions: [] })).toEqual([]);
  });

  it('a project name cannot break the menu line or run past forty characters', () => {
    const glance = (project: string) => ({ openSessions: 1, waiting: 0, sessions: [{ project, waiting: false }] });
    expect(traySessions('en', glance('evil\nname\u001b[2J\u202eexe'))).toEqual(['evil name[2Jexe: working']);
    expect(traySessions('en', glance('x'.repeat(41)))).toEqual([`${'x'.repeat(39)}…: working`]);
    expect(traySessions('en', glance('x'.repeat(40)))).toEqual([`${'x'.repeat(40)}: working`]);
  });

  it('the marks are PNG files of the asked size, and the three states differ in shape, not only colour', () => {
    const pixels = (png: Buffer) => {
      expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
      expect(png.readUInt32BE(16)).toBe(32);
      expect(png.readUInt32BE(20)).toBe(32);
      const idat = png.indexOf('IDAT');
      const length = png.readUInt32BE(idat - 4);
      return inflateSync(png.subarray(idat + 4, idat + 4 + length));
    };
    // The alpha of the centre pixel (row 16, column 16): the dot is filled, the ring is hollow.
    const alphaAt = (raw: Buffer, x: number, y: number) => raw[y * (32 * 4 + 1) + 1 + x * 4 + 3];
    const running = pixels(trayMark('running', 32));
    const waiting = pixels(trayMark('waiting', 32));
    const stopped = pixels(trayMark('stopped', 32));
    expect(alphaAt(running, 16, 16)).toBe(255);
    expect(alphaAt(waiting, 16, 16)).toBe(0);
    expect(alphaAt(stopped, 16, 16)).toBe(255);
    // The cross: a point on a diagonal is drawn in the stopped mark, empty in the ring.
    expect(alphaAt(stopped, 12, 12)).toBe(255);
    expect(alphaAt(waiting, 12, 12)).toBe(0);
    // A corner is clear in each.
    expect(alphaAt(running, 0, 0)).toBe(0);
    expect(appIcon(256).readUInt32BE(16)).toBe(256);
  });
});

describe('[ENT-KURULUM] the app settings file', () => {
  it('both questions are off until the person answers; the start-at-login question is not yet asked', () => {
    expect(DEFAULT_SETTINGS).toEqual({ loginAsked: false, openAtLogin: false, autoUpdate: false });
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
  });

  it('reads the three answers and fills what is missing with the default', () => {
    expect(parseSettings('{"loginAsked":true,"openAtLogin":true,"autoUpdate":false}')).toEqual({
      loginAsked: true,
      openAtLogin: true,
      autoUpdate: false,
    });
    expect(parseSettings('{"loginAsked":true}')).toEqual({ loginAsked: true, openAtLogin: false, autoUpdate: false });
  });

  it('a broken file, a wrong type or a list is the default, never half read', () => {
    for (const text of ['', '{', 'null', '[]', '{"openAtLogin":"yes"}', '{"autoUpdate":1}']) {
      expect(parseSettings(text), text).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("the app's language follows the engine's variable, else the system's", () => {
    expect(appLang({ [`${brand.envPrefix}LANG`]: 'en' }, 'tr-TR')).toBe('en');
    expect(appLang({}, 'tr-TR')).toBe('tr');
    expect(appLang({ [`${brand.envPrefix}LANG`]: 'de' }, 'en-US')).toBe('en');
  });
});
