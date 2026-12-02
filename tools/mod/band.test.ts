// group: BRM-MOD
// The built mod (plugin/hooks/register.js) against a stand-in host (decision 0029 items 16–25):
// the band at several widths and in both languages, what a tick sends, one tick at a time, the
// line without the engine and the retry, other tool calls only counted, the pane's buttons (the whole
// prompt shown, the engine asked before the text goes), autoDeliver, the urgent pane, and the
// engine's words cleaned of controls and invisible marks (docs/20 TH-07, TH-15). Expected texts
// are the catalog's words and the sample's, counted by hand.
import { readFileSync } from 'node:fs';
import { type BandSummary, brand, ModTickBody } from '@seyir/core';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeHost,
  type HttpResponse,
  installH,
  json,
  loadMod,
  nodesOf,
  type Request,
  settle,
  textsOf,
} from './fake-host.ts';

const PORT = 47318;
// The version the module carries is plugin.json's, written in by the build; the engine's summary
// with the same version draws no version warning.
const PLUGIN_VERSION: string = JSON.parse(readFileSync('plugin/.claude-plugin/plugin.json', 'utf8')).version;
const OPTIONS = { port: PORT, token: 'tok-1', autoDeliver: false, openOnUrgent: true };

const trSummary: BandSummary = {
  version: PLUGIN_VERSION,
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

const enSummary: BandSummary = {
  ...trSummary,
  lang: 'en',
  sentence: 'Running the tests',
  phase: 'Testing',
  progress: { done: 5, total: 14, remaining: '~1 h 50 min left' },
  limit: { percent: 62, text: 'limit 62% → ~40 min' },
  alerts: 2,
  tasks: 1,
};

// 1 + 21 + 9 + 14 + 17 + 18 + 3 + 6 = 89 cells and 7 gaps of 2: the whole row takes 103 columns.
const TR_FULL = [
  '●',
  'Testleri çalıştırıyor',
  '· Sınıyor',
  '▮▮▮▯▯▯▯▯▯ 5/14',
  'kalan ~1 sa 50 dk',
  'sınır %62 → ~40 dk',
  '⚠ 1',
  'Atölye',
];
const DOWN_TR = `${brand.name} cevap vermiyor; kapalıysa aç: uygulama ya da \`${brand.cli} start\``;

/** The prompts as the engine frames them (`band.taskFrom`, a blank line, the task), several lines each. */
const FROM_TR = `Bu görevi ${brand.name} iletiyor; kullanıcı Atölye'deki görev kuyruğuna ekledi:`;
const PROMPT_1 = `${FROM_TR}\n\nAltbilgideki bağlantıları düzelt.\nİkisi boş sayfaya gidiyor.`;
const PROMPT_2 = `${FROM_TR}\n\nKısa bir README yaz.`;
const TASKS = [
  { id: 't1', text: 'Altbilgiyi düzelt', prompt: PROMPT_1 },
  { id: 't2', text: 'README yaz', prompt: PROMPT_2 },
];
const PLACED = [{ id: 'pane', title: brand.name, isShown: true, isFocused: true, isPlaced: true }];
const PANE_ROWS = {
  now: [{ text: 'Testleri çalıştırıyor', tone: 'work', depth: 0 }],
  plan: [{ text: 'Giriş sayfası', status: 'active' }],
  fuel: [{ label: 'Bağlam', percent: 25, text: '50 bin / 200 bin' }],
  alerts: [{ text: 'Testler iki kez düştü', tone: 'risk' }],
  tasks: TASKS,
};

const answers = (body: unknown) => () => Promise.resolve(json(body));
const bodyOf = (r: Request | undefined): Record<string, unknown> => JSON.parse(r?.init?.body ?? 'null');
/** The tick requests alone: a held Bash call also asks the safety belt (decision 0031 item 9). */
const ticks = (host: FakeHost): Request[] => host.requests.filter((r) => r.url.endsWith('/api/v1/mod/tick'));

/** A host with the built module registered and the session started. */
async function started(
  onFetch: (r: Request) => Promise<HttpResponse> = answers({ band: trSummary }),
  options: Record<string, unknown> = OPTIONS,
): Promise<FakeHost> {
  const host = new FakeHost();
  host.onFetch = onFetch;
  (await loadMod()).register(host.on, options);
  await host.raise('session.start', { cwd: host.cwd, surface: 'terminal', isInteractive: true });
  await settle();
  return host;
}

function bandTree(host: FakeHost, columns: number, extra: Record<string, unknown> = {}): unknown {
  return host.raise(
    'ui.render',
    {
      surface: 'terminal',
      component: 'AbovePrompt',
      requestId: 'band',
      viewport: { columns: 200, rows: 50 },
      props: {
        hasSurvey: false,
        isCollapsed: false,
        isWorking: true,
        maxRows: 1,
        bodyColumns: columns,
        scroll: { offset: 0, bodyRows: 1 },
        view: null,
      },
      ...extra,
    },
    () => null,
  );
}

const band = (host: FakeHost, columns: number) => textsOf(bandTree(host, columns));

function paneTree(host: FakeHost, columns = 60): unknown {
  return host.raise('ui.render', {
    surface: 'terminal',
    component: 'Pane',
    requestId: 'pane',
    props: {
      title: brand.name,
      isFocused: true,
      bodyColumns: columns,
      placement: 'dock',
      scroll: { offset: 0, bodyRows: 20 },
      view: null,
    },
  });
}

function press(tree: unknown, key: string): void {
  const button = nodesOf(tree).find((n) => n.type === 'Button' && n.props.key === key);
  if (button === undefined) throw new Error(`no button ${key}`);
  (button.props.onPress as (e: unknown) => void)({});
}

const deferred = () => {
  let resolve: (r: HttpResponse) => void = () => {};
  const promise = new Promise<HttpResponse>((r) => {
    resolve = r;
  });
  return { promise, resolve };
};

beforeEach(() => {
  installH();
});

describe('[BRM-MOD] the band the built mod draws', () => {
  it('draws the whole summary at 103 columns and drops the time left, the bar, then the limit', async () => {
    const host = await started();
    expect(band(host, 103)).toEqual(TR_FULL);
    expect(band(host, 102)).toEqual(TR_FULL.filter((t) => t !== 'kalan ~1 sa 50 dk'));
    expect(band(host, 90)).toEqual(TR_FULL.filter((t) => t !== 'kalan ~1 sa 50 dk'));
    expect(band(host, 70)).toEqual(['●', 'Testleri çalıştırıyor', '· Sınıyor', 'sınır %62 → ~40 dk', '⚠ 1', 'Atölye']);
    expect(band(host, 40)).toEqual(['●', 'Testleri çalıştırıyor', '· Sınıyor', '⚠ 1', 'Atölye']);
  });

  it('draws the English summary: 119 columns fit it all, 118 drop the time left', async () => {
    const host = await started(answers({ band: enSummary }));
    // 1 + 17 + 9 + 14 + 16 + 19 + 3 + 16 + 8 = 103 cells and 8 gaps of 2 = 119.
    const full = [
      '●',
      'Running the tests',
      '· Testing',
      '▮▮▮▯▯▯▯▯▯ 5/14',
      '~1 h 50 min left',
      'limit 62% → ~40 min',
      '⚠ 2',
      'Tasks waiting: 1',
      'Workshop',
    ];
    expect(band(host, 119)).toEqual(full);
    expect(band(host, 118)).toEqual(full.filter((t) => t !== '~1 h 50 min left'));
    expect(host.store.get('lang')).toBe('en');
  });

  it('links the Workshop on the configured port, with no key in the address', async () => {
    const host = await started(answers({ band: trSummary }), { ...OPTIONS, port: 5000 });
    const link = nodesOf(bandTree(host, 200)).find((n) => n.type === 'Link');
    expect(link?.props).toEqual({ href: 'http://127.0.0.1:5000/#/p/p1/atolye', label: 'Atölye' });
    expect(host.requests[0]?.url).toBe('http://127.0.0.1:5000/api/v1/mod/tick');
  });

  it('steps aside while a survey is shown', async () => {
    const host = await started();
    const tree = bandTree(host, 200, {
      props: {
        hasSurvey: true,
        isCollapsed: false,
        isWorking: true,
        maxRows: 1,
        bodyColumns: 200,
        scroll: { offset: 0, bodyRows: 1 },
        view: null,
      },
    });
    expect(await tree).toBeNull();
  });

  it('says the versions differ when the engine is another version, and what to do', async () => {
    const host = await started(answers({ band: { ...trSummary, version: '0.0.1' } }));
    expect(band(host, 500)).toContain(
      `${brand.name} sürümleri farklı: motor 0.0.1, eklenti ${PLUGIN_VERSION}; ${brand.name} güncellenmeli`,
    );
  });
});

describe('[BRM-MOD] what a tick sends', () => {
  it('session.start registers the command and asks for the band with the key', async () => {
    const host = await started();
    expect(host.callsTo('command.register')).toEqual([
      [{ name: brand.pluginName, description: `${brand.name} panosunu açar`, immediate: true }],
    ]);
    expect(host.requests).toHaveLength(1);
    const [first] = host.requests;
    expect(first?.url).toBe('http://127.0.0.1:47318/api/v1/mod/tick');
    expect(first?.init?.method).toBe('POST');
    expect(first?.init?.headers).toEqual({ Authorization: 'Bearer tok-1', 'content-type': 'application/json' });
    expect(bodyOf(first)).toEqual({ sessionId: 'sess-1', cwd: 'C:/work/app', version: PLUGIN_VERSION });
    expect(ModTickBody.safeParse(bodyOf(first)).success).toBe(true);
  });

  it('session.measure hands on the context, the limits and the cost, and nothing else', async () => {
    const host = await started();
    await host.raise('session.measure', {
      context: { tokens: 50000, window: 200000, percent: 25 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 40, resetsAt: '2026-11-21T12:00:00Z' }],
      cost: { usd: 1.25, hasUnknownPrice: true },
      changed: ['context'],
    });
    await settle();
    expect(host.requests).toHaveLength(2);
    const body = bodyOf(host.requests[1]);
    expect(body).toEqual({
      sessionId: 'sess-1',
      cwd: 'C:/work/app',
      version: PLUGIN_VERSION,
      usage: {
        context: { tokens: 50000, window: 200000, percent: 25 },
        rateLimits: [{ kind: 'five_hour', percentUsed: 40, resetsAt: '2026-11-21T12:00:00Z' }],
        cost: { usd: 1.25 },
      },
    });
    expect(ModTickBody.safeParse(body).success).toBe(true);
  });

  it('a measurement without a usable window sends no usage; a bad limit row is left out', async () => {
    const host = await started();
    await host.raise('session.measure', { context: { window: 0 }, rateLimits: [], changed: ['context'] });
    await settle();
    expect(bodyOf(host.requests[1])).not.toHaveProperty('usage');
    await host.raise('session.measure', {
      context: { window: 1000, percent: 140 },
      rateLimits: [
        { kind: '', percentUsed: 5 },
        { kind: 'seven_day', percentUsed: Number.NaN },
        { kind: 'five_hour', percentUsed: 12 },
      ],
      changed: ['rateLimits'],
    });
    await settle();
    expect(bodyOf(host.requests[2]).usage).toEqual({
      context: { window: 1000 },
      rateLimits: [{ kind: 'five_hour', percentUsed: 12 }],
    });
  });

  it('asks for the pane rows only while the pane is placed', async () => {
    const host = await started();
    host.panes = [{ id: 'pane', title: brand.name, isShown: true, isFocused: false, isPlaced: true }];
    await host.raise('classic.Notification', {
      hook_event_name: 'Notification',
      session_id: 's',
      message: 'm',
      notification_type: 'x',
    });
    await settle();
    expect(bodyOf(host.requests[0])).not.toHaveProperty('pane');
    expect(bodyOf(host.requests[1]).pane).toBe(true);
  });

  it('asks again every 30 s with no event in between', async () => {
    const host = await started();
    await host.clock.advance(29_999);
    expect(host.requests).toHaveLength(1);
    await host.clock.advance(1);
    expect(host.requests).toHaveLength(2);
  });
});

