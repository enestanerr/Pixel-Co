// A stand-in for Claude Code's mod host, for the vitest tests of the built module (decision 0029
// item 17): an `on` that keeps the hooks, a `$` that records every noun the mod reaches, a clock
// the test moves by hand, and a global `h` that makes plain nodes. The real host's own checks
// run in CNL-MOD (`claude plugin test`).
import { pathToFileURL } from 'node:url';
import { PLUGIN_OUTPUT } from '../build-plugin.ts';

export type FakeNode = { type: string; props: Record<string, unknown>; children: unknown[] };
export type HttpInit = { method?: string; headers?: Record<string, string>; body?: string };
export type HttpResponse = { status: number; ok: boolean; headers: Record<string, string>; text: string };
export type Request = { url: string; init: HttpInit | undefined };

type Hook = ($: unknown, e: unknown, next: Next) => unknown;
type Next = ((e: unknown) => Promise<unknown>) & { called?: boolean };
type Registration = { event: string; matcher: Record<string, unknown> | undefined; hook: Hook; onError?: Hook };

const makeNode = (type: unknown, props: unknown, ...children: unknown[]): FakeNode => ({
  type: String(type),
  props: (props ?? {}) as Record<string, unknown>,
  children: children.flat(Number.POSITIVE_INFINITY),
});

/** Installs the global `h` the mod draws with. */
export function installH(): void {
  (globalThis as { h?: unknown }).h = makeNode;
}

/** Lets every pending promise chain run. */
export async function settle(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setImmediate(resolve));
}

type Timer = { at: number; fn: () => void; every?: number; seq: number; cancelled: boolean };

/** A clock that moves only when the test says; timers due at the same time run in the order set. */
export class FakeClock {
  now = 0;
  private timers: Timer[] = [];
  private seq = 0;

  after = (ms: number, fn: () => void) => this.add(ms, fn);
  every = (ms: number, fn: () => void) => this.add(ms, fn, ms);

  private add(ms: number, fn: () => void, every?: number) {
    const t: Timer = { at: this.now + ms, fn, seq: this.seq++, cancelled: false };
    if (every !== undefined) t.every = every;
    this.timers.push(t);
    return {
      cancel: () => {
        t.cancelled = true;
      },
    };
  }

  /** Timers not cancelled and not yet run. */
  pending(): number {
    return this.timers.filter((t) => !t.cancelled).length;
  }

  async advance(ms: number): Promise<void> {
    const target = this.now + ms;
    for (;;) {
      const due = this.timers
        .filter((t) => !t.cancelled && t.at <= target)
        .sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (due === undefined) break;
      this.now = due.at;
      if (due.every === undefined) due.cancelled = true;
      else {
        due.at += due.every;
        due.seq = this.seq++;
      }
      due.fn();
      await settle();
    }
    this.now = target;
    await settle();
  }
}

export interface FakeHostOptions {
  sessionId?: string;
  cwd?: string;
  store?: Record<string, unknown>;
}

/** The host: hooks registered by the module, the recorded calls, and the engine's answers. */
export class FakeHost {
  readonly clock = new FakeClock();
  readonly hooks: Registration[] = [];
  readonly requests: Request[] = [];
  /** Every `$` path the mod reached, in order (`http.fetch`, `ui.invalidate`, ...). */
  readonly touched: string[] = [];
  readonly calls: { path: string; args: unknown[] }[] = [];
  readonly store: Map<string, unknown>;
  sessionId: string;
  cwd: string;
  panes: { id: string; title: string; isShown: boolean; isFocused: boolean; isPlaced: boolean }[] = [];
  /** How the engine answers a request; replace per test. */
  onFetch: (r: Request) => Promise<HttpResponse> = () => new Promise(() => {});
  /** How the person answers `$.ui.ask`; by default the question is dismissed (it rejects). */
  onAsk: (question: string, options: readonly string[] | undefined) => Promise<string> = () =>
    Promise.reject(new Error('dismissed'));
  readonly $: unknown;

