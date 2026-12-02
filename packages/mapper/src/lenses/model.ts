// The model lens (docs/10 §7.2): where AI is called, which endpoints reach each call through
// imports, the prompt files it references and the variables near it that read like a key; the
// prompt files with how many calls use each; the model names the code writes. Calls, prompts and
// each call's endpoints and prompts are in id order, its keys in name order; model names in text
// order, each with its files in path order. `notRead` names what holds model calls D-13 does not read.
import {
  type MapNode,
  MODEL_ENDPOINTS_MAX,
  type ModelKey,
  type ModelLens,
  type ModelRow,
  type NodeRef,
  type ProjectMap,
  type PromptRow,
} from '@seyir/core';
import { secretLike } from '../detectors/env-vars.ts';
import {
  byText,
  EdgeIndex,
  GENERAL_PURPOSE_LANGUAGES,
  type LensReads,
  list,
  nodesOf,
  notReadOf,
  pathsOf,
  record,
  refOf,
  text,
  texts,
  withNotRead,
} from './common.ts';

/**
 * D-13 (docs/10 §7.1) reads the calls of these SDKs, by what a Python, JavaScript or TypeScript
 * file imports: Anthropic, OpenAI, Google, Mistral, Cohere, Groq, Ollama, LiteLLM, the Vercel AI
 * SDK (`ai`, `@ai-sdk/*`), LangChain and LlamaIndex. A model call lives in a general-purpose
 * language's code, a notebook's cells or the script of a Vue, Svelte or Astro component; a shell
 * script holds none D-13 would show. The libraries are model SDKs and agent frameworks it has no
 * pattern for, and the SDKs of the ecosystems whose code is only counted.
 */
export const MODEL_READS: LensReads = {
  reads: [
    'anthropic',
    'openai',
    'google',
    'mistral',
    'cohere',
    'groq',
    'ollama',
    'litellm',
    'vercel-ai',
    'langchain',
    'llamaindex',
  ],
  unreadLanguages: [...GENERAL_PURPOSE_LANGUAGES, 'notebook', 'vue', 'svelte', 'astro'],
  unreadLibraries: [
    'npm:@aws-sdk/client-bedrock-runtime',
    'npm:replicate',
    'npm:@huggingface/inference',
    'npm:together-ai',
    'npm:@openai/agents',
    'npm:@mastra/core',
    'pypi:replicate',
    'pypi:huggingface-hub',
    'pypi:transformers',
    'pypi:together',
    'pypi:openai-agents',
    'pypi:pydantic-ai',
    'pypi:dspy',
    'pypi:crewai',
    'pypi:haystack-ai',
    'pypi:smolagents',
    'go:github.com/anthropics/anthropic-sdk-go',
    'go:github.com/openai/openai-go',
    'go:github.com/sashabaranov/go-openai',
    'rubygems:ruby-openai',
    'rubygems:anthropic',
    'cargo:async-openai',
  ],
};

/** Imports an endpoint's answering file may take to reach a call; the call's own file is step 0. */
export const MODEL_REACH_STEPS = 3;

/** The file ids that reach `start` through at most `steps` imports, `start` included. */
function reaching(ix: EdgeIndex, start: string, steps: number): Set<string> {
  const seen = new Set([start]);
  let frontier = [start];
  for (let step = 0; step < steps && frontier.length > 0; step++) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const from of ix.sources('imports', id)) {
        if (seen.has(from)) continue;
        seen.add(from);
        next.push(from);
      }
    }
    frontier = next;
  }
  return seen;
}

const byId = (a: MapNode, b: MapNode): number => byText(a.id, b.id);

function promptRow(p: MapNode, ix: EdgeIndex): PromptRow {
  const users = new Set(ix.sources('references', p.id).filter((id) => ix.nodes.get(id)?.kind === 'model-call'));
  return {
    id: p.id,
    title: p.title,
    file: p.path ?? '',
    ...(p.line !== undefined ? { line: p.line } : {}),
    format: text(p.facts.format),
    reason: text(p.facts.reason),
    usedBy: users.size,
    confidence: p.confidence,
  };
}

