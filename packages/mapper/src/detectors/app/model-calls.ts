// D-13 · Model calls and prompt files (docs/10 §7, §8.3). A call into a model SDK becomes a
// `model-call` item on the line it is made; a call through a framework (LangChain, LlamaIndex) is
// `likely`, since the framework decides what reaches the model, and a file that only imports one
// gets one `likely` item at the import. A call whose client comes from another file is kept only
// when that file, or else the project, imports an SDK with that method. Prompt files are found by
// folder (`prompts/`, `istemler/`), by name (`*.prompt.*`, `prompts.py`) and by a `system` key,
// and joined to the calls that name them, or else to the calls of the same folder.
import { type Confidence, type MapEdge, type MapNode, redactClip, withoutControls } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import { stringValue } from '../../grammar/parsers.ts';
import { joinRel } from '../../graph/resolve.ts';
import { isAsset, isBinaryByName } from '../../scan/languages.ts';
import { baseOf, dirOf } from '../../scan/manifests.ts';
import type { Detector, Finding, ParsedFile } from '../detector.ts';
import {
  bindingsOf,
  byText,
  type Callee,
  calleeOf,
  carried,
  carrier,
  endsWith,
  IMPORT_TYPES,
  type ImportSite,
  importsIn,
  isCode,
  Lines,
  lineOf,
  mentions,
  namedArgs,
  nodesOf,
  stringConstants,
  stringOf,
} from './common.ts';
import { isTestFile } from './tests.ts';

const ID = 'D-13';

interface Provider {
  id: string;
  /** npm packages; `@scope/*` takes the whole scope. A subpath (`openai/resources`) counts. */
  npm: readonly string[];
  /** Python modules; their submodules count, and `name_*` takes every module that starts so. */
  py: readonly string[];
  /** Method name paths matched at the end of a call on any receiver, in a file that imports the SDK. */
  methods: readonly string[];
  /** Name paths that an import of the SDK reaches: `generateText`, `litellm.completion`. */
  functions: readonly string[];
  /** A framework: what reaches the model is its choice, so its calls are `likely`. */
  framework?: boolean;
}

const PROVIDERS: readonly Provider[] = [
  {
    id: 'anthropic',
    npm: [
      '@anthropic-ai/sdk',
      '@anthropic-ai/bedrock-sdk',
      '@anthropic-ai/vertex-sdk',
      '@anthropic-ai/claude-agent-sdk',
      '@anthropic-ai/claude-code',
    ],
    py: ['anthropic', 'claude_agent_sdk', 'claude_code_sdk'],
    methods: ['messages.create', 'messages.stream', 'messages.parse'],
    functions: ['query'],
  },
  {
    id: 'openai',
    npm: ['openai'],
    py: ['openai'],
    methods: [
      'chat.completions.create',
      'chat.completions.parse',
      'chat.completions.stream',
      'responses.create',
      'responses.stream',
      'responses.parse',
      'embeddings.create',
      'images.generate',
    ],
    functions: [],
  },
  {
    id: 'google',
    npm: ['@google/genai', '@google/generative-ai', '@google-cloud/vertexai'],
    py: ['google.genai', 'google.generativeai', 'vertexai'],
    methods: [
      'generate_content',
      'generate_content_stream',
      'generate_content_async',
      'generateContent',
      'generateContentStream',
      'embed_content',
      'embedContent',
    ],
    functions: [],
  },
  {
    id: 'mistral',
    npm: ['@mistralai/mistralai'],
    py: ['mistralai'],
    methods: ['chat.complete', 'chat.complete_async', 'chat.stream', 'chat.stream_async', 'fim.complete'],
    functions: [],
  },
  {
    id: 'cohere',
    npm: ['cohere-ai'],
    py: ['cohere'],
    methods: ['chat', 'chat_stream', 'chatStream', 'generate', 'embed', 'rerank'],
    functions: [],
  },
  { id: 'groq', npm: ['groq-sdk'], py: ['groq'], methods: ['chat.completions.create'], functions: [] },
  {
    id: 'ollama',
    npm: ['ollama'],
    py: ['ollama'],
    methods: ['chat', 'generate', 'embed'],
    functions: ['chat', 'generate', 'embed', 'embeddings'],
  },
  {
    id: 'litellm',
    npm: [],
    py: ['litellm'],
    methods: [],
    functions: ['completion', 'acompletion', 'embedding', 'aembedding', 'text_completion'],
  },
  {
    id: 'vercel-ai',
    npm: ['ai'],
    py: [],
    methods: [],
    functions: ['generateText', 'streamText', 'generateObject', 'streamObject', 'embed', 'embedMany'],
  },
  {
    id: 'langchain',
    npm: ['langchain', '@langchain/*'],
    py: ['langchain', 'langchain_*', 'langgraph'],
    methods: ['invoke', 'ainvoke', 'stream', 'astream', 'batch', 'abatch'],
    functions: [],
    framework: true,
  },
  {
    id: 'llamaindex',
    npm: ['llamaindex', '@llamaindex/*'],
    py: ['llama_index'],
    methods: ['query', 'aquery', 'chat', 'achat', 'complete', 'acomplete', 'stream_chat', 'astream_chat'],
    functions: [],
    framework: true,
  },
];

