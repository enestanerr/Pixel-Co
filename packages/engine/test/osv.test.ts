// group: BRM-GUVENLIK
// The advisory query (A7.8, decision 0025) against a fake `fetch`: no test makes a real request.
// What is sent (ecosystem, name, exact version; parts of at most 1 000), what is read (at most 50
// advisories' details, for their severity), and every limit: a redirect is refused, an answer past
// the byte cap is cut, a request past its time is dropped, the User-Agent is the command and its
// version, and each request is one log line naming the address and the `name@version` sent.
import { brand, type PackageRef } from '@seyir/core';
import { describe, expect, it, vi } from 'vitest';
import { type Fetch, isExactVersion, OSV_BASE, OSV_TIMEOUT_MS, OsvError, OsvRegistry } from '../src/registry/osv.ts';
import type { LogEntry } from '../src/runtime/log.ts';

interface Call {
  url: string;
  init: RequestInit;
}

const json = (v: unknown, init: ResponseInit = {}): Response =>
  new Response(JSON.stringify(v), { status: 200, headers: { 'content-type': 'application/json' }, ...init });

/** A fake OSV: each batch answers from `vulns(name)`, each detail from `detail(id)`. */
function fakeOsv(
  vulns: (name: string) => string[],
  detail: (id: string) => Response = (id) => json({ id, database_specific: { severity: 'HIGH' } }),
): { fetch: Fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch: Fetch = async (url, init) => {
    calls.push({ url, init });
    if (url === `${OSV_BASE}/v1/querybatch`) {
      const body = JSON.parse(String(init.body)) as { queries: Array<{ package: { name: string } }> };
      return json({ results: body.queries.map((q) => ({ vulns: vulns(q.package.name).map((id) => ({ id })) })) });
    }
    const id = decodeURIComponent(url.slice(`${OSV_BASE}/v1/vulns/`.length));
    return detail(id);
  };
  return { fetch, calls };
}

const npm = (name: string, version = '1.0.0'): PackageRef => ({ ecosystem: 'npm', name, version });

async function failure(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (err) {
    return err instanceof OsvError ? err.code : 'other';
  }
  return 'none';
}

