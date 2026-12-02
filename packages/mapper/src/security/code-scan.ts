// One walk over a Python, JavaScript or TypeScript file for the checks that read code (A7.3, docs/11
// §3.1): G-05, G-07, G-08, G-09, G-10, G-11, G-12, G-13, G-18 and G-19 each take their part of it.
// The walk is shared: the first check that asks for a file's scan pays for it, the others read it
// from a cache keyed by the parsed file. Only names, literals and the shape of expressions are
// looked at; a value is never followed further than the file.
import type { Confidence, SecurityRule, Severity } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { bindingsOf, calleeOf, IMPORT_TYPES, importsIn, keyName } from '../detectors/app/common.ts';
import { modelCallLines } from '../detectors/app/model-calls.ts';
import type { ParsedFile } from '../detectors/detector.ts';
import { clientExposed, secretLike } from '../detectors/env-vars.ts';
import { named, stringValue } from '../grammar/parsers.ts';
import { MAX_PER_FILE, type SecretSpan } from './common.ts';

export interface CodeHit {
  rule: SecurityRule;
  kind: 'risk' | 'safeguard';
  line: number;
  severity?: Severity;
  confidence?: Confidence;
  /** The written-out secret the hit points at (G-13): the excerpt writes the mask over it. */
  secret?: SecretSpan[];
}

export interface CodeScan {
  hits: CodeHit[];
  /** G-12: the first line that hashes passwords with a library made for it. */
  hashing?: number;
  /** G-12: lines that declare a stored password field. */
  passwordFields: number[];
}

/** Characters of a node's text looked at; a longer node is not read as text. */
const MAX_TEXT = 8192;

const cache = new WeakMap<ParsedFile, CodeScan>();

/** The file's scan, made once per parsed file. */
export function codeScan(file: ParsedFile): CodeScan {
  const known = cache.get(file);
  if (known) return known;
  const scan = file.root
    ? walk(file.root, file.lang === 'python', () => modelCallLines(file))
    : { hits: [], passwordFields: [] };
  cache.set(file, scan);
  return scan;
}

// --- Words ---------------------------------------------------------------------------------------

/** What an expression reads when it takes a value from the environment or the settings. */
const ENV_WORDS = ['environ', 'getenv', 'process.env', 'import.meta.env', 'deno.env', 'settings.', 'config(', 'env('];
/** Words of a SQL statement. */
const SQL_WORDS = ['select ', 'insert ', 'update ', 'delete ', ' from ', ' where ', 'drop ', 'create ', 'alter '];
/** What an expression holds when it is a model's answer (G-19). */
const MODEL_OUT = [
  'choices',
  'completion',
  'output_text',
  'content[0]',
  'generated_text',
  'llm',
  'message.content',
  'model_output',
  'ai_response',
  'airesponse',
];
/** What an expression holds when it comes from the person using the app (G-19). */
const USER_IN = ['request', 'req.', 'body', 'query', 'params', 'input', 'form', 'args', 'user'];
/** Packages of model providers (G-19). */
const MODEL_SDKS = new Set([
  'openai',
  '@anthropic-ai/sdk',
  'anthropic',
  '@google/generative-ai',
  '@google/genai',
  'google.generativeai',
  'google.genai',
  'groq-sdk',
  'groq',
  '@mistralai/mistralai',
  'mistralai',
  'cohere-ai',
  'cohere',
  'langchain_openai',
  'langchain_anthropic',
  '@langchain/openai',
  '@langchain/anthropic',
  'litellm',
]);
/** Libraries made to hash passwords (G-12). */
const HASH_MODULES = new Set([
  'bcrypt',
  'bcryptjs',
  'argon2',
  'argon2-cffi',
  '@node-rs/argon2',
  '@node-rs/bcrypt',
  'passlib',
  'passlib.context',
  'passlib.hash',
  'pwdlib',
  'scrypt',
  'werkzeug.security',
  'django.contrib.auth.hashers',
  'fastapi_users',
]);
const HASH_CALLS = new Set([
  'generate_password_hash',
  'make_password',
  'set_password',
  'hashpw',
  'pbkdf2_hmac',
  'pbkdf2Sync',
  'scryptSync',
]);
/** Base classes whose model hashes the password itself (Django's user models). */
const HASHING_BASES = ['AbstractUser', 'AbstractBaseUser'];
/** Field names that hold a stored password. */
const PASSWORD_FIELDS = new Set([
  'password',
  'passwd',
  'pwd',
  'password_hash',
  'hashed_password',
  'passwordHash',
  'hashedPassword',
  'pass_hash',
]);
/** Calls whose object argument declares a stored record's fields. */
const MODEL_CALLS = new Set(['Schema', 'model', 'define', 'pgTable', 'mysqlTable', 'sqliteTable', 'table', 'init']);
/** Base classes of a request or form schema, not a stored record. */
const NOT_STORED = ['BaseModel', 'Schema', 'Form', 'Serializer', 'TypedDict', 'Enum'];

