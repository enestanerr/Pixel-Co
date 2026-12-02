// The analysis thread (docs/10 §4): files are read and parsed here so the engine's own thread keeps
// answering hooks and the Atölye. Messages: a context per scan, then files that name it.
import { parentPort } from 'node:worker_threads';
import type { ScanContext } from '../detectors/detector.ts';
import { type AnalyzeInput, analyzeFile } from './analyze.ts';

const EMPTY: ScanContext = { files: [], stacks: [], packageManagers: {}, projectDirs: [''] };
/** A few scans may overlap (two projects); older contexts are dropped. */
const MAX_CONTEXTS = 8;
const contexts = new Map<number, ScanContext>();

type Message =
  | { type: 'ctx'; id: number; ctx: ScanContext }
  | { type: 'file'; id: number; ctx: number; input: AnalyzeInput };

parentPort?.on('message', (msg: Message) => {
  if (msg.type === 'ctx') {
    contexts.set(msg.id, msg.ctx);
    while (contexts.size > MAX_CONTEXTS) {
      const oldest = contexts.keys().next().value;
      if (oldest === undefined) break;
      contexts.delete(oldest);
    }
    return;
  }
  void analyzeFile(msg.input, contexts.get(msg.ctx) ?? EMPTY).then((out) =>
    parentPort?.postMessage({ id: msg.id, out }),
  );
});
