// The checks that read the endpoints (docs/11 §3.1, decision 0025): G-04 an endpoint nobody has to
// sign in for, G-15 sign-in endpoints with no rate limit, G-16 writing endpoints with no input
// schema, G-17 uploads with no size or type check. They need the joined endpoints, which only the
// endpoint detectors' own `finalize` has, so each endpoint detector calls `endpointIssues` there; the
// files' traces ride along from `detect` the way the endpoint scans do. One finding per handler
// file for G-15, G-16 and G-17; their safeguards are one for the project.
import type { Confidence, Evidence, MapNode } from '@seyir/core';
import { carried, carrier, excerpt } from '../detectors/app/common.ts';
import type { Detector, Finding, ParsedFile } from '../detectors/detector.ts';
import type { EndpointRow } from '../detectors/endpoints/shape.ts';
import { hasWeb, issue, lineAt } from './common.ts';

const TRACE = 'endpoint-trace';

/** A place in a file a trace was seen. */
interface Mark {
  line: number;
  excerpt: string;
}

/** What one code file says about rate limits, input schemas and uploads. */
export interface EndpointTrace {
  limit?: Mark;
  valid?: Mark;
  body?: Mark;
  upload?: Mark;
  size?: Mark;
  type?: Mark;
  /** A validation pipe for every route (`app.useGlobalPipes(new ValidationPipe())`). */
  globalValid?: Mark;
  /** A request size limit for the whole app (`MAX_CONTENT_LENGTH`, `DATA_UPLOAD_MAX_MEMORY_SIZE`). */
  globalSize?: Mark;
}

// --- Words ---------------------------------------------------------------------------------------
// `^` asks for a non-letter before the word, `$` for one after it; the text is lowercase.

const LIMIT = [
  'ratelimit',
  'rate_limit',
  'rate-limit',
  'ratelimiter',
  'slowapi',
  '^throttl',
  '^limiter',
  'express-brute',
  'express-slow-down',
  'rate-limiter-flexible',
];
const VALID = [
  'pydantic',
  'basemodel',
  'marshmallow',
  'wtforms',
  'flask_wtf',
  'webargs',
  'is_valid(',
  'serializer',
  'cleaned_data',
  'createview',
  'updateview',
  'formview',
  'modelform',
  '^zod$',
  'z.object(',
  'safeparse(',
  'zvalidator',
  'zod-validator',
  '^joi$',
  'celebrate',
  '^yup$',
  'class-validator',
  'validationpipe',
  'valibot',
  'express-validator',
  'validationresult(',
  '^ajv$',
  'typebox',
  'superstruct',
  'arktype',
  'typia',
];
const BODY = [
  'request.post',
  'request.body',
  'request.data',
  'request.form',
  'request.json',
  'request.get_json',
  'req.body',
  'req.json(',
  'request.formdata(',
  'req.formdata(',
];
const UPLOAD = [
  'multer',
  'uploadfile',
  'request.files',
  'req.file',
  'formidable',
  'busboy',
  '@fastify/multipart',
  'fileinterceptor',
  'filesinterceptor',
  'filefield',
  'imagefield',
  'formdata(',
  'upload.single(',
  'upload.array(',
  'upload.fields(',
];
const SIZE = [
  'limits',
  'filesize',
  'file_size',
  'maxsize',
  'max_size',
  'max_content_length',
  'content_length',
  'content-length',
  'data_upload_max_memory_size',
  'file_upload_max_memory_size',
  'bodylimit',
  'maxfilesizevalidator',
  '.size',
  // A bound of its own (`MAX_UPLOAD_BYTES`, `maxBytes`): the read or the length is held to it.
  'max_upload',
  'max_file',
  'max_bytes',
  'maxbytes',
];
const GLOBAL_SIZE = ['max_content_length', 'data_upload_max_memory_size', 'file_upload_max_memory_size', 'bodylimit'];
const TYPE = [
  'filefilter',
  'mimetype',
  'mime_type',
  'content_type',
  'filetypevalidator',
  'fileextensionvalidator',
  'allowed_extensions',
  'allowed_types',
  'allowedtypes',
  'imghdr',
  'filetype',
  'magic.from',
  'extension',
];

