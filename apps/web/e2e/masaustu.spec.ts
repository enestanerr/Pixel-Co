// group: U2U-IZLE, GUV-YEREL, U2U-ONIZLEME
// The built desktop app (docs/21 §4, PLAN §3 A13 gate, decision 0033): the unpacked app that
// tools/desktop.ts makes, started as the person starts it, in temporary folders. Its window is made
// but never shown (`<prefix>DESKTOP_HIDDEN`), so a run takes no screen and no focus.
// - The shipped app's fuses are checked as built.
// - Playwright drives Electron through `--inspect`, which the shipped app refuses. The tests run a
//   copy with that one fuse turned on, and check the copy differs in that fuse alone.
// - The engine inside the app is held to the browser's rules: 127.0.0.1 alone, the token, Host and
//   Origin. The window has no Node and does not leave the workshop.
// - A recorded flow played into the app's engine shows in its window as in the browser. Quitting
//   stops the engine and removes its lock file. On disk the app leaves its browser profile alone,
//   which the uninstaller removes.
// - A page that refuses frames opens in the preview window, which has no bridge to the app and does
//   not move to another origin. A checkpoint's screenshots come from the app's own browser, with
//   no system browser to be found, and that browser sends nothing outside the
//   preview origin: the page asks another port of 127.0.0.1, which hears the preview window (whose
//   page is the person's own) and nothing from the screenshots.
// The start-at-login question is answered beforehand in the app's settings file. That keeps the
// question from showing, and the test never touches the system's login items.
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { type ElectronApplication, _electron as electron, type Page, test } from '@playwright/test';
import { brand, envVar, t } from '@seyir/core';
import { pageToken } from './agent.ts';
import { checkpoint, freePort, outsideCounter, writeSample } from './bench.ts';
import { type Engine, type EngineDirs, engineDirs, engineEnv, repoRoot, runCli } from './engine.ts';
import { expect, expectedFeed, flow, mappedSession, projectCard, shownFeed, takeErrors } from './fixtures.ts';
import { cleanTemp } from './repo.ts';

/** The unpacked app tools/desktop.ts builds; the gate and `tools/e2e.ts` build it first and name it. */
const SHIPPED =
  process.env.E2E_DESKTOP ?? path.join(repoRoot, 'dist', 'desktop', 'release', 'win-unpacked', `${brand.name}.exe`);
const SESSION = '0a13c0de-0a13-4c3d-9e8f-00000000a013';

/** What the tests use of @electron/fuses 1.8 (its `dist/index.d.ts`), loaded from the app's own folder. */
interface Fuses {
  getCurrentFuseWire(exe: string): Promise<Record<string, unknown>>;
  flipFuses(exe: string, config: Record<string, unknown>): Promise<number>;
}
const fuses = createRequire(path.join(repoRoot, 'apps', 'desktop', 'package.json'))('@electron/fuses') as Fuses;

// The wire's bytes: ASCII '0' is off, '1' is on. The indices are Electron's fuse order (FuseV1Options).
const OFF = 48;
const ON = 49;
const SHIPPED_WIRE = {
  0: OFF, // RunAsNode
  1: ON, // EnableCookieEncryption
  2: OFF, // EnableNodeOptionsEnvironmentVariable
  3: OFF, // EnableNodeCliInspectArguments
  4: ON, // EnableEmbeddedAsarIntegrityValidation
  5: ON, // OnlyLoadAppFromAsar
  6: OFF, // LoadBrowserProcessSpecificV8Snapshot
  7: OFF, // GrantFileProtocolExtraPrivileges
};
const INSPECT = 3;

const wireOf = async (exe: string) => {
  const wire = await fuses.getCurrentFuseWire(exe);
  return Object.fromEntries(Object.keys(SHIPPED_WIRE).map((k) => [k, wire[k]]));
};

let copyRoot = '';
let testExe = '';

test.beforeAll(async () => {
  test.setTimeout(180_000);
  if (!existsSync(SHIPPED)) throw new Error(`no built app at ${SHIPPED}: run node tools/desktop.ts first`);
  copyRoot = mkdtempSync(path.join(os.tmpdir(), 'e2e-desktop-app-'));
  cpSync(path.dirname(SHIPPED), copyRoot, { recursive: true });
  testExe = path.join(copyRoot, path.basename(SHIPPED));
  await fuses.flipFuses(testExe, { version: '1', [INSPECT]: true });
});

