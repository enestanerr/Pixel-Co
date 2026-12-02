// What the preview page works out before it draws (docs/14 §3 and §6, decision 0030): where the frame
// may go, which address the frame loads, the device sizes, when a changed file reloads the frame,
// how a try-out path is filled in, and the rule that a method other than GET is never sent without
// the person's confirmation. Nothing here talks to the network; the sender is given.
import {
  PREVIEW_DEVICES,
  PREVIEW_RELOAD_MS,
  type PreviewDeviceId,
  type PreviewPage,
  type PreviewServer,
  SHOT_PAGES_MAX,
  TRY_METHODS,
  TRY_REQUEST_MAX,
  type TryEndpoint,
  type TryRequest,
  type TryResponse,
} from '@seyir/core';

/** The longest path the routes take (`PreviewPage.path`, `TryRequest.path`). */
export const PATH_MAX = 2048;

/** A character below space or DEL: never part of an address the page sends. */
function hasControl(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) return true;
  }
  return false;
}

/** The loopback hosts a preview server may be reported on, as URLs write them (exact names only). */
const LOOPBACKS: readonly string[] = ['127.0.0.1', 'localhost', '[::1]'];

/**
 * The origin the frame and the address bar may use: `http://127.0.0.1:<port>`, `http://localhost:<port>`
 * or `http://[::1]:<port>`, exactly as the engine reports it (decision 0030 item 5: a server that
 * answers on ::1 alone is reported as `localhost`, which the Workshop's `frame-src` can name), and
 * never the Workshop's own. Another host, scheme, a path, credentials: no origin at all.
 */
export function previewOrigin(origin: string | undefined, workshopOrigin: string): string | undefined {
  if (origin === undefined) return undefined;
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return undefined;
  }
  if (url.protocol !== 'http:' || !LOOPBACKS.includes(url.hostname) || url.port === '') return undefined;
  if (url.username !== '' || url.password !== '') return undefined;
  if (url.origin !== origin || url.origin === workshopOrigin || url.port === loopbackPort(workshopOrigin)) {
    return undefined;
  }
  return url.origin;
}

