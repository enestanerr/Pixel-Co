// The advisory query (A7.8, docs/20 §6, decision 0025): the one outside request of A7, off until the
// person turns it on. It asks OSV which known advisories touch each package at its exact version:
// `POST /v1/querybatch` in parts of at most 1 000 packages, then `GET /v1/vulns/<id>` for at most 50
// advisories, to learn their severity. What leaves the machine is the ecosystem, the name and the
// version, nothing else: no project, no path, no code. Each request is cut after 10 s, its answer may
// be 5 MB at most, a redirect is not followed, the User-Agent is the command and its version only,
// and each request is one line in the engine log: the address and the `name@version` it sent.
import {
  type Advisory,
  brand,
  type PackageInfo,
  type PackageRef,
  packageKey,
  type Registry,
  redactClip,
  withoutControls,
} from '@seyir/core';
import type { Logger } from '../runtime/log.ts';

/** The `fetch` the registry asks with: the global one in the engine, a fake one in every test. */
export type Fetch = (input: string, init: RequestInit) => Promise<Response>;

export interface OsvOptions {
  fetch: Fetch;
  /** The engine's version, for the User-Agent. */
  version: string;
  log?: Logger;
  /** Each request's time limit (10 s). */
  timeoutMs?: number;
  /** Bytes an answer may have (5 MB). */
  maxBytes?: number;
  /** Packages one `querybatch` asks about (1 000). */
  batchMax?: number;
  /** Advisories whose details are read for their severity (50). */
  detailsMax?: number;
}

export const OSV_BASE = 'https://api.osv.dev';
export const OSV_TIMEOUT_MS = 10_000;
export const OSV_MAX_BYTES = 5 * 1024 * 1024;
export const OSV_BATCH_MAX = 1000;
export const OSV_DETAILS_MAX = 50;

/** The map's ecosystems as OSV names them; a package of another ecosystem is not asked. */
const ECOSYSTEMS: Readonly<Record<string, string>> = {
  npm: 'npm',
  pypi: 'PyPI',
  cargo: 'crates.io',
  rubygems: 'RubyGems',
  packagist: 'Packagist',
  go: 'Go',
  maven: 'Maven',
  nuget: 'NuGet',
};

/** Why a request gave no answer; the code is logged, never the answer's text. */
export class OsvError extends Error {
  readonly code: 'redirect' | 'status' | 'large' | 'json' | 'shape' | 'network';

  constructor(code: OsvError['code']) {
    super(`advisory query failed: ${code}`);
    this.name = 'OsvError';
    this.code = code;
  }
}

/** Whether OSV knows the ecosystem, so the package can be asked about. */
export const osvEcosystem = (ecosystem: string): string | undefined => ECOSYSTEMS[ecosystem];

/**
 * A version as a registry writes one (`4.21.0`, `1.0.0-beta.1+build`, `v1.2.3`, `2.0.post1`): no `:`,
 * `/` or `@`, so a git address, a `file:` or `link:` path or a tarball address a lock file holds in
 * its place never leaves the machine (docs/20 §6: only the exact version is sent).
 */
const EXACT_VERSION = /^[0-9A-Za-z][0-9A-Za-z.+_~-]{0,63}$/;

/** Whether `version` is one the advisory query may send. */
export const isExactVersion = (version: string): boolean => EXACT_VERSION.test(version);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** An advisory id as OSV writes them (`GHSA-…`, `PYSEC-…`, `CVE-…`): short, no slash, no blank. */
function advisoryId(v: unknown): string | undefined {
  if (typeof v !== 'string' || v.length === 0 || v.length > 100) return undefined;
  for (const c of v) if (!/[A-Za-z0-9._:-]/.test(c)) return undefined;
  return v;
}

export class OsvRegistry implements Registry {
  readonly online = true;
  private readonly opts: OsvOptions;

  constructor(opts: OsvOptions) {
    this.opts = opts;
  }

  /** The library description stays off in A7 (decision 0025). */
  describe(_packages: readonly PackageRef[]): Promise<ReadonlyMap<string, PackageInfo>> {
    return Promise.resolve(new Map());
  }