test.afterAll(() => {
  cleanTemp();
  // The app's helper processes let go of its files a few seconds after it quits.
  if (copyRoot !== '') rmSync(copyRoot, { recursive: true, force: true, maxRetries: 40, retryDelay: 500 });
});

interface Desktop {
  app: ElectronApplication;
  page: Page;
  /** The command line against the app's engine, as the browser tests' engine. */
  engine: Engine;
  dirs: EngineDirs;
  errors: string[];
}

/** The app started in new temporary folders and signed in on the projects page, in Turkish. */
async function launch(): Promise<Desktop> {
  const dirs = engineDirs('e2e-desktop-');
  writeFileSync(path.join(dirs.home, 'desktop.json'), '{"loginAsked":true}\n');
  const env: NodeJS.ProcessEnv = { ...engineEnv(dirs), [envVar.desktopHidden]: '1', [envVar.lang]: 'tr' };
  // No system browser can be found: the folders a fallback would search (LOCALAPPDATA is already the
  // stand-in profile's) point at an empty folder. A checkpoint's thumbnails can then only come from
  // the app's own browser; a fallback to a system one would leave them undone (test audit U1).
  const noBrowsers = path.join(dirs.root, 'no-browsers');
  mkdirSync(noBrowsers, { recursive: true });
  const hidden = new Set(['PROGRAMFILES', 'PROGRAMFILES(X86)', 'PROGRAMW6432', 'HOMEDRIVE']);
  for (const k of Object.keys(env)) if (hidden.has(k.toUpperCase())) delete env[k];
  env.ProgramFiles = noBrowsers;
  env['ProgramFiles(x86)'] = noBrowsers;
  env.ProgramW6432 = noBrowsers;
  const app = await electron.launch({
    executablePath: testExe,
    args: [],
    env: Object.fromEntries(Object.entries(env).filter((e): e is [string, string] => e[1] !== undefined)),
    timeout: 60_000,
  });
  const page = await app.firstWindow();
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
  });
  // The app signs in by itself. The stored choices go in before the page's first script, as in the
  // browser tests, and the page is read again with them: the first run done, Turkish, simple voice.
  await expect(page.getByTestId('first-run').or(page.getByTestId('projects-page'))).toBeVisible({ timeout: 60_000 });
  await app.context().addInitScript(() => {
    localStorage.setItem('lang', 'tr');
    localStorage.setItem('voice', 'simple');
    localStorage.setItem('firstRun', 'done');
  });
  // The first run has its own route; the projects page is the start.
  await page.evaluate(() => {
    location.hash = '#/';
  });
  await page.reload();
  await expect(page.getByTestId('projects-page')).toBeVisible();
  const port = Number(new URL(page.url()).port);
  const engine: Engine = {
    url: `http://127.0.0.1:${port}`,
    port,
    home: dirs.home,
    agentDir: dirs.agentDir,
    userHome: dirs.userHome,
    link: () => Promise.reject(new Error('the app signs in by itself')),
    replay: (file, speed) => runCli(['replay', file, '--speed', String(speed)], env),
    cli: (args) => runCli(args, env),
    stop: () => app.close(),
  };
  return { app, page, engine, dirs, errors };
}