/** Client-prefixed names whose values are made to be public (G-07). */
const PUBLIC_NAMES = ['PUBLISHABLE', 'ANON', 'FIREBASE_API_KEY', 'MAPS_API_KEY', 'SITE_KEY', 'MEASUREMENT_ID'];
export const clientSecret = (name: string): boolean =>
  clientExposed(name) && secretLike(name) && !PUBLIC_NAMES.some((w) => name.includes(w));

const SQL_EXEC_PY = new Set(['execute', 'executemany', 'executescript', 'raw', 'read_sql', 'read_sql_query', 'text']);
const SQL_EXEC_JS = new Set([
  'query',
  'execute',
  'raw',
  '$queryRawUnsafe',
  '$executeRawUnsafe',
  'queryRawUnsafe',
  'executeRawUnsafe',
  'unsafe',
  'exec',
  'prepare',
  'whereRaw',
  'havingRaw',
  'orderByRaw',
  'joinRaw',
  'selectRaw',
]);
const SQL_TAGS = new Set(['sql', '$queryRaw', '$executeRaw', 'queryRaw', 'executeRaw', 'SQL']);
const SUBPROCESS = new Set(['run', 'call', 'Popen', 'check_output', 'check_call']);

// --- Nodes ---------------------------------------------------------------------------------------

const textOf = (n: Node | null | undefined): string =>
  !n || n.endIndex - n.startIndex > MAX_TEXT ? '' : n.text.toLowerCase();
const has = (text: string, words: readonly string[]): boolean => words.some((w) => text.includes(w));
const lineOf = (n: Node): number => n.startPosition.row + 1;

/** Function kinds whose name says what the code in them is for. */
const NAMED_FUNCTIONS = new Set([
  'function_definition',
  'function_declaration',
  'method_definition',
  'generator_function_declaration',
]);
const UNNAMED_FUNCTIONS = new Set(['arrow_function', 'function_expression', 'function', 'lambda']);

/**
 * The name of the function a node is in, lowercase (hash_password, or the variable an arrow function
 * is given to); '' when none is found within a few steps up.
 */
function enclosingName(n: Node): string {
  let at: Node | null = n.parent;
  for (let i = 0; at && i < 64; i++, at = at.parent) {
    if (NAMED_FUNCTIONS.has(at.type)) return (at.childForFieldName('name')?.text ?? '').toLowerCase();
    if (UNNAMED_FUNCTIONS.has(at.type)) {
      const holder = at.parent;
      if (holder?.type === 'variable_declarator' || holder?.type === 'pair' || holder?.type === 'assignment')
        return textOf(
          holder.childForFieldName('name') ?? holder.childForFieldName('key') ?? holder.childForFieldName('left'),
        );
      return '';
    }
  }
  return '';
}

const isStringNode = (n: Node | null | undefined): boolean =>
  n?.type === 'string' || n?.type === 'template_string' || n?.type === 'concatenated_string';

/** A string written whole: no `{…}` or `${…}` in it. */
function isLiteral(n: Node | null | undefined): boolean {
  if (!n) return false;
  if (n.type === 'concatenated_string') return n.namedChildren.every((c) => isLiteral(c));
  return isStringNode(n) && stringValue(n) !== undefined;
}

/** A string built from parts: an f-string, a template with `${…}`, `+`, `%` or `.format(…)`. */
function isBuilt(n: Node | null | undefined, depth = 0): boolean {
  if (!n || depth > 8) return false;
  if (n.type === 'parenthesized_expression') return isBuilt(n.namedChildren[0], depth + 1);
  if (n.type === 'string' || n.type === 'template_string') return stringValue(n) === undefined;
  if (n.type === 'concatenated_string') return n.namedChildren.some((c) => isBuilt(c, depth + 1));
  if (n.type === 'binary_operator' || n.type === 'binary_expression') {
    const op = n.childForFieldName('operator')?.text;
    if (op !== '+' && op !== '%') return false;
    const l = n.childForFieldName('left');
    const r = n.childForFieldName('right');
    return isStringNode(l) || isStringNode(r) || isBuilt(l, depth + 1) || isBuilt(r, depth + 1);
  }
  if (n.type === 'call') {
    const fn = n.childForFieldName('function');
    return (
      fn?.type === 'attribute' &&
      fn.childForFieldName('attribute')?.text === 'format' &&
      isStringNode(fn.childForFieldName('object'))
    );
  }
  return false;
}