  /**
   * The advisories of each package at its version, by `packageKey`; a package without one is absent.
   * Only packages with an exact version (`isExactVersion`) of a known ecosystem are asked. Rejects
   * (`OsvError`) when a batch gives no answer; a detail that gives none leaves that advisory without
   * a severity.
   */
  async advisories(packages: readonly PackageRef[]): Promise<ReadonlyMap<string, readonly Advisory[]>> {
    const asked = new Map<string, PackageRef & { version: string }>();
    for (const p of packages) {
      if (p.version === undefined || !isExactVersion(p.version) || osvEcosystem(p.ecosystem) === undefined) continue;
      const key = packageKey(p);
      if (!asked.has(key)) asked.set(key, { ecosystem: p.ecosystem, name: p.name, version: p.version });
    }
    const list = [...asked.values()];
    const found = new Map<string, Advisory[]>();
    const batch = Math.max(1, this.opts.batchMax ?? OSV_BATCH_MAX);
    for (let i = 0; i < list.length; i += batch) {
      const part = list.slice(i, i + batch);
      const body = {
        queries: part.map((p) => ({
          package: { ecosystem: osvEcosystem(p.ecosystem), name: p.name },
          version: p.version,
        })),
      };
      const answer = await this.request(
        'POST',
        '/v1/querybatch',
        part.map((p) => `${p.name}@${p.version}`),
        JSON.stringify(body),
      );
      const results = isObject(answer) && Array.isArray(answer.results) ? answer.results : undefined;
      if (!results || results.length !== part.length) throw new OsvError('shape');
      results.forEach((r, j) => {
        const p = part[j];
        if (!p || !isObject(r) || !Array.isArray(r.vulns)) return;
        const ids = [...new Set(r.vulns.flatMap((v) => (isObject(v) ? (advisoryId(v.id) ?? []) : [])))];
        if (ids.length > 0)
          found.set(
            packageKey(p),
            ids.map((id) => ({ id })),
          );
      });
    }
    const details = new Map<string, { severity?: string; summary?: string }>();
    const wanted = [...new Set([...found.values()].flatMap((list) => list.map((a) => a.id)))];
    for (const id of wanted.slice(0, Math.max(0, this.opts.detailsMax ?? OSV_DETAILS_MAX))) {
      try {
        const v = await this.request('GET', `/v1/vulns/${encodeURIComponent(id)}`, []);
        if (!isObject(v)) continue;
        const specific = isObject(v.database_specific) ? v.database_specific : undefined;
        const severity = typeof specific?.severity === 'string' ? specific.severity.slice(0, 20) : undefined;
        const summary =
          typeof v.summary === 'string' ? redactClip(withoutControls(v.summary.slice(0, 4096)).trim(), 200) : undefined;
        details.set(id, { ...(severity ? { severity } : {}), ...(summary ? { summary } : {}) });
      } catch {
        // Without its details the advisory has no severity; the finding says medium (decision 0025).
      }
    }
    for (const list of found.values())
      for (const a of list) {
        const d = details.get(a.id);
        if (d?.severity) a.severity = d.severity;
        if (d?.summary) a.summary = d.summary;
      }
    return found;
  }

  /** One request: logged first, then sent; the answer read up to the byte limit and parsed. */
  private async request(method: 'GET' | 'POST', pathname: string, packages: string[], body?: string): Promise<unknown> {
    const url = `${OSV_BASE}${pathname}`;
    this.opts.log?.({ level: 'info', msg: 'outbound', url, packages });
    const timeoutMs = this.opts.timeoutMs ?? OSV_TIMEOUT_MS;
    const maxBytes = this.opts.maxBytes ?? OSV_MAX_BYTES;
    let res: Response;
    try {
      res = await this.opts.fetch(url, {
        method,
        redirect: 'manual',
        signal: AbortSignal.timeout(timeoutMs),
        headers: {
          'user-agent': `${brand.cli}/${this.opts.version}`,
          accept: 'application/json',
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body }),
      });
    } catch {
      throw new OsvError('network');
    }
    if (res.type === 'opaqueredirect' || (res.status >= 300 && res.status < 400)) {
      await res.body?.cancel().catch(() => {});
      throw new OsvError('redirect');
    }
    // An answer from another address than the one asked (a fetch that followed a redirect anyway).
    if (res.url !== '' && new URL(res.url).origin !== OSV_BASE) {
      await res.body?.cancel().catch(() => {});
      throw new OsvError('redirect');
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      throw new OsvError('status');
    }
    const text = await readCapped(res, maxBytes);
    try {
      return JSON.parse(text) as unknown;
    } catch {
      throw new OsvError('json');
    }
  }
}

/** The answer's text, or `OsvError('large')` past `max` bytes (the rest is not read). */
async function readCapped(res: Response, max: number): Promise<string> {
  const declared = Number(res.headers.get('content-length') ?? '');
  if (Number.isFinite(declared) && declared > max) {
    await res.body?.cancel().catch(() => {});
    throw new OsvError('large');
  }
  const reader = res.body?.getReader();
  if (!reader) return '';
  const parts: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        throw new OsvError('large');
      }
      parts.push(value);
    }
  } catch (err) {
    if (err instanceof OsvError) throw err;
    throw new OsvError('network');
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.byteLength;
  }
  return new TextDecoder().decode(all);
}