async function finish(d: Desktop): Promise<void> {
  await d.app.close().catch(() => {});
  rmSync(d.dirs.root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
}

/**
 * The network probe, a process of its own (tools/stand-ins/probe.ts): in the product folders only the
 * engine opens sockets, and this spec is one of them.
 */
const PROBE = path.join(repoRoot, 'tools', 'stand-ins', 'probe.ts');
const runFile = promisify(execFile);

async function probe(args: readonly string[], token = ''): Promise<string> {
  const { stdout } = await runFile(process.execPath, [PROBE, ...args], {
    env: { ...process.env, PROBE_TOKEN: token },
    timeout: 20_000,
    windowsHide: true,
  });
  return stdout.trim();
}

const POWERSHELL = path.join(
  process.env.SystemRoot ?? 'C:\\Windows',
  'System32',
  'WindowsPowerShell',
  'v1.0',
  'powershell.exe',
);
/** The app's process and every process under it, and what each listens on, as Windows lists them. */
const LISTENERS = [
  '$root = [int]$env:E2E_ROOT_PID',
  '$all = @(Get-CimInstance Win32_Process | Select-Object ProcessId, ParentProcessId)',
  '$ids = [System.Collections.Generic.HashSet[int]]::new(); [void]$ids.Add($root)',
  'do { $n = $ids.Count; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId)) { [void]$ids.Add([int]$p.ProcessId) } } } while ($ids.Count -ne $n)',
  '$tcp = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Where-Object { $ids.Contains([int]$_.OwningProcess) } | ForEach-Object { "$($_.LocalAddress)|$($_.LocalPort)" })',
  '$udp = @(Get-NetUDPEndpoint -ErrorAction SilentlyContinue | Where-Object { $ids.Contains([int]$_.OwningProcess) } | ForEach-Object { "$($_.LocalAddress)|$($_.LocalPort)" })',
  '[pscustomobject]@{ processes = $ids.Count; tcp = $tcp; udp = $udp } | ConvertTo-Json -Compress',
].join('\n');

interface Socket {
  address: string;
  port: number;
}

/** Every TCP listener and UDP endpoint of the app's process tree (security review G11). */
async function listeners(pid: number | undefined): Promise<{ processes: number; tcp: Socket[]; udp: Socket[] }> {
  if (pid === undefined) throw new Error('the app has no process id');
  const { stdout } = await runFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', LISTENERS], {
    env: { ...process.env, E2E_ROOT_PID: String(pid) },
    timeout: 60_000,
    windowsHide: true,
  });
  const r = JSON.parse(stdout) as { processes: number; tcp: unknown; udp: unknown };
  const list = (v: unknown): Socket[] =>
    (Array.isArray(v) ? v : v === null || v === undefined ? [] : [v]).map((s) => {
      const [address = '', port = ''] = String(s).split('|');
      return { address, port: Number(port) };
    });
  return { processes: r.processes, tcp: list(r.tcp), udp: list(r.udp) };
}

/** Whether a connection to `host:port` opens; the error code when it does not. */
const connect = (host: string, port: number) => probe(['connect', host, String(port)]);

/** A request with a Host header of the test's choosing, which fetch does not let one set. */
const withHost = async (port: number, host: string, token: string) =>
  Number(await probe(['host', String(port), host], token));

