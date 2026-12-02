// group: GUV-YEREL
// The update check as the app runs it (docs/20 §6, decision 0033; test-auditor finding T9 at the A13
// gate): with no release address nothing is asked; with one, each check and each download is one log
// line naming the address and what went with it, nothing downloads before the person asks, and the
// updater is told never to download by itself. Electron and electron-updater are replaced by fakes that
// answer only the calls this class makes; expected values are written by hand.
import { brand } from '@seyir/core';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  packaged: true,
  calls: [] as string[],
  check: undefined as undefined | (() => Promise<unknown>),
  download: undefined as undefined | (() => Promise<unknown>),
  updater: {} as Record<string, unknown>,
}));

vi.mock('electron', () => ({
  app: {
    getVersion: () => '1.2.3',
    get isPackaged() {
      return fake.packaged;
    },
  },
}));

vi.mock('electron-updater', () => {
  const autoUpdater = new Proxy(fake.updater, {
    get(target, key) {
      if (key === 'checkForUpdates') {
        return () => {
          fake.calls.push('check');
          if (fake.check === undefined) throw new Error('unexpected check');
          return fake.check();
        };
      }
      if (key === 'downloadUpdate') {
        return () => {
          fake.calls.push('download');
          if (fake.download === undefined) throw new Error('unexpected download');
          return fake.download();
        };
      }
      if (key === 'setFeedURL') return (o: unknown) => fake.calls.push(`feed ${JSON.stringify(o)}`);
      return target[key as string];
    },
  });
  return { default: { autoUpdater } };
});

const FEED = 'https://releases.example/acme';
const g = globalThis as { __UPDATE_FEED__?: string };

async function make(feed: string) {
  g.__UPDATE_FEED__ = feed;
  const { Updates } = await import('./updates.ts');
  const lines: Array<Record<string, unknown>> = [];
  return { updates: new Updates((e) => lines.push({ ...e })), lines };
}

beforeEach(() => {
  fake.packaged = true;
  fake.calls = [];
  fake.check = undefined;
  fake.download = undefined;
  for (const k of Object.keys(fake.updater)) delete fake.updater[k];
});
afterEach(() => {
  delete g.__UPDATE_FEED__;
});

describe('[GUV-YEREL] the desktop update check', () => {
  it('tells the updater never to download or take a pre-release by itself, and names the request', async () => {
    await make(FEED);
    expect(fake.updater.autoDownload).toBe(false);
    expect(fake.updater.allowPrerelease).toBe(false);
    expect(fake.updater.allowDowngrade).toBe(false);
    expect(fake.updater.autoInstallOnAppQuit).toBe(true);
    expect(fake.updater.requestHeaders).toEqual({
      'User-Agent': `${brand.cli}/1.2.3`,
      'x-user-staging-id': '00000000-0000-0000-0000-000000000000',
    });
    expect(fake.calls).toEqual([`feed {"provider":"generic","url":"${FEED}"}`]);
  });

  it('with no release address, or one that is not https, a check asks nothing and logs nothing', async () => {
    for (const feed of ['', 'http://releases.example/acme', 'file:///C:/x']) {
      const { updates, lines } = await make(feed);
      await updates.check();
      expect(updates.view(false).state).toBe('no-feed');
      expect(lines).toEqual([]);
    }
    expect(fake.calls).toEqual([]);
  });

  it('a build that is not packaged asks nothing either', async () => {
    fake.packaged = false;
    const { updates, lines } = await make(FEED);
    fake.calls = [];
    await updates.check();
    expect(updates.view(true)).toEqual({ version: '1.2.3', auto: true, state: 'no-feed' });
    expect(lines).toEqual([]);
    expect(fake.calls).toEqual([]);
  });

  it('a check is one log line with the address and what went; a found version waits for the person', async () => {
    const { updates, lines } = await make(FEED);
    fake.calls = [];
    fake.check = async () => ({ isUpdateAvailable: true, updateInfo: { version: '1.3.0' } });
    await updates.check();
    expect(updates.view(false)).toEqual({ version: '1.2.3', auto: false, state: 'found', found: '1.3.0' });
    const cli = brand.cli;
    expect(lines).toEqual([
      { level: 'info', msg: 'outside-request', code: 'update-check', url: FEED, packages: [`${cli}@1.2.3`] },
    ]);
    expect(fake.calls).toEqual(['check']);

    fake.download = async () => [];
    await updates.download();
    expect(updates.view(false).state).toBe('ready');
    expect(lines[1]).toEqual({
      level: 'info',
      msg: 'outside-request',
      code: 'update-download',
      url: FEED,
      packages: [`${cli}@1.2.3`],
    });
    expect(fake.calls).toEqual(['check', 'download']);
  });

  it('no new version is none; a download before anything was found does nothing', async () => {
    const { updates, lines } = await make(FEED);
    fake.calls = [];
    await updates.download();
    expect(fake.calls).toEqual([]);
    expect(lines).toEqual([]);
    fake.check = async () => ({ isUpdateAvailable: false, updateInfo: { version: '1.2.3' } });
    await updates.check();
    expect(updates.view(false).state).toBe('none');
    await updates.download();
    expect(fake.calls).toEqual(['check']);
  });

  it('a check or a download that fails is failed', async () => {
    const { updates } = await make(FEED);
    fake.check = async () => {
      throw new Error('offline');
    };
    await updates.check();
    expect(updates.view(false).state).toBe('failed');
    fake.check = async () => ({ isUpdateAvailable: true, updateInfo: { version: '2.0.0' } });
    await updates.check();
    fake.download = async () => {
      throw new Error('offline');
    };
    await updates.download();
    expect(updates.view(false)).toEqual({ version: '1.2.3', auto: false, state: 'failed', found: '2.0.0' });
  });
});