describe('[BRM-MOD] one tick at a time', () => {
  it('asks made while a tick is out become one more tick, with the newest measurement', async () => {
    const pending: ReturnType<typeof deferred>[] = [];
    const host = await started(() => {
      const d = deferred();
      pending.push(d);
      return d.promise;
    });
    expect(host.requests).toHaveLength(1);
    const measure = (window: number) =>
      host.raise('session.measure', { context: { window }, rateLimits: [], changed: ['context'] });
    await measure(1000);
    await measure(2000);
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.requests).toHaveLength(1);
    pending[0]?.resolve(json({ band: trSummary }));
    await settle();
    expect(host.requests).toHaveLength(2);
    expect(bodyOf(host.requests[1]).usage).toEqual({ context: { window: 2000 }, rateLimits: [] });
    pending[1]?.resolve(json({ band: trSummary }));
    await settle();
    expect(host.requests).toHaveLength(2);
  });

  it('redraws only when what it draws changed', async () => {
    const host = await started();
    expect(host.callsTo('ui.invalidate')).toEqual([['ui.render']]);
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.requests).toHaveLength(2);
    expect(host.callsTo('ui.invalidate')).toHaveLength(1);
  });
});

describe('[BRM-MOD] without the engine', () => {
  it('draws its own line, counts tool calls, and asks again only after 30 s', async () => {
    let up = false;
    const host = await started(() =>
      up ? Promise.resolve(json({ band: trSummary })) : Promise.reject(new Error('refused')),
    );
    expect(band(host, 200)).toEqual(['Oturum açık', DOWN_TR]);
    for (let i = 0; i < 3; i += 1) await host.raise('tool.call', { tool: 'Bash', tool_use_id: `t${i}`, command: 'ls' });
    await host.clock.advance(2000);
    expect(band(host, 200)).toEqual(['Ajan 3 kez araç kullandı', DOWN_TR]);
    // Each Bash call asked the safety belt too, and went on when nothing answered (decision 0031 item 9).
    expect(host.requests).toHaveLength(4);
    expect(ticks(host)).toHaveLength(1);
    up = true;
    await host.clock.advance(27_999);
    expect(ticks(host)).toHaveLength(1);
    await host.clock.advance(1);
    expect(ticks(host)).toHaveLength(2);
    expect(band(host, 103)).toEqual(TR_FULL);
  });

  it('counts an engine that does not answer within 2 s as not answering', async () => {
    const host = await started(() => new Promise(() => {}));
    expect(band(host, 200)).toEqual(['Oturum açık']);
    await host.clock.advance(1999);
    expect(band(host, 200)).toEqual(['Oturum açık']);
    await host.clock.advance(1);
    expect(band(host, 200)).toEqual(['Oturum açık', DOWN_TR]);
  });

  it('counts an answer that breaks the contract, or a server error, as not answering', async () => {
    for (const reply of [
      json({ band: { ...trSummary, state: 'idle' } }),
      json({ title: 'x' }, 500),
      { ...json({}), text: '{' },
    ]) {
      const host = await started(() => Promise.resolve(reply));
      expect(band(host, 200)).toEqual(['Oturum açık', DOWN_TR]);
    }
  });

  it('keeps an unsent measurement for the retry', async () => {
    let up = false;
    const host = await started(() =>
      up ? Promise.resolve(json({ band: trSummary })) : Promise.reject(new Error('down')),
    );
    await host.raise('session.measure', { context: { window: 1000 }, rateLimits: [], changed: ['context'] });
    await settle();
    expect(host.requests).toHaveLength(1);
    up = true;
    await host.clock.advance(30_000);
    expect(bodyOf(host.requests[1]).usage).toEqual({ context: { window: 1000 }, rateLimits: [] });
  });
});

