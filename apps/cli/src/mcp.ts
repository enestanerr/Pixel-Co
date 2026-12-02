// `mcp` (docs/12 §1, docs/04 §5): the stdio bridge for clients that cannot speak HTTP. Each line on
// standard input is one JSON-RPC message; it goes to the running engine's `POST /mcp` with the
// token, and every message of the answer (one JSON body, or the events of an event stream) goes
// to standard output as one line. Standard output carries nothing else. A notification has no
// answer. Without a running engine, or when the engine goes away, the bridge says so in one line
// on standard error and exits with 1.
//
// Over HTTP the 2026-07-28 revision wants the standard request headers (SEP-2243) that stdio has
// no place for: `MCP-Protocol-Version` and `Mcp-Method` on every request that carries the version
// in its `_meta`, and `Mcp-Name` for the methods that name a tool, prompt, resource or task. The
// bridge derives them from the message as the library's own HTTP client does (2.4.0).
import { Buffer } from 'node:buffer';
import { brand, type Lang, t } from '@seyir/core';
import { engineUrl, findEngine } from '@seyir/engine';
import { homeOf } from './common.ts';
import type { CliIo } from './main.ts';

/** A line longer than this is not read whole; the engine takes at most 512 KiB anyway. */
const MAX_LINE = 4 * 1024 * 1024;
/** The longest a forwarded request may take (`ask_user` waits up to 50 seconds). */
const REQUEST_TIMEOUT_MS = 5 * 60 * 1000;
const VERSION_META = 'io.modelcontextprotocol/protocolVersion';
/** The body field `Mcp-Name` mirrors, per method (SEP-2243, SEP-2663). */
const NAME_SOURCE: Readonly<Record<string, string>> = {
  'tools/call': 'name',
  'prompts/get': 'name',
  'resources/read': 'uri',
  'tasks/get': 'taskId',
  'tasks/update': 'taskId',
  'tasks/cancel': 'taskId',
};
/** Errors that mean the engine is gone, not that this one request failed. */
const CONNECTION_LOST = new Set(['ECONNREFUSED', 'ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET', 'UND_ERR_CLOSED']);
const FIELD_VALUE = /^[\x21-\x7e]{1,256}$/;

type Obj = Record<string, unknown>;
type Id = string | number;

const isObject = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function parse(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** The id of a request (a message with a method and an id); undefined for anything else. */
function requestId(msg: unknown): Id | undefined {
  if (!isObject(msg) || typeof msg.method !== 'string') return undefined;
  return typeof msg.id === 'string' || typeof msg.id === 'number' ? msg.id : undefined;
}

const key = (id: Id): string => JSON.stringify(id);

/** An HTTP field value as the spec encodes it: plain printable ASCII, or `=?base64?…?=`. */
export function encodeFieldValue(value: string): string {
  const sentinel = value.startsWith('=?base64?') && value.endsWith('?=');
  let plain = value !== '' && value === value.trim() && !sentinel;
  for (let i = 0; plain && i < value.length; i++) {
    const c = value.charCodeAt(i);
    plain = c === 9 || (c >= 32 && c <= 126);
  }
  return plain ? value : `=?base64?${Buffer.from(value, 'utf8').toString('base64')}?=`;
}

/** `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` from a request's own body. */
export function standardHeaders(msg: unknown): Record<string, string> {
  if (requestId(msg) === undefined || !isObject(msg)) return {};
  const method = msg.method as string;
  const params = isObject(msg.params) ? msg.params : undefined;
  const meta = params && isObject(params._meta) ? params._meta : undefined;
  const version = meta?.[VERSION_META];
  if (typeof version !== 'string' || !FIELD_VALUE.test(version) || !FIELD_VALUE.test(method)) return {};
  const out: Record<string, string> = { 'mcp-protocol-version': version, 'mcp-method': method };
  const field = Object.hasOwn(NAME_SOURCE, method) ? NAME_SOURCE[method] : undefined;
  const value = field !== undefined && params ? params[field] : undefined;
  if (typeof value === 'string') out['mcp-name'] = encodeFieldValue(value);
  return out;
}

/** Lines of a byte stream, each without its line ending; an overlong line comes out as `undefined`. */
async function* lines(
  source: AsyncIterator<Uint8Array | string>,
  stopped: Promise<void>,
): AsyncGenerator<string | undefined> {
  const decoder = new TextDecoder();
  let pending = '';
  let skipping = false;
  for (;;) {
    const next = await Promise.race([source.next(), stopped.then(() => undefined)]);
    if (next === undefined) return;
    const chunk = next.done
      ? ''
      : typeof next.value === 'string'
        ? next.value
        : decoder.decode(next.value, { stream: true });
    pending += next.done ? decoder.decode() : chunk;
    let nl = pending.indexOf('\n');
    while (nl >= 0) {
      const line = pending.slice(0, nl).replace(/\r$/, '');
      pending = pending.slice(nl + 1);
      if (skipping) skipping = false;
      else yield line;
      nl = pending.indexOf('\n');
    }
    if (pending.length > MAX_LINE) {
      if (!skipping) yield undefined;
      skipping = true;
      pending = '';
    }
    if (next.done) {
      if (pending !== '' && !skipping) yield pending;
      return;
    }
  }
}

/** The `data` of each event of an event stream, as one string per event. */
async function* events(body: ReadableStream<Uint8Array>): AsyncGenerator<string> {
  const decoder = new TextDecoder();
  let pending = '';
  let data: string[] = [];
  let size = 0;
  const reader = body.getReader();
  try {
    for (;;) {
      const { done, value } = await reader.read();
      pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
      let nl = pending.indexOf('\n');
      while (nl >= 0) {
        const line = pending.slice(0, nl).replace(/\r$/, '');
        pending = pending.slice(nl + 1);
        if (line === '') {
          if (data.length > 0 && size <= MAX_LINE) yield data.join('\n');
          data = [];
          size = 0;
        } else if (line.startsWith('data:')) {
          const value = line.slice(line.startsWith('data: ') ? 6 : 5);
          size += value.length;
          if (size <= MAX_LINE) data.push(value);
        }
        nl = pending.indexOf('\n');
      }
      if (pending.length > MAX_LINE) pending = '';
      if (done) {
        if (data.length > 0 && size <= MAX_LINE) yield data.join('\n');
        return;
      }
    }
  } finally {
    reader.releaseLock();
  }
}

function errorAnswer(id: Id | null, code: number, message: string): string {
  return JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } });
}

