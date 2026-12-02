// Throwaway projects for the mapper tests: each test writes the files it needs into a fresh folder
// under the system temp directory and removes it afterwards. Nothing here reads a real project.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ProjectMap } from '@seyir/core';
import type { Analyzer } from '../src/grammar/pool.ts';
import { inThreadAnalyzer } from '../src/grammar/pool.ts';

const made: string[] = [];

/** Writes `files` (project-relative path → text or bytes) into a new folder and returns its path. */
export function project(files: Record<string, string | Uint8Array>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'map-'));
  made.push(root);
  for (const [rel, body] of Object.entries(files)) write(root, rel, body);
  return root;
}

export function write(root: string, rel: string, body: string | Uint8Array): void {
  const abs = path.join(root, ...rel.split('/'));
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body);
}

export function remove(root: string, rel: string): void {
  fs.rmSync(path.join(root, ...rel.split('/')), { recursive: true, force: true });
}

/** Removes every folder `project` made; tests call it in `afterAll`. */
export function cleanup(): void {
  for (const root of made.splice(0)) fs.rmSync(root, { recursive: true, force: true });
}

/** A link to a folder that needs no rights on Windows (a junction) and is a plain link elsewhere. */
export function linkDir(target: string, link: string): void {
  fs.mkdirSync(path.dirname(link), { recursive: true });
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
}

/** The analyzer of these tests, counting the files it was asked to read. */
export function countingAnalyzer(): Analyzer & { asked: string[] } {
  const inner = inThreadAnalyzer();
  const asked: string[] = [];
  return {
    asked,
    context: (ctx) => inner.context(ctx),
    analyze: (ctx, input) => {
      asked.push(input.rel);
      return inner.analyze(ctx, input);
    },
    close: () => inner.close(),
  };
}

/** A map without its version stamp: two scans of the same files compare equal. */
export const comparable = (map: ProjectMap): Omit<ProjectMap, 'generatedAt' | 'root'> => {
  const { generatedAt: _g, root: _r, ...rest } = map;
  return rest;
};

export const importEdges = (map: ProjectMap): string[] =>
  map.edges
    .filter((e) => e.kind === 'imports')
    .map((e) => `${e.from.replace(/^file:/, '')} -> ${e.to.replace(/^file:/, '')}`)
    .sort();