describe('[BRM-MOD] tool calls other than the four held are only counted', () => {
  it('hands the call on at once and unchanged, without waiting for the engine', async () => {
    const host = await started(() => new Promise(() => {}));
    // A Read (Bash, PowerShell, Write and Edit wait for the safety belt: hold.test.ts).
    const e = { tool: 'Read', tool_use_id: 'u1', file_path: 'build/out.txt' };
    let reached: unknown;
    const out = host.raise('tool.call', e, (x) => {
      reached = x;
      return { result: 'done' };
    });
    expect(reached).toBe(e);
    expect(await out).toEqual({ result: 'done' });
    expect(host.requests).toHaveLength(1);
  });

  it('asks for one tick for a burst of calls, two seconds after the first', async () => {
    const host = await started();
    for (let i = 0; i < 10; i += 1)
      await host.raise('tool.call', { tool: 'Read', tool_use_id: `r${i}`, file_path: 'a' });
    await host.clock.advance(1999);
    expect(host.requests).toHaveLength(1);
    await host.clock.advance(1);
    expect(host.requests).toHaveLength(2);
  });
});

describe('[BRM-MOD] the pane', () => {
  it('the command opens the pane and says so', async () => {
    const host = await started();
    const out = await host.raise('command.run', { command: brand.pluginName, args: '' });
    expect(out).toEqual({ text: `${brand.name} panosu açıldı.`, isTextDisplayOnly: true });
    expect(host.callsTo('ui.open')).toEqual([[{ id: 'pane', title: brand.name }]]);
  });

  it("draws the tabs, and the Attention tab shows each task's whole prompt, wrapped, above its buttons", async () => {
    const host = await started(answers({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS }));
    host.panes = PLACED;
    await host.raise('command.run', { command: brand.pluginName, args: '' });
    await settle();
    const now = paneTree(host);
    expect(textsOf(now)).toEqual(['Şimdi', 'Plan', 'Yakıt', 'Dikkat', 'Testleri çalıştırıyor']);
    press(now, 'tab-plan');
    expect(textsOf(paneTree(host)).slice(4)).toEqual(['● Giriş sayfası']);
    press(paneTree(host), 'tab-fuel');
    expect(textsOf(paneTree(host)).slice(4)).toEqual(['Bağlam  ▮▮▯▯▯▯▯▯▯ 50 bin / 200 bin']);
    press(paneTree(host), 'tab-attention');
    const attention = paneTree(host);
    expect(textsOf(attention).slice(4)).toEqual([
      '⚠ Testler iki kez düştü',
      PROMPT_1,
      'Şimdi gönder',
      'İptal',
      PROMPT_2,
      'Şimdi gönder',
      'İptal',
    ]);
    const shown = nodesOf(attention).find((n) => n.type === 'Text' && n.children[0] === PROMPT_1);
    expect(shown?.props).toEqual({ wrap: 'wrap' });
  });

  it('Send now asks the engine first, and submits the shown prompt once, only after a 2xx', async () => {
    const sentAnswer = deferred();
    const host = await started((r) =>
      r.url.endsWith('/sent')
        ? sentAnswer.promise
        : Promise.resolve(json({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS })),
    );
    host.panes = PLACED;
    press(paneTree(host), 'tab-attention');
    const before = host.requests.length;
    press(paneTree(host), 'send-t1');
    await settle();
    const [sent] = host.requests.slice(before);
    expect(sent?.url).toBe('http://127.0.0.1:47318/api/v1/tasks/t1/sent');
    expect(sent?.init?.method).toBe('POST');
    expect(sent?.init?.body).toBe('{"via":"mod"}');
    expect(host.callsTo('prompt.submit')).toEqual([]);
    // A second press while the engine has not answered asks nothing more.
    press(paneTree(host), 'send-t1');
    await settle();
    expect(host.requests.filter((r) => r.url.endsWith('/sent'))).toHaveLength(1);
    sentAnswer.resolve(json({ id: 't1', status: 'sent' }));
    await settle();
    // Exactly the text the pane showed, once, and nothing but the text (no `asUser`).
    expect(host.callsTo('prompt.submit')).toEqual([[{ text: PROMPT_1 }]]);
    const sentAt = host.calls.findIndex((c) => c.path === 'http.fetch' && String(c.args[0]).endsWith('/t1/sent'));
    const submitAt = host.calls.findIndex((c) => c.path === 'prompt.submit');
    expect(sentAt).toBeGreaterThanOrEqual(0);
    expect(sentAt).toBeLessThan(submitAt);
    expect(textsOf(paneTree(host)).slice(5, 6)).toEqual(['Altbilgiyi düzelt · Görev iletildi; ajan boşalınca okur.']);
  });

  it('a 409, a server error or no answer on sent submits nothing, keeps the task offered and asks again', async () => {
    const refusals: (() => Promise<HttpResponse>)[] = [
      () => Promise.resolve(json({ title: 'conflict', detail: 'not-queued' }, 409)),
      () => Promise.resolve(json({ title: 'error' }, 500)),
      () => Promise.reject(new Error('down')),
    ];
    for (const refuse of refusals) {
      const host = await started((r) =>
        r.url.endsWith('/sent')
          ? refuse()
          : Promise.resolve(json({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS })),
      );
      host.panes = PLACED;
      press(paneTree(host), 'tab-attention');
      const before = host.requests.length;
      press(paneTree(host), 'send-t1');
      await settle();
      expect(host.callsTo('prompt.submit')).toEqual([]);
      expect(host.requests.slice(before).map((r) => r.url)).toEqual([
        'http://127.0.0.1:47318/api/v1/tasks/t1/sent',
        'http://127.0.0.1:47318/api/v1/mod/tick',
      ]);
      expect(textsOf(paneTree(host)).slice(4, 8)).toEqual([
        '⚠ Testler iki kez düştü',
        PROMPT_1,
        'Şimdi gönder',
        'İptal',
      ]);
    }
  });

  it('no answer to sent within 2 s submits nothing and frees the button; a later 2xx submits once', async () => {
    const sentAnswers: ReturnType<typeof deferred>[] = [];
    const host = await started((r) => {
      if (!r.url.endsWith('/sent')) return Promise.resolve(json({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS }));
      const d = deferred();
      sentAnswers.push(d);
      return d.promise;
    });
    host.panes = PLACED;
    press(paneTree(host), 'tab-attention');
    press(paneTree(host), 'send-t1');
    await host.clock.advance(1999);
    // Still waiting: a press asks nothing more.
    press(paneTree(host), 'send-t1');
    await settle();
    expect(sentAnswers).toHaveLength(1);
    await host.clock.advance(1);
    expect(host.callsTo('prompt.submit')).toEqual([]);
    // A late answer to the first ask is ignored: the time was up.
    sentAnswers[0]?.resolve(json({ id: 't1', status: 'sent' }));
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([]);
    expect(textsOf(paneTree(host)).slice(4, 8)).toEqual(['⚠ Testler iki kez düştü', PROMPT_1, 'Şimdi gönder', 'İptal']);
    press(paneTree(host), 'send-t1');
    await settle();
    expect(sentAnswers).toHaveLength(2);
    sentAnswers[1]?.resolve(json({ id: 't1', status: 'sent' }));
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([[{ text: PROMPT_1 }]]);
  });

  it('draws no more prompt text than the host draws whole; the rest wait with one line', async () => {
    // Twelve prompts of 8,000 characters. The alert takes 23 characters and each task 8,000 + 12
    // ("Şimdi gönder") + 5 ("İptal") = 8,017: eleven make 23 + 88,187 = 88,210, a twelfth would
    // make 96,227, past the 90,000 the tab draws.
    const tasks = Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, text: `Görev ${i}`, prompt: 'p'.repeat(8000) }));
    const host = await started(answers({ band: { ...trSummary, tasks: 12 }, pane: { ...PANE_ROWS, tasks } }));
    host.panes = PLACED;
    press(paneTree(host), 'tab-attention');
    const tree = paneTree(host);
    const texts = textsOf(tree).slice(4);
    expect(texts).toHaveLength(1 + 11 * 3 + 1);
    expect(texts.at(-1)).toBe('Sırada 1 görev daha var; öncekiler gönderilince ya da iptal edilince burada görünür.');
    const keys = nodesOf(tree)
      .filter((n) => n.type === 'Button')
      .map((n) => n.props.key);
    expect(keys).toContain('send-q10');
    expect(keys).not.toContain('send-q11');
    expect(keys).not.toContain('cancel-q11');
  });

  it('says it is waiting for the engine before any pane data came, then the empty texts', async () => {
    const silent = await started(() => new Promise(() => {}));
    expect(textsOf(paneTree(silent)).slice(4)).toEqual([`${brand.name} cevabı bekleniyor…`]);
    press(paneTree(silent), 'tab-attention');
    expect(textsOf(paneTree(silent)).slice(4)).toEqual([`${brand.name} cevabı bekleniyor…`]);

    const host = new FakeHost({ store: { lang: 'en' } });
    const first = deferred();
    let reply: unknown = { band: { ...enSummary, tasks: 0 } };
    let asked = 0;
    host.onFetch = () => (asked++ === 0 ? first.promise : Promise.resolve(json(reply)));
    (await loadMod()).register(host.on, OPTIONS);
    await host.raise('session.start', { cwd: host.cwd, surface: 'terminal', isInteractive: true });
    await settle();
    // The language kept from an earlier answer, before this session's first answer.
    expect(textsOf(paneTree(host)).slice(4)).toEqual([`Waiting for ${brand.name}…`]);
    first.resolve(json(reply));
    await settle();
    // An answer without the pane rows is not "nothing to look at" either.
    press(paneTree(host), 'tab-attention');
    expect(textsOf(paneTree(host)).slice(4)).toEqual([`Waiting for ${brand.name}…`]);
    reply = { band: { ...enSummary, tasks: 0 }, pane: { now: [], plan: [], fuel: [], alerts: [], tasks: [] } };
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(textsOf(paneTree(host)).slice(4)).toEqual(['No open alerts or waiting tasks.']);
    press(paneTree(host), 'tab-plan');
    expect(textsOf(paneTree(host)).slice(4)).toEqual(['No plan. Ask the agent to make one.']);
  });

  it('Cancel asks the engine to cancel the task, with no body', async () => {
    const host = await started(answers({ band: trSummary, pane: PANE_ROWS }));
    host.panes = PLACED;
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    press(paneTree(host), 'tab-attention');
    const before = host.requests.length;
    press(paneTree(host), 'cancel-t2');
    await settle();
    const [cancel] = host.requests.slice(before);
    expect(cancel?.url).toBe('http://127.0.0.1:47318/api/v1/tasks/t2/cancel');
    expect(cancel?.init?.method).toBe('POST');
    expect(cancel?.init?.body).toBeUndefined();
    expect(host.callsTo('prompt.submit')).toEqual([]);
  });

  it('shows the engine is not answering in the pane too', async () => {
    const host = await started(() => Promise.reject(new Error('down')));
    expect(textsOf(paneTree(host)).slice(4)).toEqual([
      `${brand.name} cevap vermiyor; pano cevap gelince dolar. Kapalıysa aç: uygulama ya da \`${brand.cli} start\``,
    ]);
  });
});

