// SQL text as tokens and statements (docs/10 §6.3), read in one pass without regular expressions:
// quotes, comments and dollar-quoted bodies are skipped whole, so a semicolon inside a function
// body or a string does not end a statement. Every loop moves forward, so a hostile file costs
// what its length does. A statement keeps at most MAX_TOKENS tokens and is then marked truncated.

export type TokKind = 'word' | 'quoted' | 'string' | 'number' | 'punct';

export interface Tok {
  kind: TokKind;
  /** A word as written, a quoted name without its quotes, a string's first characters, a punctuation mark. */
  text: string;
  line: number;
  /** Offsets in the text: where the token starts and the first character after it. */
  start: number;
  end: number;
}

export interface Statement {
  toks: Tok[];
  /** The line of the first token. */
  line: number;
  /** The first token's offset and the offset of the `;` that ends it (or of the text's end). */
  start: number;
  end: number;
  /** The deepest parenthesis nesting met. */
  maxDepth: number;
  /** Every `(` has its `)` and no `)` comes first. */
  balanced: boolean;
  /** Tokens past MAX_TOKENS were not kept. */
  truncated: boolean;
}

/** Tokens kept of one statement; a table of two thousand columns needs about twelve thousand. */
export const MAX_TOKENS = 40_000;
/** Tokens a statement keeps before `keep` judges whether the rest is worth keeping. */
const HEAD = 8;
/** Characters of a string literal kept as its text. */
const STRING_TEXT = 200;

const isDigit = (c: number): boolean => c >= 48 && c <= 57;
const isSpace = (c: number): boolean =>
  c === 32 ||
  c === 9 ||
  c === 10 ||
  c === 13 ||
  c === 11 ||
  c === 12 ||
  c === 0xa0 ||
  c === 0xfeff ||
  (c >= 0x2000 && c <= 0x200b) ||
  c === 0x2028 ||
  c === 0x2029 ||
  c === 0x3000;
