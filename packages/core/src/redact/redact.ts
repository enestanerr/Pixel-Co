// Secret filter ("sır süzgeci"). Runs on every string before it is stored or shown.
// Deliberately conservative: a false positive hides a harmless string, a false
// negative leaks a key into a local database. See docs/05 §3 and docs/20.
//
// The filter runs inside the ingest request, so every pattern stays linear in its
// input: repeats are bounded, and name-based rules start at the secret-looking word
// instead of scanning every identifier. Long text is cut before it is filtered
// (`redactClip`, `redactDeep`), so a megabyte heredoc costs what a short one does.
import { brand } from '../brand.ts';

const KEYWORDS =
  'secret|token|password|passwd|passphrase|pwd|api[_-]?key|private[_-]?key|access[_-]?key|account[_-]?key|signing[_-]?key|credentials?';
const QUOTED = String.raw`"[^"\n]*"|'[^'\n]*'`;
/** A quoted default not yet hidden: a value another rule already turned into `«gizli»` is left alone. */
const DEFAULT_VALUE = String.raw`"[^"\n«]{1,4096}"|'[^'\n«]{1,4096}'|\`[^\`\n«]{1,4096}\``;

const RULES: ReadonlyArray<{ name: string; re: RegExp }> = [
  { name: 'anthropic-key', re: /\bsk-ant-[A-Za-z0-9_-]{16,}\b/g },
  { name: 'openai-key', re: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/g },
  { name: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b|\bgithub_pat_[A-Za-z0-9_]{40,}\b/g },
  { name: 'aws-access-key', re: /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g },
  { name: 'google-api-key', re: /\bAIza[0-9A-Za-z_-]{35}\b/g },
  { name: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g },
  { name: 'slack-app-token', re: /\bxapp-[0-9]+-[A-Za-z0-9-]{10,}\b/g },
  { name: 'stripe-key', re: /\b(?:sk|rk)_(?:live|test)_[A-Za-z0-9]{16,}\b/g },
  { name: 'npm-token', re: /\bnpm_[A-Za-z0-9]{36}\b/g },
  { name: 'gitlab-token', re: /\bglpat-[A-Za-z0-9_-]{20,}\b/g },
  { name: 'huggingface-token', re: /\bhf_[A-Za-z0-9]{30,}\b/g },
  { name: 'sendgrid-key', re: /\bSG\.[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{16,}\b/g },
  { name: 'google-oauth-token', re: /\bya29\.[A-Za-z0-9_-]{20,}/g },
  { name: 'digitalocean-token', re: /\bdo[opr]_v1_[a-f0-9]{64}\b/g },
  { name: 'shopify-token', re: /\bshp(?:at|ca|pa|ss)_[a-fA-F0-9]{32}\b/g },
  { name: 'jwt', re: /\beyJ[A-Za-z0-9_-]{8,1024}\.[A-Za-z0-9_-]{8,16384}\.[A-Za-z0-9_-]{8,2048}\b/g },
  {
    name: 'private-key',
    re: /-----BEGIN [A-Z ]{0,32}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,32}PRIVATE KEY-----|$)/g,
  },
  {
    name: 'pgp-private-key',
    re: /-----BEGIN PGP PRIVATE KEY BLOCK-----[\s\S]*?(?:-----END PGP PRIVATE KEY BLOCK-----|$)/g,
  },
  // A PuTTY key file: its header up to the line that seals the private part.
  { name: 'putty-key', re: /PuTTY-User-Key-File-\d{1,2}:[\s\S]*?(?:Private-(?:MAC|Hash):[^\n]*|$)/g },
  { name: 'bearer', re: /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{16,}/gi },
  // user:password@ in connection strings and URLs
  { name: 'url-credentials', re: /\b([a-z][a-z0-9+.-]{0,31}:\/\/)([^\s:/@]{1,256}):([^\s@/]{1,256})@/gi },
  // a token alone in the user's place (`https://<token>@github.com/...`); a short user such as `git@` stays
  { name: 'url-token', re: /\b([a-z][a-z0-9+.-]{0,31}:\/\/)([^\s:/@]{20,256})@/gi },
  // A default written in code for a secret-looking variable: what runs when it is not set, so often a
  // real key (decision 0022). The first argument of a call (`os.getenv("API_TOKEN", "…")`,
  // `ENV.fetch(…)`, `config("SECRET_KEY", default="…")`), or the value after `??`, `||` or `or`
  // (`process.env.API_TOKEN ?? '…'`). Before `assignment`, which would take `token = process.env.…`
  // first and leave the default behind. The match starts at the secret word, as the rules below do.
  {
    name: 'env-default',
    re: new RegExp(
      String.raw`(?:(?<=\(\s{0,64}["'][A-Za-z0-9_.-]{0,64})((?:${KEYWORDS})[A-Za-z0-9_.-]{0,64}["']\s{0,64},\s{0,64}(?:default\s{0,8}[=:]\s{0,8})?)|((?:${KEYWORDS})[A-Za-z0-9_]{0,64}["']?\]?\)?\s{0,64}(?:\?\?|\|\||\bor\b)\s{0,64}))(${DEFAULT_VALUE})`,
      'gi',
    ),
  },
  // "password": "value" in JSON, also with escaped quotes inside a shell argument
  {
    name: 'json-field',
    re: new RegExp(
      String.raw`(\\?"[A-Za-z0-9_-]{0,64}(?:${KEYWORDS}|authorization)[A-Za-z0-9_-]{0,64}\\?"\s*:\s*)(\\?")((?:[^"\\\n]|\\(?!")){1,4096})(\\?")`,
      'gi',
    ),
  },
  // NAME=value assignments whose name looks secret: env files, shell exports, --api-key=... flags.
  // The match starts at the secret word; the start of the name stays in front of it.
  {
    name: 'assignment',
    re: new RegExp(String.raw`((?:${KEYWORDS})[A-Za-z0-9_-]{0,64})\s*([=:])\s*(${QUOTED}|[^\s"'&|;,]+)`, 'gi'),
  },
  // --password value, --token value: flag and value separated by whitespace
  {
    name: 'flag-value',
    re: new RegExp(
      String.raw`(?<=-[A-Za-z0-9-]{0,64})((?:password|passwd|passphrase|token|secret|api-?key|access-?key|private-?key)[A-Za-z0-9-]{0,64})(\s+)(?!-)(${QUOTED}|[^\s"'&|;]+)`,
      'gi',
    ),
  },
  // mysql -u root -phunter2: the password glued to -p (a lone -p asks for it and stays)
  {
    name: 'mysql-password',
    re: /(\bmysql(?:dump|admin|import|check|show|slap)?\b[^\n|;&]{0,512}?\s)-p(?!\s)("[^"\n]*"|'[^'\n]*'|[^\s"'|;&]+)/gi,
  },
  // curl -u user:password, curl --user 'user:pass word' (a user alone makes curl ask and stays)
  {
    name: 'user-password',
    re: /(\bcurl\b[^\n|;&]{0,512}?\s(?:-u|--user|--proxy-user)(?:\s+|=)?)('[^'\n]{1,512}'|"[^"\n]{1,512}"|[^\s"'|;&]{1,512})/gi,
  },
  // aws configure set aws_secret_access_key VALUE, npm config set //host/:_authToken VALUE
  {
    name: 'config-value',
    re: new RegExp(
      String.raw`(\b(?:config(?:ure)?\s+set|git\s+config(?:\s+--?[a-z][a-z-]{0,31}){0,4})\s+[^\s=]{0,128}?(?:${KEYWORDS}|auth)[^\s=]{0,64}\s+)(?!-)(${QUOTED}|[^\s"'&|;]+)`,
      'gi',
    ),
  },
  // sshpass -p VALUE, docker login -p VALUE: tools whose -p takes the password
  {
    name: 'password-flag',
    re: /(\b(?:sshpass|(?:docker|podman|buildah|skopeo|oras|nerdctl)\s+login|helm\s+registry\s+login|az\s+login)\b[^\n|;&]{0,512}?\s-p(?:\s+|=)?)(?!-)("[^"\n]*"|'[^'\n]*'|[^\s"'|;&]+)/gi,
  },
];