describe('[BRM-GUVENLIK] the advisory query sends names and exact versions only, in parts', () => {
  it('2 500 packages: three batches of 1 000, 1 000 and 500; each request logged with its address and packages', async () => {
    const { fetch, calls } = fakeOsv(() => []);
    const log: LogEntry[] = [];
    const reg = new OsvRegistry({ fetch, version: '1.2.3', log: (e) => log.push(e) });
    const pkgs = Array.from({ length: 2500 }, (_, i) => npm(`pkg-${i}`, `1.0.${i}`));
    expect((await reg.advisories(pkgs)).size).toBe(0);
    expect(calls.map((c) => c.url)).toEqual(Array(3).fill(`${OSV_BASE}/v1/querybatch`));
    const sizes = calls.map((c) => (JSON.parse(String(c.init.body)) as { queries: unknown[] }).queries.length);
    expect(sizes).toEqual([1000, 1000, 500]);
    const first = JSON.parse(String(calls[0]?.init.body)) as { queries: unknown[] };
    expect(first.queries[0]).toEqual({ package: { ecosystem: 'npm', name: 'pkg-0' }, version: '1.0.0' });
    const init = calls[0]?.init ?? {};
    expect(init.method).toBe('POST');
    expect(init.redirect).toBe('manual');
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(init.headers).toEqual({
      'user-agent': `${brand.cli}/1.2.3`,
      accept: 'application/json',
      'content-type': 'application/json',
    });
    expect(log.length).toBe(3);
    expect(log[0]).toMatchObject({ level: 'info', msg: 'outbound', url: `${OSV_BASE}/v1/querybatch` });
    expect(log[0]?.packages?.length).toBe(1000);
    expect(log[0]?.packages?.[1]).toBe('pkg-1@1.0.1');
    expect(log[2]?.packages?.at(-1)).toBe('pkg-2499@1.0.2499');
  });

  it('a package without a version or of an ecosystem OSV does not know is not asked; one asked twice goes once', async () => {
    const { fetch, calls } = fakeOsv((name) => (name === 'left-pad' ? ['GHSA-aaaa-bbbb-cccc'] : []));
    const reg = new OsvRegistry({ fetch, version: '1.2.3' });
    const found = await reg.advisories([
      npm('left-pad'),
      npm('left-pad'),
      { ecosystem: 'npm', name: 'no-version' },
      { ecosystem: 'npm', name: 'empty', version: '' },
      { ecosystem: 'hex', name: 'phoenix', version: '1.7.0' },
      { ecosystem: 'pypi', name: 'fastapi', version: '0.110.0' },
    ]);
    const body = JSON.parse(String(calls[0]?.init.body)) as { queries: unknown[] };
    expect(body.queries).toEqual([
      { package: { ecosystem: 'npm', name: 'left-pad' }, version: '1.0.0' },
      { package: { ecosystem: 'PyPI', name: 'fastapi' }, version: '0.110.0' },
    ]);
    expect([...found]).toEqual([['npm:left-pad', [{ id: 'GHSA-aaaa-bbbb-cccc', severity: 'HIGH' }]]]);
    // One batch and one detail; the detail request sends no package.
    expect(calls.map((c) => [c.init.method, c.url])).toEqual([
      ['POST', `${OSV_BASE}/v1/querybatch`],
      ['GET', `${OSV_BASE}/v1/vulns/GHSA-aaaa-bbbb-cccc`],
    ]);
    expect(calls[1]?.init.body).toBeUndefined();
  });

  it('a git address, a file: path, a tarball address or a link: in the version place never reaches the body', async () => {
    const { fetch, calls } = fakeOsv(() => []);
    const log: LogEntry[] = [];
    const odd = [
      'git+https://github.com/acme/x.git#0123abc',
      'git+ssh://git@github.com/acme/x.git',
      'file:../local',
      'https://registry.example/x/-/x-1.0.0.tgz',
      'link:../linked',
      'npm:other@1.0.0',
      '1.0.0 && echo',
    ];
    await new OsvRegistry({ fetch, version: '1', log: (e) => log.push(e) }).advisories([
      ...odd.map((version, i) => npm(`odd-${i}`, version)),
      npm('plain', '1.0.0'),
    ]);
    expect(calls.length).toBe(1);
    expect(JSON.parse(String(calls[0]?.init.body))).toEqual({
      queries: [{ package: { ecosystem: 'npm', name: 'plain' }, version: '1.0.0' }],
    });
    for (const v of odd) expect(String(calls[0]?.init.body)).not.toContain(v);
    expect(log.map((e) => e.packages)).toEqual([['plain@1.0.0']]);
    // Only odd ones: nothing is asked at all.
    const none = fakeOsv(() => []);
    await new OsvRegistry({ fetch: none.fetch, version: '1' }).advisories(odd.map((v) => npm('x', v)));
    expect(none.calls).toEqual([]);
    for (const v of ['4.21.0', '1.0.0-rc.1+build.7', 'v1.2.3', '2.0.post1', '1.0_beta~2'])
      expect(isExactVersion(v)).toBe(true);
    for (const v of ['', '-1', '.1', 'a:b', 'a/b', 'a@b', 'a b', `1${'0'.repeat(64)}`])
      expect(isExactVersion(v)).toBe(false);
  });

  it('each request is cut after 10 s unless told otherwise', async () => {
    expect(OSV_TIMEOUT_MS).toBe(10_000);
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    try {
      const { fetch } = fakeOsv(() => ['GHSA-1']);
      await new OsvRegistry({ fetch, version: '1' }).advisories([npm('x')]);
      expect(timeout.mock.calls).toEqual([[10_000], [10_000]]);
      timeout.mockClear();
      await new OsvRegistry({ fetch, version: '1', timeoutMs: 1234 }).advisories([npm('x')]);
      expect(timeout.mock.calls).toEqual([[1234], [1234]]);
    } finally {
      timeout.mockRestore();
    }
  });

  it('details of at most 50 advisories; one that fails leaves no severity; the summary is filtered', async () => {
    const ids = Array.from({ length: 60 }, (_, i) => `GHSA-${String(i).padStart(4, '0')}`);
    const { fetch, calls } = fakeOsv(
      (name) => (name === 'many' ? ids : []),
      (id) =>
        id === 'GHSA-0001'
          ? new Response('no', { status: 500 })
          : json({ id, summary: `bad\u001b[0m thing\u202e`, database_specific: { severity: 'CRITICAL' } }),
    );
    const found = await new OsvRegistry({ fetch, version: '1.2.3' }).advisories([npm('many')]);
    expect(calls.filter((c) => c.init.method === 'GET').length).toBe(50);
    const list = found.get('npm:many') ?? [];
    expect(list.length).toBe(60);
    expect(list[0]).toEqual({ id: 'GHSA-0000', severity: 'CRITICAL', summary: 'bad[0m thing' });
    expect(list[1]).toEqual({ id: 'GHSA-0001' });
    expect(list[59]).toEqual({ id: 'GHSA-0059' });
  });
});