const METHOD_PARTS = new Map(PROVIDERS.map((p) => [p.id, p.methods.map((m) => m.split('.'))]));

/** Method paths only an SDK has, matched in a file whose client comes from elsewhere (with a `model`). */
const DISTINCT: ReadonlyArray<{ parts: string[]; providers: string[] }> = (() => {
  const byPath = new Map<string, string[]>();
  for (const p of PROVIDERS) {
    if (p.framework) continue;
    for (const m of p.methods) {
      if (!m.includes('.') && !/content/i.test(m)) continue;
      byPath.set(m, [...(byPath.get(m) ?? []), p.id]);
    }
  }
  return [...byPath].map(([m, providers]) => ({ parts: m.split('.'), providers }));
})();

/** Words a file holds before its tree is walked: an SDK's name or a method only an SDK has. */
const NEEDLES = [
  'anthropic',
  'claude_agent_sdk',
  'claude_code_sdk',
  'openai',
  'genai',
  'generativeai',
  'generative-ai',
  'vertexai',
  "'ai'",
  '"ai"',
  "'ai/",
  '"ai/',
  'langchain',
  'langgraph',
  'llamaindex',
  'llama_index',
  'litellm',
  'ollama',
  'mistral',
  'cohere',
  'groq',
  'messages.create',
  'messages.stream',
  'completions.',
  'responses.',
  'generate_content',
  'generateContent',
  'chat.complete',
];

interface Sdk {
  provider: Provider;
  /** The package as it is installed: `@anthropic-ai/sdk`, `google.genai`, `langchain_openai`. */
  sdk: string;
}

function npmSdk(spec: string): Sdk | undefined {
  for (const p of PROVIDERS)
    for (const e of p.npm) {
      if (e.endsWith('/*')) {
        const scope = e.slice(0, -1);
        if (!spec.startsWith(scope) || spec.length === scope.length) continue;
        const end = spec.indexOf('/', scope.length);
        return { provider: p, sdk: end < 0 ? spec : spec.slice(0, end) };
      }
      if (spec === e || spec.startsWith(`${e}/`)) return { provider: p, sdk: e };
    }
  return undefined;
}

function pySdk(module: string): Sdk | undefined {
  for (const p of PROVIDERS)
    for (const e of p.py) {
      if (e.endsWith('*')) {
        const head = e.slice(0, -1);
        if (!module.startsWith(head) || module.length === head.length) continue;
        const end = module.indexOf('.');
        return { provider: p, sdk: end < 0 ? module : module.slice(0, end) };
      }
      if (module === e || module.startsWith(`${e}.`)) return { provider: p, sdk: e };
    }
  return undefined;
}

/** The SDK an import brings; in `from google import genai` the imported names may be modules. */
function sdkOfSite(site: ImportSite, python: boolean): Sdk | undefined {
  if (!python) return npmSdk(site.module);
  if (site.module.startsWith('.')) return undefined;
  const own = pySdk(site.module);
  if (own) return own;
  for (const n of site.names) {
    const sub = pySdk(`${site.module}.${n}`);
    if (sub) return sub;
  }
  return undefined;
}

type Bindings = ReturnType<typeof bindingsOf>;

