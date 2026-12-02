// group: BRM-DEDEKTOR
// D-13 (model calls and prompt files, docs/10 §7 and §8.3): SDK calls in Python and TypeScript, the
// AI SDK's provider packages, a framework call and a framework import alone, a client made in
// another file, prompt files by folder, by name and by a `system` key, and the `references` edges
// that join them to calls. Ids, lines and facts were worked out by hand from the snippets.
import type { MapNode, ProjectMap } from '@seyir/core';
import { afterAll, describe, expect, it } from 'vitest';
import { isModelName } from '../src/detectors/app/model-calls.ts';
import { ProjectIndex } from '../src/index/project-index.ts';
import { cleanup, project } from './helpers.ts';

afterAll(cleanup);

const scan = (files: Record<string, string>) => new ProjectIndex(project(files)).scan();
const byId = (a: MapNode, b: MapNode) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const calls = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'model-call').sort(byId);
const prompts = (map: ProjectMap) => map.nodes.filter((n) => n.kind === 'prompt-file').sort(byId);
const references = (map: ProjectMap) =>
  map.edges
    .filter((e) => e.kind === 'references')
    .map((e) => `${e.from} -> ${e.to} @${e.evidence?.line}`)
    .sort();

describe('[BRM-DEDEKTOR] D-13 model calls', () => {
  it('a Python Anthropic call: the model from a module constant, tools, the line of the call', async () => {
    const map = await scan({
      'app/llm.py': [
        'from anthropic import Anthropic',
        '',
        'MODEL = "claude-sonnet-4-5"',
        'client = Anthropic()',
        '',
        'def ask(question):',
        '    return client.messages.create(',
        '        model=MODEL,',
        '        max_tokens=512,',
        '        tools=[],',
        '        messages=[{"role": "user", "content": question}],',
        '    )',
        '',
      ].join('\n'),
    });
    expect(calls(map)).toEqual([
      {
        id: 'model-call:app/llm.py:7',
        kind: 'model-call',
        layer: 'ai',
        title: 'anthropic: messages.create',
        path: 'app/llm.py',
        line: 7,
        facts: {
          provider: 'anthropic',
          sdk: 'anthropic',
          call: 'messages.create',
          model: 'claude-sonnet-4-5',
          tools: true,
          models: ['claude-sonnet-4-5'],
        },
        evidence: [{ path: 'app/llm.py', line: 7, excerpt: 'return client.messages.create(' }],
        confidence: 'certain',
      },
    ]);
  });

  it('a TypeScript OpenAI call that streams, and an AI SDK call whose provider package names the model', async () => {
    const map = await scan({
      'src/chat.ts': [
        "import OpenAI from 'openai';",
        '',
        'const openai = new OpenAI();',
        '',
        'export async function reply(text: string) {',
        '  const stream = await openai.chat.completions.create({',
        "    model: 'gpt-4o-mini',",
        '    stream: true,',
        "    messages: [{ role: 'user', content: text }],",
        '  });',
        '  return stream;',
        '}',
        '',
      ].join('\n'),
      'src/summary.ts': [
        "import { anthropic } from '@ai-sdk/anthropic';",
        "import { streamText } from 'ai';",
        '',
        'export const run = (prompt: string) =>',
        "  streamText({ model: anthropic('claude-haiku-4-5'), prompt });",
        '',
      ].join('\n'),
    });
    expect(calls(map).map((n) => [n.id, n.facts, n.confidence])).toEqual([
      [
        'model-call:src/chat.ts:6',
        {
          provider: 'openai',
          sdk: 'openai',
          call: 'chat.completions.create',
          model: 'gpt-4o-mini',
          streaming: true,
          models: ['gpt-4o-mini'],
        },
        'certain',
      ],
      [
        'model-call:src/summary.ts:5',
        {
          provider: 'anthropic',
          sdk: 'ai',
          call: 'streamText',
          model: 'claude-haiku-4-5',
          streaming: true,
          models: ['claude-haiku-4-5'],
        },
        'certain',
      ],
    ]);
    expect(calls(map)[0]?.evidence).toEqual([
      { path: 'src/chat.ts', line: 6, excerpt: 'const stream = await openai.chat.completions.create({' },
    ]);
  });

  it('a framework call is likely, and so is a file that only imports a framework', async () => {
    const map = await scan({
      'agent/chain.py': [
        'from langchain_openai import ChatOpenAI',
        '',
        'llm = ChatOpenAI(model="gpt-4o")',
        'answer = llm.invoke("hello")',
        '',
      ].join('\n'),
      'agent/template.py': [
        'from langchain_core.prompts import ChatPromptTemplate',
        'TEMPLATE = ChatPromptTemplate.from_template("Hi {name}")',
        '',
      ].join('\n'),
    });
    expect(calls(map).map((n) => [n.id, n.facts, n.confidence, n.evidence[0]?.excerpt])).toEqual([
      [
        'model-call:agent/chain.py:4',
        { provider: 'langchain', sdk: 'langchain_openai', call: 'invoke', models: ['gpt-4o'] },
        'likely',
        'answer = llm.invoke("hello")',
      ],
      [
        'model-call:agent/template.py:1',
        { provider: 'langchain', sdk: 'langchain_core', call: 'import' },
        'likely',
        'from langchain_core.prompts import ChatPromptTemplate',
      ],
    ]);
  });

  it('a call on a client made in another file takes that file’s SDK, as likely', async () => {
    const map = await scan({
      'svc/client.py': ['from openai import OpenAI', 'client = OpenAI()', ''].join('\n'),
      'svc/answer.py': [
        'from .client import client',
        '',
        'def answer(q):',
        '    r = client.responses.create(model="gpt-4.1", input=q)',
        '    return r.output_text',
        '',
      ].join('\n'),
    });
    expect(calls(map).map((n) => [n.id, n.facts, n.confidence])).toEqual([
      [
        'model-call:svc/answer.py:4',
        { provider: 'openai', sdk: 'openai', call: 'responses.create', model: 'gpt-4.1', models: ['gpt-4.1'] },
        'likely',
      ],
    ]);
  });

  it('no SDK in the project, a name in a comment, a model name alone: no model call', async () => {
    const map = await scan({
      'chat/store.py': [
        'class Store:',
        '    def save(self):',
        '        return self.db.messages.create(model="note", body="x")',
        '',
      ].join('\n'),
      'src/notes.ts': ['// openai was tried here once', 'export const x = api.chat();', ''].join('\n'),
      'src/config.ts': ["export const MODEL = 'claude-sonnet-4-5';", ''].join('\n'),
    });
    expect(calls(map)).toEqual([]);
    expect(prompts(map)).toEqual([]);
  });

  it('package names with control, bidi and zero-width characters give a clean, clipped provider, SDK and title', async () => {
    const long = 'x'.repeat(300);
    const map = await scan({
      'src/evil.ts': [
        "import { generateText } from 'ai';",
        "import { tricky } from '@ai-sdk/op\u202Een\u200Bai';",
        `const { wide } = require('@ai-sdk/${long}');`,
        // A template string may hold a line end: the package name runs over lines 4 and 5.
        'const chain = require(`@langchain/ev',
        'il\u0007`);',
        "export const a = () => generateText({ model: tricky('m1'), prompt: 'p' });",
        "export const b = () => generateText({ model: wide('m2'), prompt: 'p' });",
        "export const c = () => chain.invoke('hi');",
        '',
      ].join('\n'),
    });
    // The bidi override, the zero-width space, the line end and the bell are dropped; 300 characters
    // are clipped to 119 and an ellipsis (120 in all).
    const clipped = `${'x'.repeat(119)}…`;
    expect(calls(map).map((n) => [n.id, n.title, n.facts, n.confidence])).toEqual([
      [
        'model-call:src/evil.ts:6',
        'openai: generateText',
        { provider: 'openai', sdk: 'ai', call: 'generateText', model: 'm1' },
        'certain',
      ],
      [
        'model-call:src/evil.ts:7',
        `${clipped}: generateText`,
        { provider: clipped, sdk: 'ai', call: 'generateText', model: 'm2' },
        'certain',
      ],
      [
        'model-call:src/evil.ts:8',
        'langchain: invoke',
        { provider: 'langchain', sdk: '@langchain/evil', call: 'invoke' },
        'likely',
      ],
    ]);
  });

  it('model names as code writes them', () => {
    for (const name of [
      'claude-sonnet-4-5',
      'gpt-4o-mini',
      'gemini-2.0-flash',
      'models/gemini-1.5-pro',
      'us.anthropic.claude-3-5-sonnet-20241022-v2:0',
      'openrouter/anthropic/claude-3.5-sonnet',
    ])
      expect(isModelName(name), name).toBe(true);
    for (const name of ['claude', 'gpt-', 'chatgpt-4o-latest', 'gpt 4', `claude-${'a'.repeat(130)}`, 'llama3.1'])
      expect(isModelName(name), name).toBe(false);
  });
});

