// group: CNL-MOD
// The pane under Claude Code's own test kit: `claude plugin test plugin`, run by hand in CNL-MOD
// (tools/live/cnl-mod.test.ts), never by vitest. `/seyir` opens it; the Attention tab shows each
// task's whole prompt, and "Send now" tells the engine first and submits that very text only once
// the engine took the task. VS Code included: the band is not drawn there, the pane is.
import { describe, expect, mock, test } from 'claude-code/testing';

const OPTIONS = { options: { port: 47318, token: 'tok-1' } } as const;

const SUMMARY = {
  version: '0.0.0',
  lang: 'en',
  known: true,
  state: 'waiting',
  sentence: 'Waiting for your answer',
  tone: 'wait',
  alerts: 1,
  urgent: false,
  tasks: 1,
  projectId: 'p1',
};

const PROMPT = 'A task passed on from the task queue:\n\nFix the footer links.\nTwo go to an empty page.';

const PANE_ROWS = {
  now: [{ text: 'Waiting for your answer', tone: 'wait', depth: 0 }],
  plan: [{ text: 'Add the login page', status: 'active' }],
  fuel: [{ label: 'Context', percent: 25, text: '50k of 200k' }],
  alerts: [{ text: 'The tests failed twice', tone: 'risk' }],
  tasks: [{ id: 't1', text: 'Fix the footer', prompt: PROMPT }],
};

const PANE = (plugin: string, surface: 'terminal' | 'desktop' | 'vscode') =>
  ({
    plugin,
    surface,
    component: 'Pane',
    requestId: 'pane',
    props: {
      title: '',
      isFocused: true,
      bodyColumns: 60,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: {},
    },
  }) as const;

/** The host and the engine beneath the plugin; `sentStatus` is the engine's answer to `sent`. */
function setUp(on: Parameters<Parameters<typeof test>[1]>[1], sentStatus: number) {
  const seen = {
    name: '',
    order: [] as string[],
    submitted: [] as unknown[],
    posted: [] as { url: string; body?: string }[],
  };
  on('command.register', (_, e) => {
    // The command is named after the plugin (`brand.pluginName`), so the mount names it from here.
    seen.name = e.name;
    return { value: { command: e.name } };
  });
  on('ui.open', () => ({ value: { isPlaced: true } }));
  on('ui.panes', () => ({ value: [{ id: 'pane', title: '', isShown: true, isFocused: true, isPlaced: true }] }));
  on('session.start', (_, e) => ({ cwd: e.cwd }));
  on('prompt.submit', (_, e) => {
    seen.order.push('submit');
    seen.submitted.push(e);
    return { text: e.text };
  });
  on('http.fetch', (_, e) => {
    seen.posted.push({ url: e.url, body: e.init?.body });
    const tick = e.url.endsWith('/api/v1/mod/tick');
    if (!tick) seen.order.push(e.url.endsWith('/sent') ? 'sent' : 'other');
    const status = tick ? 200 : sentStatus;
    return {
      value: {
        status,
        ok: status >= 200 && status < 300,
        headers: {},
        text: JSON.stringify(tick ? { band: SUMMARY, pane: PANE_ROWS } : { id: 't1' }),
      },
    };
  });
  return seen;
}

describe('[CNL-MOD] the pane', () => {
  test(
    'opens with the command, shows the whole prompt and hands it on with Send now, on every surface',
    OPTIONS,
    async ($, on) => {
      const clock = mock.clock(on);
      mock.store(on);
      const seen = setUp(on, 200);

      await $.session.start({ cwd: '/work/app', surface: 'vscode', isInteractive: true });
      await clock.settle();
      await $.command.run({ command: seen.name, args: '' });
      await clock.settle();

      // VS Code last: once sent, the task's line reads as sent on every surface.
      for (const surface of ['terminal', 'desktop', 'vscode'] as const) {
        const ui = await $.ui.mount(PANE(seen.name, surface));
        await ui.press({ key: 'tab-attention' });
        expect((await ui.find({ type: 'Text', text: /footer links/ }))?.text).toBe(PROMPT);
        if (surface === 'vscode') {
          await ui.press({ key: 'send-t1' });
          await clock.settle();
          expect(seen.order).toEqual(['sent', 'submit']);
          expect(seen.submitted).toEqual([{ text: PROMPT }]);
          expect(seen.posted.find((p) => p.url.endsWith('/api/v1/tasks/t1/sent'))?.body).toBe('{"via":"mod"}');
        }
        await ui.unmount();
      }
    },
  );

  test('submits nothing when the engine no longer holds the task (409)', OPTIONS, async ($, on) => {
    const clock = mock.clock(on);
    mock.store(on);
    const seen = setUp(on, 409);

    await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true });
    await clock.settle();
    await $.command.run({ command: seen.name, args: '' });
    await clock.settle();
    const ui = await $.ui.mount(PANE(seen.name, 'terminal'));
    await ui.press({ key: 'tab-attention' });
    await ui.press({ key: 'send-t1' });
    await clock.settle();
    expect(seen.order).toEqual(['sent']);
    expect(seen.submitted).toEqual([]);
    await ui.unmount();
  });
});