/** The SDK and the name path inside it that a call's callee reaches through an import. */
function throughImport(callee: Callee, bindings: Bindings, python: boolean): { sdk: Sdk; path: string[] } | undefined {
  const b = callee.root === undefined ? undefined : bindings.get(callee.root);
  if (!b) return undefined;
  const path = b.member ? [b.member, ...callee.names] : callee.names;
  if (!python) {
    const sdk = npmSdk(b.module);
    return sdk ? { sdk, path } : undefined;
  }
  if (b.module.startsWith('.')) return undefined;
  const sdk = pySdk(b.module);
  if (sdk) return { sdk, path };
  const sub = b.member ? pySdk(`${b.module}.${b.member}`) : undefined;
  return sub ? { sdk: sub, path: callee.names } : undefined;
}

interface Hit {
  sdk: Sdk;
  call: string;
  confidence: Confidence;
}

function matchCall(callee: Callee, bindings: Bindings, imported: readonly Sdk[], python: boolean): Hit | undefined {
  const via = throughImport(callee, bindings, python);
  if (via?.sdk.provider.functions.includes(via.path.join('.'))) {
    const confidence = via.sdk.provider.framework ? 'likely' : 'certain';
    return { sdk: via.sdk, call: via.path.join('.'), confidence };
  }
  if (callee.names.length === 0) return undefined;
  for (const sdk of imported) {
    let best: string[] | undefined;
    for (const parts of METHOD_PARTS.get(sdk.provider.id) ?? [])
      if (endsWith(callee.names, parts) && (!best || parts.length > best.length)) best = parts;
    if (!best) continue;
    // A one-word method (`chat`, `generate`) could belong to anything the file holds.
    const sure = !sdk.provider.framework && (best.length > 1 || /content/i.test(best[0] ?? ''));
    return { sdk, call: best.join('.'), confidence: sure ? 'certain' : 'likely' };
  }
  return undefined;
}

// --- Model names -----------------------------------------------------------------------------

const MODEL_NAME = /^(?:claude|gpt|gemini)-[A-Za-z0-9][A-Za-z0-9._:@-]{0,80}$/;

/** A model's name as code writes it: `claude-…`, `gpt-…`, `gemini-…`, also behind `vendor/` or a Bedrock prefix. */
export function isModelName(value: string): boolean {
  if (value.length > 120) return false;
  let s = value.slice(value.lastIndexOf('/') + 1);
  const bedrock = s.indexOf('anthropic.');
  if (bedrock >= 0) s = s.slice(bedrock + 'anthropic.'.length);
  return MODEL_NAME.test(s);
}

const clipValue = (s: string): string => redactClip(withoutControls(s).trim(), 120);

/**
 * A package or provider name taken from an import (`@ai-sdk/<x>`, a `@scope/*` package): such a name
 * never holds a space, a line end or a format character, so all of them go, then as `clipValue`.
 */
const nameValue = (s: string): string => clipValue(s.replace(/[\s\p{Cf}]/gu, ''));

/** A string that names a package rather than a model: an import's source, `require('gpt-tokenizer')`. */
function isModuleName(n: Node, python: boolean): boolean {
  if (python) return false;
  const p = n.parent;
  if (p?.type === 'import_statement' || p?.type === 'export_statement') return true;
  const call = p?.type === 'arguments' ? p.parent : null;
  const fn = call?.type === 'call_expression' ? call.childForFieldName('function') : null;
  return fn?.type === 'import' || (fn?.type === 'identifier' && fn.text === 'require');
}

// --- One file --------------------------------------------------------------------------------

interface CallRec {
  line: number;
  excerpt: string;
  provider: string;
  sdk: string;
  call: string;
  confidence: Confidence;
  model?: string;
  streaming?: true;
  tools?: true;
}

/** A call with an SDK's method path whose client the file does not import. */
interface Candidate extends Omit<CallRec, 'provider' | 'sdk' | 'confidence'> {
  providers: string[];
  /** The import the receiver's first name comes from. */
  via?: { module: string; member: string };
}

interface SdkRec {
  provider: string;
  sdk: string;
  line: number;
  excerpt: string;
  framework: boolean;
  typeOnly: boolean;
}

