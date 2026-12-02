// The mod (docs/13 §3–§5, decision 0029): the band above the prompt, the pane, `/seyir`, and the
// tick that carries what Claude Code measured to the engine and brings back the words to draw.
// Every call goes to the engine on 127.0.0.1 and nowhere else; the mod never runs a process, reads
// a file, calls a model or reads the environment. A tool call is counted; a Bash, PowerShell, Write
// or Edit call is also held while the engine says, within MOD_GUARD_WAIT_MS, whether a safety belt
// rule asks or stops it (decision 0031 item 9); every other call is handed on at once, unchanged.
// Every text the engine sends is cleaned on arrival (clean.ts), so what is drawn, asked and
// submitted are the same cleaned text.
import type { BandSummary, Lang, ModGuardRequest, ModPane, ModPaneTask, ModTickBody } from '@seyir/core';
import { bandText, brand, layoutBand } from '@seyir/core/band';
import { cleanLine, cleanReply } from './clean.ts';
import {
  LANG_KEY,
  MOD_GUARD_INPUT_MAX,
  MOD_GUARD_PATH,
  MOD_GUARD_PATH_MAX,
  MOD_GUARD_TOOLS,
  MOD_GUARD_WAIT_MS,
  MOD_REFRESH_MS,
  MOD_RETRY_MS,
  MOD_TICK_WAIT_MS,
  PANE,
  TOOL_TICK_MS,
} from './constants.ts';
import { drawBand, drawPane, sendable, type Tab } from './draw.ts';
import { isModGuardReply, isModTickReply } from './guard.ts';
import type {
  EngineInterface,
  HttpInit,
  HttpResponse,
  PluginOptions,
  Register,
  RenderViewport,
  Timer,
  ToolCallInput,
} from './host.ts';
import { usageBody } from './usage.ts';

type Status = 'waiting' | 'ok' | 'down' | 'refused';

type Outcome = { kind: 'ok'; band: BandSummary; pane?: ModPane } | { kind: 'down' } | { kind: 'refused' };

interface Settings {
  port: number;
  token: string;
  autoDeliver: boolean;
  openOnUrgent: boolean;
}

/** The plugin's options as `userConfig` hands them; anything unusable falls back to the default. */
function readSettings(options: PluginOptions): Settings {
  const port = Number(options.port);
  return {
    port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : brand.defaultPort,
    token: typeof options.token === 'string' ? options.token : '',
    autoDeliver: options.autoDeliver === true || options.autoDeliver === 'true',
    openOnUrgent: !(options.openOnUrgent === false || options.openOnUrgent === 'false'),
  };
}

