// group: CNL-MOD
// The band under Claude Code's own test kit: `claude plugin test plugin`, run by hand in CNL-MOD
// (tools/live/cnl-mod.test.ts), never by vitest. The row on the terminal and desktop surfaces
// (VS Code raises no AbovePrompt; its pane is in pane.test.tsx), what a measurement sends, the
// line drawn when the engine refuses the key, and the engine's words drawn without controls.
import { describe, expect, mock, test } from 'claude-code/testing';

const OPTIONS = { options: { port: 47318, token: 'tok-1' } } as const;

const SUMMARY = {
  version: '0.0.0',
  lang: 'tr',
  known: true,
  state: 'working',
  sentence: 'Testleri çalıştırıyor',
  tone: 'work',
  phase: 'Sınıyor',
  progress: { done: 5, total: 14, remaining: 'kalan ~1 sa 50 dk' },
  limit: { percent: 62, text: 'sınır %62 → ~40 dk' },
  alerts: 1,
  urgent: false,
  tasks: 0,
  projectId: 'p1',
};

const answer = (status: number, body: unknown) => ({
  value: { status, ok: status >= 200 && status < 300, headers: {}, text: JSON.stringify(body) },
});

/** The engine beneath the plugin: its answers to the mod's calls, and what the mod sent. */
function engine(on: Parameters<Parameters<typeof test>[1]>[1], status = 200) {
  const seen = {
    name: '',
    requests: [] as { url: string; init?: { headers?: Record<string, string>; body?: string } }[],
  };
  on('command.register', (_, e) => {
    // The command is named after the plugin (`brand.pluginName`), so the mount names it from here.
    seen.name = e.name;
    return { value: { command: e.name } };
  });
  on('ui.panes', () => ({ value: [] }));
  on('session.start', (_, e) => ({ cwd: e.cwd }));
  on('session.measure', (_, e) => ({ changed: e.changed }));
  on('http.fetch', (_, e) => {
    seen.requests.push(e);
    return answer(status, status === 200 ? { band: SUMMARY } : { title: 'unauthorized' });
  });
  mock.store(on);
  return seen;
}

const band = (plugin: string, surface: 'terminal' | 'desktop', bodyColumns: number) =>
  ({
    plugin,
    surface,
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: true,
      maxRows: 1,
      bodyColumns,
      scroll: { offset: 0, bodyRows: 1 },
      view: {},
    },
  }) as const;

describe('[CNL-MOD] the band above the prompt', () => {
  test(
    'draws the summary on the terminal and the desktop, dropping the time left when narrow',
    OPTIONS,
    async ($, on) => {
      const clock = mock.clock(on);
      const seen = engine(on);
      await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true });
      await clock.settle();
      for (const surface of ['terminal', 'desktop'] as const) {
        const wide = await $.ui.mount(band(seen.name, surface, 120));
        expect((await wide.find({ type: 'Text', text: /Testleri/ }))?.text).toBe('Testleri çalıştırıyor');
        expect((await wide.find({ type: 'Text', text: /kalan/ }))?.text).toBe('kalan ~1 sa 50 dk');
        await wide.unmount();
        const narrow = await $.ui.mount(band(seen.name, surface, 90));
        expect(await narrow.find({ type: 'Text', text: /kalan/ })).toBeUndefined();
        expect((await narrow.find({ type: 'Text', text: /sınır/ }))?.text).toBe('sınır %62 → ~40 dk');
        await narrow.unmount();
      }
    },
  );

  test('hands the measured figures to the engine on 127.0.0.1 with the key', OPTIONS, async ($, on) => {
    const clock = mock.clock(on);
    const seen = engine(on);
    await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true });
    await clock.settle();
    await $.session.measure({
      context: { tokens: 50000, window: 200000, percent: 25 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 40 }],
      cost: { usd: 1.25 },
      changed: ['context'],
    });
    await clock.settle();
    const last = seen.requests.at(-1);
    expect(last?.url).toBe('http://127.0.0.1:47318/api/v1/mod/tick');
    expect(last?.init?.headers?.Authorization).toBe('Bearer tok-1');
    expect(JSON.parse(last?.init?.body ?? '{}').usage).toEqual({
      context: { tokens: 50000, window: 200000, percent: 25 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 40 }],
      cost: { usd: 1.25 },
    });
  });

  test('says the key was not accepted when the engine answers 401', OPTIONS, async ($, on) => {
    const clock = mock.clock(on);
    const seen = engine(on, 401);
    await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true });
    await clock.settle();
    const ui = await $.ui.mount(band(seen.name, 'terminal', 200));
    expect((await ui.find({ type: 'Text', text: /setup --level 3/ }))?.text).toMatch(/anahtarı tanımadı; yeniden kur/);
    await ui.unmount();
  });

  test('draws the summary without its escape sequences and bidi marks', OPTIONS, async ($, on) => {
    const clock = mock.clock(on);
    let name = '';
    on('command.register', (_, e) => {
      name = e.name;
      return { value: { command: e.name } };
    });
    on('ui.panes', () => ({ value: [] }));
    on('session.start', (_, e) => ({ cwd: e.cwd }));
    on('http.fetch', () =>
      answer(200, { band: { ...SUMMARY, sentence: 'Testleri\u001b]52;c;QUJD\u0007 çalıştırıyor\u001b[2K‮' } }),
    );
    mock.store(on);
    await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true });
    await clock.settle();
    const ui = await $.ui.mount(band(name, 'terminal', 200));
    expect((await ui.find({ type: 'Text', text: /Testleri/ }))?.text).toBe('Testleri]52;c;QUJD çalıştırıyor[2K');
    await ui.unmount();
  });
});