export interface Redaction {
  text: string;
  hits: string[];
}

function replacement(name: string, m: readonly unknown[]): string {
  const g = (i: number): string => (typeof m[i] === 'string' ? (m[i] as string) : '');
  switch (name) {
    case 'url-credentials':
      return `${g(1)}${g(2)}:«gizli»@`;
    case 'url-token':
      return `${g(1)}«gizli»@`;
    case 'env-default':
      return `${g(1)}${g(2)}«gizli»`;
    case 'assignment':
    case 'flag-value':
      return `${g(1)}${g(2)}«gizli»`;
    case 'bearer':
      return `${g(1)} «gizli»`;
    case 'json-field':
      return `${g(1)}${g(2)}«gizli»${g(4)}`;
    case 'mysql-password':
      return `${g(1)}-p«gizli»`;
    case 'config-value':
    case 'password-flag':
      return `${g(1)}«gizli»`;
    case 'user-password': {
      const cred = g(2);
      const quote = cred.startsWith('"') || cred.startsWith("'") ? cred.charAt(0) : '';
      const body = quote ? cred.slice(1, -1) : cred;
      const colon = body.indexOf(':');
      return colon < 0 ? g(0) : `${g(1)}${quote}${body.slice(0, colon)}:«gizli»${quote}`;
    }
    default:
      return '«gizli»';
  }
}

