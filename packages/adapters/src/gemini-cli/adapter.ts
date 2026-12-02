// Gemini CLI behind the adapter interface (docs/16 §4, decision 0032). Live tool events come from
// command hooks through the forwarder, per-request usage from the telemetry's logs, past sessions
// from the chat files. There is no limit percentage and no guard (decision 0032 item 8); the price
// table is empty until the vendor's prices are checked (item 15).
//
// The hook mapper keeps the open tool calls of each session in memory (tool-match.ts): a call
// started before the engine restarted closes under an id of its own.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { noPricing } from '@seyir/core';
import type { AdapterEnv, AgentAdapter } from '../adapter.ts';
import { GeminiChatParser } from './chat.ts';
import { discoverGeminiChats, geminiDir } from './discover.ts';
import { checkGeminiHook, createGeminiHookMap, GEMINI_HOOK_EVENTS, GEMINI_HOOK_PATH } from './hook-map.ts';
import { checkGeminiLogs, GEMINI_OTLP_PATH, mapGeminiLogs } from './otlp.ts';
import { GEMINI_PRIVATE_FILES, geminiOwnPaths } from './private.ts';
import { inspectGeminiSettings, maskGeminiSettings, planGeminiSetup, planGeminiUndo } from './setup.ts';
import { describeGeminiTool } from './tools.ts';

/** The user settings file Seyir writes (decision 0032 item 9). */
export const geminiSettingsFile = (env: AdapterEnv): string => path.join(geminiDir(env), 'settings.json');

export const geminiCliAdapter: AgentAdapter = {
  kind: 'gemini-cli',
  displayName: 'Gemini CLI',
  capabilities: {
    hooks: true,
    usage: 'per-request',
    limits: false,
    history: true,
    // `general.sessionRetention`: sessions older than 30 days are deleted by Gemini CLI itself (docs/16 §4).
    historyDays: 30,
    mcp: true,
    inSessionUi: false,
    guard: false,
  },
  detect: (env) => ({ installed: existsSync(geminiDir(env)), configDir: geminiDir(env) }),
  privateFiles: GEMINI_PRIVATE_FILES,
  ownPaths: geminiOwnPaths,
  hooks: {
    path: GEMINI_HOOK_PATH,
    events: GEMINI_HOOK_EVENTS,
    check: checkGeminiHook,
    map: createGeminiHookMap(),
  },
  otlp: { path: GEMINI_OTLP_PATH, checkLogs: checkGeminiLogs, mapLogs: mapGeminiLogs },
  history: {
    discover: (env) => discoverGeminiChats(geminiDir(env)),
    parser: (file, continued) =>
      new GeminiChatParser({
        sessionId: file.sessionId,
        ...(file.cwd ? { cwd: file.cwd } : {}),
        transcriptPath: file.path,
        continued,
        document: file.path.endsWith('.json'),
      }),
    // The hook mapper makes its own tool ids: a session it watched would come in twice (annex 9).
    skipWatched: true,
  },
  setup: {
    levels: [1, 2],
    files: (env) => [geminiSettingsFile(env)],
    inspect: (input) => inspectGeminiSettings(input, geminiSettingsFile(input.env)),
    plan: (level, input) => planGeminiSetup(level, input, geminiSettingsFile(input.env)),
    undo: (input) => planGeminiUndo(input, geminiSettingsFile(input.env)),
    mask: maskGeminiSettings,
  },
  pricing: noPricing,
  describeTool: describeGeminiTool,
};
