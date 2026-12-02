// A network probe for the desktop app's browser test (apps/web/e2e/masaustu.spec.ts, A13). It is a
// process of its own, not part of the test, because in the product folders only the engine opens
// sockets (İ-01, .dependency-cruiser.cjs). Two uses, each printing one line:
// - `probe.ts connect <host> <port>`: `open` when a connection opens, else the error code (or `timeout`).
// - `probe.ts host <port> <host header>`: the status of `GET /api/v1/projects` on 127.0.0.1 sent with
//   that Host header and the token from PROBE_TOKEN (fetch does not let one set Host).
import http from 'node:http';
import net from 'node:net';

const [use, a, b] = process.argv.slice(2);

function connect(host: string, port: number): Promise<string> {
  return new Promise((resolve) => {
    const s = net.connect({ host, port });
    s.setTimeout(3000, () => {
      s.destroy();
      resolve('timeout');
    });
    s.once('connect', () => {
      s.destroy();
      resolve('open');
    });
    s.once('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'));
  });
}

function withHost(port: number, host: string, token: string): Promise<string> {
  return new Promise((resolve) => {
    const req = http.request(
      { host: '127.0.0.1', port, path: '/api/v1/projects', headers: { host, authorization: `Bearer ${token}` } },
      (res) => {
        res.resume();
        resolve(String(res.statusCode ?? 0));
      },
    );
    req.once('error', (e: NodeJS.ErrnoException) => resolve(e.code ?? 'error'));
    req.end();
  });
}

const answer =
  use === 'connect' && a !== undefined && b !== undefined
    ? await connect(a, Number(b))
    : use === 'host' && a !== undefined && b !== undefined
      ? await withHost(Number(a), b, process.env.PROBE_TOKEN ?? '')
      : 'usage: probe.ts connect <host> <port> | host <port> <host header>';
process.stdout.write(`${answer}\n`);
