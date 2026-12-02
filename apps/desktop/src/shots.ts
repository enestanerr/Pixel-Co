// The Browser port in the desktop app (docs/21 §4, docs/14 §4, A13.3, decision 0033): the checkpoints'
// screenshots are taken by the app's own browser, so `playwright-core` and a system browser are not
// needed. It works by the same rules as the system browser (decision 0030 items 1 and 11):
// - Each shoot opens a window that is never shown, drawn off screen, in a session of its own kept in
//   memory alone.
// - Every request outside the preview origin is cancelled: `http://127.0.0.1:<port>` or
//   `http://[::1]:<port>`, its sockets and its blob URLs are the only ones allowed.
// - Every permission and download is refused, and a window the page opens is closed.
// - WebRTC sends nothing over UDP.
// - The shoot opens the target's `src` first, then each page at each width, the first screen only.
// - Every step has a time limit, and the caller's signal closes the window at once.
import {
  allowRequest,
  BROWSER_IDLE_MS,
  BROWSER_NAV_MS,
  BROWSER_SHOT_MS,
  type Browser,
  type Capture,
  pageUrl,
  previewOrigin,
  type ShootOutcome,
  type ShootPlan,
} from '@seyir/engine/browser';
import { BrowserWindow, session } from 'electron';

let shoots = 0;

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Rejects after `ms` unless the promise settles first. */
function within<T>(p: Promise<T>, ms: number): Promise<T> {
  return Promise.race([p, wait(ms).then(() => Promise.reject(new Error('timeout')))]);
}

/** Opens `url`: true when there is a page to shoot (a page that only took long to load counts). */
async function open(win: BrowserWindow, url: string): Promise<boolean> {
  try {
    await within(win.loadURL(url), BROWSER_NAV_MS);
  } catch (err) {
    if (!(err instanceof Error) || err.message !== 'timeout') return false;
  }
  // A short wait for what the page fetches after its load event.
  await wait(Math.min(BROWSER_IDLE_MS, 1000));
  return !win.isDestroyed();
}

export class ElectronBrowser implements Browser {
  found(): boolean {
    return true;
  }

  async shoot(plan: ShootPlan, keep: (shot: Capture) => Promise<void>): Promise<ShootOutcome> {
    const own = previewOrigin(plan.origin);
    if (own === undefined || !allowRequest(plan.src, own) || !plan.src.startsWith('http:')) {
      return { ok: false, why: 'launch' };
    }
    if (plan.signal.aborted) return { ok: false, why: 'aborted' };
    const first = plan.sizes[0];
    if (first === undefined) return { ok: true, failed: 0 };

    shoots += 1;
    // No `persist:` prefix: the session lives in memory and goes with the app.
    const ses = session.fromPartition(`shots-${shoots}`);
    ses.webRequest.onBeforeRequest((details, done) => done({ cancel: !allowRequest(details.url, own) }));
    ses.setPermissionRequestHandler((_contents, _permission, done) => done(false));
    ses.setPermissionCheckHandler(() => false);
    ses.on('will-download', (e) => e.preventDefault());

    let win: BrowserWindow;
    try {
      win = new BrowserWindow({
        show: false,
        width: first.width,
        height: first.height,
        useContentSize: true,
        webPreferences: {
          session: ses,
          offscreen: true,
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
          webviewTag: false,
          spellcheck: false,
          backgroundThrottling: false,
        },
      });
    } catch {
      return { ok: false, why: 'launch' };
    }
    const contents = win.webContents;
    contents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    contents.setWindowOpenHandler(() => ({ action: 'deny' }));
    contents.on('will-navigate', (e, url) => {
      if (!allowRequest(url, own)) e.preventDefault();
    });
    contents.on('will-redirect', (e, url) => {
      if (!allowRequest(url, own)) e.preventDefault();
    });
    const stop = () => {
      if (!win.isDestroyed()) win.destroy();
    };
    plan.signal.addEventListener('abort', stop, { once: true });
    try {
      await open(win, plan.src);
      let failed = 0;
      for (const size of plan.sizes) {
        if (plan.signal.aborted || win.isDestroyed()) return { ok: false, why: 'aborted' };
        win.setContentSize(size.width, size.height);
        for (const p of plan.pages) {
          if (plan.signal.aborted || win.isDestroyed()) return { ok: false, why: 'aborted' };
          const url = pageUrl(own, p.path);
          if (url === undefined || !(await open(win, url))) {
            failed += 1;
            continue;
          }
          try {
            const image = await within(contents.capturePage(), BROWSER_SHOT_MS);
            if (image.isEmpty()) throw new Error('empty');
            await keep({ page: p, width: size.width, png: new Uint8Array(image.toPNG()) });
          } catch {
            if (plan.signal.aborted) return { ok: false, why: 'aborted' };
            failed += 1;
          }
        }
      }
      return { ok: true, failed };
    } catch {
      return plan.signal.aborted
        ? { ok: false, why: 'aborted' }
        : { ok: true, failed: plan.pages.length * plan.sizes.length };
    } finally {
      plan.signal.removeEventListener('abort', stop);
      stop();
      void ses.clearStorageData().catch(() => {});
    }
  }
}
