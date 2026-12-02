// group: BRM-MIMARI
// Package boundaries and purity rules that do not depend on a parser (docs/04 §3, §8).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { findTests, root, walk } from './lib.ts';

const SOURCE = /\.(ts|tsx|mts|cts|js|mjs)$/;

function read(rel: string): string {
  return readFileSync(path.join(root, rel), 'utf8');
}

function sources(dir: string): string[] {
  return walk(path.join(root, dir), (rel) => SOURCE.test(rel));
}

/** Removes // and /* *\/ comments while keeping string literals intact (good enough for lint). */
function stripComments(src: string): string {
  let out = '';
  let i = 0;
  let quote: string | null = null;
  while (i < src.length) {
    const c = src[i] ?? '';
    const n = src[i + 1] ?? '';
    if (quote) {
      out += c;
      if (c === '\\') {
        out += n;
        i += 2;
        continue;
      }
      if (c === quote) quote = null;
      i++;
      continue;
    }
    if (c === "'" || c === '"' || c === '`') {
      quote = c;
      out += c;
      i++;
      continue;
    }
    if (c === '/' && n === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && n === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i++;
      i += 2;
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

/** String literal bodies in a comment-free source. */
function stringLiterals(src: string): string[] {
  const out: string[] = [];
  const re = /'((?:\\.|[^'\\\n])*)'|"((?:\\.|[^"\\\n])*)"|`((?:\\.|[^`\\])*)`/g;
  for (const m of src.matchAll(re)) out.push(m[1] ?? m[2] ?? m[3] ?? '');
  return out;
}