/** A name in the file that may be a prompt file: an import or a path in a string. */
interface Ref {
  path: string;
  /** The path is the whole project path; otherwise it may be the end of one. */
  exact: boolean;
  /** Compare without the extension: an import names a module, not a file. */
  stem: boolean;
  line: number;
  excerpt: string;
}

interface PromptRec {
  line: number;
  excerpt: string;
  reason: 'folder' | 'name' | 'system-key';
  format: string;
  confidence: Confidence;
}

interface ModelScan {
  calls: CallRec[];
  candidates: Candidate[];
  sdks: SdkRec[];
  models: string[];
  refs: Ref[];
  prompt?: PromptRec;
}

const PY_TYPES = new Set([...IMPORT_TYPES.python, 'call', 'string']);
const JS_TYPES = new Set([...IMPORT_TYPES.script, 'string', 'template_string']);

const MAX_MODELS = 20;
const MAX_REFS = 50;

/** File endings of text a program reads as a prompt. */
const PROMPT_EXTS = [
  '.md',
  '.txt',
  '.yaml',
  '.yml',
  '.json',
  '.j2',
  '.jinja',
  '.jinja2',
  '.hbs',
  '.mustache',
  '.tmpl',
  '.prompt',
  '.prompty',
  '.xml',
  '.toml',
  '.liquid',
];

/** A string that names a text file, as a path relative to somewhere: `prompts/system.md`. */
function pathRef(value: string): string | undefined {
  if (value.length > 300 || value.includes('\n')) return undefined;
  const lower = value.toLowerCase();
  if (!PROMPT_EXTS.some((e) => lower.endsWith(e) && lower.length > e.length)) return undefined;
  let s = value.replaceAll('\\', '/');
  for (;;) {
    if (s.startsWith('./')) s = s.slice(2);
    else if (s.startsWith('../')) s = s.slice(3);
    else if (s.startsWith('/')) s = s.slice(1);
    else break;
  }
  return s === '' || s.includes('://') ? undefined : s;
}

/** A Python module as a path: relative ones from the file's folder, absolute ones as a path end. */
function pyModulePath(module: string, rel: string): { path: string; exact: boolean } | undefined {
  let dots = 0;
  while (dots < module.length && module[dots] === '.') dots++;
  const rest = module.slice(dots).split('.').filter(Boolean).join('/');
  if (dots === 0) return rest ? { path: rest, exact: false } : undefined;
  let dir = dirOf(rel);
  for (let k = 1; k < dots; k++) dir = dirOf(dir);
  const path = dir && rest ? `${dir}/${rest}` : dir || rest;
  return { path, exact: true };
}

const isRelative = (spec: string): boolean => spec.startsWith('./') || spec.startsWith('../');

/** A module an import can name without its extension: Python, JavaScript, TypeScript. */
const CODE_FILE = /\.(?:py|[cm]?[jt]sx?)$/;

/** What an import names for a module path: no code extension, no closing `/index` or `/__init__`. */
function moduleStem(path: string): string {
  let s = path.replace(CODE_FILE, '');
  for (const tail of ['/index', '/__init__']) if (s.endsWith(tail)) s = s.slice(0, -tail.length);
  return s;
}

/** A JavaScript module as a path: relative ones resolved, `@/` and `~/` aliases as a path end. */
function jsModulePath(spec: string, rel: string): { path: string; exact: boolean } | undefined {
  const clean = spec.split('?')[0] ?? spec;
  if (isRelative(clean)) {
    const path = joinRel(dirOf(rel), clean);
    return path ? { path, exact: true } : undefined;
  }
  if (clean.startsWith('@/') || clean.startsWith('~/')) return { path: clean.slice(2), exact: false };
  return undefined;
}

function refsOf(sites: readonly ImportSite[], python: boolean, rel: string, lines: Lines): Ref[] {
  const out: Ref[] = [];
  const add = (target: { path: string; exact: boolean } | undefined, line: number, stem: boolean) => {
    if (target && target.path !== '' && out.length < MAX_REFS)
      out.push({ ...target, stem, line, excerpt: lines.evidence(rel, line).excerpt });
  };
  for (const s of sites) {
    if (!python) {
      const target = jsModulePath(s.module, rel);
      if (!target) continue;
      // `./prompts/system.md?raw` names a file; `./prompts/system` a module.
      const text = pathRef(target.path) !== undefined;
      add(text ? target : { ...target, path: moduleStem(target.path) }, s.line, !text);
      continue;
    }
    const base = pyModulePath(s.module, rel);
    add(base, s.line, true);
    for (const n of s.names) add(base ? { ...base, path: `${base.path}/${n}` } : undefined, s.line, true);
  }
  return out;
}

