// What the engine never starts for the person, however the command came (decision 0030 item 18): a
// shell or a script host as the program, a program told to run code written on its own command line,
// a server told to listen beyond this computer, and text that holds characters which hide or reorder
// what a person reads. Each is a plain scan of the words, linear in their length: the text is the
// project's. A refusal blocks the candidate; the person may still run the command and connect.

/** Shells and script hosts: whatever they run is written on their command line or in a script. */
const SHELLS = new Set([
  'cmd',
  'powershell',
  'pwsh',
  'bash',
  'sh',
  'zsh',
  'dash',
  'ksh',
  'fish',
  'csh',
  'tcsh',
  'wscript',
  'cscript',
  'mshta',
]);
const JS_HOSTS = new Set(['node', 'deno', 'bun']);
/** Options of the JavaScript hosts that take the next word as their value. */
const JS_VALUE_OPTIONS = new Set([
  '-r',
  '--require',
  '--import',
  '--loader',
  '--experimental-loader',
  '-C',
  '--conditions',
  '--env-file',
  '--title',
  '--input-type',
  '--cwd',
  '--config',
]);

/** A program's base name without its extension, in lower case: `C:\tools\Node.EXE` is `node`. */
export function programName(program: string): string {
  const base = program.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return (dot > 0 ? base.slice(0, dot) : base).toLowerCase();
}

const isPython = (name: string): boolean => /^(python[0-9.]*|pythonw|py)$/.test(name);

/** `node -e …`, `node --print=…`, `node -pe …`, `deno eval …`: code on the command line. */
function jsInline(name: string, args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--') return false;
    if (!a.startsWith('-') || a === '-') {
      if (name === 'deno' && a === 'eval') return true;
      // `deno run …` and `bun run …` take their own options next; anything else is the script.
      if ((name === 'deno' || name === 'bun') && a === 'run') continue;
      return false;
    }
    if (a === '-e' || a === '--eval' || a === '-p' || a === '--print') return true;
    if (a.startsWith('--eval=') || a.startsWith('--print=')) return true;
    if (/^-[A-Za-z]{2,}$/.test(a) && /[ep]/.test(a)) return true;
    if (JS_VALUE_OPTIONS.has(a)) i++;
  }
  return false;
}

/** `python -c …`, `python -Bc …`: code on the command line. Options end at `-m`, the script or `--`. */
function pythonInline(args: readonly string[]): boolean {
  for (let i = 0; i < args.length; i++) {
    const a = args[i] ?? '';
    if (a === '--' || !a.startsWith('-') || a === '-') return false;
    if (a.startsWith('--')) continue;
    const flags = a.slice(1);
    for (let j = 0; j < flags.length; j++) {
      const f = flags[j];
      if (f === 'c') return true;
      if (f === 'm') return false;
      if (f === 'W' || f === 'X') {
        if (j === flags.length - 1) i++;
        break;
      }
    }
  }
  return false;
}

/**
 * Whether `program` is a shell or a script host, or is told to run code written in `args`. The program
 * is matched by its base name without the extension, in any case. `env` is judged by what it runs.
 */
export function runsInlineCode(program: string, args: readonly string[]): boolean {
  const name = programName(program);
  if (SHELLS.has(name)) return true;
  if (JS_HOSTS.has(name)) return jsInline(name, args);
  if (isPython(name)) return pythonInline(args);
  if (name === 'npx') return args.some((a) => a === '-c' || a === '--call' || a.startsWith('--call='));
  if (name === 'env') {
    let i = 0;
    while (i < args.length) {
      const a = args[i] ?? '';
      if (a.startsWith('-S') || a.startsWith('--split-string')) return true;
      if (a === '-u' || a === '--unset' || a === '-C' || a === '--chdir') i += 2;
      else if (a.startsWith('-') || /^[A-Za-z_][A-Za-z0-9_]*=/.test(a)) i++;
      else break;
    }
    const next = args[i];
    return next === undefined ? false : runsInlineCode(next, args.slice(i + 1));
  }
  return false;
}