function lostConnection(err: unknown): boolean {
  const cause = isObject(err) ? (err as { cause?: unknown }).cause : undefined;
  const code = isObject(cause) && typeof cause.code === 'string' ? cause.code : undefined;
  return code !== undefined && CONNECTION_LOST.has(code);
}

export async function runMcp(args: readonly string[], io: CliIo, lang: Lang): Promise<number> {
  if (args.length > 0) {
    io.err(t(lang, 'cli.error.unknownOption', { option: args[0] ?? '' }));
    return 2;
  }
  const ref = findEngine(homeOf(io));
  if (!ref) {
    io.err(t(lang, 'cli.mcp.noEngine', { app: brand.name, cli: brand.cli }));
    return 1;
  }
  const url = `${engineUrl(ref.port)}/mcp`;
  const inflight = new Map<string, AbortController>();
  const running = new Set<Promise<void>>();
  let lost = false;
  let stop: () => void = () => {};
  const stopped = new Promise<void>((resolve) => {
    stop = resolve;
  });

  /** Writes the JSON-RPC messages in `text`; true when one of them answers `id`. */
  const emit = (text: string, id: Id | undefined): boolean => {
    const value = parse(text);
    let answered = false;
    for (const msg of Array.isArray(value) ? value : [value]) {
      if (!isObject(msg) || msg.jsonrpc !== '2.0') continue;
      io.out(JSON.stringify(msg));
      if (id !== undefined && msg.method === undefined && key(msg.id as Id) === key(id)) answered = true;
    }
    return answered;
  };

  const forward = async (line: string): Promise<void> => {
    const msg = parse(line);
    const id = requestId(msg);
    // The client gave up on a request: its answer is no longer wanted, so the call is dropped.
    if (isObject(msg) && msg.method === 'notifications/cancelled' && isObject(msg.params)) {
      const target = msg.params.requestId;
      if (typeof target === 'string' || typeof target === 'number') inflight.get(key(target))?.abort();
    }
    const ctrl = new AbortController();
    if (id !== undefined) inflight.set(key(id), ctrl);
    try {
      let res: Response;
      try {
        res = await fetch(url, {
          method: 'POST',
          headers: {
            authorization: `Bearer ${ref.token}`,
            'content-type': 'application/json',
            accept: 'application/json, text/event-stream',
            ...standardHeaders(msg),
          },
          body: line,
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
        });
      } catch (err) {
        if (ctrl.signal.aborted) return;
        if (lostConnection(err)) {
          if (!lost) io.err(t(lang, 'cli.mcp.lost'));
          lost = true;
          stop();
          return;
        }
        if (id !== undefined) io.out(errorAnswer(id, -32603, 'The engine did not answer this request.'));
        return;
      }
      let answered = false;
      const type = res.headers.get('content-type') ?? '';
      try {
        if (type.includes('text/event-stream') && res.body) {
          for await (const data of events(res.body)) if (emit(data, id)) answered = true;
        } else if (type.includes('json')) {
          answered = emit(await res.text(), id);
        } else {
          await res.body?.cancel();
        }
      } catch {
        // the stream broke off; the request is answered below
      }
      if (id !== undefined && !answered && !ctrl.signal.aborted) {
        io.out(errorAnswer(id, -32603, `The engine did not answer this request (HTTP ${res.status}).`));
      }
    } finally {
      if (id !== undefined && inflight.get(key(id)) === ctrl) inflight.delete(key(id));
    }
  };

  const source = io.stdin?.()[Symbol.asyncIterator]();
  if (source) {
    try {
      for await (const line of lines(source, stopped)) {
        if (lost) break;
        if (line === undefined) {
          io.out(errorAnswer(null, -32700, 'The message is too large.'));
          continue;
        }
        if (line.trim() === '') continue;
        const task = forward(line);
        running.add(task);
        void task.finally(() => running.delete(task));
      }
    } finally {
      // Ends the read when the engine went away while the client keeps standard input open. Not
      // awaited: a read still waiting holds the return back until input arrives or is closed.
      source.return?.()?.catch(() => {});
    }
  }
  await Promise.all([...running]);
  return lost ? 1 : 0;
}
