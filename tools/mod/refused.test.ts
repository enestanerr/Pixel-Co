// group: GUV-YEREL
// The mod on a refused key (docs/18 §6, decision 0029 item 21): a 401 or 403 draws the band's own
// line with how to set it up again, and nothing else: no toast, notice or status line, no other
// noun of `$`. Every request goes to 127.0.0.1 on the configured port, and the key travels only
// in the Authorization header.
import { brand } from '@seyir/core';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeHost, installH, json, loadMod, settle, textsOf } from './fake-host.ts';

const TOKEN = 'k-7f3a9c';
const REFUSED_TR = `${brand.name} anahtarı tanımadı; yeniden kur: Bağlantı sayfasında 3. seviye ya da \`${brand.cli} setup --level 3\``;

/** What the mod may reach on `$` while the engine refuses it: drawing its row, its clock, the fetch. */
const ALLOWED = new Set([
  'store.get',
  'store.set',
  'command.register',
  'clock.every',
  'clock.after',
  'session.id',
  'session.cwd',
  'ui.panes',
  'http.fetch',
  'ui.invalidate',
  'ui.resolve',
]);

async function refusedBy(status: number): Promise<FakeHost> {
  const host = new FakeHost();
  host.onFetch = () => Promise.resolve(json({ title: 'unauthorized' }, status));
  (await loadMod()).register(host.on, { port: 47999, token: TOKEN });
  await host.raise('session.start', { cwd: host.cwd, surface: 'terminal', isInteractive: true });
  await settle();
  return host;
}

const band = (host: FakeHost) =>
  textsOf(
    host.raise('ui.render', {
      surface: 'terminal',
      component: 'AbovePrompt',
      requestId: 'band',
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: false,
        maxRows: 1,
        bodyColumns: 200,
        scroll: { offset: 0, bodyRows: 1 },
        view: null,
      },
    }),
  );

beforeEach(() => {
  installH();
});

describe('[GUV-YEREL] a refused key', () => {
  it('a 401 draws the refused line and touches nothing but its own row', async () => {
    const host = await refusedBy(401);
    expect(band(host)).toEqual(['Oturum açık', REFUSED_TR]);
    expect(host.touched.filter((p) => !ALLOWED.has(p))).toEqual([]);
    expect(host.callsTo('ui.invalidate')).toEqual([['ui.render']]);
  });

  it('a 403 reads the same, and the retry waits 30 s', async () => {
    const host = await refusedBy(403);
    await host.raise('tool.call', { tool: 'Bash', tool_use_id: 'u1', command: 'ls' });
    await host.clock.advance(2000);
    expect(band(host)).toEqual(['Ajan 1 kez araç kullandı', REFUSED_TR]);
    // The Bash call asked the safety belt too, was refused the same, and went on (decision 0031 item 9).
    const ticks = () => host.requests.filter((r) => r.url.endsWith('/api/v1/mod/tick'));
    expect(host.requests).toHaveLength(2);
    expect(ticks()).toHaveLength(1);
    await host.clock.advance(28_000);
    expect(ticks()).toHaveLength(2);
    expect(host.touched.filter((p) => !ALLOWED.has(p))).toEqual([]);
  });

  it('sends every request to 127.0.0.1 on the configured port, the key only in the header', async () => {
    const host = await refusedBy(401);
    await host.raise('session.measure', { context: { window: 1000 }, rateLimits: [], changed: ['context'] });
    await host.clock.advance(30_000);
    expect(host.requests.length).toBeGreaterThan(1);
    for (const r of host.requests) {
      expect(r.url.startsWith('http://127.0.0.1:47999/')).toBe(true);
      expect(r.url).not.toContain(TOKEN);
      expect(r.init?.body ?? '').not.toContain(TOKEN);
      expect(r.init?.headers?.Authorization).toBe(`Bearer ${TOKEN}`);
    }
  });
});
