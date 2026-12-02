// What a file imports (docs/10 §5): Python `import` and `from … import`; JavaScript and TypeScript
// `import`, `export … from`, `require()` and `import()`. Only literal module names count; a name
// built at run time is not guessed.
import { redactClip } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import type { Grammar } from '../scan/languages.ts';
import { named, stringValue } from './parsers.ts';

export interface ImportRef {
  /** As written: `./orders`, `@scope/pkg/sub`, `..models`, `app.db`. */
  spec: string;
  line: number;
  /** Python `from x import a, b`: the names, `*` for a wildcard. */
  names?: string[];
  /** The statement's first line, filtered and clipped: the edge's evidence. */
  text: string;
  /** `import type` / `export type`: needed by the type checker only. */
  typeOnly?: true;
}

/** The first line of a statement, as evidence. */
const firstLine = (n: Node): string => redactClip((n.text.split('\n')[0] ?? '').trim(), 160);

function pythonImports(root: Node): ImportRef[] {
  const out: ImportRef[] = [];
  for (const n of named(root)) {
    const line = n.startPosition.row + 1;
    if (n.type === 'import_statement') {
      for (const c of n.childrenForFieldName('name')) {
        const name = c.type === 'aliased_import' ? c.childForFieldName('name') : c;
        if (name) out.push({ spec: name.text, line, text: firstLine(n) });
      }
    } else if (n.type === 'import_from_statement') {
      const mod = n.childForFieldName('module_name');
      if (!mod) continue;
      const names: string[] = [];
      for (const c of n.childrenForFieldName('name')) {
        const name = c.type === 'aliased_import' ? c.childForFieldName('name') : c;
        if (name) names.push(name.text);
      }
      if (n.namedChildren.some((c) => c?.type === 'wildcard_import')) names.push('*');
      out.push({ spec: mod.text.replace(/\s+/g, ''), line, names, text: firstLine(n) });
    }
  }
  return out;
}

/** The whole source line a node starts on: a `require()` sits inside a longer statement. */
function lineAt(n: Node): string {
  let top = n;
  while (top.parent && top.parent.startPosition.row === n.startPosition.row && top.parent.type !== 'program')
    top = top.parent;
  return (top.text.split('\n')[0] ?? '').trim();
}

function scriptImports(root: Node): ImportRef[] {
  const out: ImportRef[] = [];
  for (const n of named(root)) {
    const line = n.startPosition.row + 1;
    if (n.type === 'import_statement' || n.type === 'export_statement') {
      const spec = stringValue(n.childForFieldName('source'));
      if (spec === undefined) continue;
      const typeOnly = /^(import|export)\s+type\b/.test(n.text);
      const text = firstLine(n);
      out.push(typeOnly ? { spec, line, text, typeOnly: true } : { spec, line, text });
    } else if (n.type === 'call_expression') {
      const fn = n.childForFieldName('function');
      if (!fn || !(fn.type === 'import' || (fn.type === 'identifier' && fn.text === 'require'))) continue;
      const spec = stringValue(n.childForFieldName('arguments')?.namedChildren[0]);
      if (spec !== undefined) out.push({ spec, line, text: redactClip(lineAt(n), 160) });
    }
  }
  return out;
}

export function importsOf(root: Node, grammar: Grammar): ImportRef[] {
  return grammar === 'python' ? pythonImports(root) : scriptImports(root);
}

/** `if __name__ == "__main__":` at the top level: the file is run as a program. */
export function hasMainGuard(root: Node): boolean {
  for (const n of root.namedChildren) {
    if (n?.type !== 'if_statement') continue;
    const cond = n.childForFieldName('condition');
    if (cond?.type !== 'comparison_operator') continue;
    const parts = cond.namedChildren;
    const id = parts.find((p) => p?.type === 'identifier')?.text;
    const str = parts.find((p) => p?.type === 'string');
    if (id === '__name__' && str && stringValue(str) === '__main__') return true;
  }
  return false;
}