/** The lines of the model calls a file makes, first first: G-19 points at the call (decision 0025). */
export function modelCallLines(file: ParsedFile): number[] {
  const scan = scanCode(file, new Lines(file.text));
  return (scan?.calls ?? []).map((c) => c.line).sort((a, b) => a - b);
}

function scanCode(file: ParsedFile, lines: Lines): Omit<ModelScan, 'prompt'> | undefined {
  const root = file.root;
  if (!root) return undefined;
  const python = file.lang === 'python';
  const nodes = nodesOf(root, python ? PY_TYPES : JS_TYPES);
  const sites = importsIn(nodes, python);
  const bindings = bindingsOf(sites);
  const sdks: SdkRec[] = [];
  const imported: Sdk[] = [];
  for (const s of sites) {
    const sdk = sdkOfSite(s, python);
    if (!sdk) continue;
    const framework = sdk.provider.framework === true;
    const name = nameValue(sdk.sdk);
    sdks.push({ provider: sdk.provider.id, sdk: name, line: s.line, excerpt: '', framework, typeOnly: s.typeOnly });
    if (!imported.some((i) => i.provider === sdk.provider)) imported.push(sdk);
  }
  const constants = stringConstants(root, python);
  const callType = python ? 'call' : 'call_expression';
  const calls: CallRec[] = [];
  const candidates: Candidate[] = [];
  const lineTaken = new Set<number>();
  const models = new Set<string>();
  const strings: Array<{ value: string; line: number }> = [];
  for (const n of nodes) {
    if (n.type === 'string' || n.type === 'template_string') {
      const v = stringValue(n);
      if (v === undefined || v.length > 300) continue;
      if (models.size < MAX_MODELS && isModelName(v) && !isModuleName(n, python)) models.add(clipValue(v));
      strings.push({ value: v, line: lineOf(n) });
      continue;
    }
    if (n.type !== callType) continue;
    const callee = calleeOf(n, python);
    if (!callee) continue;
    const line = lineOf(callee.last);
    if (lineTaken.has(line)) continue;
    const hit = matchCall(callee, bindings, imported, python);
    const distinct = hit ? undefined : DISTINCT.find((d) => endsWith(callee.names, d.parts));
    if (!hit && !distinct) continue;
    const args = namedArgs(n, python);
    if (!hit && !args.has('model')) continue;
    lineTaken.add(line);
    const call = hit ? hit.call : (distinct?.parts ?? []).join('.');
    const shape = callShape(call, args, constants, bindings, python);
    const base = { line, excerpt: lines.evidence(file.rel, line).excerpt, call, ...shape.facts };
    if (hit) {
      const provider = shape.provider ?? hit.sdk.provider.id;
      calls.push({ ...base, provider, sdk: nameValue(hit.sdk.sdk), confidence: hit.confidence });
    } else {
      const b = callee.root === undefined ? undefined : bindings.get(callee.root);
      candidates.push({ ...base, providers: distinct?.providers ?? [], ...(b ? { via: b } : {}) });
    }
  }
  if (calls.length === 0 && candidates.length === 0 && sdks.length === 0) return undefined;
  for (const s of sdks) if (s.framework) s.excerpt = lines.evidence(file.rel, s.line).excerpt;
  const refs = calls.length + candidates.length > 0 ? refsOf(sites, python, file.rel, lines) : [];
  if (calls.length + candidates.length > 0)
    for (const s of strings) {
      const path = refs.length < MAX_REFS ? pathRef(s.value) : undefined;
      if (path)
        refs.push({ path, exact: false, stem: false, line: s.line, excerpt: lines.evidence(file.rel, s.line).excerpt });
    }
  return { calls, candidates, sdks, models: [...models].sort(byText), refs };
}

