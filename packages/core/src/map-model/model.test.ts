// group: BRM-DEDEKTOR
// The map's schema carries principle İ-12: an item without evidence (file, line) is not accepted, so
// no detector can hand one to the store, the API or MCP (docs/00 §4, docs/10 §4).
import { describe, expect, it } from 'vitest';
import { Evidence, MapEdge, MapNode, Stack } from './model.ts';

const node = {
  id: 'endpoint:src/app.py:GET /items',
  kind: 'endpoint',
  layer: 'api',
  title: 'GET /items',
  path: 'src/app.py',
  line: 12,
  facts: { method: 'GET', route: '/items' },
  evidence: [{ path: 'src/app.py', line: 12, excerpt: '@app.get("/items")' }],
  confidence: 'certain',
};

describe('[BRM-DEDEKTOR] an item is accepted only with evidence (İ-12)', () => {
  it('an item with one piece of evidence is accepted', () => {
    expect(MapNode.safeParse(node).success).toBe(true);
  });

  it('an item with an empty evidence list is refused', () => {
    expect(MapNode.safeParse({ ...node, evidence: [] }).success).toBe(false);
  });

  it('an item with no evidence field is refused', () => {
    const { evidence: _left, ...bare } = node;
    expect(MapNode.safeParse(bare).success).toBe(false);
  });

  it('evidence without a line, or with line 0, is refused', () => {
    expect(Evidence.safeParse({ path: 'src/app.py', excerpt: 'x' }).success).toBe(false);
    expect(Evidence.safeParse({ path: 'src/app.py', line: 0, excerpt: 'x' }).success).toBe(false);
    expect(Evidence.safeParse({ path: 'src/app.py', line: 1.5, excerpt: 'x' }).success).toBe(false);
  });

  it('a stack fact needs the file that says so; one without evidence is refused (test audit U3)', () => {
    const stack = {
      kind: 'language',
      name: 'python',
      path: '',
      evidence: [{ path: 'pyproject.toml', line: 3, excerpt: 'requires-python = ">=3.12"' }],
    };
    expect(Stack.safeParse(stack).success).toBe(true);
    expect(Stack.safeParse({ ...stack, evidence: [] }).success).toBe(false);
    const { evidence: _left, ...bare } = stack;
    expect(Stack.safeParse(bare).success).toBe(false);
  });

  it("an edge's evidence, when given, has the same shape", () => {
    expect(MapEdge.safeParse({ from: 'a', to: 'b', kind: 'imports' }).success).toBe(true);
    const bad = { from: 'a', to: 'b', kind: 'imports', evidence: { path: 'a.ts', line: 0, excerpt: '' } };
    expect(MapEdge.safeParse(bad).success).toBe(false);
  });
});
