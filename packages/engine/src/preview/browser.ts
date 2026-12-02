// The Browser port (docs/04 §4, docs/14 §4, decision 0030 items 1 and 11): screenshots of the project's
// running app with a browser already on this machine. `SystemBrowser` drives Edge, else Chrome, through
// `playwright-core`, loaded only when it shoots; it never downloads a browser. `NoBrowser` stands in
// when neither is installed, and everything else works. The headless browser goes to the preview
// origin only: every request and socket outside `http://127.0.0.1:<port>` (or `http://[::1]:<port>`
// for a server on the IPv6 loopback) is cut in the browser, and
// no host name resolves, so the project's data and its pictures do not leave the machine. A shoot
// opens the target's `src` first (it may carry the file server's one-time key), then each page at
// each width, the first screen only. Every step has a time limit; the caller's signal closes the
// browser at once.
import fs from 'node:fs';
import path from 'node:path';
import type { SHOT_WIDTHS } from '@seyir/core';
import type { BrowserType, Page, Browser as PwBrowser } from 'playwright-core';
import { FAKE_PNG_MIN, fakePng } from './shots-png.ts';

export type ShotWidth = (typeof SHOT_WIDTHS)[number];

/** A page to shoot: its path on the origin and the file name part the engine made for it. */
export interface ShootPage {
  path: string;
  slug: string;
}

export interface ShootPlan {
  /** `http://127.0.0.1:<port>` or `http://[::1]:<port>`. */
  origin: string;
  /** Opened first; on the origin. */
  src: string;
  /** The root first. */
  pages: readonly ShootPage[];
  /** The viewport of each width; the shot is that first screen. */
  sizes: ReadonlyArray<{ width: ShotWidth; height: number }>;
  /** Aborting it closes the browser: the shoot ends at once. */
  signal: AbortSignal;
}

/** One screenshot as the browser took it. */
export interface Capture {
  page: ShootPage;
  width: ShotWidth;
  png: Uint8Array;
}

/**
 * `failed`: shots of the plan that were not kept (the page did not open, the shot timed out or `keep`
 * refused it). Not ok: no browser, it would not start, the signal ended it, or it broke.
 */
export type ShootOutcome = { ok: true; failed: number } | { ok: false; why: 'no-browser' | 'launch' | 'aborted' };

export interface Browser {
  /** Whether a system browser is installed; the answer is kept. */
  found(): boolean;
  /** Shoots the plan, handing each screenshot to `keep` (a rejection counts the shot as failed). */
  shoot(plan: ShootPlan, keep: (shot: Capture) => Promise<void>): Promise<ShootOutcome>;
}

// --- the route filter ---------------------------------------------------------------------------

const ORIGIN = /^http:\/\/(127\.0\.0\.1|\[::1\]):(\d{1,5})$/;

/**
 * The origin as URLs write it when it is `http://127.0.0.1:<port>` or `http://[::1]:<port>` (a server
 * on the IPv6 loopback only, decision 0030 item 5); undefined for any other.
 */
export function previewOrigin(origin: string): string | undefined {
  const m = ORIGIN.exec(origin);
  if (!m) return undefined;
  const port = Number(m[2]);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) return undefined;
  return new URL(`http://${m[1]}:${port}/`).origin;
}

/**
 * Whether the headless browser may make this request: only to the preview origin itself (HTTP, its
 * sockets on the same host and port, and its own `blob:` URLs). Every other scheme, host and port is
 * refused: `localhost`, another port of 127.0.0.1, `https:`, `wss:`, `data:`, `file:` and the rest.
 */
export function allowRequest(url: string, origin: string): boolean {
  const own = previewOrigin(origin);
  if (own === undefined) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  switch (u.protocol) {
    case 'http:':
    case 'blob:':
      return u.origin === own;
    case 'ws:':
      return u.username === '' && u.password === '' && new URL(`http://${u.host}/`).origin === own;
    default:
      return false;
  }
}