/** Hides every secret in `input`. A rule counts a hit only when it changed the text. */
export function redact(input: string): Redaction {
  const hits: string[] = [];
  let text = input;
  for (const { name, re } of RULES) {
    text = text.replace(re, (...m: unknown[]) => {
      const out = replacement(name, m);
      if (out !== m[0]) hits.push(name);
      return out;
    });
  }
  return { text, hits };
}

/** Text past the clip that is still filtered, so a secret the clip cuts was seen whole. */
const CLIP_SLACK = 4096;

/** Filters the head of `text` and clips it to `max`: how every preview is made. */
export function redactHead(text: string, max: number): Redaction {
  const head = text.length > max + CLIP_SLACK ? text.slice(0, max + CLIP_SLACK) : text;
  const r = redact(head);
  return { text: clip(r.text, max), hits: r.hits };
}

export const redactClip = (text: string, max: number): string => redactHead(text, max).text;

/** The engine's own folder at any depth: it keeps the token. */
const ENGINE_HOME = new RegExp(`(^|/)${brand.homeDir.replaceAll('.', '\\.')}/`);

/**
 * `isSensitivePath`, and also the paths `extra` matches: what the caller knows and the core does not
 * (İ-10), such as an agent's own settings and transcripts, named by its adapter. Each pattern is
 * tested against the path with forward slashes, in lower case; none may carry the `g` flag.
 */
export function sensitivePaths(extra: readonly RegExp[]): (path: string) => boolean {
  return (path) => {
    if (isSensitivePath(path)) return true;
    const p = path.replaceAll('\\', '/').toLowerCase();
    return extra.some((re) => re.test(p));
  };
}

