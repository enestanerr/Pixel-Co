// Codex CLI behind the adapter interface (docs/16 §1–§3, decision 0032). Live events come from its
// command hooks through the forwarder; usage and limits from the tail of its session file, the one
// exception to İ-04 (item 1); past sessions from its rollout files; setup writes `hooks.json` (level 1)
// and one MCP table in `config.toml` (level 2). There is no guard (item 8), no in-session interface,
// and no price table yet (item 15): every cost stays unknown.
import { existsSync } from 'node:fs';
import { noPricing } from '@seyir/core';
import type { AgentAdapter } from '../adapter.ts';
import { codexHome, codexLiveAllowed, codexTranscriptPath, discoverCodexRollouts } from './discover.ts';
import { CODEX_HOOK_EVENTS, CODEX_HOOK_PATH, checkCodexHook, describeCodexTool, mapCodexHook } from './hook-map.ts';
import { CODEX_PRIVATE_FILES, codexOwnPaths } from './private.ts';
import { CodexLiveReader, CodexRolloutParser } from './rollout.ts';
import {
  codexConfigFile,
  codexHooksFile,
  inspectCodexSetup,
  maskCodexText,
  planCodexSetup,
  planCodexUndo,
} from './setup.ts';

export const codexAdapter: AgentAdapter = {
  kind: 'codex',
  displayName: 'Codex CLI',
  capabilities: {
    hooks: true,
    usage: 'per-request',
    limits: true,
    history: true,
    mcp: true,
    inSessionUi: false,
    guard: false,
  },
  detect: (env) => ({ installed: existsSync(codexHome(env)), configDir: codexHome(env) }),
  privateFiles: CODEX_PRIVATE_FILES,
  ownPaths: codexOwnPaths,
  hooks: { path: CODEX_HOOK_PATH, events: CODEX_HOOK_EVENTS, check: checkCodexHook, map: mapCodexHook },
  history: {
    discover: (env) => discoverCodexRollouts(codexHome(env)),
    parser: (file, continued) =>
      new CodexRolloutParser({ sessionId: file.sessionId, transcriptPath: file.path, continued }),
  },
  live: {
    pathOf: codexTranscriptPath,
    allowed: codexLiveAllowed,
    reader: (sessionId) => new CodexLiveReader(sessionId),
  },
  setup: {
    levels: [1, 2],
    files: (env) => [codexHooksFile(env), codexConfigFile(env)],
    inspect: inspectCodexSetup,
    plan: planCodexSetup,
    undo: planCodexUndo,
    mask: maskCodexText,
  },
  pricing: noPricing,
  describeTool: describeCodexTool,
};
