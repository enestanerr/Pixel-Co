// Looking at a port (docs/14 §2–§3, decision 0030 items 5 and 8): only on the two loopback addresses,
// 127.0.0.1 first and then ::1 (a dev server that binds `localhost` may take ::1 alone), only the ports
// the engine was told to look at. Addresses are literals: no name is ever looked up. A port is open
// when it takes a connection; the status strip asks the root once and never follows a redirect. The
// same answer's `X-Frame-Options` and `frame-ancestors` say whether the Workshop may frame the app. The
// port is a number and the host one of the two: no caller can make these requests go anywhere else.
import http from 'node:http';
import net from 'node:net';
import type { PreviewHealth } from '@seyir/core';

/** The only addresses the preview bench ever connects to, in the order they are tried. */
export const LOOPBACKS = ['127.0.0.1', '::1'] as const;
export type Loopback = (typeof LOOPBACKS)[number];
/** Where the engine's own listeners (the file server) are. */
export const LOOPBACK: Loopback = '127.0.0.1';

export const isLoopback = (host: unknown): host is Loopback => host === '127.0.0.1' || host === '::1';

/** `http://127.0.0.1:<port>` or `http://[::1]:<port>`. */
export const loopbackOrigin = (host: Loopback, port: number): string =>
  host === '::1' ? `http://[::1]:${port}` : `http://127.0.0.1:${port}`;

/**
 * The origin the Workshop's frame and address bar use. A CSP source cannot name an IPv6 literal, so the
 * Workshop's `frame-src` allows `http://localhost:*` and a server on ::1 is framed as `localhost`, which the
 * browser resolves to the loopback by itself (decision 0030 item 5). The engine and the headless browser keep
 * the literal (`loopbackOrigin`).
 */
export const frameOrigin = (host: Loopback, port: number): string =>
  host === '::1' ? `http://localhost:${port}` : `http://127.0.0.1:${port}`;

export interface HttpAnswer {
  status: number;
  /** Lower-case names, as received. */
  headers: Readonly<Record<string, string | string[] | undefined>>;
}

export interface PortProbe {
  /** The address where <port> takes a connection: 127.0.0.1 when it does, else ::1; undefined for neither. */
  open(port: number): Promise<Loopback | undefined>;
  /** `GET <path>` on <host>:<port> without following a redirect; undefined when nothing answered. */
  get(host: Loopback, port: number, path: string): Promise<HttpAnswer | undefined>;
}

const OPEN_MS = 400;
const GET_MS = 5000;

const isPort = (port: number): boolean => Number.isInteger(port) && port >= 1 && port <= 65_535;

function takes(host: Loopback, port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    const done = (ok: boolean) => {
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(OPEN_MS, () => done(false));
    socket.once('connect', () => done(true));
    socket.once('error', () => done(false));
  });
}

/** The real probe: a connection or one request to a loopback address, with short time limits. */
export const loopbackProbe: PortProbe = {
  open: async (port) => {
    if (!isPort(port)) return undefined;
    // Both are asked at once, so a port that is closed costs no more time; 127.0.0.1 wins when both answer.
    const [v4, v6] = [takes('127.0.0.1', port), takes('::1', port)];
    if (await v4) return '127.0.0.1';
    return (await v6) ? '::1' : undefined;
  },
  get: (host, port, path) =>
    new Promise((resolve) => {
      if (!isLoopback(host) || !isPort(port) || !path.startsWith('/') || path.startsWith('//')) {
        resolve(undefined);
        return;
      }
      let settled = false;
      const finish = (answer: HttpAnswer | undefined) => {
        if (settled) return;
        settled = true;
        resolve(answer);
      };
      try {
        const req = http.request(
          { host, port, path, method: 'GET', agent: false, timeout: GET_MS, headers: { accept: '*/*' } },
          (res) => {
            finish({ status: res.statusCode ?? 0, headers: res.headers });
            res.destroy();
          },
        );
        req.on('timeout', () => {
          req.destroy();
          finish(undefined);
        });
        req.on('error', () => finish(undefined));
        req.end();
      } catch {
        finish(undefined);
      }
    }),
};

/** The status strip (docs/14 §3): 2xx and 3xx green, 4xx yellow, 5xx or no answer red. */
export function healthOf(status: number | undefined): PreviewHealth {
  if (status === undefined) return 'red';
  if (status >= 200 && status < 400) return 'green';
  if (status >= 400 && status < 500) return 'yellow';
  return 'red';
}

const header = (h: HttpAnswer['headers'], name: string): string[] => {
  const v = h[name];
  return v === undefined ? [] : Array.isArray(v) ? v : [v];
};

/** Whether one `frame-ancestors` source lets the Workshop's origin (`http://127.0.0.1:<enginePort>`) frame. */
function allows(source: string, enginePort: number): boolean {
  const s = source.toLowerCase();
  if (s === '*' || s === 'http:' || s === 'http://*') return true;
  for (const host of ['127.0.0.1', 'localhost']) {
    for (const lead of [`http://${host}`, host]) {
      if (s === `${lead}:*` || s === `${lead}:${enginePort}`) return true;
    }
  }
  return false;
}

/**
 * Whether the app lets the Workshop frame it: `X-Frame-Options` (`DENY`, or `SAMEORIGIN`, which another
 * port is not) says no; an enforced `frame-ancestors` says no unless one of its sources is the
 * Workshop's origin or a wildcard for it.
 */
export function framableOf(h: HttpAnswer['headers'], enginePort: number): boolean {
  for (const v of header(h, 'x-frame-options')) {
    const value = v.trim().toLowerCase();
    if (value === 'deny' || value === 'sameorigin') return false;
  }
  for (const policy of header(h, 'content-security-policy').flatMap((v) => v.split(','))) {
    for (const directive of policy.split(';')) {
      const [name, ...sources] = directive.trim().split(/\s+/);
      if (name?.toLowerCase() !== 'frame-ancestors') continue;
      if (!sources.some((s) => allows(s, enginePort))) return false;
    }
  }
  return true;
}
