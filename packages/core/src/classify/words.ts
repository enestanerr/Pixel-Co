// Shell words, read without a regular expression: what the safety belt's rules look at in a command
// line (docs/15 §2.2, decision 0031 item 5). A rough reading of bash, PowerShell and cmd alike: quotes
// group a word, operators and subshells start a new command, a redirection marks the word after it.
// A backslash stays as it is (Windows paths). Linear in the line and cut at the classifier's length,
// so a hostile line costs what a short one does.

export interface ShellWord {
  /** The word without its quotes. */
  text: string;
  /** It starts a command: the line's start, or after `;`, `&`, `|`, `(`, `)`, a backtick or a brace. */
  head: boolean;
  /** It follows `>` or `>>`: a file the command writes. */
  out: boolean;
  /** It follows `<`: a file the command reads. */
  in: boolean;
}

/** As `MAX_COMMAND`: only this much of a line is read. */
const MAX_LINE = 8192;

const isSpace = (c: string): boolean => c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '\f' || c === '\v';
const isDigit = (c: string): boolean => c >= '0' && c <= '9';
const STARTS = new Set([';', '&', '|', '(', ')', '`', '{', '}']);

export function shellWords(line: string): ShellWord[] {
  const text = line.length > MAX_LINE ? line.slice(0, MAX_LINE) : line;
  const words: ShellWord[] = [];
  let cur = '';
  let has = false;
  let quote = '';
  let head = true;
  let redirect: '' | 'out' | 'in' = '';
  let inVar = false;
  const flush = (): void => {
    if (has) {
      words.push({ text: cur, head, out: redirect === 'out', in: redirect === 'in' });
      head = false;
      redirect = '';
    }
    cur = '';
    has = false;
  };
  for (let i = 0; i < text.length; i++) {
    const c = text.charAt(i);
    if (quote !== '') {
      if (c === quote) quote = '';
      else cur += c;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      has = true;
      continue;
    }
    if (isSpace(c)) {
      flush();
      continue;
    }
    // `${HOME}`: a variable, not a block.
    if (c === '{' && cur.endsWith('$')) {
      inVar = true;
      cur += c;
      continue;
    }
    if (c === '}' && inVar) {
      inVar = false;
      cur += c;
      continue;
    }
    if (c === '>') {
      // `2>` and `&>`: the number or the ampersand belongs to the redirection.
      if (cur === '&' || (cur !== '' && [...cur].every(isDigit))) {
        cur = '';
        has = false;
      } else flush();
      redirect = 'out';
      if (text.charAt(i + 1) === '>') i++;
      // `2>&1`: into another descriptor, not a file.
      if (text.charAt(i + 1) === '&') {
        i++;
        while (isDigit(text.charAt(i + 1)) || text.charAt(i + 1) === '-') i++;
        redirect = '';
      }
      continue;
    }
    if (c === '<') {
      flush();
      redirect = 'in';
      // `<<` starts a here-document: the word after it is its end mark.
      if (text.charAt(i + 1) === '<') {
        i++;
        redirect = '';
      }
      continue;
    }
    if (STARTS.has(c)) {
      // `$(…)` and PowerShell's `@(…)`: a command inside.
      if (c === '(' && (cur.endsWith('$') || cur.endsWith('@'))) {
        cur = cur.slice(0, -1);
        has = cur !== '';
      }
      flush();
      head = true;
      redirect = '';
      continue;
    }
    cur += c;
    has = true;
  }
  flush();
  return words;
}

/** The program a word runs, without its folder and `.exe`, in lower case. */
export function programName(word: string): string {
  const base = word.slice(Math.max(word.lastIndexOf('/'), word.lastIndexOf('\\')) + 1).toLowerCase();
  return base.endsWith('.exe') ? base.slice(0, -4) : base;
}

