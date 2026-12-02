// The desktop app's main process (docs/21 §4, A13.2–A13.4, decision 0033). The app carries the
// published package and starts the engine from it, in this process. The window shows the workshop
// from 127.0.0.1 with the same code the browser runs.
// - Window security: context isolation, sandbox, no Node in the page. The preload opens only the
//   update card's bridge, and the main window shows the workshop's origin and nothing else.
// - Links: one to the project's running app opens in the preview window, in a session of its own,
//   where a page that refuses frames still shows. One to the outside opens in the person's browser.
//   Anything else is refused.
// - The tray: closing the window leaves the engine running there, because the agents' hooks wait for
//   it. Quit stops the engine.
// - One copy runs (the single instance lock). An engine already running (`npx seyir`) is found through
//   its lock file and shown, not started again.
// - Two things are asked or off by default: starting at login is asked on the first open, and the
//   update check is off.
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { brand, envVar, type Lang, t, UPDATE_STATE_KEYS } from '@seyir/core';
import type { DesktopEngine, DesktopEntry, DesktopGlance } from '@seyir/engine';
import { allowRequest } from '@seyir/engine/browser';
import {
  app,
  BaseWindow,
  BrowserWindow,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  Notification,
  nativeImage,
  session,
  shell,
  Tray,
  WebContentsView,
} from 'electron';
import { appIcon, trayMark } from './icon.ts';
import {
  allowPermission,
  appLang,
  type DesktopSettings,
  isWorkshopUrl,
  linkTarget,
  traySessions,
  trayState,
  trayWords,
} from './policy.ts';
import { readSettings, writeSettings } from './settings.ts';
import { ElectronBrowser } from './shots.ts';
import { Updates } from './updates.ts';

/** How often the tray asks the engine for its open and waiting sessions. */
const GLANCE_MS = 5000;
/** The preview window's own session, apart from the workshop's; kept in memory alone. */
const PREVIEW_PARTITION = 'preview';

let lang: Lang = appLang(process.env, undefined);
let engine: DesktopEngine | undefined;
let mainWindow: BrowserWindow | undefined;
let tray: Tray | undefined;
let glance: DesktopGlance | undefined;
let stopped = false;
let quitting = false;
let engineDown = false;
let settings: DesktopSettings;
let updates: Updates | undefined;
/** Tests: the window is made, never shown. */
const hidden = process.env[envVar.desktopHidden] === '1';

// Every page is sandboxed, and no host name is looked up ahead of a request (decision 0033).
app.enableSandbox();
app.commandLine.appendSwitch('dns-prefetch-disable');

/** The published package the app carries; in development and tests, the folder named by the variable. */
function packageDir(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, brand.cli);
  const given = process.env[envVar.desktopPackage];
  return given !== undefined && path.isAbsolute(given)
    ? given
    : path.resolve(app.getAppPath(), '..', '..', 'pack', brand.cli);
}

const icon = () => nativeImage.createFromBuffer(appIcon(256));

// --- links and windows --------------------------------------------------------------------------

function openLink(url: string): void {
  if (engine === undefined) return;
  const target = linkTarget(url, engine.port);
  if (target.kind === 'external') void shell.openExternal(target.url).catch(() => {});
  if (target.kind === 'preview') openPreview(target.origin, target.url);
}

/** The project's running app in a window of its own: its own session, its origin alone, no permission. */
function openPreview(origin: string, url: string): void {
  const win = new BaseWindow({
    width: 1200,
    height: 820,
    show: !hidden,
    title: t(lang, 'desktop.preview.title', { origin }),
    icon: icon(),
  });
  win.removeMenu?.();
  const view = new WebContentsView({
    webPreferences: {
      partition: PREVIEW_PARTITION,
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: false,
      spellcheck: false,
    },
  });
  win.contentView.addChildView(view);
  const fit = () => {
    const b = win.getContentBounds();
    view.setBounds({ x: 0, y: 0, width: b.width, height: b.height });
  };
  fit();
  win.on('resize', fit);
  const contents = view.webContents;
  contents.setWindowOpenHandler(() => ({ action: 'deny' }));
  contents.on('will-navigate', (e, to) => {
    if (!allowRequest(to, origin)) e.preventDefault();
  });
  contents.on('will-redirect', (e, to) => {
    if (!allowRequest(to, origin)) e.preventDefault();
  });
  win.on('closed', () => {
    if (!contents.isDestroyed()) contents.close();
  });
  void contents.loadURL(url).catch(() => {});
}