  constructor(options: FakeHostOptions = {}) {
    this.sessionId = options.sessionId ?? 'sess-1';
    this.cwd = options.cwd ?? 'C:/work/app';
    this.store = new Map(Object.entries(options.store ?? {}));
    const record =
      (path: string, fn: (...args: never[]) => unknown) =>
      (...args: never[]) => {
        this.calls.push({ path, args });
        return fn(...args);
      };
    const table = { Box: 'Box', Text: 'Text', Button: 'Button', Link: 'Link' };
    const real: Record<string, Record<string, unknown>> = {
      plugin: { name: 'mod', root: '/plugin' },
      ui: {
        invalidate: record('ui.invalidate', () => undefined),
        resolve: record('ui.resolve', () => table),
        open: record('ui.open', async () => ({ isPlaced: true })),
        panes: record('ui.panes', async () => this.panes),
        ask: record('ui.ask', (q: string, o?: readonly string[]) => this.onAsk(q, o)),
      },
      command: { register: record('command.register', async (c: { name: string }) => ({ command: c.name })) },
      prompt: { submit: record('prompt.submit', async (a: { text: string }) => ({ text: a.text })) },
      session: {
        id: record('session.id', async () => this.sessionId),
        cwd: record('session.cwd', async () => this.cwd),
      },
      store: {
        get: record('store.get', async (k: string) => this.store.get(k)),
        set: record('store.set', async (k: string, v: unknown) => {
          this.store.set(k, v);
        }),
      },
      clock: { after: record('clock.after', this.clock.after), every: record('clock.every', this.clock.every) },
      http: {
        fetch: record('http.fetch', (url: string, init?: HttpInit) => {
          const r = { url, init };
          this.requests.push(r);
          return this.onFetch(r);
        }),
      },
    };
    // A `$` that records each noun and call the mod reaches, including ones the fake does not have.
    this.$ = new Proxy(real, {
      get: (target, noun: string) => {
        const inner = target[noun];
        if (inner === undefined) {
          this.touched.push(noun);
          return undefined;
        }
        return new Proxy(inner, {
          get: (t, verb: string) => {
            this.touched.push(`${noun}.${verb}`);
            return t[verb];
          },
        });
      },
    });
  }

  readonly on = (event: string, a: unknown, b?: unknown) => {
    const reg: Registration =
      b === undefined
        ? { event, matcher: undefined, hook: a as Hook }
        : { event, matcher: a as Record<string, unknown>, hook: b as Hook };
    this.hooks.push(reg);
    return {
      catch: (handler: Hook) => {
        reg.onError = handler;
      },
    };
  };

  /** Raises an event through the matching hooks, the last one above `bottom` (the engine's own). */
  raise(event: string, e: Record<string, unknown>, bottom: (e: unknown) => unknown = (x) => x): unknown {
    const chain = this.hooks.filter(
      (r) =>
        r.event === event &&
        (r.matcher === undefined ||
          Object.entries(r.matcher).every(([k, v]) => (e as Record<string, unknown>)[k] === v)),
    );
    const run = (i: number, input: unknown): unknown => {
      const reg = chain[i];
      if (reg === undefined) return bottom(input);
      const next: Next = (x: unknown) => {
        next.called = true;
        return Promise.resolve(run(i + 1, x));
      };
      try {
        return reg.hook(this.$, input, next);
      } catch (error) {
        if (reg.onError === undefined) throw error;
        return reg.onError(this.$, input, next);
      }
    };
    return run(0, e);
  }

  /** Calls made on a `$` path, by path. */
  callsTo(path: string): unknown[][] {
    return this.calls.filter((c) => c.path === path).map((c) => c.args);
  }
}

let loads = 0;

/** Loads the built module afresh, so each test's `register` has its own state. */
export async function loadMod(): Promise<{ register: (on: unknown, options: unknown) => unknown }> {
  loads += 1;
  const url = `${pathToFileURL(PLUGIN_OUTPUT).href}?load=${loads}`;
  return (await import(url)) as { register: (on: unknown, options: unknown) => unknown };
}

/** The texts of a drawn tree, in order: each Text's words, a Link's label, a Button's label. */
export function textsOf(node: unknown): string[] {
  if (typeof node === 'string') return [node];
  if (node === null || typeof node !== 'object') return [];
  const n = node as FakeNode;
  if (n.type === 'Link' || n.type === 'Button') return [String(n.props.label ?? '')];
  if (n.type === 'Text') {
    const inner = n.children.flatMap(textsOf);
    return n.children.every((c) => typeof c === 'string') ? [inner.join('')] : inner;
  }
  return n.children.flatMap(textsOf);
}

/** Every node of a tree, depth first. */
export function nodesOf(node: unknown): FakeNode[] {
  if (node === null || typeof node !== 'object') return [];
  const n = node as FakeNode;
  return [n, ...n.children.flatMap(nodesOf)];
}

export const json = (body: unknown, status = 200): HttpResponse => ({
  status,
  ok: status >= 200 && status < 300,
  headers: { 'content-type': 'application/json' },
  text: JSON.stringify(body),
});
