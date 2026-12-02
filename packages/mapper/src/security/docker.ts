// G-20 · Containers and deployment (docs/11 §3.1). A `Dockerfile` whose last stage runs as root (no
// `USER`, or `USER root`), a secret's name in an `ENV` or `ARG` (build arguments and image
// variables stay readable in the image), and a password written out in a compose file's
// `environment` are risks (`medium`). A last stage that runs as another user is a safeguard. The
// excerpt names the instruction and the variable only: a value is looked at to tell a written-out
// one from a `${…}` reference and is never kept.
import type { Evidence } from '@seyir/core';
import { excerpt, Lines } from '../detectors/app/common.ts';
import type { Detector, Finding, ParsedFile } from '../detectors/detector.ts';
import { secretLike } from '../detectors/env-vars.ts';
import { baseOf } from '../scan/manifests.ts';
import { issue, isTestPath, linesOf, MAX_PER_FILE, occurrences } from './common.ts';

const isDockerfile = (rel: string): boolean => {
  const name = baseOf(rel).toLowerCase();
  return name === 'dockerfile' || name.startsWith('dockerfile.') || name.endsWith('.dockerfile');
};

export const isComposeFile = (rel: string): boolean => {
  const name = baseOf(rel).toLowerCase();
  const stem = name.startsWith('docker-') ? name.slice(7) : name;
  return stem.startsWith('compose') && (name.endsWith('.yml') || name.endsWith('.yaml'));
};

/** Base images that run as a user other than root unless told otherwise. */
const NON_ROOT_IMAGES = ['nonroot', 'cgr.dev/chainguard', 'chainguard/', 'bitnami/'];

const isSpace = (c: number): boolean => c === 32 || c === 9;

/** The words of a line split at spaces and tabs, at most 64 of them. */
function words(line: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < line.length && out.length < 64) {
    while (i < line.length && isSpace(line.charCodeAt(i))) i++;
    const start = i;
    while (i < line.length && !isSpace(line.charCodeAt(i))) i++;
    if (i > start) out.push(line.slice(start, i));
  }
  return out;
}

const nameOf = (token: string): string => {
  const eq = token.indexOf('=');
  return (eq < 0 ? token : token.slice(0, eq)).slice(0, 120);
};

interface Hit {
  line: number;
  kind: 'risk' | 'safeguard';
  excerpt?: string;
}

/** What a Dockerfile says about its user and its variables. */
export function readDockerfile(source: string): Hit[] {
  const hits: Hit[] = [];
  let stage: { from: number; image: string; user?: { line: number; root: boolean } } | undefined;
  let cont: 'ENV' | 'ARG' | undefined;
  let legacy = false;
  const vars = (tokens: readonly string[], line: number, instr: string) => {
    // `ENV NAME value` (one variable, the old form) or `ENV A=1 B=2`.
    const list = legacy ? tokens.slice(0, 1) : tokens.filter((t) => t !== '\\');
    for (const t of list) {
      const name = nameOf(t);
      if (name !== '' && secretLike(name) && hits.length < MAX_PER_FILE)
        hits.push({ line, kind: 'risk', excerpt: `${instr} ${name}` });
    }
  };
  for (const { n, text } of linesOf(source)) {
    const trimmed = text.trimStart();
    if (cont) {
      vars(words(trimmed), n, cont);
      if (!trimmed.trimEnd().endsWith('\\')) cont = undefined;
      continue;
    }
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const w = words(trimmed);
    const instr = (w[0] ?? '').toUpperCase();
    if (instr === 'FROM') {
      const image = (w.find((x, i) => i > 0 && !x.startsWith('--')) ?? '').toLowerCase();
      stage = { from: n, image };
    } else if (instr === 'USER' && stage) {
      const user = (w[1] ?? '').toLowerCase();
      const name = user.split(':')[0] ?? '';
      stage.user = { line: n, root: name === 'root' || name === '0' };
    } else if (instr === 'ENV' || instr === 'ARG') {
      const rest = w.slice(1);
      legacy = instr === 'ENV' && rest.length >= 2 && !(rest[0] ?? '').includes('=');
      vars(rest, n, instr);
      if (trimmed.trimEnd().endsWith('\\')) cont = instr;
    }
  }
  if (stage) {
    if (stage.user) hits.push({ line: stage.user.line, kind: stage.user.root ? 'risk' : 'safeguard' });
    else
      hits.push({
        line: stage.from,
        kind: NON_ROOT_IMAGES.some((x) => stage?.image.includes(x)) ? 'safeguard' : 'risk',
      });
  }
  return hits;
}