describe('[BRM-GUVENLIK] the advisory query refuses what it should not read', () => {
  const one = [npm('left-pad')];

  it('a redirect is not followed, even one a fetch followed anyway', async () => {
    const moved: Fetch = async () =>
      new Response(null, { status: 302, headers: { location: 'https://evil.example/' } });
    expect(await failure(new OsvRegistry({ fetch: moved, version: '1' }).advisories(one))).toBe('redirect');
    const followed: Fetch = async () => {
      const res = json({ results: [{}] });
      Object.defineProperty(res, 'url', { value: 'https://evil.example/v1/querybatch' });
      return res;
    };
    expect(await failure(new OsvRegistry({ fetch: followed, version: '1' }).advisories(one))).toBe('redirect');
  });

  it('an answer past the byte cap: by its length header, or as it streams without one', async () => {
    const declared: Fetch = async () =>
      new Response('{}', { status: 200, headers: { 'content-length': String(6 * 1024 * 1024) } });
    expect(await failure(new OsvRegistry({ fetch: declared, version: '1' }).advisories(one))).toBe('large');
    const big = new Uint8Array(64 * 1024).fill(32);
    let sent = 0;
    const streamed: Fetch = async () =>
      new Response(
        new ReadableStream<Uint8Array>({
          pull(controller) {
            sent += big.length;
            controller.enqueue(big);
          },
        }),
        { status: 200 },
      );
    expect(
      await failure(new OsvRegistry({ fetch: streamed, version: '1', maxBytes: 1024 * 1024 }).advisories(one)),
    ).toBe('large');
    // Reading stopped right past the cap: not the endless rest.
    expect(sent).toBeLessThan(2 * 1024 * 1024);
  });

  it('a request past its time is dropped', async () => {
    const stalled: Fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => reject(new Error('aborted')));
      });
    const started = performance.now();
    expect(await failure(new OsvRegistry({ fetch: stalled, version: '1', timeoutMs: 50 }).advisories(one))).toBe(
      'network',
    );
    expect(performance.now() - started).toBeLessThan(5000);
  }, 20_000);

  it('a failed status, an answer that is not JSON, or one that does not match the batch', async () => {
    const status: Fetch = async () => new Response('busy', { status: 503 });
    expect(await failure(new OsvRegistry({ fetch: status, version: '1' }).advisories(one))).toBe('status');
    const text: Fetch = async () => new Response('<html>', { status: 200 });
    expect(await failure(new OsvRegistry({ fetch: text, version: '1' }).advisories(one))).toBe('json');
    const short: Fetch = async () => json({ results: [] });
    expect(await failure(new OsvRegistry({ fetch: short, version: '1' }).advisories(one))).toBe('shape');
    const thrown: Fetch = async () => {
      throw new TypeError('fetch failed');
    };
    expect(await failure(new OsvRegistry({ fetch: thrown, version: '1' }).advisories(one))).toBe('network');
  });

  it('hostile answers: ids that are not ids are dropped, a huge answer is read in bounded time', async () => {
    const weird: Fetch = async (url) =>
      url.endsWith('/querybatch')
        ? json({
            results: [
              {
                vulns: [
                  { id: '../../etc/passwd' },
                  { id: 'a b' },
                  { id: 'x'.repeat(200_000) },
                  { id: 42 },
                  ...Array.from({ length: 50_000 }, () => ({ id: 'GHSA-same' })),
                ],
              },
            ],
          })
        : json({
            id: 'GHSA-same',
            summary: ' '.repeat(1_000_000),
            database_specific: { severity: 'LOW'.repeat(1000) },
          });
    const started = performance.now();
    const found = await new OsvRegistry({ fetch: weird, version: '1' }).advisories(one);
    expect(performance.now() - started).toBeLessThan(2000);
    const list = found.get('npm:left-pad') ?? [];
    expect(list.map((a) => a.id)).toEqual(['GHSA-same']);
    expect(list[0]?.severity?.length).toBe(20);
  }, 20_000);

  it('no package to ask: no request at all', async () => {
    const { fetch, calls } = fakeOsv(() => []);
    expect((await new OsvRegistry({ fetch, version: '1' }).advisories([])).size).toBe(0);
    expect(calls).toEqual([]);
    expect(await new OsvRegistry({ fetch, version: '1' }).describe([npm('x')])).toEqual(new Map());
  });
});