export const register: Register = (on, options) => {
  const settings = readSettings(options);
  const base = `http://127.0.0.1:${settings.port}`;
  const headers = { Authorization: `Bearer ${settings.token}`, 'content-type': 'application/json' };

  // What the band and the pane draw, kept between ticks.
  let status: Status = 'waiting';
  let band: BandSummary | undefined;
  let pane: ModPane | undefined;
  let lang: Lang = 'tr';
  let toolCalls = 0;
  /** Whether someone can be asked: false in a `-p` run, where a rule that asks lets the call go on. */
  let interactive = true;
  let tab: Tab = 'now';
  let viewport: RenderViewport | undefined;
  /** Tasks handed on in this activation; shown as sent until the engine's list drops them. */
  const sent = new Set<string>();
  /** Tasks whose `sent` call is out: a second press, or the next turn, does not ask again. */
  const sending = new Set<string>();
  /** The session the pane opened itself for, so an urgent alert opens it once per session. */
  let urgentFor: string | undefined;
  /** A turn ended with the agent idle and autoDeliver on: hand on the oldest task after the next tick. */
  let deliverWanted = false;
  let drawn = '';

  // The tick machinery: one request in flight, later asks coalesce into one more.
  let inFlight = false;
  let wanted = false;
  let usage: ModTickBody['usage'];
  let retry: Timer | undefined;
  let toolTimer: Timer | undefined;
  let starting: Promise<void> | undefined;

  const snapshot = () => JSON.stringify([status, band, pane, tab, [...sent]]);

  function redraw($: EngineInterface): void {
    const now = snapshot();
    if (now === drawn) return;
    drawn = now;
    $.ui.invalidate('ui.render');
  }

  /**
   * A POST to the engine: its answer, or nothing when it fails or does not come within `wait`
   * (MOD_TICK_WAIT_MS unless given), whichever is first. A late answer is ignored.
   */
  function post(
    $: EngineInterface,
    path: string,
    body?: string,
    wait = MOD_TICK_WAIT_MS,
  ): Promise<HttpResponse | undefined> {
    const init: HttpInit = body === undefined ? { method: 'POST', headers } : { method: 'POST', headers, body };
    return new Promise<HttpResponse | undefined>((resolve) => {
      const timer = $.clock.after(wait, () => resolve(undefined));
      const settle = (r: HttpResponse | undefined) => {
        timer.cancel();
        resolve(r);
      };
      try {
        $.http.fetch(`${base}${path}`, init).then(settle, () => settle(undefined));
      } catch {
        settle(undefined);
      }
    });
  }

  async function paneOpen($: EngineInterface): Promise<boolean> {
    try {
      return (await $.ui.panes()).some((p) => p.id === PANE && p.isPlaced);
    } catch {
      return false;
    }
  }

  async function tickOnce($: EngineInterface, measured: ModTickBody['usage']): Promise<Outcome> {
    const body: ModTickBody = {
      sessionId: await $.session.id(),
      cwd: await $.session.cwd(),
      version: __PLUGIN_VERSION__,
    };
    if ((await paneOpen($)) || (settings.autoDeliver && deliverWanted)) body.pane = true;
    if (measured !== undefined) body.usage = measured;
    // The answer or nothing, whichever comes first: the engine has MOD_TICK_WAIT_MS to answer.
    const answer = await post($, '/api/v1/mod/tick', JSON.stringify(body));
    if (answer === undefined) return { kind: 'down' };
    if (answer.status === 401 || answer.status === 403) return { kind: 'refused' };
    if (!answer.ok) return { kind: 'down' };
    let parsed: unknown;
    try {
      parsed = JSON.parse(answer.text);
    } catch {
      return { kind: 'down' };
    }
    if (!isModTickReply(parsed)) return { kind: 'down' };
    const reply = cleanReply(parsed);
    return reply.pane === undefined
      ? { kind: 'ok', band: reply.band }
      : { kind: 'ok', band: reply.band, pane: reply.pane };
  }

  /**
   * Hands a task on: the engine first, then the agent. Only when the engine took the task for this
   * route (2xx) does its prompt, the text the pane showed, go to the session; a refusal (another
   * route sent it, or the person cancelled it) or no answer within MOD_TICK_WAIT_MS submits nothing
   * and frees the button for a later press. Never `asUser`.
   */
  async function deliver($: EngineInterface, task: ModPaneTask): Promise<void> {
    if (sent.has(task.id) || sending.has(task.id) || !sendable(task)) return;
    sending.add(task.id);
    const answer = await post($, `/api/v1/tasks/${encodeURIComponent(task.id)}/sent`, JSON.stringify({ via: 'mod' }));
    sending.delete(task.id);
    if (answer?.ok && answer.status >= 200 && answer.status < 300) {
      sent.add(task.id);
      // Not awaited: the host sends it once the session is idle (decision 0029 item 8).
      void $.prompt.submit({ text: task.prompt }).catch(() => undefined);
    }
    redraw($);
    requestTick($);
  }

  function cancelTask($: EngineInterface, task: ModPaneTask): void {
    void post($, `/api/v1/tasks/${encodeURIComponent(task.id)}/cancel`).then(() => requestTick($));
  }

  /** What the mod sends about a held call: the call alone, or nothing when the rules would have nothing to read. */
  function guardBody(sessionId: string, e: ToolCallInput): ModGuardRequest | undefined {
    if (sessionId.length < 1 || sessionId.length > 200) return undefined;
    const body: ModGuardRequest = { sessionId, tool: e.tool, lang };
    if (e.tool === 'Bash' || e.tool === 'PowerShell') {
      if (typeof e.command !== 'string' || e.command === '') return undefined;
      body.command = e.command.slice(0, MOD_GUARD_INPUT_MAX);
    } else {
      const file = e.file_path;
      if (typeof file !== 'string' || file === '' || file.length > MOD_GUARD_PATH_MAX) return undefined;
      body.filePath = file;
    }
    return body;
  }

  /**
   * The safety belt's question (decision 0031 item 9). `stop` refuses the call with the engine's
   * words; `ask` asks the person, and only their "go on" hands the call on, to Claude Code's own
   * permission flow. No answer within MOD_GUARD_WAIT_MS, a broken one, a dismissed question, a run
   * with no one to ask, or any error: undefined, and the call goes on unchanged. Handing a call on
   * is all "go on" means: the mod never allows one.
   */
  async function hold($: EngineInterface, e: ToolCallInput): Promise<{ deny: string } | undefined> {
    const body = guardBody(await $.session.id(), e);
    if (body === undefined) return undefined;
    const answer = await post($, MOD_GUARD_PATH, JSON.stringify(body), MOD_GUARD_WAIT_MS);
    if (answer === undefined || answer.status !== 200) return undefined;
    let parsed: unknown;
    try {
      parsed = JSON.parse(answer.text);
    } catch {
      return undefined;
    }
    if (!isModGuardReply(parsed) || parsed.match === undefined) return undefined;
    const text = cleanLine(parsed.match.text).trim();
    if (text === '') return undefined;
    if (parsed.match.level === 'stop') return { deny: text };
    if (!interactive) return undefined;
    const proceed = cleanLine(parsed.match.proceed).trim();
    const cancel = cleanLine(parsed.match.cancel).trim();
    // Two labels that read the same could not be told apart: the person is not asked.
    if (proceed === '' || cancel === '' || proceed === cancel) return undefined;
    let chosen: string;
    try {
      chosen = await $.ui.ask(text, [proceed, cancel]);
    } catch {
      return undefined;
    }
    return chosen === proceed ? undefined : { deny: text };
  }

  async function apply($: EngineInterface, outcome: Extract<Outcome, { kind: 'ok' }>): Promise<void> {
    status = 'ok';
    band = outcome.band;
    if (outcome.pane !== undefined) pane = outcome.pane;
    if (pane !== undefined) {
      const listed = new Set(pane.tasks.map((t) => t.id));
      for (const id of sent) if (!listed.has(id)) sent.delete(id);
    }
    if (band.lang !== lang) {
      lang = band.lang;
      void $.store.set(LANG_KEY, lang).catch(() => undefined);
    }
    redraw($);
    if (settings.openOnUrgent && band.urgent && viewport?.isFullscreen === true) {
      const session = await $.session.id();
      if (urgentFor !== session) {
        urgentFor = session;
        void $.ui.open({ id: PANE, title: bandText(lang, 'band.pane.title') }).then(() => requestTick($));
      }
    }
    if (deliverWanted && outcome.pane !== undefined) {
      deliverWanted = false;
      const oldest = outcome.pane.tasks.find((t) => !sent.has(t.id) && !sending.has(t.id) && sendable(t));
      if (settings.autoDeliver && oldest !== undefined) void deliver($, oldest);
    }
  }

  function fail($: EngineInterface, kind: 'down' | 'refused', measured: ModTickBody['usage']): void {
    status = kind;
    // A measurement the engine did not take goes with the next ask, unless a newer one came.
    if (usage === undefined) usage = measured;
    wanted = true;
    retry = $.clock.after(MOD_RETRY_MS, () => {
      retry = undefined;
      requestTick($);
    });
    redraw($);
  }

  async function drain($: EngineInterface): Promise<void> {
    inFlight = true;
    try {
      while (wanted && retry === undefined) {
        wanted = false;
        const measured = usage;
        usage = undefined;
        let outcome: Outcome;
        try {
          outcome = await tickOnce($, measured);
        } catch {
          outcome = { kind: 'down' };
        }
        if (outcome.kind === 'ok') await apply($, outcome).catch(() => undefined);
        else fail($, outcome.kind, measured);
      }
    } finally {
      inFlight = false;
    }
  }

  /** Ask the engine for the band; a measurement given replaces one not yet sent. */
  function requestTick($: EngineInterface, measured?: ModTickBody['usage']): void {
    if (measured !== undefined) usage = measured;
    wanted = true;
    if (inFlight || retry !== undefined) return;
    void drain($);
  }

  function ensureStarted($: EngineInterface): Promise<void> {
    starting ??= (async () => {
      try {
        const stored = await $.store.get(LANG_KEY);
        if (stored === 'tr' || stored === 'en') lang = stored;
      } catch {
        // No stored language: the band's own lines stay in the default one until the engine answers.
      }
      try {
        await $.command.register({
          name: brand.pluginName,
          description: bandText(lang, 'band.command'),
          immediate: true,
        });
      } catch {
        // The band works without the command.
      }
      $.clock.every(MOD_REFRESH_MS, () => {
        if (retry === undefined) requestTick($);
      });
      requestTick($);
    })().catch(() => undefined);
    return starting;
  }

  on('session.start', async ($, e, next) => {
    interactive = e.isInteractive !== false;
    if (starting !== undefined) {
      toolCalls = 0;
      requestTick($);
    }
    await ensureStarted($);
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('session.measure', ($, e, next) => {
    void ensureStarted($);
    requestTick($, usageBody(e));
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('turn.complete', ($, e, next) => {
    void ensureStarted($);
    if (settings.autoDeliver && e.agentId === undefined && e.reason === 'answer') deliverWanted = true;
    requestTick($);
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('classic.Notification', ($, e, next) => {
    void ensureStarted($);
    requestTick($);
    return next(e);
  }).catch((_$, e, next) => next(e));

  // Count, ask for a tick at most every TOOL_TICK_MS; the four tools the safety belt reads wait for
  // its answer, every other call is handed on unchanged at once.
  on('tool.call', async ($, e, next) => {
    toolCalls += 1;
    if (toolTimer === undefined) {
      toolTimer = $.clock.after(TOOL_TICK_MS, () => {
        toolTimer = undefined;
        if (status !== 'ok') $.ui.invalidate('ui.render');
        requestTick($);
      });
    }
    if (MOD_GUARD_TOOLS.includes(e.tool)) {
      const held = await hold($, e).catch(() => undefined);
      if (held !== undefined) return held;
    }
    return next(e);
  }).catch((_$, e, next) => next(e));

  on('ui.render', { component: 'AbovePrompt' }, ($, e, next) => {
    if (e.component !== 'AbovePrompt' || e.props.hasSurvey) return next(e);
    if (e.viewport !== undefined) viewport = e.viewport;
    const parts = layoutBand(
      status === 'ok' && band !== undefined
        ? { kind: 'summary', summary: band, pluginVersion: __PLUGIN_VERSION__ }
        : { kind: 'fallback', reason: status === 'ok' ? 'waiting' : status, lang, toolCalls },
      { columns: e.props.bodyColumns, port: settings.port },
    );
    return drawBand($.ui.resolve(e), parts);
  }).catch((_$, e, next) => next(e));

  on('ui.render', { component: 'Pane', requestId: PANE }, ($, e, next) => {
    if (e.component !== 'Pane') return next(e);
    if (status === 'ok' && pane === undefined) requestTick($);
    return drawPane($.ui.resolve(e), {
      status,
      pane,
      lang,
      tab,
      sent,
      onTab: (chosen) => {
        tab = chosen;
        redraw($);
      },
      onSend: (task) => {
        void deliver($, task);
      },
      onCancel: (task) => cancelTask($, task),
    });
  }).catch((_$, e, next) => next(e));

  on('command.run', { command: brand.pluginName }, async ($, e, next) => {
    if (e.command !== brand.pluginName) return next(e);
    await $.ui.open({ id: PANE, title: bandText(lang, 'band.pane.title') });
    requestTick($);
    return { text: bandText(lang, 'band.paneOpened'), isTextDisplayOnly: true };
  }).catch((_$, e, next) => next(e));
};
