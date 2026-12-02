// Tree-sitter on WebAssembly (docs/10 §4, K-06): the runtime and each grammar load once per
// thread, one parser per grammar is reused, and every tree is freed when its file is done (WASM
// memory is not the garbage collector's).
import { createRequire } from 'node:module';
import { Language, type Node, Parser } from 'web-tree-sitter';
import type { Grammar } from '../scan/languages.ts';

const require = createRequire(import.meta.url);

let ready: Promise<void> | undefined;
const parsers = new Map<Grammar, Promise<Parser>>();

/** Where a grammar's WASM file is; `@vscode/tree-sitter-wasm` ships them prebuilt (ABI 15). */
export const grammarFile = (g: Grammar): string =>
  require.resolve(`@vscode/tree-sitter-wasm/wasm/tree-sitter-${g}.wasm`);

async function load(g: Grammar): Promise<Parser> {
  ready ??= Parser.init();
  await ready;
  const lang = await Language.load(grammarFile(g));
  const parser = new Parser();
  parser.setLanguage(lang);
  return parser;
}

function parserFor(g: Grammar): Promise<Parser> {
  let p = parsers.get(g);
  if (!p) {
    p = load(g);
    parsers.set(g, p);
  }
  return p;
}

export interface Parsed<T> {
  value: T;
  /** The tree has error or missing nodes: what could be read was read (docs/10 §4). */
  partial: boolean;
}

/** Parses `source`, hands the root to `use`, then frees the tree whatever `use` did. */
export async function withTree<T>(g: Grammar, source: string, use: (root: Node) => T): Promise<Parsed<T> | undefined> {
  const parser = await parserFor(g);
  const tree = parser.parse(source);
  if (!tree) return undefined;
  try {
    return { value: use(tree.rootNode), partial: tree.rootNode.hasError };
  } finally {
    tree.delete();
  }
}

/** Every named node under `root`, depth first, without recursion (deep files must not overflow). */
export function* named(root: Node): Generator<Node> {
  const stack: Node[] = [root];
  while (stack.length > 0) {
    const n = stack.pop();
    if (!n) break;
    yield n;
    const kids = n.namedChildren;
    for (let i = kids.length - 1; i >= 0; i--) {
      const k = kids[i];
      if (k) stack.push(k);
    }
  }
}

/** A string literal's content: quotes, prefixes and template ticks removed. */
export function unquote(text: string): string {
  const m = /^[rbfuRBFU]{0,2}(['"`]{1,3})([\s\S]*)\1$/.exec(text);
  return m ? (m[2] ?? '') : text;
}

/** The literal value of a plain string node (no interpolation), or undefined. */
export function stringValue(n: Node | null | undefined): string | undefined {
  if (!n) return undefined;
  if (n.type === 'string' || n.type === 'string_fragment') {
    if (n.namedChildren.some((c) => c?.type === 'interpolation' || c?.type === 'template_substitution'))
      return undefined;
    return unquote(n.text);
  }
  if (n.type === 'template_string') {
    if (n.namedChildren.some((c) => c?.type === 'template_substitution')) return undefined;
    return unquote(n.text);
  }
  return undefined;
}
