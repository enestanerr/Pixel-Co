// G-12 · Storing passwords (docs/11 §3.1). A stored record with a password field (an ORM model, a
// Prisma model, a SQL column) while no library made to hash passwords is used anywhere in the
// project's code is one risk for the project (`high`, `unsure`: the hashing may live in a service
// this map does not read). A password put through `md5` or `sha1` is a risk where it is (`high`,
// `likely`). Hashing seen in the project's code is one safeguard. Tests, examples and fixtures are
// not the project's records.
import type { Evidence } from '@seyir/core';
import { carried, carrier, Lines } from '../detectors/app/common.ts';
import type { Detector, Finding, ParsedFile } from '../detectors/detector.ts';
import { codeScan } from './code-scan.ts';
import { CODE_LANGS, isCodeLang, issue, isTestPath, linesOf, MAX_PER_FILE, occurrences } from './common.ts';

const ID = 'G-12';
/** Column and field names that hold a stored password, lowercase. */
const FIELDS = new Set([
  'password',
  'passwd',
  'pwd',
  'password_hash',
  'hashed_password',
  'passwordhash',
  'hashedpassword',
  'pass_hash',
]);

interface PasswordTrace {
  hashing?: Evidence;
  fields: Evidence[];
}

const isNameChar = (c: number): boolean =>
  (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;

/** The first word of a line, quotes and backticks around it dropped, lowercase. */
function firstWord(line: string): string {
  let i = 0;
  while (i < line.length && i < 200 && (line.charCodeAt(i) === 32 || line.charCodeAt(i) === 9)) i++;
  if (line.charAt(i) === '"' || line.charAt(i) === '`' || line.charAt(i) === '[') i++;
  let j = i;
  while (j < line.length && j - i < 64 && isNameChar(line.charCodeAt(j))) j++;
  return line.slice(i, j).toLowerCase();
}

/** Password columns of a Prisma `model` block or a SQL `CREATE TABLE`, line by line. */
function textFields(file: ParsedFile): number[] {
  const out: number[] = [];
  const prisma = file.lang === 'prisma';
  if (!prisma && !file.text.slice(0, 2_000_000).toLowerCase().includes('create table')) return out;
  let inModel = false;
  for (const { n, text } of linesOf(file.text)) {
    if (out.length >= MAX_PER_FILE) break;
    const word = firstWord(text);
    if (prisma) {
      if (word === 'model') inModel = true;
      else if (text.trimStart().startsWith('}')) inModel = false;
      else if (inModel && FIELDS.has(word)) out.push(n);
      continue;
    }
    // SQL: a column definition is a name followed by its type.
    if (FIELDS.has(word) && !text.toLowerCase().includes('select')) out.push(n);
  }
  return out;
}

function traceOf(file: ParsedFile): PasswordTrace {
  const lines = new Lines(file.text);
  if (isCodeLang(file.lang) && file.root) {
    const scan = codeScan(file);
    const trace: PasswordTrace = {
      fields: scan.passwordFields.slice(0, MAX_PER_FILE).map((l) => lines.evidence(file.rel, l)),
    };
    if (scan.hashing !== undefined) trace.hashing = lines.evidence(file.rel, scan.hashing);
    return trace;
  }
  return { fields: textFields(file).map((l) => lines.evidence(file.rel, l)) };
}

/** The weak digests the shared walk found: risks where they are. */
function weak(file: ParsedFile): Finding[] {
  if (!isCodeLang(file.lang) || !file.root) return [];
  const lines = new Lines(file.text);
  const occ = occurrences();
  const test = isTestPath(file.rel);
  return codeScan(file)
    .hits.filter((h) => h.rule === 'G-12' && h.kind === 'risk')
    .map((h) => {
      const ev = lines.evidence(file.rel, h.line);
      return issue({
        rule: 'G-12',
        kind: 'risk',
        severity: 'high',
        confidence: test ? 'unsure' : 'likely',
        evidence: [ev],
        effort: 'medium',
        occurrence: occ(ev.path, ev.excerpt),
      });
    });
}

const mine = (f: { lang: string }): boolean => CODE_LANGS.has(f.lang) || f.lang === 'prisma' || f.lang === 'sql';

export const passwordStorage: Detector = {
  id: ID,
  title: 'Storing passwords',
  applies: (ctx) => ctx.files.some((f) => CODE_LANGS.has(f.lang)),
  files: (ctx) => ctx.files.filter(mine).map((f) => f.rel),
  detect(file) {
    const out = weak(file);
    if (isTestPath(file.rel)) return out;
    const trace = traceOf(file);
    if (trace.hashing || trace.fields.length > 0) out.push(carrier(ID, file.rel, 'file', trace));
    return out;
  },
  finalize(all) {
    const out: Finding[] = all.filter((f) => f.type === 'issue');
    const traces = carried<PasswordTrace>(all, ID);
    const hashing = traces.flatMap((t) => (t.data.hashing ? [t.data.hashing] : []));
    const fields = traces.flatMap((t) => t.data.fields);
    if (hashing.length > 0) {
      out.push(
        issue({
          rule: 'G-12',
          kind: 'safeguard',
          confidence: 'certain',
          evidence: hashing.slice(0, 10),
          params: { count: hashing.length },
          at: 'project',
        }),
      );
    } else if (fields.length > 0) {
      out.push(
        issue({
          rule: 'G-12',
          kind: 'risk',
          severity: 'high',
          confidence: 'unsure',
          evidence: fields.slice(0, 10),
          params: { count: fields.length },
          effort: 'medium',
          at: 'project',
        }),
      );
    }
    return out;
  },
};