/** What a call's arguments say: the model, streaming, tools; with the AI SDK, the provider behind the model. */
function callShape(
  name: string,
  args: ReadonlyMap<string, Node>,
  constants: ReadonlyMap<string, string>,
  bindings: Bindings,
  python: boolean,
): { facts: { model?: string; streaming?: true; tools?: true }; provider?: string } {
  const facts: { model?: string; streaming?: true; tools?: true } = {};
  let provider: string | undefined;
  const modelArg = args.get('model');
  const literal = stringOf(modelArg, constants);
  if (literal !== undefined) facts.model = clipValue(literal);
  else if (modelArg && modelArg.type === (python ? 'call' : 'call_expression')) {
    // `model: anthropic('claude-…')`: a provider package of the AI SDK names the model.
    const c = calleeOf(modelArg, python);
    const b = c?.root === undefined ? undefined : bindings.get(c.root);
    if (b?.module.startsWith('@ai-sdk/')) {
      provider = nameValue(b.module.slice('@ai-sdk/'.length).split('/')[0] ?? '') || undefined;
      const first = stringOf(modelArg.childForFieldName('arguments')?.namedChildren[0], constants);
      if (first !== undefined) facts.model = clipValue(first);
    }
  }
  const last = name.slice(name.lastIndexOf('.') + 1);
  if (/stream/i.test(last) || args.get('stream')?.type === 'true') facts.streaming = true;
  if (args.has('tools')) facts.tools = true;
  return provider ? { facts, provider } : { facts };
}

// --- Prompt files ----------------------------------------------------------------------------

const PROMPT_DIRS = new Set(['prompts', 'istemler']);
const NOT_PROMPTS = new Set(['__init__.py', '.gitkeep', '.keep', '.ds_store', '.gitignore']);

/** Why a path is a prompt file by its place or name, or undefined. */
export function promptReason(rel: string): 'folder' | 'name' | undefined {
  const base = baseOf(rel);
  const lower = base.toLowerCase();
  if (NOT_PROMPTS.has(lower) || lower.startsWith('readme') || lower.startsWith('license')) return undefined;
  if (isAsset(rel) || isBinaryByName(rel) || isTestFile(rel)) return undefined;
  if (lower.endsWith('.prompt') || lower.includes('.prompt.') || lower.endsWith('.prompty')) return 'name';
  const dot = lower.indexOf('.');
  if (dot > 0 && PROMPT_DIRS.has(lower.slice(0, dot))) return 'name';
  const dirs = rel.split('/');
  for (let i = 0; i < dirs.length - 1; i++) if (PROMPT_DIRS.has((dirs[i] ?? '').toLowerCase())) return 'folder';
  return undefined;
}

const MAX_SCAN_LINES = 4096;
const MAX_LINE = 4096;

/** The line of a `system` key: a YAML top-level `system:` or a `role: system`, a Markdown front matter `system:`. */
function systemKeyLine(file: ParsedFile, lines: Lines): number | undefined {
  const at = (n: number): string => {
    const l = lines.at(n);
    return l.length > MAX_LINE ? l.slice(0, MAX_LINE) : l;
  };
  if (file.lang === 'yaml') {
    const count = Math.min(MAX_SCAN_LINES, lines.count);
    for (let n = 1; n <= count; n++) {
      const l = at(n);
      if (l.startsWith('system:')) return n;
      let t = l.trimStart();
      if (t.startsWith('- ')) t = t.slice(2).trimStart();
      t = t.trimEnd();
      if (t === 'role: system' || t === 'role: "system"' || t === "role: 'system'") return n;
    }
    return undefined;
  }
  if (file.lang !== 'markdown' || at(1).trimEnd() !== '---') return undefined;
  for (let n = 2; n <= Math.min(200, lines.count); n++) {
    const l = at(n);
    if (l.trimEnd() === '---') return undefined;
    if (l.startsWith('system:')) return n;
  }
  return undefined;
}