export function modelLens(map: ProjectMap): ModelLens {
  const ix = new EdgeIndex(map, ['handles', 'imports', 'references']);

  // Endpoints by the id of the file that answers them.
  const byHandler = new Map<string, MapNode[]>();
  for (const e of nodesOf(map, 'endpoint')) {
    const h = ix.handlerFile(e.id);
    if (h === undefined) continue;
    const id = `file:${h}`;
    const have = byHandler.get(id);
    if (have) have.push(e);
    else byHandler.set(id, [e]);
  }
  // Calls in one file share the walk.
  const reached = new Map<string, NodeRef[]>();
  const endpointsOf = (path: string): NodeRef[] => {
    if (path === '') return [];
    const start = `file:${path}`;
    let refs = reached.get(start);
    if (!refs) {
      const found: MapNode[] = [];
      for (const id of reaching(ix, start, MODEL_REACH_STEPS)) for (const e of byHandler.get(id) ?? []) found.push(e);
      refs = found.sort(byId).map(refOf);
      reached.set(start, refs);
    }
    return [...refs];
  };

  // Variables that read like a key, by the files that read them: name -> exposed to the browser.
  const keysByPath = new Map<string, Map<string, boolean>>();
  for (const v of map.nodes) {
    if (v.kind !== 'env-var') continue;
    const name = text(v.facts.name, v.title);
    if (!secretLike(name)) continue;
    const exposed = v.facts.clientExposed === true;
    for (const u of list(v.facts.usedIn)) {
      const p = text(record(u)?.path);
      if (p === '') continue;
      let names = keysByPath.get(p);
      if (!names) {
        names = new Map();
        keysByPath.set(p, names);
      }
      names.set(name, (names.get(name) ?? false) || exposed);
    }
  }
  const near = new Map<string, ModelKey[]>();
  const keysOf = (path: string): ModelKey[] => {
    if (path === '') return [];
    let keys = near.get(path);
    if (!keys) {
      const names = new Map<string, boolean>();
      for (const p of [path, ...pathsOf(ix.targets('imports', `file:${path}`))])
        for (const [name, exposed] of keysByPath.get(p) ?? []) names.set(name, (names.get(name) ?? false) || exposed);
      keys = [...names].sort(([a], [b]) => byText(a, b)).map(([name, clientExposed]) => ({ name, clientExposed }));
      near.set(path, keys);
    }
    return [...keys];
  };

  const calls = nodesOf(map, 'model-call');
  const items = calls.map((n): ModelRow => {
    const f = n.facts;
    const file = n.path ?? '';
    const model = text(f.model);
    return {
      id: n.id,
      provider: text(f.provider),
      sdk: text(f.sdk),
      call: text(f.call),
      ...(model !== '' ? { model } : {}),
      ...(f.streaming === true ? { streaming: true as const } : {}),
      ...(f.tools === true ? { tools: true as const } : {}),
      file,
      ...(n.line !== undefined ? { line: n.line } : {}),
      endpoints: endpointsOf(file).slice(0, MODEL_ENDPOINTS_MAX),
      endpointsTotal: endpointsOf(file).length,
      prompts: ix.refs(ix.targets('references', n.id), 'prompt-file'),
      keys: keysOf(file),
      confidence: n.confidence,
    };
  });

  // Model names: the one a call names and the ones it lists, with the files of those calls.
  const named = new Map<string, Set<string>>();
  for (const n of calls) {
    for (const name of [text(n.facts.model), ...texts(n.facts.models)]) {
      if (name === '') continue;
      let files = named.get(name);
      if (!files) {
        files = new Set();
        named.set(name, files);
      }
      if (n.path) files.add(n.path);
    }
  }

  return {
    lens: 'model',
    ...withNotRead(notReadOf(map, MODEL_READS)),
    items,
    prompts: nodesOf(map, 'prompt-file').map((p) => promptRow(p, ix)),
    models: [...named]
      .sort(([a], [b]) => byText(a, b))
      .map(([name, files]) => ({ name, files: [...files].sort(byText) })),
  };
}
