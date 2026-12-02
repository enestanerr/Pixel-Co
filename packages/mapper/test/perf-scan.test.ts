// group: PRF-TARAMA
// Scan time (docs/10 §13): a synthetic repository of 10,000 source files in the system temp folder,
// read on worker threads as the engine reads it. The first scan must finish within 30 seconds and
// the update after one changed file within 500 ms; five single-file updates are timed and the
// slowest one counts. The measured values are printed as one JSON line (run with --silent=false to
// see them) and copied into the gate report.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { type Analyzer, workerAnalyzer } from '../src/grammar/pool.ts';
import { ProjectIndex } from '../src/index/project-index.ts';

const MODULES = 100;
const PER_MODULE = 100;
const FIRST_SCAN_MS = 30_000;
const UPDATE_MS = 500;
const UPDATES = 5;
const pad = (n: number): string => String(n).padStart(3, '0');

let root: string;
let analyzer: Analyzer;

/** One module folder holds 60 TypeScript, 20 JavaScript and 15 Python files and 5 notes. */
function source(m: number, i: number): [string, string] {
  const dir = `src/m${pad(m)}`;
  const next = `../m${pad((m + 1) % MODULES)}`;
  if (i < 60) {
    const body = [
      `import { v as a } from './f${pad((i + 1) % 60)}';`,
      `import { v as b } from '${next}/f${pad(i)}';`,
      `import express from 'express';`,
      `export const v = [a, b, express, process.env.FLAG_${i % 40} ?? '1'];`,
    ];
    return [`${dir}/f${pad(i)}.ts`, `${body.join('\n')}\n`];
  }
  if (i < 80) {
    const body = [
      `const t = require('./f${pad(i - 60)}');`,
      `const lodash = require('lodash');`,
      'module.exports = { t, lodash };',
    ];
    return [`${dir}/j${pad(i)}.js`, `${body.join('\n')}\n`];
  }
  if (i < 95) {
    const body = [
      'import os',
      'import requests',
      `from .p${pad(i === 94 ? 80 : i + 1)} import run`,
      '',
      `URL = os.environ.get("SERVICE_URL_${i % 10}", "http://localhost")`,
    ];
    return [`${dir}/p${pad(i)}.py`, `${body.join('\n')}\n`];
  }
  return [`${dir}/n${pad(i)}.md`, `# m${pad(m)} note ${i}\n\nnpm run dev\n`];
}

beforeAll(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'prf-tarama-'));
  const manifest = {
    name: 'perf',
    scripts: { dev: 'node src/m000/j060.js' },
    dependencies: { express: '^4.21.0', lodash: '^4.17.21' },
  };
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(root, 'pyproject.toml'), '[project]\nname = "perf"\ndependencies = ["requests>=2.32"]\n');
  for (let m = 0; m < MODULES; m++) {
    fs.mkdirSync(path.join(root, 'src', `m${pad(m)}`), { recursive: true });
    for (let i = 0; i < PER_MODULE; i++) {
      const [rel, body] = source(m, i);
      fs.writeFileSync(path.join(root, ...rel.split('/')), body);
    }
  }
  analyzer = workerAnalyzer();
}, 300_000);

afterAll(async () => {
  await analyzer?.close();
  if (root) fs.rmSync(root, { recursive: true, force: true });
}, 120_000);

describe('[PRF-TARAMA] scan time', () => {
  it('10,000 files: the first scan within 30 s, one changed file within 500 ms', async () => {
    const index = new ProjectIndex(root, { analyzer });
    const began = performance.now();
    const map = await index.scan();
    const firstScanMs = performance.now() - began;
    expect(map.coverage.truncated).toBeUndefined();
    expect(map.stats.files).toBe(MODULES * PER_MODULE + 2);

    const updateMs: number[] = [];
    for (let k = 0; k < UPDATES; k++) {
      const rel = `src/m${pad(k * 17)}/f${pad(k)}.ts`;
      fs.appendFileSync(path.join(root, ...rel.split('/')), `import { v as c${k} } from './f059';\n`);
      const t = performance.now();
      const diff = await index.update([{ kind: 'change', rel }]);
      updateMs.push(performance.now() - t);
      expect(diff.changed).toContain(`file:${rel}`);
      const to = `file:src/m${pad(k * 17)}/f059.ts`;
      expect(index.map?.edges.some((e) => e.kind === 'imports' && e.from === `file:${rel}` && e.to === to)).toBe(true);
    }

    const result = {
      group: 'PRF-TARAMA',
      files: map.stats.files,
      firstScanMs: Math.round(firstScanMs),
      updateMs: updateMs.map((ms) => Math.round(ms)),
      slowestUpdateMs: Math.round(Math.max(...updateMs)),
    };
    console.log(JSON.stringify(result));
    // The gate copies the measurement into its report (tools/gate.ts).
    const metrics = process.env.GATE_METRICS_FILE;
    if (metrics) fs.appendFileSync(metrics, `${JSON.stringify(result)}\n`);

    expect(firstScanMs).toBeLessThan(FIRST_SCAN_MS);
    expect(Math.max(...updateMs)).toBeLessThan(UPDATE_MS);
  }, 180_000);
});