test.describe('[GUV-YEREL] the desktop app as built', () => {
  test('the shipped fuses: no Node, no NODE_OPTIONS, no inspector, the app from its checked asar alone', async () => {
    expect(await wireOf(SHIPPED)).toEqual(SHIPPED_WIRE);
    // The test copy differs in the inspector fuse alone.
    expect(await wireOf(testExe)).toEqual({ ...SHIPPED_WIRE, [INSPECT]: ON });
    const resources = path.join(path.dirname(SHIPPED), 'resources');
    expect(existsSync(path.join(resources, 'app.asar'))).toBe(true);
    expect(existsSync(path.join(resources, 'app'))).toBe(false);
    expect(existsSync(path.join(resources, brand.cli, 'bin', 'cli.js'))).toBe(true);
    expect(existsSync(path.join(resources, brand.cli, 'dist', 'desktop.js'))).toBe(true);
    // The package's vendored modules, which the engine loads at start (docs/21 §3).
    for (const name of ['web-tree-sitter', '@vscode/tree-sitter-wasm', 'node-sql-parser', 'playwright-core']) {
      expect(existsSync(path.join(resources, brand.cli, 'node_modules', name, 'package.json')), name).toBe(true);
    }
  });

  test("the app's engine: 127.0.0.1 alone, the token, Host and Origin; the window has no Node and keeps to the workshop", async () => {
    test.setTimeout(180_000);
    const d = await launch();
    try {
      const { app, page, engine } = d;
      const token = await pageToken(page);
      const api = `${engine.url}/api/v1/projects`;

      // Only the loopback address answers; another address of this computer and IPv6 do not.
      expect(await connect('127.0.0.1', engine.port)).toBe('open');
      expect(await connect('::1', engine.port)).not.toBe('open');
      const lan = Object.values(os.networkInterfaces())
        .flat()
        .find((i) => i !== undefined && i.family === 'IPv4' && !i.internal)?.address;
      if (lan !== undefined) expect(await connect(lan, engine.port)).not.toBe('open');
      test.info().annotations.push({ type: 'other address', description: lan ?? 'none on this computer' });

      // Every socket of the app's processes, as Windows lists them, not only the engine's port: TCP
      // listeners on 127.0.0.1 alone with the engine's port among them, and no UDP endpoint off the
      // loopback. The test copy also listens on the debugging ports Playwright asks for, on 127.0.0.1.
      const sockets = await listeners(app.process().pid);
      test.info().annotations.push({
        type: 'listeners',
        description: `${sockets.processes} processes; tcp ${sockets.tcp.map((s) => `${s.address}:${s.port}`).join(', ')}; udp ${sockets.udp.length}`,
      });
      expect(sockets.processes).toBeGreaterThan(1);
      expect(sockets.tcp.map((s) => s.port)).toContain(engine.port);
      expect(sockets.tcp.filter((s) => s.address !== '127.0.0.1')).toEqual([]);
      expect(sockets.udp.filter((s) => s.address !== '127.0.0.1' && s.address !== '::1')).toEqual([]);

      // The token, the Host and the Origin, as in the browser.
      expect((await fetch(api)).status).toBe(401);
      expect((await fetch(api, { headers: { authorization: 'Bearer wrong' } })).status).toBe(401);
      expect((await fetch(api, { headers: { authorization: `Bearer ${token}` } })).status).toBe(200);
      const foreign = await fetch(api, {
        headers: { authorization: `Bearer ${token}`, origin: 'http://evil.example' },
      });
      expect(foreign.status).toBe(403);
      expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
      expect(await withHost(engine.port, `evil.example:${engine.port}`, token)).toBe(403);
      expect(await withHost(engine.port, `127.0.0.1:${engine.port}`, token)).toBe(200);

      // Every page process runs in the sandbox, as the system reports it.
      const pages = await app.evaluate(({ app: a }) =>
        a
          .getAppMetrics()
          .filter((m) => m.type === 'Tab')
          .map((m) => m.sandboxed),
      );
      expect(pages.length).toBeGreaterThan(0);
      expect(pages.every((s) => s === true)).toBe(true);
      // The page sees no Node; the bridge carries the update card's four calls and nothing else.
      expect(
        await page.evaluate(() => {
          const w = window as unknown as Record<string, unknown>;
          const bridge = w.desktopBridge as Record<string, Record<string, unknown>> | undefined;
          return {
            require: typeof w.require,
            process: typeof w.process,
            bridge: Object.keys(bridge ?? {}),
            updates: Object.keys(bridge?.updates ?? {}).sort(),
          };
        }),
      ).toEqual({
        require: 'undefined',
        process: 'undefined',
        bridge: ['updates'],
        updates: ['check', 'download', 'setAuto', 'state'],
      });

      // The window does not leave the workshop, and a page it opens to a refused address opens nothing.
      const before = page.url();
      await page.evaluate(() => {
        window.location.href = 'http://localhost:9/';
      });
      expect(await page.evaluate(() => window.open('http://localhost:9/'))).toBeNull();
      await page.waitForTimeout(1000);
      expect(page.url()).toBe(before);
      // Read from the page itself: Playwright counts the stopped navigation as one still on its way.
      expect(
        await page.evaluate(() => ({
          origin: location.origin,
          projects: document.querySelector('[data-testid="projects-page"]') !== null,
        })),
      ).toEqual({ origin: engine.url, projects: true });
      expect(await app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows().length)).toBe(1);

      // The update card, in the app alone. This build has no release address: a check sends nothing
      // and says so, in one sentence in the simple voice.
      await page.evaluate(() => {
        location.hash = '#/baglanti';
      });
      // The outside-requests card points to this card for the update check, rather than "not yet".
      await expect(page.getByTestId('outbound-updates-state')).toHaveText(t('tr', 'ui.outbound.updates.app'));
      const card = page.getByTestId('desktop-updates');
      await expect(card.getByTestId('desktop-updates-version')).toHaveText('Bu sürüm: 0.1.0');
      await expect(card.getByTestId('desktop-updates-what')).toHaveText(t('tr', 'ui.desktop.updates.what'));
      await expect(card.getByTestId('desktop-updates-auto')).not.toBeChecked();
      await card.getByTestId('desktop-updates-check').click();
      const state = card.getByTestId('desktop-updates-state');
      await expect(state).toHaveAttribute('data-state', 'no-feed');
      await expect(state).toHaveText(t('tr', 'desktop.update.noFeed'));
      await expect(card.getByTestId('desktop-updates-what')).toHaveCount(0);
      // The check at opening is the person's choice, kept in the app's settings file.
      const settings = () =>
        (JSON.parse(readFileSync(path.join(engine.home, 'desktop.json'), 'utf8')) as { autoUpdate?: unknown })
          .autoUpdate;
      await card.getByTestId('desktop-updates-auto').check();
      await expect.poll(settings).toBe(true);
      await card.getByTestId('desktop-updates-auto').uncheck();
      await expect.poll(settings).toBe(false);
      expect(d.errors).toEqual([]);
    } finally {
      await finish(d);
    }
  });
});