/** A call's positional arguments: Python keyword arguments and splats left out. */
function positional(call: Node): Node[] {
  const args = call.childForFieldName('arguments');
  if (!args || args.type === 'template_string') return [];
  const out: Node[] = [];
  for (const a of args.namedChildren) {
    if (!a || a.type === 'comment' || a.type === 'keyword_argument') continue;
    if (a.type === 'list_splat' || a.type === 'dictionary_splat' || a.type === 'spread_element') continue;
    out.push(a);
  }
  return out;
}

/** Python keyword arguments by name. */
function keywords(call: Node): Map<string, Node> {
  const out = new Map<string, Node>();
  for (const a of call.childForFieldName('arguments')?.namedChildren ?? []) {
    if (a?.type !== 'keyword_argument') continue;
    const k = a.childForFieldName('name')?.text;
    const v = a.childForFieldName('value');
    if (k && v && !out.has(k)) out.set(k, v);
  }
  return out;
}

/** The properties of an object literal (JS) or the string keys of a dict (Python). */
function props(obj: Node | null | undefined): Map<string, Node> {
  const out = new Map<string, Node>();
  if (!obj || (obj.type !== 'object' && obj.type !== 'dictionary')) return out;
  for (const p of obj.namedChildren) {
    if (p?.type === 'shorthand_property_identifier') {
      if (!out.has(p.text)) out.set(p.text, p);
      continue;
    }
    if (p?.type !== 'pair') continue;
    const k = keyName(p.childForFieldName('key'));
    const v = p.childForFieldName('value');
    if (k !== undefined && v && !out.has(k)) out.set(k, v);
  }
  return out;
}

const isTrue = (n: Node | null | undefined): boolean => n?.type === 'true';
const isFalse = (n: Node | null | undefined): boolean => n?.type === 'false';
const readsEnv = (n: Node | null | undefined): boolean => has(textOf(n), ENV_WORDS);
/** Words of a value read from the app's settings or named after its environment (`get_settings().key`, `APP_ENV`). */
const SETTINGS_WORDS = ['settings(', '_env', 'environment'];
/** A safeguard's value: read from the environment, or from settings that are (G-09, G-13); never decides a risk. */
const configured = (n: Node | null | undefined): boolean => readsEnv(n) || has(textOf(n), SETTINGS_WORDS);

/** Where a node stands in its file, as a secret's span; one that goes past its line runs to the line's end. */
const spanOf = (n: Node): SecretSpan => ({
  line: n.startPosition.row + 1,
  from: n.startPosition.column,
  to: n.endPosition.row === n.startPosition.row ? n.endPosition.column : Number.MAX_SAFE_INTEGER,
});

/**
 * A secret written in place, where it stands: a string, or the string a call takes
 * (`new TextEncoder().encode('…')`, `Buffer.from('…')`); none when the value is not written out.
 */
function secretSpans(n: Node | null | undefined): SecretSpan[] {
  if (!n) return [];
  if (isLiteral(n)) return (stringValue(n) ?? '').length > 0 ? [spanOf(n)] : [];
  if (n.type === 'call_expression' || n.type === 'new_expression' || n.type === 'call') {
    const args = positional(n);
    const arg = args[0];
    return args.length === 1 && arg && isLiteral(arg) && !readsEnv(n) ? [spanOf(arg)] : [];
  }
  return [];
}

/** The strings of a list (`['*']`), or of one string; undefined for anything else. */
function stringsOf(n: Node | null | undefined): string[] | undefined {
  if (!n) return undefined;
  if (isLiteral(n)) return [stringValue(n) ?? ''];
  if (n.type !== 'list' && n.type !== 'array' && n.type !== 'tuple') return undefined;
  const out: string[] = [];
  for (const c of n.namedChildren) {
    if (!c || c.type === 'comment') continue;
    if (!isLiteral(c)) return undefined;
    out.push(stringValue(c) ?? '');
  }
  return out;
}

// --- The walk ------------------------------------------------------------------------------------

