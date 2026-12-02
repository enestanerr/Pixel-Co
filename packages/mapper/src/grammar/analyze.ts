// One file's analysis: read it, tell text from binary, digest it, parse it once and hand the tree to
// the import reader and to the detectors that asked for the file. The same function runs in the
// worker thread during a scan and in-thread in tests and in `scan` from the command line.
import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import type { Finding, ParsedFile, ScanContext } from '../detectors/detector.ts';
import { detectorById } from '../detectors/index.ts';
import { grammarOf, looksBinary } from '../scan/languages.ts';
import { hasMainGuard, type ImportRef, importsOf } from './imports.ts';
import { withTree } from './parsers.ts';

/** Raised when what the analysis extracts changes shape: stored facts of another version are redone. */
// 2: A7 added the D-19 facts (auth marks, input shapes) to the endpoint detectors' extracts.
export const EXTRACT_VERSION = 2;

export interface AnalyzeInput {
  rel: string;
  abs: string;
  lang: string;
  /** Contents are never read; only that the file exists is kept. */
  sensitive: boolean;
  detectors: readonly string[];
  /** The facts' version key; by default `factsVersion(detectors)`. The index adds what the detectors read from the scan context. */
  version?: string;
  /** The digest and version stored for this file: equal ones mean no work. */
  prev?: { hash: string; v: string };
}

export interface FileFacts {
  v: string;
  lines?: number;
  binary?: true;
  partial?: true;
  imports?: ImportRef[];
  mainGuard?: true;
  /** What each detector found here, by detector id. */
  findings?: Record<string, Finding[]>;
}

export type AnalyzeOutput =
  | { rel: string; hash: string; same: true }
  | { rel: string; hash: string; facts: FileFacts }
  | { rel: string; error: string };

/** The version key of a file's facts: the extractor and the detectors that looked at it. */
export const factsVersion = (detectors: readonly string[]): string =>
  `${EXTRACT_VERSION}|${[...detectors].sort().join(',')}`;

const digest = (data: Uint8Array | string): string => createHash('sha256').update(data).digest('hex').slice(0, 32);

const lineCount = (text: string): number => (text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0));

/** The names at line starts of a `.env` file; whatever follows `=` is dropped as it is read. */
export function envNames(text: string): Array<{ name: string; line: number }> {
  const out: Array<{ name: string; line: number }> = [];
  text.split(/\r?\n/).forEach((l, i) => {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=/.exec(l);
    if (m?.[1]) out.push({ name: m[1], line: i + 1 });
  });
  return out;
}

function runDetectors(
  ids: readonly string[],
  file: ParsedFile,
  ctx: ScanContext,
): Record<string, Finding[]> | undefined {
  const out: Record<string, Finding[]> = {};
  for (const id of ids) {
    const d = detectorById.get(id);
    if (!d) continue;
    try {
      const found = d.detect(file, ctx);
      if (found.length > 0) out[id] = found;
    } catch {
      // a detector that trips on one file loses that file, not the scan
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export async function analyzeFile(input: AnalyzeInput, ctx: ScanContext): Promise<AnalyzeOutput> {
  const v = input.version ?? factsVersion(input.detectors);
  const { rel, lang } = input;
  try {
    if (input.sensitive && lang !== 'env') {
      // A key, a certificate, a credentials file: not opened at all.
      return { rel, hash: 'sensitive', facts: { v } };
    }
    const bytes = await fs.readFile(input.abs);
    if (lang === 'env') {
      // Names only: the text is dropped here and never leaves this function.
      const names = envNames(new TextDecoder().decode(bytes));
      const hash = digest(names.map((n) => `${n.line}:${n.name}`).join('\n'));
      if (input.prev && input.prev.hash === hash && input.prev.v === v) return { rel, hash, same: true };
      const findings = runDetectors(input.detectors, { rel, lang, text: '', names }, ctx);
      return { rel, hash, facts: findings ? { v, findings } : { v } };
    }
    const hash = digest(bytes);
    if (input.prev && input.prev.hash === hash && input.prev.v === v) return { rel, hash, same: true };
    if (looksBinary(bytes)) return { rel, hash, facts: { v, binary: true } };
    const text = new TextDecoder().decode(bytes);
    const facts: FileFacts = { v, lines: lineCount(text) };
    const grammar = grammarOf(rel, lang);
    let findings: Record<string, Finding[]> | undefined;
    if (grammar) {
      const parsed = await withTree(grammar, text, (root) => {
        const imports = importsOf(root, grammar);
        const main = grammar === 'python' && hasMainGuard(root);
        const found = runDetectors(input.detectors, { rel, lang, text, root }, ctx);
        return { imports, main, found };
      });
      if (parsed) {
        if (parsed.value.imports.length > 0) facts.imports = parsed.value.imports;
        if (parsed.value.main) facts.mainGuard = true;
        if (parsed.partial) facts.partial = true;
        findings = parsed.value.found;
      } else facts.partial = true;
    } else {
      findings = runDetectors(input.detectors, { rel, lang, text }, ctx);
    }
    if (findings) facts.findings = findings;
    return { rel, hash, facts };
  } catch (err) {
    return { rel, error: err instanceof Error ? err.message : String(err) };
  }
}