test.describe('[U2U-IZLE] the desktop app follows a recorded flow', () => {
  test('a failing build and its fix shows as in the browser; quitting stops the engine and frees its port', async () => {
    test.setTimeout(180_000);
    const d = await launch();
    try {
      const { app, page, engine } = d;
      const playing = engine.replay(flow('hata-duzeltme'), 4);
      await projectCard(page, 'notes').click();
      await expect(page.getByTestId('workshop-page')).toBeVisible();
      expect((await playing).code).toBe(0);

      const expected = await expectedFeed('hata-duzeltme', 'tr');
      const shown = expected.feed.map((turn) => ({
        header: turn.prompt === null ? t('tr', 'narrator.turn.start') : `▸ “${turn.prompt}”`,
        lines: turn.lines,
      }));
      await expect.poll(() => shownFeed(page)).toEqual(shown);
      await expect(page.getByTestId('now-text')).toHaveText(t('tr', 'narrator.state.waiting-user'));
      await page.getByTestId('workshop-tab-fuel').click();
      await expect(page.getByTestId('fuel-tokens')).toHaveText('6.650 belirteç');
      await expect(page.getByTestId('fuel-cost')).toContainText('0,05');
      expect(d.errors).toEqual([]);

      // Quit: the engine stops first, so its lock file goes and its port closes.
      const lock = path.join(engine.home, 'engine.lock');
      expect(existsSync(lock)).toBe(true);
      await app.close();
      expect(existsSync(lock)).toBe(false);
      expect(await connect('127.0.0.1', engine.port)).not.toBe('open');

      // What the app leaves on disk (A13.5, docs/20 §8): its browser profile, `%APPDATA%\<name>`, which
      // the uninstaller removes (tools/desktop.ts), and the engine home. Nothing else in the person's
      // profile folders, nothing in the agent's.
      expect(readdirSync(d.dirs.userHome)).toEqual(['AppData']);
      expect(readdirSync(path.join(d.dirs.userHome, 'AppData'))).toEqual(['Local', 'Roaming']);
      expect(readdirSync(path.join(d.dirs.userHome, 'AppData', 'Roaming'))).toEqual([brand.name]);
      expect(readdirSync(path.join(d.dirs.userHome, 'AppData', 'Local'))).toEqual([]);
      expect(readdirSync(d.dirs.agentDir)).toEqual([]);
    } finally {
      await finish(d);
    }
  });
});

