// group: GUV-YEREL
// The update check sends nothing that tells one install from another (docs/20 §6 "Güncelleme
// denetimi" row, decision 0033 items 18 and 29): the header is sent, but electron-updater's random staging
// id is replaced by one fixed value, the nil UUID, and the request is named by the
// command and version alone. The library's own header functions are loaded from the installed
// electron-updater and builder-util-runtime (they need no Electron), so a version that applies the
// headers another way fails here. Expected values are written by hand.
import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { NO_STAGING_ID, updateRequestHeaders } from './update-request.ts';

type Headers = Record<string, string>;
const updaterMain = createRequire(import.meta.url).resolve('electron-updater');
const fromUpdater = createRequire(updaterMain);
const { AppUpdater } = fromUpdater('./AppUpdater.js') as {
  AppUpdater: { prototype: { computeFinalHeaders(this: { requestHeaders: Headers | null }, h: Headers): Headers } };
};
const { configureRequestOptions } = fromUpdater('builder-util-runtime') as {
  configureRequestOptions(o: { headers: Headers }): { headers: Headers };
};

describe('[GUV-YEREL] what the update check sends', () => {
  it('the command name and version, and the same staging id for every install', () => {
    expect(updateRequestHeaders('acme', '1.2.3')).toEqual({
      'User-Agent': 'acme/1.2.3',
      'x-user-staging-id': '00000000-0000-0000-0000-000000000000',
    });
    expect(NO_STAGING_ID).toBe('00000000-0000-0000-0000-000000000000');
  });

  it('replaces the random id electron-updater keeps for the install, as the library applies them', () => {
    const sent = AppUpdater.prototype.computeFinalHeaders.call(
      { requestHeaders: updateRequestHeaders('acme', '1.2.3') },
      { 'x-user-staging-id': '6f1c2a8e-41b7-5d0e-9a3c-2b7d4e8f1a90' },
    );
    expect(sent['x-user-staging-id']).toBe('00000000-0000-0000-0000-000000000000');
    // Without ours, the library's id goes out as it is: the reason for the fixed value.
    const bare = AppUpdater.prototype.computeFinalHeaders.call(
      { requestHeaders: null },
      { 'x-user-staging-id': '6f1c2a8e-41b7-5d0e-9a3c-2b7d4e8f1a90' },
    );
    expect(bare['x-user-staging-id']).toBe('6f1c2a8e-41b7-5d0e-9a3c-2b7d4e8f1a90');
  });

  it('names the request once: the library keeps our user agent and adds no second one', () => {
    const { headers } = configureRequestOptions({ headers: updateRequestHeaders('acme', '1.2.3') });
    expect(Object.keys(headers).filter((k) => k.toLowerCase() === 'user-agent')).toEqual(['User-Agent']);
    expect(headers['User-Agent']).toBe('acme/1.2.3');
    // Without ours the request would say what built it.
    expect(configureRequestOptions({ headers: {} }).headers['User-Agent']).toBe('electron-builder');
  });
});