describe("[BRM-MOD] the engine's words are cleaned before they are drawn or sent", () => {
  // Set the clipboard (OSC 52), clear the row (CSI 2K), turn the text around (RLO), plus a
  // zero-width space and a bell.
  const OSC52 = '\u001b]52;c;QUJD\u0007';
  const CLEAR = '\u001b[2K';
  const RLO = '‮';
  /** Controls and format characters left in a text; a line break is allowed only where asked. */
  const hiddenIn = (text: string, breaks = false) =>
    [...text].filter((c) => !(breaks && c === '\n') && /[\p{Cc}\p{Cf}]/u.test(c));

  it("in the band's summary", async () => {
    const host = await started(
      answers({
        band: {
          ...trSummary,
          sentence: `Testleri${OSC52} çalıştırıyor${CLEAR}${RLO}`,
          phase: `${RLO}Sınıyor`,
          limit: { percent: 62, text: `sınır %62${CLEAR} → ~40 dk` },
        },
      }),
    );
    const texts = band(host, 500);
    expect(texts).toEqual([
      '●',
      'Testleri]52;c;QUJD çalıştırıyor[2K',
      '· Sınıyor',
      '▮▮▮▯▯▯▯▯▯ 5/14',
      'kalan ~1 sa 50 dk',
      'sınır %62[2K → ~40 dk',
      '⚠ 1',
      'Atölye',
    ]);
    expect(texts.flatMap((t) => hiddenIn(t))).toEqual([]);
  });

  it('in a pane line, and in the prompt the pane shows and Send now submits', async () => {
    const pane = {
      ...PANE_ROWS,
      now: [{ text: `${RLO}Testler${OSC52} geçti${CLEAR}`, tone: 'good', depth: 0 }],
      alerts: [{ text: `Uyarı${CLEAR}​`, tone: 'risk' }],
      tasks: [{ id: 't1', text: `Düzelt${RLO}`, prompt: `${FROM_TR}\r\n\r\nDüzelt${OSC52}​ ve${RLO} gönder\u0007` }],
    };
    const host = await started(answers({ band: { ...trSummary, tasks: 1 }, pane }));
    host.panes = PLACED;
    expect(textsOf(paneTree(host)).slice(4)).toEqual(['Testler]52;c;QUJD geçti[2K']);
    press(paneTree(host), 'tab-attention');
    const prompt = `${FROM_TR}\n\nDüzelt]52;c;QUJD ve gönder`;
    const texts = textsOf(paneTree(host)).slice(4);
    expect(texts).toEqual(['⚠ Uyarı[2K', prompt, 'Şimdi gönder', 'İptal']);
    expect(texts.flatMap((t) => hiddenIn(t, true))).toEqual([]);
    press(paneTree(host), 'send-t1');
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([[{ text: prompt }]]);
    expect(textsOf(paneTree(host)).slice(5)).toEqual(['Düzelt · Görev iletildi; ajan boşalınca okur.']);
  });
});

