// Detectors (docs/10 §6): a detector recognizes a framework or a pattern and adds items, edges and
// run commands to the map. `detect` sees one file and runs where the file was parsed (a worker
// thread during a scan), so what it returns is plain data; `finalize` sees every finding of the
// detector and joins what spans files. A detector writes only what it saw (docs/10 §6).
import type { FindingCore, MapEdge, MapNode, RunCommand, Stack } from '@seyir/core';
import type { Node } from 'web-tree-sitter';
import type { FileUses } from './database/uses.ts';

/** What every detector may know about the project; plain data, so it can cross threads. */
export interface ScanContext {
  files: ReadonlyArray<{ rel: string; lang: string }>;
  stacks: readonly Stack[];
  /** Folder → the package manager that runs its scripts (`pnpm`, `npm`, `yarn`, `bun`). */
  packageManagers: Readonly<Record<string, string>>;
  /** Folders with a manifest of their own: the root and each subproject. */
  projectDirs: readonly string[];
  /**
   * Paths expected to answer without a check of the caller, beyond the built-in list (`openEndpoints`
   * in the engine's `config.json`, docs/11 §3.2); `*` stands for any characters.
   */
  openEndpoints?: readonly string[];
}

export interface ParsedFile {
  rel: string;
  lang: string;
  /** The text; empty for a `.env` file, whose names alone are read. */
  text: string;
  /** The syntax tree, for a fully read language. */
  root?: Node;
  /** A `.env` file: the variable names at line starts, nothing after the `=`. */
  names?: ReadonlyArray<{ name: string; line: number }>;
}

export type Finding =
  /** Nodes that share an id are joined by `finalize`. */
  | { type: 'node'; node: MapNode }
  | { type: 'edge'; edge: MapEdge }
  | { type: 'run'; command: RunCommand }
  /** What one file's functions do with tables: build.ts joins it to the endpoints (`dataEdges`, docs/10 §6.2). */
  | { type: 'uses'; uses: FileUses }
  /** What a security check found: build.ts gathers them into `map.findings` (decision 0025). */
  | { type: 'issue'; issue: FindingCore }
  /** What the scorecard reads from the files: build.ts sets `map.profile[key]`; one value per key. */
  | { type: 'profile'; key: string; value: unknown };

export interface Detector {
  id: string;
  title: string;
  applies(ctx: ScanContext): boolean;
  /** The files to look at. */
  files(ctx: ScanContext): string[];
  detect(file: ParsedFile, ctx: ScanContext): Finding[];
  finalize?(all: Finding[], ctx: ScanContext): Finding[];
}