function createMainWindow(port: number): BrowserWindow {
  const win = new BrowserWindow({
    width: 1280,
    height: 860,
    minWidth: 720,
    minHeight: 520,
    show: false,
    title: brand.name,
    icon: icon(),
    webPreferences: {
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      nodeIntegrationInSubFrames: false,
      webviewTag: false,
      spellcheck: false,
      navigateOnDragDrop: false,
    },
  });
  win.removeMenu();
  const contents = win.webContents;
  contents.setWindowOpenHandler(({ url }) => {
    openLink(url);
    return { action: 'deny' };
  });
  contents.on('will-navigate', (e, url) => {
    if (isWorkshopUrl(url, port)) return;
    e.preventDefault();
    openLink(url);
  });
  contents.on('will-redirect', (e, url) => {
    if (!isWorkshopUrl(url, port)) e.preventDefault();
  });
  win.on('close', (e) => {
    // The engine stays in the tray: the agents' hooks wait for it.
    if (quitting) return;
    e.preventDefault();
    win.hide();
  });
  if (!hidden) win.once('ready-to-show', () => win.show());
  return win;
}

async function showWindow(): Promise<void> {
  if (engine === undefined || stopped) return;
  if (mainWindow === undefined || mainWindow.isDestroyed()) {
    mainWindow = createMainWindow(engine.port);
    const link = await engine.signIn();
    if (link !== undefined && isWorkshopUrl(link, engine.port)) await mainWindow.loadURL(link).catch(() => {});
    return;
  }
  if (hidden) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// --- the tray -----------------------------------------------------------------------------------

function updateWords(): string {
  const view = updates?.view(settings.autoUpdate);
  if (view === undefined) return t(lang, 'desktop.update.failed');
  const key =
    view.state in UPDATE_STATE_KEYS ? UPDATE_STATE_KEYS[view.state as keyof typeof UPDATE_STATE_KEYS] : undefined;
  return key === undefined
    ? t(lang, 'desktop.update.failed')
    : t(lang, key, { version: view.found ?? '', app: brand.name });
}

/** A check from the tray; a found version can be downloaded from the same box (sade-dil finding D16). */
async function checkFromTray(): Promise<void> {
  await updates?.check();
  const found = updates?.view(settings.autoUpdate).state === 'found';
  const answer = await dialog.showMessageBox({
    type: 'info',
    title: brand.name,
    message: updateWords(),
    buttons: found ? [t(lang, 'ui.desktop.updates.download'), t(lang, 'desktop.ok')] : [t(lang, 'desktop.ok')],
    defaultId: found ? 1 : 0,
    cancelId: found ? 1 : 0,
  });
  if (!found || answer.response !== 0) return;
  await updates?.download();
  await dialog.showMessageBox({
    type: 'info',
    title: brand.name,
    message: updateWords(),
    buttons: [t(lang, 'desktop.ok')],
  });
}

function setLogin(on: boolean): void {
  settings = { ...settings, openAtLogin: on, loginAsked: true };
  if (engine) writeSettings(engine.home, settings);
  // Named with the app id, the value the uninstaller removes (tools/desktop.ts uninstallScript).
  app.setLoginItemSettings({ openAtLogin: on, name: brand.appId });
  drawTray();
}

function drawTray(): void {
  if (tray === undefined) return;
  const mark = trayState(glance, stopped);
  const words = trayWords(lang, mark, glance);
  const sessions = mark === 'stopped' ? [] : traySessions(lang, glance);
  tray.setImage(nativeImage.createFromBuffer(trayMark(mark, 32), { scaleFactor: 2 }));
  tray.setToolTip(words.join('\n'));
  tray.setContextMenu(
    Menu.buildFromTemplate([
      ...words.map((label) => ({ label, enabled: false })),
      ...(sessions.length > 0
        ? [{ type: 'separator' as const }, ...sessions.map((label) => ({ label, click: () => void showWindow() }))]
        : []),
      { type: 'separator' },
      { label: t(lang, 'desktop.tray.open'), enabled: !stopped, click: () => void showWindow() },
      {
        label: t(lang, 'desktop.tray.loginItem'),
        type: 'checkbox',
        checked: settings.openAtLogin,
        click: (item) => setLogin(item.checked),
      },
      { label: t(lang, 'desktop.tray.checkUpdates'), click: () => void checkFromTray() },
      { type: 'separator' },
      { label: t(lang, 'desktop.tray.quit'), click: () => app.quit() },
    ]),
  );
}

async function refreshTray(): Promise<void> {
  if (engine === undefined || stopped) return;
  glance = await engine.glance().catch(() => undefined);
  drawTray();
}

// --- the bridge ---------------------------------------------------------------------------------

/** A call counts only from the workshop's own window, showing the workshop's origin. */
function fromWorkshop(e: IpcMainInvokeEvent): boolean {
  return (
    engine !== undefined &&
    mainWindow !== undefined &&
    e.sender === mainWindow.webContents &&
    isWorkshopUrl(e.senderFrame?.url ?? '', engine.port)
  );
}

function bridge(): void {
  ipcMain.handle('updates:state', (e) => (fromWorkshop(e) ? updates?.view(settings.autoUpdate) : undefined));
  ipcMain.handle('updates:check', async (e) => {
    if (!fromWorkshop(e)) return undefined;
    await updates?.check();
    return updates?.view(settings.autoUpdate);
  });
  ipcMain.handle('updates:download', async (e) => {
    if (!fromWorkshop(e)) return undefined;
    await updates?.download();
    return updates?.view(settings.autoUpdate);
  });
  ipcMain.handle('updates:auto', (e, on: unknown) => {
    if (!fromWorkshop(e) || typeof on !== 'boolean' || engine === undefined) return undefined;
    settings = { ...settings, autoUpdate: on };
    writeSettings(engine.home, settings);
    return updates?.view(settings.autoUpdate);
  });
}

// --- start and stop -----------------------------------------------------------------------------

async function askLogin(): Promise<void> {
  if (settings.loginAsked || engine === undefined) return;
  const answer = await dialog.showMessageBox({
    type: 'question',
    title: brand.name,
    message: t(lang, 'desktop.login.question', { app: brand.name }),
    detail: t(lang, 'desktop.login.detail'),
    buttons: [t(lang, 'desktop.login.yes'), t(lang, 'desktop.login.no')],
    defaultId: 1,
    cancelId: 1,
  });
  setLogin(answer.response === 0);
}

/**
 * The app could not start its engine: said on stderr, and in a box unless the window is hidden (a
 * test run, where a box would take the screen). Then the app quits. The box says what to do in words:
 * a taken port, a data file from a newer version, or else where the engine log is (sade-dil finding
 * D5 at the A13 gate); a raw error code is never the whole message.
 */
function failStart(err: unknown, entry: DesktopEntry | undefined): void {
  const code = (err as { code?: unknown } | undefined)?.code;
  // The detail is the address taken, `127.0.0.1:<port>`.
  const port =
    String((err as { detail?: unknown } | undefined)?.detail ?? '')
      .split(':')
      .pop() ?? '';
  const words =
    code === 'port-in-use'
      ? t(lang, 'desktop.start.portInUse', { port, app: brand.name })
      : code === 'store-too-new'
        ? t(lang, 'cli.error.storeTooNew', { app: brand.name })
        : code === 'store-migration' && entry !== undefined
          ? t(lang, 'cli.error.storeMigration', {
              app: brand.name,
              // The engine home: the log file is <home>/logs/engine.log.
              dir: path.dirname(path.dirname(entry.logFile(process.env, os.homedir()))),
              file: `${brand.cli}.db`,
            })
          : code === 'already-running'
            ? t(lang, 'cli.start.busy')
            : entry !== undefined
              ? t(lang, 'desktop.start.log', { log: entry.logFile(process.env, os.homedir()) })
              : t(lang, 'desktop.start.broken', { app: brand.name });
  process.stderr.write(
    `${t(lang, 'desktop.start.failed', { app: brand.name })} ${words}\n${err instanceof Error ? (err.stack ?? err.message) : ''}\n`,
  );
  if (!hidden) dialog.showErrorBox(t(lang, 'desktop.start.failed', { app: brand.name }), words);
  engineDown = true;
  app.quit();
}

async function start(): Promise<void> {
  lang = appLang(process.env, app.getLocale());
  app.setAppUserModelId(brand.appId);
  const pkg = packageDir();
  let entry: DesktopEntry | undefined;
  try {
    entry = ((await import(pathToFileURL(path.join(pkg, 'dist', 'desktop.js')).href)) as { default: DesktopEntry })
      .default;
    const found = entry;
    engine = await entry.startDesktop({
      env: process.env,
      locale: app.getLocale(),
      userHome: os.homedir(),
      cli: path.join(pkg, 'bin', 'cli.js'),
      ...(() => {
        const node = found.findNode(process.env);
        return node !== undefined ? { node } : {};
      })(),
      browser: new ElectronBrowser(),
    });
  } catch (err) {
    failStart(err, entry);
    return;
  }
  const running = engine;
  settings = readSettings(running.home);
  updates = new Updates((entry) => running.log(entry));
  void running.stopped.then(() => {
    stopped = true;
    engineDown = true;
    drawTray();
  });

  // The workshop's session: notifications and the clipboard for the workshop alone.
  const workshop = session.defaultSession;
  workshop.setPermissionRequestHandler((_c, permission, done, details) =>
    done(allowPermission(permission, details.requestingUrl, running.port)),
  );
  workshop.setPermissionCheckHandler((_c, permission, origin) => allowPermission(permission, origin, running.port));
  const preview = session.fromPartition(PREVIEW_PARTITION);
  preview.setPermissionRequestHandler((_c, _p, done) => done(false));
  preview.setPermissionCheckHandler(() => false);
  preview.on('will-download', (e) => e.preventDefault());

  bridge();
  tray = new Tray(nativeImage.createFromBuffer(trayMark('running', 32), { scaleFactor: 2 }));
  tray.on('click', () => void showWindow());
  drawTray();
  setInterval(() => void refreshTray(), GLANCE_MS);
  await showWindow();
  void refreshTray();
  await askLogin();
  if (settings.autoUpdate) {
    await updates.check();
    const view = updates.view(true);
    if (view.state === 'found' && Notification.isSupported()) {
      // The notice says where to get it: a click on it does nothing (sade-dil finding S16).
      const body = t(lang, 'desktop.update.foundNotice', { version: view.found ?? '', app: brand.name });
      new Notification({ title: brand.name, body }).show();
    }
  }
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => void showWindow());
  // Every new page: no webview, and a window it opens is decided by the link rules.
  app.on('web-contents-created', (_e, contents) => {
    contents.on('will-attach-webview', (e) => e.preventDefault());
    contents.setWindowOpenHandler(({ url }) => {
      openLink(url);
      return { action: 'deny' };
    });
  });
  // The windows close, the app stays in the tray.
  app.on('window-all-closed', () => {});
  app.on('before-quit', (e) => {
    quitting = true;
    if (engineDown || engine === undefined) return;
    // Stopped first: the store and the lock file are closed before the process ends.
    e.preventDefault();
    void engine
      .stop()
      .catch(() => {})
      .finally(() => {
        engineDown = true;
        app.quit();
      });
  });
  void app
    .whenReady()
    .then(start)
    .catch((err: unknown) => failStart(err, undefined));
}