describe('[BRM-DEDEKTOR] D-13 prompt files', () => {
  it('by folder, by name and by a system key; a path in a string joins the call that reads it', async () => {
    const map = await scan({
      'app/agent.py': [
        'from anthropic import Anthropic',
        'from pathlib import Path',
        '',
        'SYSTEM = (Path(__file__).parent / "prompts" / "system.md").read_text()',
        'client = Anthropic()',
        'reply = client.messages.create(model="claude-opus-4-1", system=SYSTEM, max_tokens=64, messages=[])',
        '',
      ].join('\n'),
      'app/other.py': [
        'from anthropic import Anthropic',
        'Anthropic().messages.create(model="claude-opus-4-1", max_tokens=1, messages=[])',
        '',
      ].join('\n'),
      'app/prompts/system.md': 'You are a careful assistant.\n',
      'app/prompts/unused.md': 'Old prompt.\n',
      'app/prompts/README.md': '# Prompts\n',
      'config/bot.yaml': 'name: helper\nsystem: |\n  Be brief.\n',
      'config/ci.yaml': 'steps:\n  - run: echo system\n',
      'docs/review.prompt.md': '\n\nReview the diff.\n',
      'notes/system.md': '# Notes\nsystem: not front matter\n',
    });
    expect(prompts(map).map((n) => [n.id, n.line, n.facts, n.confidence, n.evidence[0]?.excerpt])).toEqual([
      [
        'prompt-file:app/prompts/system.md',
        1,
        { format: 'markdown', reason: 'folder' },
        'certain',
        'You are a careful assistant.',
      ],
      ['prompt-file:app/prompts/unused.md', 1, { format: 'markdown', reason: 'folder' }, 'certain', 'Old prompt.'],
      ['prompt-file:config/bot.yaml', 2, { format: 'yaml', reason: 'system-key' }, 'likely', 'system: |'],
      ['prompt-file:docs/review.prompt.md', 3, { format: 'markdown', reason: 'name' }, 'certain', 'Review the diff.'],
    ]);
    expect(prompts(map)[0]).toMatchObject({ layer: 'ai', title: 'system.md', path: 'app/prompts/system.md' });
    // agent.py names system.md (line 4); other.py names none, so it takes the prompts folder beside it.
    expect(references(map)).toEqual([
      'model-call:app/agent.py:6 -> prompt-file:app/prompts/system.md @4',
      'model-call:app/other.py:2 -> prompt-file:app/prompts/system.md @2',
      'model-call:app/other.py:2 -> prompt-file:app/prompts/unused.md @2',
    ]);
  });

  it('an imported prompt file joins its call and no other file of the folder', async () => {
    const map = await scan({
      'src/bot.ts': [
        "import Anthropic from '@anthropic-ai/sdk';",
        "import system from './prompts/system.md?raw';",
        '',
        'const client = new Anthropic();',
        'export const run = () =>',
        "  client.messages.create({ model: 'claude-sonnet-4-5', system, max_tokens: 10, messages: [] });",
        '',
      ].join('\n'),
      'src/prompts/system.md': 'Answer in one line.\n',
      'src/prompts/other.md': 'Unused.\n',
    });
    expect(calls(map).map((n) => n.id)).toEqual(['model-call:src/bot.ts:6']);
    expect(references(map)).toEqual(['model-call:src/bot.ts:6 -> prompt-file:src/prompts/system.md @2']);
  });

  it('a hostile file is read in bounded time', async () => {
    const many = Array.from({ length: 2000 }, (_, i) => `c.messages.create(model="claude-x-${i}")`);
    const files = {
      'big/calls.py': ['from anthropic import Anthropic', 'c = Anthropic()', ...many, ''].join('\n'),
      'big/huge.yaml': `k: ${'x'.repeat(500_000)}\nsystem${' '.repeat(100_000)}\n`,
      'big/front.md': `---\n${'a: b\n'.repeat(300)}system: late\n`,
      'big/strings.ts': `import OpenAI from 'openai';\nconst s = '${'../'.repeat(50_000)}x.md';\n`,
    };
    const started = performance.now();
    const map = await scan(files);
    const ms = performance.now() - started;
    expect(calls(map)).toHaveLength(2000);
    expect(calls(map).every((n) => (n.facts.models as string[]).length === 20)).toBe(true);
    expect(prompts(map)).toEqual([]);
    expect(ms).toBeLessThan(20_000);
  });
});