interface Word {
  w: string;
  before: boolean;
  after: boolean;
}
const wordsOf = (list: readonly string[]): Word[] =>
  list.map((s) => {
    const before = s.startsWith('^');
    const after = s.endsWith('$');
    return { w: s.slice(before ? 1 : 0, after ? -1 : undefined), before, after };
  });
const W = {
  limit: wordsOf(LIMIT),
  valid: wordsOf(VALID),
  body: wordsOf(BODY),
  upload: wordsOf(UPLOAD),
  size: wordsOf(SIZE),
  type: wordsOf(TYPE),
  globalSize: wordsOf(GLOBAL_SIZE),
};

const isLetter = (c: number): boolean => (c >= 97 && c <= 122) || (c >= 48 && c <= 57);

/** The first place one of the words stands in `low`, or -1; native `indexOf`, a bounded number of tries. */
function firstOf(low: string, words: readonly Word[]): number {
  let best = -1;
  for (const { w, before, after } of words) {
    let from = 0;
    for (let i = 0; i < 64; i++) {
      const at = low.indexOf(w, from);
      if (at < 0 || (best >= 0 && at >= best)) break;
      const okBefore = !before || at === 0 || !isLetter(low.charCodeAt(at - 1));
      const okAfter = !after || !isLetter(low.charCodeAt(at + w.length));
      if (okBefore && okAfter) {
        best = at;
        break;
      }
      from = at + 1;
    }
  }
  return best;
}

/** The 1-based line of a position. */
function lineOfIndex(text: string, index: number): number {
  let n = 1;
  let from = 0;
  for (;;) {
    const nl = text.indexOf('\n', from);
    if (nl < 0 || nl >= index) return n;
    n++;
    from = nl + 1;
  }
}

const cache = new WeakMap<ParsedFile, EndpointTrace>();

/** A file's traces, read once per parsed file. */
export function traceOf(file: ParsedFile): EndpointTrace {
  const known = cache.get(file);
  if (known) return known;
  const text = file.text.length > 1_000_000 ? file.text.slice(0, 1_000_000) : file.text;
  const low = text.toLowerCase();
  const trace: EndpointTrace = {};
  const mark = (index: number): Mark => {
    const line = lineOfIndex(text, index);
    return { line, excerpt: excerpt(lineAt(text, line)) };
  };
  for (const key of ['limit', 'valid', 'body', 'upload', 'size', 'type', 'globalSize'] as const) {
    const at = firstOf(low, W[key]);
    if (at >= 0) trace[key] = mark(at);
  }
  if (low.includes('useglobalpipes') && low.includes('validationpipe')) {
    const at = low.indexOf('useglobalpipes');
    trace.globalValid = mark(at);
  }
  cache.set(file, trace);
  return trace;
}

/** The trace carrier of a file for its detector's `finalize`; none when the file shows nothing. */
export function traceFinding(file: ParsedFile): Finding[] {
  const { size, type, ...rest } = traceOf(file);
  // A size or a type check matters only in a file that takes uploads.
  const trace: EndpointTrace = rest.upload ? { ...rest, ...(size ? { size } : {}), ...(type ? { type } : {}) } : rest;
  return Object.keys(trace).length > 0 ? [carrier(TRACE, file.rel, 'endpoint', trace)] : [];
}

// --- The checks ----------------------------------------------------------------------------------

const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH']);
const READS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Path parts of signing in, signing up and resetting a password. */
const AUTH_INCLUDES = ['login', 'signin', 'signup', 'logon', 'register', 'password', 'forgot', 'token', 'nextauth'];
const AUTH_PREFIXES = ['otp', 'mfa', '2fa', 'reset', 'magic', 'verify'];
const AUTH_EXACT = new Set(['auth', 'session', 'sessions']);