function promptOf(file: ParsedFile, lines: Lines): PromptRec | undefined {
  const reason = promptReason(file.rel);
  if (reason) {
    let line = 1;
    for (let n = 1; n <= 50; n++)
      if (lines.at(n).trim() !== '') {
        line = n;
        break;
      }
    const excerpt = lines.evidence(file.rel, line).excerpt;
    return { line, excerpt, reason, format: file.lang, confidence: 'certain' };
  }
  const line = systemKeyLine(file, lines);
  if (line === undefined) return undefined;
  const excerpt = lines.evidence(file.rel, line).excerpt;
  return { line, excerpt, reason: 'system-key', format: file.lang, confidence: 'likely' };
}

// --- Across files ----------------------------------------------------------------------------

interface SdkFile {
  stem: string;
  sdks: SdkRec[];
}

function matchesStem(stem: string, target: { path: string; exact: boolean }): boolean {
  return stem === target.path || (!target.exact && stem.endsWith(`/${target.path}`));
}

/** The file a candidate's receiver comes from, as a path to compare with file stems. */
function viaTargets(rel: string, via: { module: string; member: string }): Array<{ path: string; exact: boolean }> {
  if (!rel.endsWith('.py')) {
    const t = jsModulePath(via.module, rel);
    return t ? [{ ...t, path: moduleStem(t.path) }] : [];
  }
  const base = pyModulePath(via.module, rel);
  if (!base) return [];
  return via.member ? [{ ...base, path: `${base.path}/${via.member}` }, base] : [base];
}

function resolveCandidate(
  rel: string,
  c: Candidate,
  sdkFiles: readonly SdkFile[],
  firstSdk: ReadonlyMap<string, string>,
): CallRec | undefined {
  const { providers, via, ...rest } = c;
  for (const target of via ? viaTargets(rel, via) : []) {
    for (const f of sdkFiles) {
      if (!matchesStem(f.stem, target)) continue;
      const s = f.sdks.find((x) => providers.includes(x.provider));
      if (s) return { ...rest, provider: s.provider, sdk: s.sdk, confidence: 'likely' };
    }
  }
  const present = providers.filter((p) => firstSdk.has(p));
  const provider = present[0];
  if (provider === undefined) return undefined;
  const confidence = present.length === 1 ? 'likely' : 'unsure';
  return { ...rest, provider, sdk: firstSdk.get(provider) ?? provider, confidence };
}

function callNode(rel: string, c: CallRec, models: readonly string[]): MapNode {
  const facts: Record<string, unknown> = { provider: c.provider, sdk: c.sdk, call: c.call };
  if (c.model !== undefined) facts.model = c.model;
  if (c.streaming) facts.streaming = true;
  if (c.tools) facts.tools = true;
  if (models.length > 0) facts.models = [...models];
  return {
    id: `model-call:${rel}:${c.line}`,
    kind: 'model-call',
    layer: 'ai',
    title: `${c.provider}: ${c.call}`,
    path: rel,
    line: c.line,
    facts,
    evidence: [{ path: rel, line: c.line, excerpt: c.excerpt }],
    confidence: c.confidence,
  };
}

function promptNode(rel: string, p: PromptRec): MapNode {
  return {
    id: `prompt-file:${rel}`,
    kind: 'prompt-file',
    layer: 'ai',
    title: baseOf(rel),
    path: rel,
    line: p.line,
    facts: { format: p.format, reason: p.reason },
    evidence: [{ path: rel, line: p.line, excerpt: p.excerpt }],
    confidence: p.confidence,
  };
}

/** How many leading folders two paths share. */
function sharedDepth(a: string, b: string): number {
  const x = dirOf(a).split('/');
  const y = dirOf(b).split('/');
  let k = 0;
  while (k < x.length && k < y.length && x[k] === y[k] && x[k] !== '') k++;
  return k;
}

/** The prompt files a reference names; of several path ends that fit, the nearest to `rel`. */
function promptsOfRef(ref: Ref, prompts: readonly string[], rel: string): string[] {
  const fits = prompts.filter((p) => {
    if (p === rel || (ref.stem && !CODE_FILE.test(p))) return false;
    const key = ref.stem ? moduleStem(p) : p;
    return ref.exact ? key === ref.path : key === ref.path || key.endsWith(`/${ref.path}`);
  });
  if (fits.length <= 1 || ref.exact) return fits;
  let best = -1;
  let out: string[] = [];
  for (const p of fits) {
    const d = sharedDepth(p, rel);
    if (d > best) {
      best = d;
      out = [p];
    } else if (d === best) out.push(p);
  }
  return out;
}

