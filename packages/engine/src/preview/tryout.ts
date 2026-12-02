// The API try-out (docs/14 §6, decision 0030 items 5 and 16): the request goes from the engine, only to
// the running server's port on the loopback address it answered on (127.0.0.1 or ::1). The person gives
// a path, never an address: it starts with `/`
// and holds no `//`, no `\` and no control character, so it can never name another host or be read as
// one. Redirects are not followed; 30 seconds at most; the request body is capped, the answer cut at
// 100 KB. `Host`, the connection headers and `Origin` are never taken from the person. The answer's
// headers and body pass the secret filter and are not stored.
import http from 'node:http';
import {
  redact,
  TRY_REQUEST_MAX,
  TRY_RESPONSE_MAX,
  TRY_TIMEOUT_MS,
  type TryResponse,
  withoutControls,
} from '@seyir/core';
import { isLoopback, type Loopback } from './probe.ts';

/** A header name: RFC 9110 token characters. */
const TOKEN = /^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/;
/** Hop-by-hop headers (RFC 9110 §7.6.1), the host and the origin: never the person's to set. */
const DROPPED = new Set([
  'host',
  'origin',
  'connection',
  'keep-alive',
  'proxy-connection',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'expect',
]);
const HEADERS_MAX = 50;

/**
 * The path as it is sent, or undefined when it is not a plain path: it must start with `/` and hold no
 * `//`, `\`, control or invisible formatting character. A fragment is not sent; any other character
 * outside printable ASCII is percent-encoded.
 */
export function tryPath(raw: string): string | undefined {
  if (!raw.startsWith('/') || raw.includes('//') || raw.includes('\\')) return undefined;
  if (/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(raw)) return undefined;
  const hash = raw.indexOf('#');
  const p = hash < 0 ? raw : raw.slice(0, hash);
  let out = '';
  for (const ch of p) {
    const c = ch.codePointAt(0) ?? 0;
    out += c > 0x20 && c < 0x7f ? ch : encodeURIComponent(ch);
  }
  return out === '' ? '/' : out;
}

/** The person's headers as they are sent, or undefined when one is not a header at all. */
export function tryHeaders(raw: Readonly<Record<string, string>> | undefined): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  const entries = Object.entries(raw ?? {});
  if (entries.length > HEADERS_MAX) return undefined;
  const named = (raw?.connection ?? raw?.Connection ?? '').split(',').map((s) => s.trim().toLowerCase());
  for (const [name, value] of entries) {
    if (!TOKEN.test(name) || /[\r\n\0]/.test(value)) return undefined;
    const lower = name.toLowerCase();
    if (DROPPED.has(lower) || named.includes(lower)) continue;
    out[lower] = value;
  }
  return out;
}

export type TryOutcome = { ok: true; response: TryResponse } | { ok: false; why: 'timeout' | 'connect' };

export interface TrySend {
  /** The running server's loopback address; nothing else is ever connected to. */
  host: Loopback;
  port: number;
  method: string;
  /** Already checked by `tryPath`. */
  path: string;
  headers: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}

const shownText = (s: string): string => redact(withoutControls(s)).text;

/** How far past TRY_RESPONSE_MAX the answer is read, so the secret filter sees a key that crosses the cut. */
const FILTER_OVERLAP = 4096;
const READ_MAX = TRY_RESPONSE_MAX + FILTER_OVERLAP;

/** `text` cut to at most `max` bytes of UTF-8, at a character's start. */
export function cutUtf8(text: string, max: number): string {
  const bytes = Buffer.from(text, 'utf8');
  if (bytes.byteLength <= max) return text;
  let end = Math.max(0, max);
  while (end > 0 && ((bytes[end] ?? 0) & 0xc0) === 0x80) end--;
  return bytes.subarray(0, end).toString('utf8');
}

/**
 * The answer's body as it is shown: the whole of what was read (up to TRY_RESPONSE_MAX and the
 * overlap) cleaned and filtered first, then cut at TRY_RESPONSE_MAX bytes. When more came than was
 * read, the last FILTER_OVERLAP bytes of the filtered text go too: a key cut by the read is never shown
 * in part, however much the filter shortened the text before it.
 */
export function shownBody(bytes: Uint8Array, overflow: boolean): { text: string; truncated: boolean } {
  const filtered = shownText(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
  const size = Buffer.byteLength(filtered, 'utf8');
  const limit = overflow ? Math.min(TRY_RESPONSE_MAX, Math.max(0, size - FILTER_OVERLAP)) : TRY_RESPONSE_MAX;
  const text = cutUtf8(filtered, limit);
  return { text, truncated: overflow || text.length < filtered.length };
}

/** Sends one request to <host>:<port> (a loopback address) and reads its answer up to TRY_RESPONSE_MAX bytes. */
export function sendTry(req: TrySend): Promise<TryOutcome> {
  return new Promise((resolve) => {
    const started = performance.now();
    let settled = false;
    const finish = (o: TryOutcome) => {
      if (settled) return;
      settled = true;
      resolve(o);
    };
    const body =
      req.body !== undefined && req.method !== 'GET' && req.method !== 'HEAD'
        ? Buffer.from(req.body, 'utf8')
        : undefined;
    if (!isLoopback(req.host) || (body && body.byteLength > TRY_REQUEST_MAX)) {
      finish({ ok: false, why: 'connect' });
      return;
    }
    let request: http.ClientRequest;
    try {
      request = http.request({
        host: req.host,
        port: req.port,
        method: req.method,
        path: req.path,
        agent: false,
        setHost: true,
        headers: { ...req.headers, ...(body ? { 'content-length': String(body.byteLength) } : {}) },
      });
    } catch {
      finish({ ok: false, why: 'connect' });
      return;
    }
    const timer = setTimeout(() => {
      request.destroy();
      finish({ ok: false, why: 'timeout' });
    }, req.timeoutMs ?? TRY_TIMEOUT_MS);
    timer.unref();
    request.on('error', () => {
      clearTimeout(timer);
      finish({ ok: false, why: 'connect' });
    });
    request.on('response', (res) => {
      const parts: Buffer[] = [];
      let size = 0;
      /** More came than was read: the end of what was read may be a key cut in two. */
      let overflow = false;
      const done = () => {
        clearTimeout(timer);
        const headers: Array<[string, string]> = [];
        for (let i = 0; i + 1 < res.rawHeaders.length; i += 2)
          headers.push([withoutControls(res.rawHeaders[i] ?? ''), shownText(res.rawHeaders[i + 1] ?? '')]);
        const type = res.headers['content-type'];
        const body = shownBody(Buffer.concat(parts, size), overflow);
        finish({
          ok: true,
          response: {
            status: res.statusCode ?? 0,
            ms: Math.max(0, Math.round(performance.now() - started)),
            headers,
            body: body.text,
            truncated: body.truncated,
            ...(typeof type === 'string' ? { contentType: shownText(type) } : {}),
          },
        });
      };
      res.on('data', (chunk: Buffer) => {
        if (overflow) return;
        const room = READ_MAX - size;
        if (chunk.byteLength > room) {
          parts.push(chunk.subarray(0, room));
          size += room;
          overflow = true;
          res.destroy();
          done();
          return;
        }
        parts.push(chunk);
        size += chunk.byteLength;
      });
      res.on('end', done);
      res.on('error', done);
      res.on('close', done);
    });
    request.end(body);
  });
}