function workspaceImports(src: string): string[] {
  const out = new Set<string>();
  for (const m of src.matchAll(/(?:from|import)\s*\(?\s*['"](@seyir\/[a-z-]+)/g)) if (m[1]) out.add(m[1]);
  return [...out].sort();
}

const AGENT_KINDS = new Set(['claude-code', 'codex', 'gemini-cli', 'unknown']);
/** The one core file that names the agent kinds (İ-10, docs/16 §7). */
const SCHEMA = 'packages/core/src/events/schema.ts';

/**
 * Agent names in a core file's strings: any text naming an agent, and an AgentKind value other than
 * `unknown` anywhere but the event schema and the tests, so the core cannot branch on an agent (A12
 * gate, test finding 9).
 */
function agentNames(file: string, src: string): string[] {
  const out: string[] = [];
  for (const lit of stringLiterals(stripComments(src))) {
    if (!/claude|codex|gemini/i.test(lit)) continue;
    // Tests build events, which carry their agent's kind.
    if (AGENT_KINDS.has(lit) && (file === SCHEMA || file.endsWith('.test.ts'))) continue;
    out.push(`${file}: ${lit.slice(0, 60)}`);
  }
  return out;
}

describe('[BRM-MIMARI] repository rules', () => {
  it('core has no clock, randomness or node built-in imports', () => {
    const offenders: string[] = [];
    for (const file of sources('packages/core')) {
      const code = stripComments(read(file));
      const checks: Array<[RegExp, string]> = [
        [/\bDate\.now\s*\(/, 'Date.now()'],
        [/\bnew\s+Date\s*\(\s*\)/, 'new Date()'],
        [/\bMath\.random\s*\(/, 'Math.random()'],
        [/\brandomUUID\s*\(/, 'randomUUID()'],
        [/\bperformance\.now\s*\(/, 'performance.now()'],
        [/from\s+['"]node:/, 'node: import'],
        [/import\s*\(\s*['"]node:/, 'node: dynamic import'],
        [/\bprocess\.\w+/, 'process access'],
        [/\bfetch\s*\(/, 'fetch()'],
        [/\bset(Timeout|Interval|Immediate)\s*\(/, 'timer'],
        [/\bBuffer\.\w+/, 'Buffer'],
        [/\brequire\s*\(/, 'require()'],
      ];
      for (const [re, what] of checks) if (re.test(code)) offenders.push(`${file}: ${what}`);
    }
    expect(offenders).toEqual([]);
  });

  it('core strings carry no agent name; the AgentKind values only in the event schema', () => {
    const offenders: string[] = [];
    for (const file of sources('packages/core')) offenders.push(...agentNames(file, read(file)));
    expect(offenders).toEqual([]);
  });

  it('the agent-name rule refuses a name, a kind compared outside the schema, and lets the schema be', () => {
    expect(agentNames('packages/core/src/a.ts', "const n = 'Codex CLI';")).toEqual([
      'packages/core/src/a.ts: Codex CLI',
    ]);
    expect(agentNames('packages/core/src/a.ts', "if (r.agent === 'codex') x();")).toEqual([
      'packages/core/src/a.ts: codex',
    ]);
    expect(agentNames('packages/core/src/a.ts', "const k = 'unknown';")).toEqual([]);
    expect(agentNames(SCHEMA, "export const AgentKind = z.enum(['claude-code', 'codex']);")).toEqual([]);
    expect(agentNames('packages/core/src/a.test.ts', "const e = { agent: 'codex' };")).toEqual([]);
    expect(agentNames('packages/core/src/a.test.ts', "const n = 'Gemini CLI';")).toEqual([
      'packages/core/src/a.test.ts: Gemini CLI',
    ]);
    expect(agentNames('packages/core/src/a.ts', '// the codex adapter\nconst x = 1;')).toEqual([]);
  });

  // docs/04 §8: no string carries the product name outside brand.ts. Package specifiers
  // (`@seyir/core`) and code identifiers from docs/01 (`SeyirEvent`, `SeyirError`) are allowed.
  it('the product name appears in no string outside brand.ts', () => {
    const offenders: string[] = [];
    const name = new RegExp(String.fromCharCode(115, 101, 121, 105, 114), 'i');
    for (const dir of ['packages', 'apps', 'plugin', 'tools']) {
      for (const file of sources(dir)) {
        if (file === 'packages/core/src/brand.ts') continue;
        // The mod's built module embeds brand.ts; tools/mod/build.test.ts holds it equal to its sources.
        if (file === 'plugin/hooks/register.js') continue;
        for (const lit of stringLiterals(stripComments(read(file)))) {
          if (name.test(lit.replace(/@seyir\b/g, ''))) offenders.push(`${file}: ${lit.slice(0, 40)}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('packages import only the workspace packages their layer allows', () => {
    const allowed: Record<string, readonly string[]> = {
      'packages/core': [],
      'packages/adapters': ['@seyir/core'],
      'packages/mapper': ['@seyir/core'],
      'packages/engine': ['@seyir/adapters', '@seyir/core', '@seyir/mapper'],
      'apps/cli': ['@seyir/core', '@seyir/engine'],
      'apps/web': ['@seyir/core'],
      'apps/desktop': ['@seyir/core', '@seyir/engine'],
      plugin: ['@seyir/core'],
    };
    const offenders: string[] = [];
    for (const [dir, ok] of Object.entries(allowed)) {
      for (const file of sources(dir)) {
        for (const imp of workspaceImports(read(file))) {
          if (!ok.includes(imp)) offenders.push(`${file} -> ${imp}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('every test file declares its group', () => {
    expect(
      findTests()
        .filter((t) => t.groups.length === 0)
        .map((t) => t.file),
    ).toEqual([]);
  });

  it('the comment stripper keeps strings and drops comments', () => {
    const src = 'const a = \'// not a comment\'; // gone\n/* gone */ const b = "x";';
    expect(stringLiterals(stripComments(src))).toEqual(['// not a comment', 'x']);
    expect(stripComments(src)).not.toContain('gone');
  });

  it('workspace imports are found in static and dynamic forms', () => {
    const src = "import { a } from '@seyir/core';\nconst m = await import('@seyir/engine');\nimport x from 'zod';";
    expect(workspaceImports(src)).toEqual(['@seyir/core', '@seyir/engine']);
  });
});