const unquoted = (s: string): string => s.replace(/^["']+|["']+$/g, '');

/** Whether a host a server is told to listen on is this computer only: `127.x.y.z`, `::1`, `localhost`. */
export function isLoopbackHost(raw: string): boolean {
  const h = unquoted(raw).toLowerCase();
  const bare = h.startsWith('[') && h.endsWith(']') ? h.slice(1, -1) : h;
  return bare === 'localhost' || bare === '::1' || /^127(\.\d{1,3}){3}$/.test(bare);
}

/** The host part of `host`, `host:port`, `[v6]:port` or a bare IPv6 address. */
function hostOf(value: string): string {
  const v = unquoted(value);
  if (v.startsWith('[')) {
    const end = v.indexOf(']');
    return end < 0 ? v : v.slice(1, end);
  }
  const colons = v.split(':').length - 1;
  return colons === 1 ? v.slice(0, v.indexOf(':')) : v;
}

/** A word that is an address rather than another option's value: `0.0.0.0`, `0:8000`, `[::]:80`, `::`. */
const looksLikeAddress = (value: string): boolean => {
  const v = unquoted(value);
  return (
    /^\d{1,3}(\.\d{1,3}){3}(:\d{1,5})?$/.test(v) || /^0(:\d{1,5})?$/.test(v) || v.startsWith('[') || v.includes('::')
  );
};

const SHELL_OPERATORS = new Set(['&&', '||', ';', '|', '&']);
const LONG_HOST = new Set(['--host', '--hostname', '--bind']);
const SHORT_HOST = new Set(['-H', '-b']);

/** Whether a listen address given to a host flag reaches beyond this computer. */
function beyond(value: string): boolean {
  const v = unquoted(value);
  if (v.startsWith('unix:')) return false;
  return !isLoopbackHost(hostOf(v));
}

/**
 * Whether these words tell a server to listen beyond this computer: `--host 0.0.0.0`, `--host=::`,
 * `--hostname` or `--bind` with an address that is not the loopback, `-H`/`-b` with such an address,
 * `--host` with no value (Vite then listens on every address), `HOST=0.0.0.0`, and Django's
 * `runserver 0.0.0.0:8000` or `runserver 0:8000`. A Unix socket (`unix:/run/app.sock`) is not the network.
 */
export function opensToNetwork(words: readonly string[]): boolean {
  for (let i = 0; i < words.length; i++) {
    const w = unquoted(words[i] ?? '');
    const next = words[i + 1];
    const valueNext = next !== undefined && !next.startsWith('-') && !SHELL_OPERATORS.has(next) ? next : undefined;
    if (LONG_HOST.has(w)) {
      if (valueNext === undefined) {
        if (w === '--host') return true;
      } else if (beyond(valueNext)) return true;
      continue;
    }
    if (SHORT_HOST.has(w)) {
      if (valueNext !== undefined && looksLikeAddress(valueNext) && beyond(valueNext)) return true;
      continue;
    }
    const eq = w.indexOf('=');
    if (eq > 0) {
      const name = w.slice(0, eq);
      const value = w.slice(eq + 1);
      if (LONG_HOST.has(name) && (value === '' ? name === '--host' : beyond(value))) return true;
      if (SHORT_HOST.has(name) && value !== '' && looksLikeAddress(value) && beyond(value)) return true;
      if (name === 'HOST' && value !== '' && beyond(value)) return true;
      continue;
    }
    if (w === 'runserver' && valueNext !== undefined) {
      const v = unquoted(valueNext);
      if (/^\d{1,5}$/.test(v)) continue;
      const host = v.startsWith('[') ? hostOf(v) : v.includes(':') ? v.slice(0, v.lastIndexOf(':')) : v;
      if (!isLoopbackHost(host)) return true;
    }
  }
  return false;
}

/** A control, format, bidirectional or separator character: text that hides or reorders what is read. */
export const unreadable = (text: string): boolean => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(text);