describe('[BRM-MOD] autoDeliver and the urgent pane', () => {
  it('with autoDeliver, a finished main turn hands on the oldest task only', async () => {
    const host = await started(answers({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS }), {
      ...OPTIONS,
      autoDeliver: true,
    });
    await host.raise('turn.complete', { turnId: 'u1', agentId: 'sub-1', reason: 'answer' });
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([]);
    await host.raise('turn.complete', { turnId: 'u2', reason: 'aborted' });
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([]);
    await host.raise('turn.complete', { turnId: 'u3', reason: 'answer' });
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([[{ text: PROMPT_1 }]]);
    expect(host.requests.filter((r) => r.url.endsWith('/sent')).map((r) => r.url)).toEqual([
      'http://127.0.0.1:47318/api/v1/tasks/t1/sent',
    ]);
    const sentAt = host.calls.findIndex((c) => c.path === 'http.fetch' && String(c.args[0]).endsWith('/t1/sent'));
    expect(sentAt).toBeLessThan(host.calls.findIndex((c) => c.path === 'prompt.submit'));
  });

  it('with autoDeliver, a task the engine no longer holds for this route (409) is not submitted', async () => {
    const host = await started(
      (r) =>
        Promise.resolve(
          r.url.endsWith('/sent')
            ? json({ title: 'conflict', detail: 'not-queued' }, 409)
            : json({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS }),
        ),
      { ...OPTIONS, autoDeliver: true },
    );
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.requests.filter((r) => r.url.endsWith('/sent')).map((r) => r.url)).toEqual([
      'http://127.0.0.1:47318/api/v1/tasks/t1/sent',
    ]);
    expect(host.callsTo('prompt.submit')).toEqual([]);
  });

  it('without autoDeliver, a finished turn hands nothing on', async () => {
    const host = await started(answers({ band: { ...trSummary, tasks: 2 }, pane: PANE_ROWS }));
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.callsTo('prompt.submit')).toEqual([]);
    expect(bodyOf(host.requests[1])).not.toHaveProperty('pane');
  });

  it('opens the pane by itself once per session on an urgent alert, only full screen', async () => {
    const host = await started(answers({ band: { ...trSummary, urgent: true } }));
    bandTree(host, 200);
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.callsTo('ui.open')).toEqual([]);
    bandTree(host, 200, { viewport: { columns: 200, rows: 50, isFullscreen: true } });
    await host.raise('turn.complete', { turnId: 'u2', reason: 'answer' });
    await settle();
    await host.raise('turn.complete', { turnId: 'u3', reason: 'answer' });
    await settle();
    expect(host.callsTo('ui.open')).toEqual([[{ id: 'pane', title: brand.name }]]);
    host.sessionId = 'sess-2';
    await host.raise('turn.complete', { turnId: 'u4', reason: 'answer' });
    await settle();
    expect(host.callsTo('ui.open')).toHaveLength(2);
  });

  it('never opens the pane by itself with openOnUrgent off', async () => {
    const host = await started(answers({ band: { ...trSummary, urgent: true } }), { ...OPTIONS, openOnUrgent: false });
    bandTree(host, 200, { viewport: { columns: 200, rows: 50, isFullscreen: true } });
    await host.raise('turn.complete', { turnId: 'u1', reason: 'answer' });
    await settle();
    expect(host.callsTo('ui.open')).toEqual([]);
  });
});