function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** A path to shoot: `/` and below, no `//`, `\`, control character or fragment, at most 2048 characters. */
export function isPagePath(p: string): boolean {
  return (
    p.length >= 1 &&
    p.length <= 2048 &&
    p.startsWith('/') &&
    !p.startsWith('//') &&
    !p.includes('\\') &&
    !p.includes('#') &&
    !hasControl(p)
  );
}

/** The page's address on the origin; undefined when the path would leave it. */
export function pageUrl(origin: string, p: string): string | undefined {
  const own = previewOrigin(origin);
  if (own === undefined || !isPagePath(p)) return undefined;
  try {
    const u = new URL(p, `${own}/`);
    return u.origin === own ? u.href : undefined;
  } catch {
    return undefined;
  }
}

// --- finding a browser --------------------------------------------------------------------------

/** The channels tried, in order (docs/14 §4). */
export const CHANNELS = ['msedge', 'chrome'] as const;
export type Channel = (typeof CHANNELS)[number];

/** Where Playwright 1.65.1 looks for each channel (its registry), so the answer matches its launch. */
const INSTALLED: Readonly<Record<Channel, Readonly<Record<string, string>>>> = {
  msedge: {
    win32: '\\Microsoft\\Edge\\Application\\msedge.exe',
    darwin: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    linux: '/opt/microsoft/msedge/msedge',
  },
  chrome: {
    win32: '\\Google\\Chrome\\Application\\chrome.exe',
    darwin: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    linux: '/opt/google/chrome/chrome',
  },
};

type Env = Readonly<Record<string, string | undefined>>;

/** An environment variable, by name in any case (Windows names are case blind). */
function envVar(env: Env, name: string): string | undefined {
  if (env[name] !== undefined) return env[name];
  const upper = name.toUpperCase();
  for (const [k, v] of Object.entries(env)) if (k.toUpperCase() === upper) return v;
  return undefined;
}

/** The channels whose browser is installed, in the order tried. Only the file system is looked at. */
export function installedChannels(env: Env, platform: string, exists: (file: string) => boolean): Channel[] {
  const out: Channel[] = [];
  for (const channel of CHANNELS) {
    const suffix = INSTALLED[channel][platform];
    if (suffix === undefined) continue;
    let files: string[];
    if (platform === 'win32') {
      const drive = envVar(env, 'HOMEDRIVE');
      const prefixes = [
        envVar(env, 'LOCALAPPDATA'),
        envVar(env, 'PROGRAMFILES'),
        envVar(env, 'PROGRAMFILES(X86)'),
        drive === undefined ? undefined : `${drive}\\Program Files`,
        drive === undefined ? undefined : `${drive}\\Program Files (x86)`,
      ].filter((p): p is string => p !== undefined && p !== '');
      files = prefixes.map((p) => path.win32.join(p, suffix));
    } else {
      files = [suffix];
    }
    if (files.some((f) => exists(f))) out.push(channel);
  }
  return out;
}

const canAccess = (file: string): boolean => {
  try {
    fs.accessSync(file);
    return true;
  } catch {
    return false;
  }
};

// --- the system browser ---------------------------------------------------------------------------

/** Time limits of one shoot's steps. */
export const BROWSER_LAUNCH_MS = 30_000;
export const BROWSER_NAV_MS = 20_000;
export const BROWSER_IDLE_MS = 3_000;
export const BROWSER_SHOT_MS = 10_000;
export const BROWSER_CLOSE_MS = 10_000;

/**
 * Flags on top of Playwright's own: no host name resolves (the route filter cuts requests by address;
 * this cuts DNS look-ups and connections the filter never sees, such as a prefetch), and WebRTC
 * sends nothing over UDP.
 */
export const BROWSER_ARGS = [
  '--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1 , EXCLUDE ::1 , EXCLUDE [::1]',
  '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
  '--webrtc-ip-handling-policy=disable_non_proxied_udp',
] as const;

export interface SystemBrowserOptions {
  env: Env;
  platform?: string;
  /** Whether a file is there (the browser's executable). */
  exists?: (file: string) => boolean;
  /** Loads `playwright-core`; by a dynamic import when left out. */
  load?: () => Promise<{ chromium: BrowserType }>;
}

const loadPlaywright = async (): Promise<{ chromium: BrowserType }> => {
  const pw = await import('playwright-core');
  return { chromium: pw.chromium };
};

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref?.();
  });
}

async function closeQuietly(browser: PwBrowser): Promise<void> {
  await Promise.race([browser.close().catch(() => {}), wait(BROWSER_CLOSE_MS)]);
}

/** Opens `url`: true when there is a page to shoot (a page that only took long to load counts). */
async function open(page: Page, url: string): Promise<boolean> {
  try {
    await page.goto(url, { waitUntil: 'load', timeout: BROWSER_NAV_MS });
  } catch (err) {
    if (!(err instanceof Error) || err.name !== 'TimeoutError') return false;
  }
  await page.waitForLoadState('networkidle', { timeout: BROWSER_IDLE_MS }).catch(() => {});
  return true;
}

export class SystemBrowser implements Browser {
  private readonly opts: SystemBrowserOptions;
  private channels: Channel[] | undefined;

  constructor(opts: SystemBrowserOptions) {
    this.opts = opts;
  }

  found(): boolean {
    this.channels ??= installedChannels(
      this.opts.env,
      this.opts.platform ?? process.platform,
      this.opts.exists ?? canAccess,
    );
    return this.channels.length > 0;
  }

  async shoot(plan: ShootPlan, keep: (shot: Capture) => Promise<void>): Promise<ShootOutcome> {
    if (!this.found()) return { ok: false, why: 'no-browser' };
    const own = previewOrigin(plan.origin);
    if (own === undefined || !allowRequest(plan.src, own) || !plan.src.startsWith('http:'))
      return { ok: false, why: 'launch' };
    if (plan.signal.aborted) return { ok: false, why: 'aborted' };
    let chromium: BrowserType;
    try {
      chromium = (await (this.opts.load ?? loadPlaywright)()).chromium;
    } catch {
      return { ok: false, why: 'launch' };
    }
    let browser: PwBrowser | undefined;
    for (const channel of this.channels ?? []) {
      if (plan.signal.aborted) return { ok: false, why: 'aborted' };
      try {
        browser = await chromium.launch({
          channel,
          headless: true,
          timeout: BROWSER_LAUNCH_MS,
          args: [...BROWSER_ARGS],
          // The engine stops itself and closes the browser; Playwright's own signal handlers stay out.
          handleSIGINT: false,
          handleSIGTERM: false,
          handleSIGHUP: false,
        });
        break;
      } catch {
        // the next channel
      }
    }
    if (!browser) {
      // Asked again next time: the browser may have been installed or removed since.
      this.channels = undefined;
      return { ok: false, why: 'launch' };
    }
    const running = browser;
    const stop = () => void closeQuietly(running);
    plan.signal.addEventListener('abort', stop, { once: true });
    try {
      return await this.shootIn(running, own, plan, keep);
    } catch {
      return plan.signal.aborted
        ? { ok: false, why: 'aborted' }
        : { ok: true, failed: plan.pages.length * plan.sizes.length };
    } finally {
      plan.signal.removeEventListener('abort', stop);
      await closeQuietly(running);
    }
  }

  private async shootIn(
    browser: PwBrowser,
    own: string,
    plan: ShootPlan,
    keep: (shot: Capture) => Promise<void>,
  ): Promise<ShootOutcome> {
    const first = plan.sizes[0];
    if (first === undefined) return { ok: true, failed: 0 };
    const context = await browser.newContext({
      viewport: { width: first.width, height: first.height },
      deviceScaleFactor: 1,
      serviceWorkers: 'block',
      acceptDownloads: false,
    });
    await context.route(
      () => true,
      (route) =>
        (allowRequest(route.request().url(), own) ? route.continue() : route.abort('blockedbyclient')).catch(() => {}),
    );
    await context.routeWebSocket(
      () => true,
      (ws) => {
        if (allowRequest(ws.url(), own)) ws.connectToServer();
        else void ws.close().catch(() => {});
      },
    );
    const page = await context.newPage();
    // A window the page opens is closed at once.
    context.on('page', (p) => {
      if (p !== page) void p.close().catch(() => {});
    });
    page.setDefaultTimeout(BROWSER_NAV_MS);
    await open(page, plan.src);
    let failed = 0;
    for (const size of plan.sizes) {
      if (plan.signal.aborted) return { ok: false, why: 'aborted' };
      await page.setViewportSize({ width: size.width, height: size.height });
      for (const p of plan.pages) {
        if (plan.signal.aborted) return { ok: false, why: 'aborted' };
        const url = pageUrl(own, p.path);
        if (url === undefined || !(await open(page, url))) {
          failed += 1;
          continue;
        }
        try {
          const png = await page.screenshot({
            type: 'png',
            timeout: BROWSER_SHOT_MS,
            animations: 'disabled',
            caret: 'hide',
            scale: 'css',
          });
          await keep({ page: p, width: size.width, png });
        } catch {
          if (plan.signal.aborted) return { ok: false, why: 'aborted' };
          failed += 1;
        }
      }
    }
    return { ok: true, failed };
  }
}

/** No browser on this machine: screenshots say so and nothing else changes. */
export class NoBrowser implements Browser {
  found(): boolean {
    return false;
  }

  async shoot(): Promise<ShootOutcome> {
    return { ok: false, why: 'no-browser' };
  }
}

// --- the test browser -----------------------------------------------------------------------------

export interface FakeBrowserOptions {
  /** Whether a browser is "installed" (true). */
  found?: boolean;
  /** Bytes of every image (`FAKE_PNG_MIN` at least). */
  bytes?: number;
  /** Shots that fail: the page did not open. */
  fail?: (path: string, width: number) => boolean;
  /** Every shoot fails to start. */
  launchFails?: boolean;
}

/** A browser for tests: no process, PNG headers of the asked size, shoots held until released. */
export class FakeBrowser implements Browser {
  /** Every plan handed to `shoot`, in order. */
  readonly plans: ShootPlan[] = [];
  private readonly opts: FakeBrowserOptions;
  private gate: Promise<void> | undefined;
  private release: (() => void) | undefined;

  constructor(opts: FakeBrowserOptions = {}) {
    this.opts = opts;
  }

  found(): boolean {
    return this.opts.found ?? true;
  }

  /** Holds every shoot before its first shot until the returned function is called. */
  hold(): () => void {
    this.gate = new Promise<void>((resolve) => {
      this.release = resolve;
    });
    return () => {
      this.release?.();
      this.gate = undefined;
      this.release = undefined;
    };
  }

  async shoot(plan: ShootPlan, keep: (shot: Capture) => Promise<void>): Promise<ShootOutcome> {
    this.plans.push(plan);
    if (!this.found()) return { ok: false, why: 'no-browser' };
    if (this.opts.launchFails) return { ok: false, why: 'launch' };
    const gate = this.gate;
    if (gate) {
      await new Promise<void>((resolve) => {
        void gate.then(resolve);
        plan.signal.addEventListener('abort', () => resolve(), { once: true });
      });
    }
    let failed = 0;
    for (const size of plan.sizes) {
      for (const p of plan.pages) {
        if (plan.signal.aborted) return { ok: false, why: 'aborted' };
        if (this.opts.fail?.(p.path, size.width)) {
          failed += 1;
          continue;
        }
        try {
          await keep({
            page: p,
            width: size.width,
            png: fakePng(size.width, size.height, this.opts.bytes ?? FAKE_PNG_MIN),
          });
        } catch {
          failed += 1;
        }
      }
    }
    return { ok: true, failed };
  }
}