test.describe('[U2U-ONIZLEME] the preview in the desktop app', () => {
  test("a page that refuses frames opens in the preview window; a checkpoint's screenshots come from the app's own browser, which asks nothing outside the preview origin", async () => {
    test.setTimeout(300_000);
    const outside = await outsideCounter();
    const d = await launch();
    try {
      const { app, page, engine } = d;
      const port = freePort();
      // The page asks another origin twice as it loads: a fetch and an image.
      const asks = `<img alt="" src="${outside.url}/image.png"><script>fetch('${outside.url}/fetch', { mode: 'no-cors' }).catch(() => {});</script>`;
      const root = writeSample(port, { 'X-Frame-Options': 'DENY' }, asks);
      const origin = `http://127.0.0.1:${port}`;
      await mappedSession(engine, test.info(), SESSION, { root });

      await projectCard(page, 'onizleme-vite').click();
      await expect(page.getByTestId('building-floors')).toBeVisible();
      await page.getByTestId('nav-map').click();
      await expect(page.getByTestId('map-files')).toBeVisible({ timeout: 30_000 });
      await page.getByTestId('nav-preview').click();
      const server = page.getByTestId('preview-server');
      await server.getByTestId('preview-start').click();
      const strip = server.getByTestId('preview-strip');
      await expect(strip).not.toHaveAttribute('data-state', /^(off|starting)$/, { timeout: 90_000 });
      await expect(strip).toHaveAttribute('data-state', 'running');

      // The page refuses frames, so no frame; its link opens the preview window on the app's origin.
      await expect(page.getByTestId('preview-unframable')).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('preview-frame')).toHaveCount(0);
      await page.getByTestId('preview-new-tab').click();
      const title = t('tr', 'desktop.preview.title', { origin });
      const previewTitle = () =>
        app.evaluate(async ({ BaseWindow, WebContentsView }, want) => {
          const win = BaseWindow.getAllWindows().find((w) => w.getTitle() === want);
          const view = win?.contentView.children[0];
          if (!(view instanceof WebContentsView)) return undefined;
          return {
            url: view.webContents.getURL(),
            title: (await view.webContents.executeJavaScript(
              "document.getElementById('title')?.textContent ?? ''",
            )) as string,
          };
        }, title);
      await expect.poll(previewTitle, { timeout: 30_000 }).toEqual({ url: `${origin}/`, title: 'İlk sürüm' });
      // The preview window shows the person's own page as a browser tab would, so its asks arrive:
      // the page does ask, and the counter hears it.
      await expect.poll(outside.hits, { timeout: 30_000 }).toBeGreaterThanOrEqual(2);
      const beforeMove = outside.hits();

      // The preview window has no bridge to the app (the main window has one), and it stays on the
      // page's origin: a move to another origin reaches the app's guard (Electron asks it once the
      // navigation has begun, before any request) and goes no further: nothing commits and the other
      // origin hears nothing (test audit U9). No window is opened.
      const inPreview = (code: string) =>
        app.evaluate(
          async ({ BaseWindow, WebContentsView }, [want, script]) => {
            const view = BaseWindow.getAllWindows().find((w) => w.getTitle() === want)?.contentView.children[0];
            if (!(view instanceof WebContentsView)) return 'no preview window';
            const seen = globalThis as { moves?: { asked: string[]; committed: string[] } };
            if (seen.moves === undefined) {
              const moves = { asked: [] as string[], committed: [] as string[] };
              view.webContents.on('will-navigate', (e) => moves.asked.push(e.url));
              view.webContents.on('did-navigate', (_e, url) => moves.committed.push(url));
              seen.moves = moves;
            }
            return (await view.webContents.executeJavaScript(script)) as unknown;
          },
          [title, code] as const,
        );
      const moves = () =>
        app.evaluate(() => (globalThis as { moves?: { asked: string[]; committed: string[] } }).moves);
      expect(await inPreview('typeof window.desktopBridge')).toBe('undefined');
      expect(await page.evaluate(() => typeof (window as { desktopBridge?: unknown }).desktopBridge)).toBe('object');
      const away = `${outside.url}/moved`;
      expect(await inPreview(`location.href = ${JSON.stringify(away)}; 'asked'`)).toBe('asked');
      await expect.poll(async () => (await moves())?.asked, { timeout: 30_000 }).toEqual([away]);
      expect((await moves())?.committed).toEqual([]);
      expect(await previewTitle()).toEqual({ url: `${origin}/`, title: 'İlk sürüm' });

      await app.evaluate(({ BaseWindow }, want) => {
        for (const w of BaseWindow.getAllWindows()) if (w.getTitle() === want) w.close();
      }, title);
      await expect.poll(previewTitle, { timeout: 30_000 }).toBeUndefined();
      const heard = outside.hits();
      expect(heard).toBe(beforeMove);

      // A checkpoint: its screenshots are taken by the app itself, and its browser cuts every ask
      // outside the preview origin: the counter hears nothing more.
      await checkpoint(page, 'Masaüstü noktası');
      expect(outside.hits()).toBe(heard);

      await server.getByTestId('preview-stop').click();
      await expect(strip).toHaveAttribute('data-state', 'off', { timeout: 30_000 });
      takeErrors(d.errors, /ERR_CONNECTION_REFUSED|server connection lost/);
      expect(d.errors).toEqual([]);
    } finally {
      await finish(d);
      outside.stop();
    }
  });
});