/** Prompt files beside a call: in its folder, or in a `prompts/` folder in its folder. */
function besideCall(p: string, rel: string): boolean {
  if (p === rel) return false;
  const dir = dirOf(p);
  if (dir === dirOf(rel)) return true;
  return PROMPT_DIRS.has(baseOf(dir).toLowerCase()) && dirOf(dir) === dirOf(rel) && dir !== '';
}

const MAX_BESIDE = 20;

export const modelCalls: Detector = {
  id: ID,
  title: 'Model calls and prompt files',
  applies: () => true,
  files: (ctx) =>
    ctx.files
      .filter(
        (f) =>
          f.lang !== 'env' &&
          (isCode(f.lang) || f.lang === 'yaml' || f.lang === 'markdown' || promptReason(f.rel) !== undefined),
      )
      .map((f) => f.rel),
  detect(file) {
    const lines = new Lines(file.text);
    const prompt = promptOf(file, lines);
    const code = isCode(file.lang) && file.root && mentions(file.text, NEEDLES) ? scanCode(file, lines) : undefined;
    if (!prompt && !code) return [];
    const data: ModelScan = {
      ...(code ?? { calls: [], candidates: [], sdks: [], models: [], refs: [] }),
      ...(prompt ? { prompt } : {}),
    };
    return [carrier(ID, file.rel, 'model-call', data)];
  },
  finalize(all) {
    const files = carried<ModelScan>(all, ID);
    const prompts: string[] = [];
    const sdkFiles: SdkFile[] = [];
    const firstSdk = new Map<string, string>();
    for (const { rel, data } of files) {
      if (data.prompt) prompts.push(rel);
      const sdks = (data.sdks ?? []).filter((s) => !s.framework);
      if (sdks.length > 0) sdkFiles.push({ stem: moduleStem(rel), sdks });
      for (const s of sdks) if (!firstSdk.has(s.provider)) firstSdk.set(s.provider, s.sdk);
    }
    const out: Finding[] = [];
    const edges = new Map<string, MapEdge>();
    for (const { rel, data } of files) {
      const nodes: MapNode[] = [];
      const models = data.models ?? [];
      for (const c of data.calls ?? []) nodes.push(callNode(rel, c, models));
      for (const c of data.candidates ?? []) {
        const resolved = resolveCandidate(rel, c, sdkFiles, firstSdk);
        if (resolved) nodes.push(callNode(rel, resolved, models));
      }
      if (nodes.length === 0) {
        const fw = (data.sdks ?? []).find((s) => s.framework && !s.typeOnly);
        if (fw) {
          const c = { line: fw.line, excerpt: fw.excerpt, provider: fw.provider, sdk: fw.sdk, call: 'import' };
          nodes.push(callNode(rel, { ...c, confidence: 'likely' }, models));
        }
      }
      for (const node of nodes) out.push({ type: 'node', node });
      if (nodes.length === 0 || prompts.length === 0) continue;
      // References: what the file names, or else the prompt files beside it.
      const named: Array<{ to: string; ref: Ref }> = [];
      for (const ref of data.refs ?? []) for (const p of promptsOfRef(ref, prompts, rel)) named.push({ to: p, ref });
      for (const node of nodes) {
        const own = node.evidence[0];
        const targets =
          named.length > 0
            ? named.map((n) => ({ to: n.to, evidence: { path: rel, line: n.ref.line, excerpt: n.ref.excerpt } }))
            : prompts
                .filter((p) => besideCall(p, rel))
                .slice(0, MAX_BESIDE)
                .map((to) => ({ to, evidence: own }));
        for (const t of targets) {
          const edge: MapEdge = { from: node.id, to: `prompt-file:${t.to}`, kind: 'references' };
          if (t.evidence) edge.evidence = t.evidence;
          const key = `${edge.from}\u0000${edge.to}`;
          if (!edges.has(key)) edges.set(key, edge);
        }
      }
    }
    for (const { rel, data } of files) if (data.prompt) out.push({ type: 'node', node: promptNode(rel, data.prompt) });
    for (const edge of edges.values()) out.push({ type: 'edge', edge });
    return out;
  },
};
