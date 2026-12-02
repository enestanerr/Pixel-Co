// The update check (docs/21 §4, docs/20 §6, A13.4, decision 0033). It is an outside request, so it runs
// only in two cases:
// - the person presses the button (the Connection page's card or the tray);
// - the person turned on the check when the app opens, which is off by default.
// What goes out is what electron-updater asks for: the release address's feed file, with the app's
// command name and version in the user agent and nothing that tells one install from another
// (update-request.ts). The request is written to the engine's log with its address and what it sent. Nothing downloads
// until the person asks, and a downloaded version installs when the app closes. A build without a
// release address (`__UPDATE_FEED__` empty, the case until Enes names one) says so and sends nothing.
import { brand, type DesktopUpdates, type UpdateState } from '@seyir/core';
import type { LogEntry } from '@seyir/engine';
import { app } from 'electron';
import electronUpdater from 'electron-updater';
import { updateRequestHeaders } from './update-request.ts';

/** The release address the build was given; empty when none. */
declare const __UPDATE_FEED__: string;

const FEED_HOST = /^https:\/\/[^/\s]+/;

export class Updates {
  private state: UpdateState = 'idle';
  private found: string | undefined;
  private readonly feed: string;
  private readonly log: (entry: LogEntry) => void;

  constructor(log: (entry: LogEntry) => void) {
    this.log = log;
    this.feed = typeof __UPDATE_FEED__ === 'string' && FEED_HOST.test(__UPDATE_FEED__) ? __UPDATE_FEED__ : '';
    const updater = electronUpdater.autoUpdater;
    updater.autoDownload = false;
    updater.autoInstallOnAppQuit = true;
    updater.allowPrerelease = false;
    updater.allowDowngrade = false;
    updater.logger = null;
    updater.requestHeaders = updateRequestHeaders(brand.cli, app.getVersion());
    if (this.feed !== '') updater.setFeedURL({ provider: 'generic', url: this.feed });
  }

  view(auto: boolean): DesktopUpdates {
    return {
      version: app.getVersion(),
      auto,
      state: this.state,
      ...(this.found !== undefined ? { found: this.found } : {}),
    };
  }

  /** The log line's address and what went with it (docs/20 §6). */
  private sent(): { url: string; packages: string[] } {
    return { url: this.feed, packages: [`${brand.cli}@${app.getVersion()}`] };
  }

  async check(): Promise<void> {
    if (this.state === 'checking' || this.state === 'downloading') return;
    if (this.feed === '' || !app.isPackaged) {
      this.state = 'no-feed';
      return;
    }
    this.state = 'checking';
    this.log({ level: 'info', msg: 'outside-request', code: 'update-check', ...this.sent() });
    try {
      const result = await electronUpdater.autoUpdater.checkForUpdates();
      const version = result?.updateInfo.version;
      if (result?.isUpdateAvailable === true && typeof version === 'string' && version !== '') {
        this.found = version.slice(0, 64);
        this.state = 'found';
      } else {
        this.state = 'none';
      }
    } catch {
      this.state = 'failed';
    }
  }

  async download(): Promise<void> {
    if (this.state !== 'found') return;
    this.state = 'downloading';
    this.log({ level: 'info', msg: 'outside-request', code: 'update-download', ...this.sent() });
    try {
      await electronUpdater.autoUpdater.downloadUpdate();
      this.state = 'ready';
    } catch {
      this.state = 'failed';
    }
  }
}