/** Paths whose contents must never be stored, only the fact that they were touched. */
export function isSensitivePath(path: string): boolean {
  const p = path.replaceAll('\\', '/').toLowerCase();
  const name = p.slice(p.lastIndexOf('/') + 1);
  if (/^\.env(\..+)?$/.test(name) && !/\.(example|sample|template|ornek)$/.test(name)) return true;
  // `prod.env` and `docker.env` (compose `env_file`), direnv's `.envrc`
  if (name.endsWith('.env') || name === '.envrc') return true;
  if (
    /\.(pem|key|p12|pfx|keystore|jks|kdbx|tfstate|tfvars|asc|gpg|ppk)$/.test(name) ||
    name.endsWith('.tfstate.backup')
  )
    return true;
  if (name.startsWith('kubeconfig') || name === '.pgpass') return true;
  // A sign-in file, the engine's folder with its token and the GitHub CLI's sign-in. An agent's own
  // files are the agent's adapter's to name (`sensitivePaths`).
  if (name === '.credentials.json') return true;
  if (ENGINE_HOME.test(p) || /(^|\/)\.config\/gh\/hosts\.ya?ml$/.test(p)) return true;
  if (/^(id_rsa|id_ed25519|id_ecdsa|id_dsa)$/.test(name)) return true;
  if (/^(id_rsa|id_ed25519|id_ecdsa|id_dsa)\.pub$/.test(name)) return false;
  if (/(^|\/)\.(aws|ssh|gnupg)\//.test(p)) return true;
  if (/(^|\/)(credentials|secrets?)\.(json|ya?ml|toml)$/.test(p)) return true;
  if (/^(\.netrc|_netrc|\.npmrc|\.pypirc|\.git-credentials|\.htpasswd)$/.test(name)) return true;
  if (/(^|\/)\.docker\/config\.json$/.test(p) || /(^|\/)\.kube\/config$/.test(p)) return true;
  if (/service[-_]?account[^/]*\.json$/.test(name)) return true;
  return false;
}

const CONTROLS = /(?![\t\n\r])\p{Cc}|[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u2028\u2029]/gu;

/** The Unicode line and paragraph separators: a space in their place keeps the words apart. */
const isSeparator = (c: string): boolean => c === '\u2028' || c === '\u2029';

/**
 * `text` without the characters a terminal or a text direction obeys: C0 controls but the tab and
 * line ends, DEL, C1 controls (NEL among them) and the bidirectional overrides (TH-11) are dropped;
 * the Unicode line and paragraph separators become a space. A project's README or its script names
 * may carry them to clear a line, reorder a command, write to the clipboard or start a line of their
 * own inside a quoted excerpt.
 */
export function withoutControls(text: string): string {
  return text.replace(CONTROLS, (c) => (isSeparator(c) ? ' ' : ''));
}

/**
 * Characters that show nothing or change how a neighbour shows: every format character (zero-width
 * spaces and joiners, the soft hyphen, the invisible operators, the Mongolian vowel separator, the
 * tag block), the rest of the tag block and the variation selectors (Unicode's Variation_Selector,
 * the Mongolian ones among them). Text a project or an agent
 * wrote can hide words from the person, or from a model, with them.
 */
const INVISIBLES = /\p{Cf}|\p{Variation_Selector}|[\u{E0000}-\u{E007F}]|\u{180E}/gu;

/** `text` without the characters that show nothing (`INVISIBLES`). */
export function withoutInvisibles(text: string): string {
  return text.replace(INVISIBLES, '');
}

/** What a terminal obeys: C0 controls but the tab, DEL, C1 controls, and every format character. */
const TERMINAL = /(?!\t)\p{Cc}|\p{Cf}|[\u2028\u2029]/gu;

/**
 * One line of text as a terminal may print it: every control and format character written out as
 * `\u001b` (four hex digits), so an escape sequence in a file shows instead of clearing the screen or
 * writing to the clipboard. A line ending of the file (one CR before the cut) is dropped.
 */
export function visibleControls(line: string): string {
  const body = line.endsWith('\r') ? line.slice(0, -1) : line;
  return body.replace(TERMINAL, (c) => `\\u${(c.codePointAt(0) ?? 0).toString(16).padStart(4, '0')}`);
}

export function clip(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1))}…`;
}

export interface DeepRedaction<T> {
  value: T;
  hits: string[];
}

/** No stored text field is longer; a longer string is clipped as it is filtered. */
export const MAX_TEXT = 8192;

/** Top-level field names that hold identifiers, never free text; they are left untouched. */
const ID_FIELDS = new Set([
  'id',
  'kind',
  'agent',
  'channel',
  'sessionId',
  'agentId',
  'promptId',
  'toolUseId',
  'requestId',
  'subagentId',
  'taskId',
  'stepId',
  'sha',
]);

/**
 * Applies `redact` to every string inside a JSON-like value (arrays and plain objects).
 * Identifier fields are exempt only at the top level, where the event schema puts them.
 */
export function redactDeep<T>(value: T): DeepRedaction<T> {
  const hits: string[] = [];
  const walk = (v: unknown, idField: boolean): unknown => {
    if (typeof v === 'string') {
      if (idField) return v;
      const r = redactHead(v, MAX_TEXT);
      hits.push(...r.hits);
      return r.text;
    }
    if (Array.isArray(v)) return v.map((x) => walk(x, false));
    if (v !== null && typeof v === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) out[k] = walk(x, v === value && ID_FIELDS.has(k));
      return out;
    }
    return v;
  };
  return { value: walk(value, false) as T, hits };
}