/** Words that run the command after them unchanged. */
const WRAP_WORDS = new Set(['sudo', 'doas', 'env', 'command', 'exec', 'time', 'nohup', 'nice', 'timeout', 'xargs']);
/** Runners that start a package's program: `npx rimraf dist`. */
const RUNNERS = new Set(['npx', 'pnpx', 'bunx']);

const isAssignment = (word: string): boolean => {
  const eq = word.indexOf('=');
  if (eq <= 0) return false;
  for (let i = 0; i < eq; i++) {
    const c = word.charAt(i);
    const ok = c === '_' || (c >= 'A' && c <= 'Z') || (c >= 'a' && c <= 'z') || (i > 0 && isDigit(c));
    if (!ok) return false;
  }
  return true;
};

export interface ShellCommand {
  /** `programName` of the word it runs. */
  program: string;
  args: ShellWord[];
}

/** Each command of the words: the program it runs and its arguments; wrappers, their flags and variables set before it are skipped. */
export function shellCommands(words: readonly ShellWord[]): ShellCommand[] {
  const out: ShellCommand[] = [];
  let seeking = false;
  let wrapped = false;
  let current: ShellCommand | undefined;
  for (const w of words) {
    if (w.head) {
      seeking = true;
      wrapped = false;
      current = undefined;
    }
    if (seeking) {
      if (w.out || w.in) continue;
      const name = programName(w.text);
      if (WRAP_WORDS.has(name) || RUNNERS.has(name)) {
        wrapped = true;
        continue;
      }
      if (wrapped && (w.text.startsWith('-') || isDigit(w.text.charAt(0)))) continue;
      if (isAssignment(w.text)) continue;
      current = { program: name, args: [] };
      out.push(current);
      seeking = false;
      continue;
    }
    current?.args.push(w);
  }
  return out;
}

/** What sends to an address: E-09's senders (decision 0031 item 5), with their other names. */
const SENDERS = new Set([
  'curl',
  'wget',
  'nc',
  'ncat',
  'netcat',
  'scp',
  'invoke-webrequest',
  'iwr',
  'invoke-restmethod',
  'irm',
]);
/** Flags whose value is a file the command writes, not one it reads. */
const OUTPUT_FLAGS = new Set(['-o', '--output', '--output-document', '-outfile']);

const baseName = (p: string): string => p.slice(Math.max(p.lastIndexOf('/'), p.lastIndexOf('\\')) + 1);

/** An environment file as `isSensitivePath` names them: `.env`, `.env.local`, `prod.env`, `.envrc`; never an example. */
function isEnvName(name: string): boolean {
  if (name === '.envrc') return true;
  if (name === '.env' || name.startsWith('.env.')) {
    for (const end of ['.example', '.sample', '.template', '.ornek']) if (name.endsWith(end)) return false;
    return true;
  }
  return name.length > 4 && name.endsWith('.env');
}

/** `.env`, `@.env` (curl), `--post-file=.env` (wget), `C:\app\.env`. */
function namesEnvFile(word: string): boolean {
  const parts = [word, word.slice(word.lastIndexOf('=') + 1), word.slice(word.lastIndexOf('@') + 1)];
  return parts.some((p) => isEnvName(baseName(p).toLowerCase()));
}

/**
 * E-09: the line reads an environment file and a command in it sends to an address (decision 0031
 * item 5). A file the line only writes (`> .env`, `curl -o .env`) does not count.
 */
export function sendsSecretFile(line: string): boolean {
  if (!line.toLowerCase().includes('.env')) return false;
  const words = shellWords(line);
  if (!shellCommands(words).some((c) => SENDERS.has(c.program))) return false;
  let skip = false;
  for (const w of words) {
    if (skip) {
      skip = false;
      continue;
    }
    if (OUTPUT_FLAGS.has(w.text.toLowerCase())) {
      skip = true;
      continue;
    }
    if (!w.out && namesEnvFile(w.text)) return true;
  }
  return false;
}
