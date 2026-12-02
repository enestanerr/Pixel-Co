// The desktop app's rules that need no Electron (docs/21 §4, docs/20 §8, decision 0033). They cover:
// - which address the main window may show;
// - what a link the workshop opens leads to;
// - which permission a page may have;
// - the tray's state in words;
// - the app's own settings file.
// Pure: the tests run them without the app.
import { brand, envVar, isLang, type Lang, langFromLocale, t, withoutControls } from '@seyir/core';
import type { DesktopGlance } from '@seyir/engine';
import { previewOrigin } from '@seyir/engine/browser';
import { z } from 'zod';
import type { Mark } from './icon.ts';

/** The workshop's origin: the engine on 127.0.0.1 at its port. */
export function workshopOrigin(port: number): string {
  return `http://127.0.0.1:${port}`;
}

function parse(url: string): URL | undefined {
  try {
    return new URL(url);
  } catch {
    return undefined;
  }
}

/** Whether the main window may show `url`: the workshop's origin, nothing else (no remote content). */
export function isWorkshopUrl(url: string, port: number): boolean {
  const u = parse(url);
  return (
    u !== undefined &&
    u.protocol === 'http:' &&
    u.username === '' &&
    u.password === '' &&
    u.origin === workshopOrigin(port)
  );
}

const LOOPBACK_NAMES = new Set(['localhost', '0.0.0.0', '[::]', '[::1]']);

function isLoopbackName(host: string): boolean {
  const h = host.toLowerCase();
  return LOOPBACK_NAMES.has(h) || h.endsWith('.localhost') || /^127\./.test(h) || /^\[::ffff:7f/.test(h);
}

export type LinkTarget =
  | { kind: 'preview'; origin: string; url: string }
  | { kind: 'external'; url: string }
  | { kind: 'refused' };

const REFUSED: LinkTarget = { kind: 'refused' };

/**
 * What a link the workshop opens in a new window leads to.
 * - The project's running app on the loopback (`http://127.0.0.1:<port>` or `http://[::1]:<port>`,
 *   another port than the workshop's) opens in the preview window, in its own session.
 * - A web page elsewhere (`https:` or `http:`) opens in the person's browser.
 * - Everything else is refused: `file:`, `javascript:`, `data:`, the workshop itself, a link with a
 *   user name, or another loopback name such as `localhost`.
 */
export function linkTarget(url: string, workshopPort: number): LinkTarget {
  const u = parse(url);
  if (u === undefined || u.username !== '' || u.password !== '') return REFUSED;
  const own = previewOrigin(u.origin);
  if (own !== undefined)
    return own === workshopOrigin(workshopPort) ? REFUSED : { kind: 'preview', origin: own, url: u.href };
  if ((u.protocol === 'https:' || u.protocol === 'http:') && !isLoopbackName(u.hostname)) {
    return { kind: 'external', url: u.href };
  }
  return REFUSED;
}

/**
 * The permissions a page may have. The workshop may show notifications (docs/17 §8) and write to the
 * clipboard (its copy buttons); every other permission, and every permission of any other page (the
 * preview, the screenshots), is refused.
 */
export function allowPermission(permission: string, requestingUrl: string, port: number): boolean {
  if (!isWorkshopUrl(requestingUrl, port)) return false;
  return permission === 'notifications' || permission === 'clipboard-sanitized-write';
}

/** The language of the app's own words: the engine's variable, else the system's. */
export function appLang(env: Readonly<Record<string, string | undefined>>, locale: string | undefined): Lang {
  const fromEnv = env[envVar.lang];
  return isLang(fromEnv) ? fromEnv : langFromLocale(locale);
}

/** The tray's state: stopped once the engine ended, waiting when a session waits for the person. */
export function trayState(glance: DesktopGlance | undefined, stopped: boolean): Mark {
  if (stopped) return 'stopped';
  return glance !== undefined && glance.waiting > 0 ? 'waiting' : 'running';
}

/**
 * The tray's tooltip and the menu's first lines. The open session count is shown only when the
 * engine gave it: an engine that did not answer gets no number.
 */
export function trayWords(lang: Lang, mark: Mark, glance: DesktopGlance | undefined): string[] {
  const app = brand.name;
  if (mark === 'stopped') return [t(lang, 'desktop.tray.stopped', { app })];
  const lines =
    mark === 'waiting' && glance !== undefined
      ? [t(lang, 'desktop.tray.waiting', { count: glance.waiting })]
      : [t(lang, 'desktop.tray.running', { app })];
  if (glance !== undefined) lines.push(t(lang, 'desktop.tray.sessions', { count: glance.openSessions }));
  return lines;
}

/** Sessions the tray menu lists by name; the rest are counted on one line. */
export const TRAY_SESSIONS = 8;
const PROJECT_CHARS = 40;

/** A project's name as one short menu line: line breaks become spaces, other control characters go. */
function shortName(name: string): string {
  const flat = withoutControls(name).replace(/\s+/g, ' ').trim();
  return flat.length > PROJECT_CHARS ? `${flat.slice(0, PROJECT_CHARS - 1)}…` : flat;
}

/**
 * The menu's session lines (docs/21 §4): each open session by its project and whether it waits for
 * the person, the waiting ones first as the engine ordered them; past eight, one line counts the rest.
 */
export function traySessions(lang: Lang, glance: DesktopGlance | undefined): string[] {
  if (glance === undefined) return [];
  const shown = glance.sessions.slice(0, TRAY_SESSIONS).map((s) =>
    t(lang, s.waiting ? 'desktop.tray.session.waiting' : 'desktop.tray.session.working', {
      project: shortName(s.project),
    }),
  );
  const rest = glance.sessions.length - shown.length;
  return rest > 0 ? [...shown, t(lang, 'desktop.tray.session.more', { count: rest })] : shown;
}

/** The app's own settings, in `desktop.json` of the engine home. */
export const DesktopSettings = z.object({
  /** The start-at-login question was asked (on the first open, docs/21 §4). */
  loginAsked: z.boolean().default(false),
  /** Off by default; the person turns it on. */
  openAtLogin: z.boolean().default(false),
  /** The update check when the app opens: an outside request, off by default (docs/20 §6). */
  autoUpdate: z.boolean().default(false),
});
export type DesktopSettings = z.infer<typeof DesktopSettings>;

export const DEFAULT_SETTINGS: DesktopSettings = { loginAsked: false, openAtLogin: false, autoUpdate: false };

/** The settings in a file's text: tolerant, as every file read from disk; anything unknown is the default. */
export function parseSettings(text: string | undefined): DesktopSettings {
  if (text === undefined) return { ...DEFAULT_SETTINGS };
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  const read = DesktopSettings.safeParse(json);
  return read.success ? read.data : { ...DEFAULT_SETTINGS };
}