/** Whether a path is one of signing in, signing up or resetting a password. */
export function isAuthPath(path: string): boolean {
  for (const raw of path.toLowerCase().split('/').slice(0, 32)) {
    let seg = '';
    for (const c of raw.slice(0, 120)) if (isLetter(c.charCodeAt(0))) seg += c;
    if (seg === '') continue;
    if (
      AUTH_EXACT.has(seg) ||
      AUTH_INCLUDES.some((w) => seg.includes(w)) ||
      AUTH_PREFIXES.some((w) => seg.startsWith(w))
    )
      return true;
  }
  return false;
}

interface EndpointFacts {
  method?: string;
  path?: string;
  auth?: string;
  authEvidence?: Evidence;
  expectedOpen?: boolean;
}

const factsOf = (n: MapNode): EndpointFacts => n.facts as EndpointFacts;
const confidenceOf = (n: MapNode): Confidence => (n.confidence === 'unsure' ? 'unsure' : 'likely');

/** Rows grouped by the file whose code answers, in path order. */
function byHandler(rows: readonly EndpointRow[]): Array<[string, EndpointRow[]]> {
  const map = new Map<string, EndpointRow[]>();
  for (const r of rows) map.set(r.handlerFile, [...(map.get(r.handlerFile) ?? []), r]);
  return [...map].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
}

/** The endpoints' own places, in file and line order. */
const firstEvidence = (rows: readonly EndpointRow[]): Evidence[] =>
  rows
    .flatMap((r) => r.node.evidence.slice(0, 1))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.line - b.line))
    .slice(0, 10);

/** One handler file's finding of G-15, G-16 or G-17. */
function perFile(rule: 'G-15' | 'G-16' | 'G-17', file: string, rows: EndpointRow[], extra: Evidence[] = []): Finding {
  return issue({
    rule,
    kind: 'risk',
    severity: 'medium',
    confidence: 'unsure',
    evidence: [...extra, ...firstEvidence(rows)].slice(0, 10),
    nodes: rows.map((r) => r.node.id),
    // Which of a file's endpoints take the upload is not known, so G-17 counts none.
    ...(rule === 'G-17' ? {} : { params: { count: rows.length } }),
    effort: rule === 'G-16' ? 'medium' : 'small',
    at: { path: file, excerpt: rule },
  });
}

const markEvidence = (rel: string, m: Mark): Evidence => ({ path: rel, line: m.line, excerpt: m.excerpt });

/**
 * G-04, G-15, G-16 and G-17 for one framework's joined endpoints. `all` holds the detector's own
 * findings, the trace carriers among them; `fw` names the framework in the G-04 safeguard's id.
 */