const isWordStart = (c: number): boolean =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || (c >= 128 && !isSpace(c));
const isWordChar = (c: number): boolean => isWordStart(c) || isDigit(c) || c === 36;
const isTagChar = (c: number): boolean => (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || isDigit(c);

export interface SplitOptions {
  /** A backslash escapes the next character in a string (MySQL); PostgreSQL's `E'…'` always does. */
  backslashEscapes: boolean;
  /** Whether a statement is kept, judged from its first tokens; others are read past and dropped. */
  keep: (head: readonly Tok[]) => boolean;
}

/** The statements of `text` that `keep` wants, in order. */
export function splitStatements(text: string, opts: SplitOptions): Statement[] {
  const out: Statement[] = [];
  const n = text.length;
  let i = 0;
  let line = 1;
  let cur: Statement | undefined;
  let depth = 0;
  let keep = true;
  let judged = false;

  const finish = (end: number): void => {
    const s = cur;
    cur = undefined;
    if (!s) return;
    s.end = end;
    if (depth !== 0) s.balanced = false;
    if (!judged) keep = opts.keep(s.toks);
    if (keep) out.push(s);
  };

  const push = (t: Tok): void => {
    if (t.kind === 'punct' && t.text === ';') {
      finish(t.start);
      return;
    }
    let s = cur;
    if (!s) {
      s = { toks: [], line: t.line, start: t.start, end: t.end, maxDepth: 0, balanced: true, truncated: false };
      cur = s;
      depth = 0;
      keep = true;
      judged = false;
    }
    if (t.kind === 'punct') {
      if (t.text === '(') {
        depth++;
        if (depth > s.maxDepth) s.maxDepth = depth;
      } else if (t.text === ')') {
        depth--;
        if (depth < 0) {
          s.balanced = false;
          depth = 0;
        }
      }
    }
    if (!keep) return;
    if (s.toks.length < MAX_TOKENS) s.toks.push(t);
    else s.truncated = true;
    if (!judged && s.toks.length >= HEAD) {
      judged = true;
      keep = opts.keep(s.toks);
      if (!keep) s.toks = [];
    }
  };

  /** Counts the line ends in `text[from, to)`. */
  const lines = (from: number, to: number): void => {
    for (let k = text.indexOf('\n', from); k >= 0 && k < to; k = text.indexOf('\n', k + 1)) line++;
  };

  let escapeNext = false;
  while (i < n) {
    const c = text.charCodeAt(i);
    const d = i + 1 < n ? text.charCodeAt(i + 1) : -1;
    if (c === 10) {
      line++;
      i++;
      continue;
    }
    if (isSpace(c)) {
      i++;
      continue;
    }
    // -- comment to the line's end
    if (c === 45 && d === 45) {
      const e = text.indexOf('\n', i);
      i = e < 0 ? n : e;
      continue;
    }
    // /* comment */, nested as PostgreSQL nests them
    if (c === 47 && d === 42) {
      let nest = 1;
      let k = i + 2;
      while (k < n && nest > 0) {
        const x = text.charCodeAt(k);
        const y = k + 1 < n ? text.charCodeAt(k + 1) : -1;
        if (x === 42 && y === 47) {
          nest--;
          k += 2;
        } else if (x === 47 && y === 42) {
          nest++;
          k += 2;
        } else k++;
      }
      lines(i, k);
      i = k;
      continue;
    }
    // 'string', with '' inside; a backslash escapes in MySQL and in E'…'
    if (c === 39) {
      const start = i;
      const at = line;
      const esc = opts.backslashEscapes || escapeNext;
      escapeNext = false;
      let k = i + 1;
      while (k < n) {
        const x = text.charCodeAt(k);
        if (esc && x === 92) {
          k += 2;
          continue;
        }
        if (x === 39) {
          if (k + 1 < n && text.charCodeAt(k + 1) === 39) {
            k += 2;
            continue;
          }
          k++;
          break;
        }
        k++;
      }
      if (k > n) k = n;
      lines(i, k);
      i = k;
      push({
        kind: 'string',
        text: text.slice(start + 1, Math.min(k - 1, start + 1 + STRING_TEXT)),
        line: at,
        start,
        end: k,
      });
      continue;
    }
    // "quoted name" or `quoted name`, the quote doubled inside
    if (c === 34 || c === 96) {
      const start = i;
      const at = line;
      let k = i + 1;
      let value = '';
      let from = k;
      while (k < n) {
        const x = text.charCodeAt(k);
        if (x === c) {
          if (k + 1 < n && text.charCodeAt(k + 1) === c) {
            value += text.slice(from, k + 1);
            k += 2;
            from = k;
            continue;
          }
          break;
        }
        k++;
      }
      value += text.slice(from, Math.min(k, n));
      const end = Math.min(k + 1, n);
      lines(i, end);
      i = end;
      push({ kind: 'quoted', text: value, line: at, start, end });
      continue;
    }
    // $tag$ … $tag$ (a function body), else a parameter such as $1
    if (c === 36) {
      let k = i + 1;
      while (k < n && k - i <= 64 && isTagChar(text.charCodeAt(k))) k++;
      if (k < n && text.charCodeAt(k) === 36 && !(k > i + 1 && isDigit(text.charCodeAt(i + 1)))) {
        const tag = text.slice(i, k + 1);
        const close = text.indexOf(tag, k + 1);
        const end = close < 0 ? n : close + tag.length;
        const at = line;
        lines(i, end);
        push({ kind: 'string', text: '', line: at, start: i, end });
        i = end;
        continue;
      }
      const start = i;
      k = i + 1;
      while (k < n && isWordChar(text.charCodeAt(k))) k++;
      push({ kind: 'word', text: text.slice(start, k), line, start, end: k });
      i = k;
      continue;
    }
    if (isWordStart(c)) {
      const start = i;
      let k = i + 1;
      while (k < n && isWordChar(text.charCodeAt(k))) k++;
      // E'…' is one string whose backslashes escape.
      if (k - start === 1 && (c === 69 || c === 101) && k < n && text.charCodeAt(k) === 39) {
        escapeNext = true;
        i = k;
        continue;
      }
      push({ kind: 'word', text: text.slice(start, k), line, start, end: k });
      i = k;
      continue;
    }
    if (isDigit(c) || (c === 46 && d >= 48 && d <= 57)) {
      const start = i;
      let k = i + 1;
      while (k < n && (isWordChar(text.charCodeAt(k)) || text.charCodeAt(k) === 46)) k++;
      push({ kind: 'number', text: text.slice(start, Math.min(k, start + 64)), line, start, end: k });
      i = k;
      continue;
    }
    if (c === 58 && d === 58) {
      push({ kind: 'punct', text: '::', line, start: i, end: i + 2 });
      i += 2;
      continue;
    }
    push({ kind: 'punct', text: text.charAt(i), line, start: i, end: i + 1 });
    i++;
  }
  finish(n);
  return out;
}