/** The Workshop's port when it runs on a loopback host: that port on any loopback name is the Workshop. */
function loopbackPort(origin: string): string | undefined {
  try {
    const url = new URL(origin);
    return LOOPBACKS.includes(url.hostname) && url.port !== '' ? url.port : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The address the frame first loads: the server's `src`, only when it lies inside the server's own
 * origin (İ-08). An answer that points elsewhere, or at the Workshop itself, opens no frame.
 */
export function frameSource(server: PreviewServer, workshopOrigin: string): string | undefined {
  const origin = previewOrigin(server.origin, workshopOrigin);
  if (!origin || server.src === undefined) return undefined;
  let url: URL;
  try {
    url = new URL(server.src);
  } catch {
    return undefined;
  }
  if (url.origin !== origin || url.username !== '' || url.password !== '') return undefined;
  return url.href;
}

export type Address = { ok: true; url: string; path: string } | { ok: false };

/**
 * What the address bar may open: a path, or a full address inside the preview's origin. Another
 * host or port, another scheme, a protocol-relative `//host`, a backslash trick (`/\host`, which a
 * browser reads as `//host`), credentials and control characters are all refused.
 */
export function resolveAddress(input: string, origin: string): Address {
  const text = input.trim();
  if (text === '' || text.length > PATH_MAX || hasControl(text)) return { ok: false };
  let url: URL;
  try {
    url = new URL(text, `${origin}/`);
  } catch {
    return { ok: false };
  }
  if (url.origin !== origin || url.protocol !== 'http:' || url.username !== '' || url.password !== '') {
    return { ok: false };
  }
  const path = `${url.pathname}${url.search}${url.hash}`;
  return { ok: true, url: `${origin}${path}`, path };
}

/** The path a page list or the try-out may name: `/` first, no `//`, no `\`, no control character. */
export function isPagePath(path: string): boolean {
  return (
    path.startsWith('/') &&
    !path.startsWith('//') &&
    !path.includes('\\') &&
    !hasControl(path) &&
    path.length <= PATH_MAX
  );
}

/** The path shown in the address bar for an address of the frame: no key, no origin. */
export function shownPath(url: string): string {
  try {
    return new URL(url).pathname;
  } catch {
    return '/';
  }
}

export interface FrameSize {
  width: number;
  height: number;
}

/** The full-width frame's height: a screen's worth of the app. */
export const FULL_HEIGHT = 720;

/** A device's size, turned when `rotated`; `full` takes the pane's width. */
export function deviceSize(id: PreviewDeviceId, rotated: boolean, paneWidth: number): FrameSize {
  if (id === 'full') return { width: Math.max(0, Math.floor(paneWidth)), height: FULL_HEIGHT };
  const d = PREVIEW_DEVICES.find((x) => x.id === id) ?? PREVIEW_DEVICES[0];
  return rotated ? { width: d.height, height: d.width } : { width: d.width, height: d.height };
}

/** How much a device frame wider than the pane is shrunk to fit it; never grown. */
export function fitScale(paneWidth: number, frameWidth: number): number {
  if (frameWidth <= 0 || paneWidth <= 0) return 1;
  return Math.min(1, paneWidth / frameWidth);
}

/** The frame's quick list (docs/10 §8.3): the root, the pages to shoot, then every page of the map, once each. */
export function quickPages(pages: readonly PreviewPage[], mapPages: readonly string[]): string[] {
  const out = ['/'];
  for (const p of [...pages.map((x) => x.path), ...mapPages]) {
    if (isPagePath(p) && !out.includes(p)) out.push(p);
  }
  return out;
}

/** The pages to shoot after a change: the root is always shot, so it is not listed; at most SHOT_PAGES_MAX. */
export function pagesToSave(paths: readonly string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    const path = p.trim();
    if (path === '/' || !isPagePath(path) || out.includes(path)) continue;
    out.push(path);
  }
  return out.slice(0, SHOT_PAGES_MAX);
}

/** File items of a map diff (`file:<path>`), new and changed ones, at most `max`. */
export function changedFiles(diff: { added: readonly string[]; changed: readonly string[] }, max = 20): string[] {
  const out: string[] = [];
  for (const id of [...diff.changed, ...diff.added]) {
    if (id.startsWith('file:') && !out.includes(id)) out.push(id);
    if (out.length >= max) break;
  }
  return out;
}

/**
 * Whether one of the files is of the interface layer, asking the map for each in turn; a file the
 * map does not answer for does not count.
 */
export async function touchesInterface(
  ids: readonly string[],
  layerOf: (id: string) => Promise<string | undefined>,
): Promise<boolean> {
  for (const id of ids) {
    let layer: string | undefined;
    try {
      layer = await layerOf(id);
    } catch {
      layer = undefined;
    }
    if (layer === 'frontend') return true;
  }
  return false;
}

/**
 * The reload rule (docs/14 §3): asked PREVIEW_RELOAD_MS after an interface file changed at
 * `changedAt`. A load of the frame from PREVIEW_RELOAD_MS before the change on is the server's own
 * reload (it may come before the engine reports the change); without one, the frame is reloaded.
 */
export function needsReload(changedAt: number, lastLoadAt: number | undefined, windowMs = PREVIEW_RELOAD_MS): boolean {
  return lastLoadAt === undefined || lastLoadAt < changedAt - windowMs;
}

const isMethod = (m: string): m is TryRequest['method'] => (TRY_METHODS as readonly string[]).includes(m);

/** The try-out's method for an endpoint the map names: its own when the engine can send it, else GET. */
export function endpointMethod(endpoint: TryEndpoint | undefined): TryRequest['method'] {
  const m = endpoint?.method.toUpperCase() ?? 'GET';
  return isMethod(m) ? m : 'GET';
}

/** Whether a method sends a body. */
export const takesBody = (method: TryRequest['method']): boolean => method !== 'GET' && method !== 'HEAD';

type Token = { kind: 'text'; text: string } | { kind: 'param'; name: string; rest: boolean };

const isNameChar = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/**
 * A path in its framework's own syntax, cut into text and parameters: `{id}` and `{p:path}`,
 * `<id>` and `<int:id>`, `(?P<id>…)`, `:id` and `*name`, `[id]`, `[...slug]` and `[[...slug]]`.
 * One pass, no regular expression over the path. A parameter that takes slashes is `rest`.
 */
function tokens(path: string): Token[] {
  const out: Token[] = [];
  let text = '';
  const push = (name: string, rest: boolean) => {
    if (text !== '') out.push({ kind: 'text', text });
    text = '';
    out.push({ kind: 'param', name, rest });
  };
  let i = 0;
  while (i < path.length) {
    const c = path[i] ?? '';
    const close = c === '{' ? '}' : c === '<' ? '>' : c === '[' ? ']' : undefined;
    if (close !== undefined) {
      const double = c === '[' && path[i + 1] === '[';
      const from = i + (double ? 2 : 1);
      const end = path.indexOf(close, from);
      if (end > from) {
        const inner = path.slice(from, end);
        if (c === '{') {
          const [name = '', conv = ''] = inner.split(':');
          push(name.trim(), conv.trim() === 'path');
        } else if (c === '<') {
          const colon = inner.lastIndexOf(':');
          const conv = colon < 0 ? '' : inner.slice(0, colon);
          push(colon < 0 ? inner : inner.slice(colon + 1), conv === 'path');
        } else {
          push(inner.startsWith('...') ? inner.slice(3) : inner, inner.startsWith('...'));
        }
        i = end + (double ? 2 : 1);
        continue;
      }
    }
    if (c === '(' && path.startsWith('?P<', i + 1)) {
      const nameEnd = path.indexOf('>', i + 4);
      const end = nameEnd < 0 ? -1 : path.indexOf(')', nameEnd);
      if (nameEnd > i + 4 && end > nameEnd) {
        push(path.slice(i + 4, nameEnd), false);
        i = end + 1;
        continue;
      }
    }
    if ((c === ':' || c === '*') && isNameChar(path.charCodeAt(i + 1)) && (i === 0 || path[i - 1] === '/')) {
      let j = i + 1;
      while (j < path.length && isNameChar(path.charCodeAt(j))) j++;
      push(path.slice(i + 1, j), c === '*');
      i = j;
      continue;
    }
    text += c;
    i++;
  }
  if (text !== '') out.push({ kind: 'text', text });
  return out;
}

/** A value put in a path: each segment encoded; a parameter that takes slashes keeps them. */
function encodeValue(value: string, rest: boolean): string {
  return rest ? value.split('/').map(encodeURIComponent).join('/') : encodeURIComponent(value);
}

/**
 * The path with its parameters filled in, or undefined while one of them has no value. A path that
 * does not start with `/` gets one.
 */
export function fillPath(template: string, values: Readonly<Record<string, string>>): string | undefined {
  let out = '';
  for (const t of tokens(template)) {
    if (t.kind === 'text') {
      out += t.text;
      continue;
    }
    const v = values[t.name];
    if (v === undefined || v === '') return undefined;
    out += encodeValue(v, t.rest);
  }
  return out.startsWith('/') ? out : `/${out}`;
}

/** The names of the parameters a path holds, in order, each once. */
export function pathParamNames(template: string): string[] {
  const out: string[] = [];
  for (const t of tokens(template)) if (t.kind === 'param' && t.name !== '' && !out.includes(t.name)) out.push(t.name);
  return out;
}

export interface TryForm {
  method: TryRequest['method'];
  /** The path as the map writes it, or as the person typed it. */
  template: string;
  params: Readonly<Record<string, string>>;
  body: string;
}

export type TryPrepared =
  | { kind: 'send'; request: TryRequest }
  | { kind: 'ask'; request: TryRequest }
  | { kind: 'invalid'; reason: 'params' | 'path' | 'body' };

const bodyBytes = (s: string): number => new TextEncoder().encode(s).byteLength;

/**
 * The request a form makes. GET goes as it is; every other method is held for the person's
 * confirmation ("Bu istek veriyi değiştirebilir."): the request returned for it carries no
 * `confirm`, and only `confirmTry` adds it.
 */
export function prepareTry(form: TryForm): TryPrepared {
  const path = fillPath(form.template.trim(), form.params);
  if (path === undefined) return { kind: 'invalid', reason: 'params' };
  if (!isPagePath(path)) return { kind: 'invalid', reason: 'path' };
  const request: TryRequest = { method: form.method, path };
  if (takesBody(form.method) && form.body.trim() !== '') {
    if (bodyBytes(form.body) > TRY_REQUEST_MAX) return { kind: 'invalid', reason: 'body' };
    request.body = form.body;
    request.headers = { 'content-type': 'application/json' };
  }
  return form.method === 'GET' ? { kind: 'send', request } : { kind: 'ask', request };
}

export type TryStep =
  | { state: 'sent'; answer: Promise<TryResponse> }
  | { state: 'ask' }
  | { state: 'invalid'; reason: 'params' | 'path' | 'body' };

/**
 * The try-out's sending rule in one place: `submit` sends a GET at once and holds anything else;
 * `confirm` sends the held request once, with `confirm: true`; `cancel` drops it. Every new
 * submit asks again, so no confirmation is ever reused.
 */
export function createTryOut(send: (request: TryRequest) => Promise<TryResponse>) {
  let held: TryRequest | undefined;
  return {
    submit(form: TryForm): TryStep {
      held = undefined;
      const p = prepareTry(form);
      if (p.kind === 'send') return { state: 'sent', answer: send(p.request) };
      if (p.kind === 'ask') {
        held = p.request;
        return { state: 'ask' };
      }
      return { state: 'invalid', reason: p.reason };
    },
    /** Sends the held request with the confirmation; undefined when nothing waits for one. */
    confirm(): Promise<TryResponse> | undefined {
      const request = held;
      held = undefined;
      return request ? send({ ...request, confirm: true }) : undefined;
    },
    cancel(): void {
      held = undefined;
    },
    get waiting(): boolean {
      return held !== undefined;
    },
  };
}

/** A body as it is shown: JSON indented when it reads as JSON, otherwise as it came. */
export function formatBody(body: string, contentType: string | undefined): string {
  const first = body.trimStart().charAt(0);
  const looksJson = (contentType ?? '').toLowerCase().includes('json') || first === '{' || first === '[';
  if (!looksJson) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body;
  }
}