export function endpointIssues(all: readonly Finding[], rows: readonly EndpointRow[], fw: string): Finding[] {
  const out: Finding[] = [];
  const traces = new Map(carried<EndpointTrace>(all, TRACE).map((t) => [t.rel, t.data]));
  const traceAt = (rel: string): EndpointTrace => traces.get(rel) ?? {};
  const both = (r: EndpointRow): EndpointTrace[] => [traceAt(r.handlerFile), traceAt(r.node.path ?? r.handlerFile)];
  const sorted = [...rows].sort((a, b) => (a.node.id < b.node.id ? -1 : a.node.id > b.node.id ? 1 : 0));

  // G-04: every endpoint whose trace says nobody has to sign in, and that is not one meant for anyone.
  const guarded: Evidence[] = [];
  let guardedCount = 0;
  for (const r of sorted) {
    const f = factsOf(r.node);
    if (f.auth === 'yes') {
      guardedCount++;
      const ev = f.authEvidence;
      if (ev && guarded.length < 10 && !guarded.some((g) => g.path === ev.path && g.line === ev.line)) guarded.push(ev);
      continue;
    }
    if (f.auth !== 'no' || f.expectedOpen === true) continue;
    const ev = r.node.evidence[0];
    if (!ev) continue;
    const method = f.method ?? 'ANY';
    out.push(
      issue({
        rule: 'G-04',
        kind: 'risk',
        severity: WRITES.has(method) ? 'high' : 'medium',
        confidence: confidenceOf(r.node),
        evidence: [ev],
        nodes: [r.node.id],
        params: { endpoint: r.node.title },
        effort: 'small',
        at: { path: ev.path, excerpt: `${ev.excerpt} ${method} ${f.path ?? ''}` },
      }),
    );
  }
  if (guardedCount > 0)
    out.push(
      issue({
        rule: 'G-04',
        kind: 'safeguard',
        confidence: 'certain',
        evidence: guarded,
        params: { count: guardedCount },
        at: `project-${fw}`,
      }),
    );

  // G-15: sign-in endpoints, and a rate limit anywhere in the framework's files.
  const signIn = sorted.filter(
    (r) => !READS.has(factsOf(r.node).method ?? 'ANY') && isAuthPath(factsOf(r.node).path ?? ''),
  );
  if (signIn.length > 0) {
    // The limit in a sign-in endpoint's own file shows best that it covers it; else any in the framework.
    const own = signIn.map((r) => r.handlerFile).find((rel) => traceAt(rel).limit);
    const limit = own !== undefined ? ([own, traceAt(own)] as const) : [...traces].find(([, t]) => t.limit);
    if (limit?.[1].limit)
      out.push(
        issue({
          rule: 'G-15',
          kind: 'safeguard',
          confidence: 'certain',
          evidence: [markEvidence(limit[0], limit[1].limit)],
          params: { count: signIn.length },
          at: 'project',
        }),
      );
    else for (const [file, group] of byHandler(signIn)) out.push(perFile('G-15', file, group));
  }

  // G-16: writing endpoints, each with its own schema, one in its file, or a pipe for every route.
  const everywhere = [...traces.values()].some((t) => t.globalValid);
  const writes = sorted.filter((r) => {
    const method = factsOf(r.node).method ?? 'ANY';
    return BODY_METHODS.has(method) || (method === 'ANY' && both(r).some((t) => t.body));
  });
  const valid = (r: EndpointRow): boolean => everywhere || r.valid || both(r).some((t) => t.valid);
  const checked = writes.filter(valid);
  if (checked.length > 0)
    out.push(
      issue({
        rule: 'G-16',
        kind: 'safeguard',
        confidence: 'certain',
        evidence: firstEvidence(checked),
        params: { count: checked.length },
        at: 'project',
      }),
    );
  for (const [file, group] of byHandler(writes.filter((r) => !valid(r)))) out.push(perFile('G-16', file, group));

  // G-17: writing endpoints in a file that takes uploads; a size and a type check for them.
  const appSize = [...traces.values()].some((t) => t.globalSize);
  const uploads = sorted.filter((r) => !READS.has(factsOf(r.node).method ?? 'ANY') && both(r).some((t) => t.upload));
  let safe: Evidence | undefined;
  for (const [file, group] of byHandler(uploads)) {
    const ts = group.flatMap(both);
    const size = appSize || ts.some((t) => t.size);
    const type = ts.some((t) => t.type);
    const up = traceAt(file).upload ?? ts.find((t) => t.upload)?.upload;
    if (size && type) {
      if (!safe && up) safe = markEvidence(file, up);
      continue;
    }
    out.push(perFile('G-17', file, group, up && traceAt(file).upload ? [markEvidence(file, up)] : []));
  }
  if (safe)
    out.push(issue({ rule: 'G-17', kind: 'safeguard', confidence: 'certain', evidence: [safe], at: 'project' }));
  return out;
}

// --- Coverage ------------------------------------------------------------------------------------

/** A check made inside the endpoint detectors: listed here so the scan says it ran. */
const covered = (id: string, title: string): Detector => ({
  id,
  title,
  applies: hasWeb,
  files: () => [],
  detect: () => [],
});

export const ENDPOINT_CHECKS: readonly Detector[] = [
  covered('G-04', 'Endpoints without sign-in'),
  covered('G-15', 'Rate limits on sign-in'),
  covered('G-16', 'Input validation'),
  covered('G-17', 'File uploads'),
];