/** The indentation of a line, in spaces and tabs. */
const indentOf = (line: string): number => {
  let i = 0;
  while (i < line.length && i < 400 && isSpace(line.charCodeAt(i))) i++;
  return i;
};

/** A value written out: not empty, not a `${…}` or `$NAME` reference. */
function writtenOut(raw: string): boolean {
  let v = raw.trim();
  const hash = v.indexOf(' #');
  if (hash >= 0) v = v.slice(0, hash).trim();
  if (v.length >= 2 && (v.charAt(0) === '"' || v.charAt(0) === "'") && v.endsWith(v.charAt(0))) v = v.slice(1, -1);
  return v !== '' && !v.startsWith('$') && v !== '~' && v.toLowerCase() !== 'null';
}

/** Written-out secrets in a compose file's `environment` blocks, by line. */
export function readCompose(text: string): Hit[] {
  const hits: Hit[] = [];
  let env: number | undefined;
  for (const { n, text: line } of linesOf(text)) {
    if (hits.length >= MAX_PER_FILE) break;
    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('#')) continue;
    const indent = indentOf(line);
    if (env !== undefined && indent <= env) env = undefined;
    if (env === undefined) {
      if (trimmed === 'environment:') env = indent;
      continue;
    }
    // `- NAME=value` or `NAME: value`.
    const item = trimmed.startsWith('- ') ? trimmed.slice(2).trim() : trimmed;
    const eq = trimmed.startsWith('- ') ? item.indexOf('=') : -1;
    const colon = eq < 0 ? item.indexOf(':') : -1;
    const at = eq >= 0 ? eq : colon;
    if (at <= 0) continue;
    let name = item.slice(0, Math.min(at, 120)).trim();
    if (name.length >= 2 && (name.charAt(0) === '"' || name.charAt(0) === "'")) name = name.slice(1, -1);
    if (secretLike(name) && writtenOut(item.slice(at + 1))) hits.push({ line: n, kind: 'risk', excerpt: name });
  }
  return hits;
}

function detectDocker(file: ParsedFile): Finding[] {
  const hits = isDockerfile(file.rel) ? readDockerfile(file.text) : readCompose(file.text);
  if (hits.length === 0) return [];
  const lines = new Lines(file.text);
  const test = isTestPath(file.rel);
  const occ = occurrences();
  return hits.map((h) => {
    const ev: Evidence = h.excerpt
      ? { path: file.rel, line: h.line, excerpt: excerpt(h.excerpt) }
      : lines.evidence(file.rel, h.line);
    return issue({
      rule: 'G-20',
      kind: h.kind,
      severity: 'medium',
      confidence: h.kind === 'safeguard' ? 'certain' : test ? 'unsure' : 'likely',
      evidence: [ev],
      effort: 'small',
      occurrence: occ(ev.path, ev.excerpt),
    });
  });
}

const mine = (rel: string): boolean => isDockerfile(rel) || isComposeFile(rel);

export const containers: Detector = {
  id: 'G-20',
  title: 'Containers and deployment',
  applies: (ctx) => ctx.files.some((f) => mine(f.rel)),
  files: (ctx) => ctx.files.filter((f) => mine(f.rel)).map((f) => f.rel),
  detect: (file) => detectDocker(file),
};