/** `callLines`: the lines of the file's model calls, asked only when G-19 has a risk to place. */
function walk(root: Node, py: boolean, callLines: () => readonly number[]): CodeScan {
  const hits: CodeHit[] = [];
  const seen = new Map<string, CodeHit>();
  const perRule = new Map<string, number>();
  const add = (h: CodeHit) => {
    const key = `${h.rule}:${h.kind}:${h.line}`;
    const count = perRule.get(h.rule) ?? 0;
    const had = seen.get(key);
    if (had) {
      // Two secrets on one line are one finding, and the excerpt hides both.
      if (h.secret && h.secret.length > 0) had.secret = [...(had.secret ?? []), ...h.secret].slice(0, 16);
      return;
    }
    if (count >= MAX_PER_FILE) return;
    seen.set(key, h);
    perRule.set(h.rule, count + 1);
    hits.push(h);
  };
  /** A G-13 risk: a written-out secret (its spans) or a check turned off (none). */
  const signing = (line: number, secret: SecretSpan[]) =>
    add({
      rule: 'G-13',
      kind: 'risk',
      line,
      severity: 'critical',
      confidence: 'likely',
      ...(secret.length > 0 ? { secret } : {}),
    });
  const scan: CodeScan = { hits, passwordFields: [] };
  const imports: Node[] = [];
  const importTypes = new Set(IMPORT_TYPES[py ? 'python' : 'script']);
  /** Names a built SQL string was put in: `q = f"SELECT … {x}"`. */
  const builtSql = new Set<string>();
  let useClient = false;
  let browserSdk: number | undefined;
  let corsCredentials = false;
  const corsWide: number[] = [];

  // `'use client'` at the top of a JavaScript file: the file runs in the browser.
  if (!py) {
    const first = root.namedChildren.find((c) => c && c.type !== 'comment');
    const s = first?.type === 'expression_statement' ? first.namedChildren[0] : undefined;
    if (s?.type === 'string' && stringValue(s) === 'use client') useClient = true;
  }

  /** A model's answer run as code, SQL or a command: G-19 takes the line, G-05 and G-10 leave it. */
  const modelOutput = (n: Node | null | undefined, at: number): boolean => {
    if (!has(textOf(n), MODEL_OUT)) return false;
    add({ rule: 'G-19', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });
    return true;
  };

  const onSql = (call: Node, first: Node | undefined, rest: number) => {
    const at = lineOf(call);
    if (!first) return;
    if (modelOutput(first, at)) return;
    const built = isBuilt(first) && has(textOf(first), SQL_WORDS);
    const named = first.type === 'identifier' && builtSql.has(first.text);
    // `execute(text("… :id"), {"id": x})`: SQLAlchemy's `text` around a fixed statement.
    const wrapped = first.type === 'call' && textOf(first.childForFieldName('function')).endsWith('text');
    const fixed = isLiteral(first) || (wrapped && isLiteral(positional(first)[0]));
    if (built || named) add({ rule: 'G-05', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });
    else if (fixed && rest > 0 && has(textOf(first), SQL_WORDS)) add({ rule: 'G-05', kind: 'safeguard', line: at });
  };

  const dangerous = (call: Node, arg: Node | undefined) => {
    const at = lineOf(call);
    if (!arg || isLiteral(arg)) return;
    if (modelOutput(arg, at)) return;
    add({ rule: 'G-10', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });
  };

  /** CORS options: every origin (`*`, `true`), and whether credentials go with it (G-08). */
  const cors = (at: number, origin: Node | undefined, credentials: Node | undefined, absent: boolean) => {
    const list = stringsOf(origin);
    const wide = absent || isTrue(origin) || (list?.some((o) => o === '*') ?? false);
    if (wide) {
      const creds = isTrue(credentials);
      add({ rule: 'G-08', kind: 'risk', line: at, severity: creds ? 'high' : 'medium', confidence: 'likely' });
    } else if (list && list.length > 0) add({ rule: 'G-08', kind: 'safeguard', line: at });
  };

  /** JWT secrets and checks (G-13): a literal secret, verification turned off, the `none` algorithm. */
  const jwtCall = (call: Node, last: string) => {
    const at = lineOf(call);
    const args = positional(call);
    const kw = py ? keywords(call) : new Map<string, Node>();
    const secret = py ? (kw.get('key') ?? args[1]) : last === 'sign' && args.length === 1 ? args[0] : args[1];
    const opts = py ? undefined : args.find((a, i) => i >= 1 && a.type === 'object');
    const algos = py ? kw.get('algorithms') : props(opts).get('algorithms');
    const off =
      (py && isFalse(kw.get('verify'))) ||
      // PyJWT `options={"verify_signature": False}`: that key's own value, not any `False` in the dict.
      (py && isFalse(props(kw.get('options')).get('verify_signature'))) ||
      (stringsOf(algos)?.some((a) => a.toLowerCase() === 'none') ?? false);
    const spans = secretSpans(secret);
    if (off || spans.length > 0) signing(at, spans);
    else if (configured(secret)) add({ rule: 'G-13', kind: 'safeguard', line: at });
  };

  const onCall = (call: Node) => {
    const c = calleeOf(call, py);
    if (!c) return;
    const names = c.root !== undefined ? [c.root, ...c.names] : c.names;
    const last = names.at(-1) ?? '';
    const full = names.join('.');
    const at = lineOf(call);
    const args = positional(call);
    const kw = py ? keywords(call) : new Map<string, Node>();
    const opts = py ? undefined : args.find((a) => a.type === 'object');
    const bound = c.root !== undefined ? bindings.get(c.root) : undefined;
    const module = bound?.module ?? '';

    // G-05: a statement run as built text.
    if (py ? SQL_EXEC_PY.has(last) && (last !== 'text' || isBuilt(args[0])) : SQL_EXEC_JS.has(last))
      onSql(call, args[0], args.length - 1);
    const tagged = call.childForFieldName('arguments');
    if (!py && tagged?.type === 'template_string' && SQL_TAGS.has(last))
      add({ rule: 'G-05', kind: 'safeguard', line: at });

    // G-10: code or a shell command run from a value.
    if (py) {
      if (names.length === 1 && (last === 'eval' || last === 'exec')) dangerous(call, args[0]);
      else if (
        ['pickle', 'cPickle', 'dill', 'marshal'].includes(names[0] ?? '') &&
        (last === 'loads' || last === 'load')
      )
        add({ rule: 'G-10', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });
      else if (names[0] === 'yaml' && (last === 'load' || last === 'load_all' || last === 'unsafe_load')) {
        const loader = textOf(kw.get('Loader') ?? args[1]);
        if (last === 'unsafe_load' || !(loader.includes('safeloader') || loader.includes('baseloader')))
          add({ rule: 'G-10', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });
      } else if (names[0] === 'subprocess' && SUBPROCESS.has(last) && isTrue(kw.get('shell'))) dangerous(call, args[0]);
      else if (
        full === 'subprocess.getoutput' ||
        full === 'subprocess.getstatusoutput' ||
        full === 'os.system' ||
        full === 'os.popen'
      )
        dangerous(call, args[0]);
    } else {
      const cp = module === 'child_process' || module === 'node:child_process';
      if (names.length === 1 && last === 'eval') dangerous(call, args[0]);
      else if (names.length === 1 && last === 'Function') dangerous(call, args.at(-1));
      else if ((last === 'exec' || last === 'execSync') && (cp || names[0] === 'child_process')) {
        const a = args[0];
        if (a && (isBuilt(a) || a.type === 'identifier' || a.type === 'member_expression')) dangerous(call, a);
      } else if ((last === 'spawn' || last === 'spawnSync') && cp && isTrue(props(args.at(-1)).get('shell')))
        dangerous(call, args[0]);
      else if (
        ['runInNewContext', 'runInThisContext', 'runInContext'].includes(last) &&
        (names[0] === 'vm' || module === 'vm' || module === 'node:vm')
      )
        dangerous(call, args[0]);
    }

    // G-08: who may call from another site.
    if (py && last === 'add_middleware' && textOf(args[0]).includes('corsmiddleware')) {
      const regex = stringValue(kw.get('allow_origin_regex'));
      const origin = kw.get('allow_origins');
      if (regex === '.*' || regex === '.+') cors(at, undefined, kw.get('allow_credentials'), true);
      else if (origin) cors(at, origin, kw.get('allow_credentials'), false);
    } else if (py && last === 'CORS') {
      const origin = kw.get('origins');
      const resources = kw.get('resources');
      if (resources) {
        if (textOf(resources).includes('"*"') || textOf(resources).includes("'*'"))
          cors(at, undefined, kw.get('supports_credentials'), true);
      } else cors(at, origin, kw.get('supports_credentials'), origin === undefined);
    } else if (!py && last === 'cors' && names.length <= 2) {
      const o = props(args[0]);
      cors(
        at,
        o.get('origin'),
        o.get('credentials'),
        args.length === 0 || (args[0]?.type === 'object' && !o.has('origin')),
      );
    } else if (!py && last === 'register' && textOf(args[0]).includes('cors')) {
      const o = props(args[1]);
      if (o.has('origin')) cors(at, o.get('origin'), o.get('credentials'), false);
    } else if (!py && ['setHeader', 'header', 'set', 'append'].includes(last)) {
      if ((stringValue(args[0]) ?? '').toLowerCase() === 'access-control-allow-origin' && stringValue(args[1]) === '*')
        add({ rule: 'G-08', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
    }

    // G-09: the app run with its debugger on.
    if (py && (last === 'run' || ['FastAPI', 'Flask', 'Starlette'].includes(last))) {
      const d = kw.get('debug');
      if (isTrue(d)) add({ rule: 'G-09', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
      else if (d && configured(d)) add({ rule: 'G-09', kind: 'safeguard', line: at });
    }

    // G-11: HTML written from a value.
    if (py && (last === 'Markup' || last === 'mark_safe') && args[0] && !isLiteral(args[0]))
      add({ rule: 'G-11', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
    if (!py && last === 'insertAdjacentHTML' && args[1] && !isLiteral(args[1]))
      add({ rule: 'G-11', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
    if (!py && full === 'document.write' && args[0] && !isLiteral(args[0]))
      add({ rule: 'G-11', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });

    // G-13: tokens signed or checked.
    const jwtModule = module === 'jsonwebtoken' || module === 'jose' || module === 'jwt' || module.startsWith('jose.');
    if (py && (names[0] === 'jwt' || names[0] === 'jose') && (last === 'encode' || last === 'decode'))
      jwtCall(call, last);
    else if (!py && (last === 'sign' || last === 'verify') && (names[0] === 'jwt' || jwtModule)) jwtCall(call, last);
    else if (!py && last === 'jwtVerify') jwtCall(call, 'verify');
    else if (
      !py &&
      last === 'sign' &&
      textOf(call.childForFieldName('function')).includes('signjwt') &&
      args.length === 1
    ) {
      const spans = secretSpans(args[0]);
      if (spans.length > 0) signing(at, spans);
      else if (configured(args[0])) add({ rule: 'G-13', kind: 'safeguard', line: at });
    } else if (!py && full.toLowerCase().includes('jwt') && opts) {
      const o = props(opts);
      const secret = o.get('secret') ?? o.get('secretOrKey') ?? o.get('jwtSecret');
      const spans = secretSpans(secret);
      if (spans.length > 0) signing(lineOf(secret ?? call), spans);
      else if (secret && configured(secret)) add({ rule: 'G-13', kind: 'safeguard', line: lineOf(secret) });
    }

    // G-18: certificates not checked; cookies without their flags.
    if (py && isFalse(kw.get('verify')) && !(names[0] === 'jwt' || names[0] === 'jose'))
      add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
    if (py && full === 'ssl._create_unverified_context')
      add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
    if (py && last === 'set_cookie' && !(isTrue(kw.get('httponly')) && isTrue(kw.get('secure'))))
      add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'unsure' });
    const nextCookie = last === 'set' && textOf(call.childForFieldName('function')).startsWith('cookies()');
    if (!py && (last === 'cookie' || nextCookie) && args.length >= 2) {
      const o = props(args.find((a, i) => i >= 2 && a.type === 'object'));
      if (!(isTrue(o.get('httpOnly')) && isTrue(o.get('secure'))))
        add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'unsure' });
    }

    // G-12: a password hashed with a library made for it, or with a fast digest.
    if (
      HASH_CALLS.has(last) ||
      (HASH_MODULES.has(module) && (last === 'hash' || last === 'hashSync' || last === 'hashpw'))
    )
      scan.hashing ??= at;
    const digest = last === 'createHash' ? (stringValue(args[0]) ?? '') : last;
    // A password goes in: the call names it, or the function it is in does (`def hash_password`).
    if ((digest === 'md5' || digest === 'sha1') && has(`${textOf(call)} ${enclosingName(call)}`, ['pass', 'pwd']))
      add({ rule: 'G-12', kind: 'risk', line: at, severity: 'high', confidence: 'likely' });

    // G-12: a record's password field (`new Schema({ password: String })`, `pgTable('users', { password: … })`).
    if (!py && MODEL_CALLS.has(last)) {
      for (const a of args)
        for (const [k, v] of props(a)) if (PASSWORD_FIELDS.has(k)) scan.passwordFields.push(lineOf(v));
    }

    // G-19: what reaches a model as its instructions.
    const system = py ? kw.get('system') : props(opts).get('system');
    if (
      system &&
      isBuilt(system) &&
      has(textOf(system), USER_IN) &&
      has(full.toLowerCase(), ['messages', 'create', 'generate', 'chat'])
    )
      add({ rule: 'G-19', kind: 'risk', line: lineOf(system), severity: 'high', confidence: 'likely' });
  };

  /** `{ role: 'system', content: f"… {request…}" }`: the person's words in the model's instructions (G-19). */
  const onObject = (n: Node) => {
    const p = props(n);
    const role = stringValue(p.get('role'));
    const content = p.get('content');
    if (role === 'system' && content && isBuilt(content) && has(textOf(content), USER_IN))
      add({ rule: 'G-19', kind: 'risk', line: lineOf(content), severity: 'high', confidence: 'likely' });
    if (py) return;
    // G-18 and G-19: options that turn a check off or let a model key run in the page.
    for (const [k, v] of p) {
      const at = lineOf(v);
      if ((k === 'rejectUnauthorized' || k === 'strictSSL') && isFalse(v))
        add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
      else if ((k === 'httpOnly' || k === 'secure') && isFalse(v))
        add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
      else if (k === 'dangerouslyAllowBrowser' && isTrue(v)) browserSdk ??= at;
      else if (k === 'productionBrowserSourceMaps' || k === 'sourcemap') {
        // G-09: source maps published with the production build.
        if (isTrue(v) || stringValue(v) === 'inline')
          add({ rule: 'G-09', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
        else if (configured(v)) add({ rule: 'G-09', kind: 'safeguard', line: at });
      }
    }
    // G-08: `{ key: 'Access-Control-Allow-Origin', value: '*' }` in a headers list.
    if (
      (stringValue(p.get('key')) ?? '').toLowerCase() === 'access-control-allow-origin' &&
      stringValue(p.get('value')) === '*'
    )
      add({ rule: 'G-08', kind: 'risk', line: lineOf(n), severity: 'medium', confidence: 'likely' });
  };

  /** Python assignments: settings (`DEBUG = True`), JWT secrets, built SQL, cookie flags. */
  const onPyAssign = (n: Node) => {
    const left = n.childForFieldName('left');
    const right = n.childForFieldName('right');
    if (!left || !right) return;
    const at = lineOf(n);
    const name =
      left.type === 'identifier'
        ? left.text
        : left.type === 'attribute'
          ? (left.childForFieldName('attribute')?.text ?? '')
          : '';
    const key = left.type === 'subscript' ? (stringValue(left.childForFieldName('subscript')) ?? '') : '';
    const setting = name || key;
    if (isBuilt(right) && has(textOf(right), SQL_WORDS) && left.type === 'identifier') builtSql.add(left.text);
    if (setting === 'DEBUG' || setting === 'debug') {
      if (isTrue(right)) add({ rule: 'G-09', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
      else if (configured(right)) add({ rule: 'G-09', kind: 'safeguard', line: at });
    }
    if (setting === 'CORS_ALLOW_ALL_ORIGINS' || setting === 'CORS_ORIGIN_ALLOW_ALL') {
      if (isTrue(right)) corsWide.push(at);
    } else if (setting === 'CORS_ALLOW_CREDENTIALS' && isTrue(right)) corsCredentials = true;
    else if (
      setting === 'CORS_ALLOWED_ORIGINS' &&
      (stringsOf(right)?.length ?? 0) > 0 &&
      !stringsOf(right)?.includes('*')
    )
      add({ rule: 'G-08', kind: 'safeguard', line: at });
    const upper = setting.toUpperCase();
    if (upper.includes('JWT') && (upper.includes('SECRET') || upper.includes('KEY'))) {
      const spans = secretSpans(right);
      if (spans.length > 0) signing(at, spans);
      else if (configured(right)) add({ rule: 'G-13', kind: 'safeguard', line: at });
    }
    if (['SESSION_COOKIE_SECURE', 'CSRF_COOKIE_SECURE', 'SESSION_COOKIE_HTTPONLY'].includes(setting) && isFalse(right))
      add({ rule: 'G-18', kind: 'risk', line: at, severity: 'medium', confidence: 'likely' });
  };

  /** A Python class: a stored record's password field, or a user model that hashes it (G-12). */
  const onPyClass = (n: Node) => {
    const bases = textOf(n.childForFieldName('superclasses'));
    if (bases === '') return;
    if (HASHING_BASES.some((b) => bases.includes(b.toLowerCase()))) scan.hashing ??= lineOf(n);
    if (NOT_STORED.some((b) => bases.includes(b.toLowerCase()))) return;
    for (const st of n.childForFieldName('body')?.namedChildren ?? []) {
      const a = st?.type === 'expression_statement' ? st.namedChildren[0] : undefined;
      const left = a?.type === 'assignment' ? a.childForFieldName('left') : undefined;
      if (left?.type === 'identifier' && PASSWORD_FIELDS.has(left.text) && a) scan.passwordFields.push(lineOf(a));
    }
  };

  // Imports first: the calls below are read against them.
  for (const n of named(root)) if (importTypes.has(n.type)) imports.push(n);
  const sites = importsIn(imports, py);
  const bindings = bindingsOf(sites);
  let sdkLine: number | undefined;
  const under = (set: ReadonlySet<string>, m: string): boolean =>
    set.has(m) || set.has(m.slice(0, Math.max(0, m.indexOf('.'))));
  for (const s of sites) {
    if (s.typeOnly) continue;
    if (under(HASH_MODULES, s.module)) scan.hashing ??= s.line;
    if (under(MODEL_SDKS, s.module) || (py && MODEL_SDKS.has(s.module.split('.', 2).join('.')))) sdkLine ??= s.line;
  }

  for (const n of named(root)) {
    switch (n.type) {
      case 'call':
      case 'call_expression':
      case 'new_expression':
        onCall(n);
        break;
      case 'object':
      case 'dictionary':
        onObject(n);
        break;
      case 'assignment':
        if (py) onPyAssign(n);
        break;
      case 'class_definition':
        if (py) onPyClass(n);
        break;
      case 'variable_declarator': {
        const name = n.childForFieldName('name');
        const value = n.childForFieldName('value');
        if (name?.type === 'identifier' && isBuilt(value) && has(textOf(value), SQL_WORDS)) builtSql.add(name.text);
        break;
      }
      case 'assignment_expression': {
        // G-11 `el.innerHTML = value`; G-18 `process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0'`.
        const left = n.childForFieldName('left');
        const right = n.childForFieldName('right');
        const prop = left?.type === 'member_expression' ? left.childForFieldName('property')?.text : undefined;
        if ((prop === 'innerHTML' || prop === 'outerHTML') && right && !isLiteral(right))
          add({ rule: 'G-11', kind: 'risk', line: lineOf(n), severity: 'medium', confidence: 'likely' });
        if (prop === 'NODE_TLS_REJECT_UNAUTHORIZED' && stringValue(right) === '0')
          add({ rule: 'G-18', kind: 'risk', line: lineOf(n), severity: 'medium', confidence: 'likely' });
        break;
      }
      case 'jsx_attribute': {
        const name = n.namedChildren[0];
        if (name?.text === 'dangerouslySetInnerHTML' && !has(textOf(n), ['sanitize', 'purify', 'xss(']))
          add({ rule: 'G-11', kind: 'risk', line: lineOf(n), severity: 'medium', confidence: 'likely' });
        break;
      }
      case 'member_expression': {
        // G-07: `process.env.NEXT_PUBLIC_API_SECRET`: a secret's name the bundler copies into the page.
        const obj = n.childForFieldName('object');
        const prop = n.childForFieldName('property')?.text ?? '';
        const via = obj?.type === 'member_expression' ? obj.text : '';
        if ((via === 'process.env' || via === 'import.meta.env') && clientSecret(prop))
          add({ rule: 'G-07', kind: 'risk', line: lineOf(n), severity: 'critical', confidence: 'likely' });
        break;
      }
      case 'public_field_definition':
      case 'field_definition': {
        // G-12: `@Column() password: string` in an entity class.
        const name = n.childForFieldName('name')?.text ?? n.childForFieldName('property')?.text ?? '';
        if (PASSWORD_FIELDS.has(name) && n.namedChildren.some((c) => c?.type === 'decorator'))
          scan.passwordFields.push(lineOf(n));
        break;
      }
      default:
        break;
    }
  }

  // G-08 from Django settings: every origin allowed, with credentials or not.
  for (const at of corsWide)
    add({ rule: 'G-08', kind: 'risk', line: at, severity: corsCredentials ? 'high' : 'medium', confidence: 'likely' });

  // G-19: a model's SDK in a file that runs in the browser, else on the server.
  const g07 = new Set(hits.filter((h) => h.rule === 'G-07').map((h) => h.line));
  const clientAt = browserSdk ?? (useClient ? sdkLine : undefined);
  // Decision 0025: the risk is the model call made in the page, so it points at that call when the
  // file makes one; else at what says it runs there (the browser flag, the SDK in a client file).
  const callAt = clientAt === undefined ? undefined : (callLines().find((l) => !g07.has(l)) ?? clientAt);
  if (callAt !== undefined && !g07.has(callAt))
    add({ rule: 'G-19', kind: 'risk', line: callAt, severity: 'high', confidence: 'likely' });
  else if (sdkLine !== undefined && !useClient && browserSdk === undefined)
    add({ rule: 'G-19', kind: 'safeguard', line: sdkLine });
  return scan;
}
