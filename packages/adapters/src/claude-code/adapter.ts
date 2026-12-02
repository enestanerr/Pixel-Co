// Claude Code behind the adapter interface (docs/16 §2). The functions it wraps stay where they are
// and the engine keeps calling the setup ones directly: levels 2 and 3, the status line, the plugin
// and the guard have their own code there (decision 0032 annex). Through this interface Claude Code
// plans level 1 only.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { AdapterEnv, AgentAdapter, SetupInput, SetupPlan } from '../adapter.ts';
import { discoverClaudeCodeTranscripts } from './discover.ts';
import { checkClaudeCodeHook } from './format.ts';
import { describeTool, mapClaudeCodeHook } from './hook-map.ts';
import { claudeCodeDisplayName } from './meta.ts';
import { checkOtlpLogs, mapOtlpLogs } from './otlp.ts';
import { claudeCodePricing } from './prices.ts';
import { CLAUDE_CODE_PRIVATE_FILES } from './private.ts';
import {
  type ChannelState,
  CLAUDE_CODE_HOOK_EVENTS,
  CLAUDE_CODE_HOOK_PATH,
  inspectClaudeCodeSettings,
  OTLP_INGEST_PATH,
  planClaudeCodeSetup,
  planClaudeCodeUndo,
  type SettingsPlan,
} from './setup.ts';
import { claudeCodeConfigDir, TranscriptParser } from './transcript.ts';

const HIDDEN = '«gizli»';

const configDir = (env: AdapterEnv) => claudeCodeConfigDir(env.env, env.home);
const settingsFile = (env: AdapterEnv) => path.join(configDir(env), 'settings.json');

function asPlan(file: string, plan: SettingsPlan): SetupPlan {
  return {
    files: [{ file, after: plan.changed ? plan.after : undefined }],
    summary: plan.summary,
    warnings: plan.warnings,
    ...(plan.blocked ? { blocked: plan.blocked } : {}),
  };
}

export const claudeCodeAdapter: AgentAdapter = {
  kind: 'claude-code',
  displayName: claudeCodeDisplayName,
  capabilities: {
    hooks: true,
    usage: 'per-request',
    limits: true,
    history: true,
    mcp: true,
    inSessionUi: true,
    guard: true,
  },
  detect: (env) => ({ installed: existsSync(configDir(env)), configDir: configDir(env) }),
  privateFiles: CLAUDE_CODE_PRIVATE_FILES,
  ownPaths: (env) => {
    const p = env.platform === 'win32' ? path.win32 : path.posix;
    return [configDir(env), p.join(env.home, '.claude'), p.join(env.home, '.claude.json')];
  },
  hooks: {
    path: CLAUDE_CODE_HOOK_PATH,
    events: CLAUDE_CODE_HOOK_EVENTS,
    check: checkClaudeCodeHook,
    map: mapClaudeCodeHook,
  },
  otlp: { path: OTLP_INGEST_PATH, checkLogs: checkOtlpLogs, mapLogs: mapOtlpLogs },
  history: {
    discover: (env) => discoverClaudeCodeTranscripts(configDir(env)),
    parser: (file, continued) =>
      new TranscriptParser({
        sessionId: file.sessionId,
        ...(file.agentId ? { agentId: file.agentId } : {}),
        transcriptPath: file.path,
        continued,
      }),
  },
  setup: {
    levels: [1],
    files: (env) => [settingsFile(env)],
    inspect: (input: SetupInput): Record<string, ChannelState> => {
      const state = inspectClaudeCodeSettings(input.texts[settingsFile(input.env)], [], {
        port: input.port,
        token: input.token,
      });
      return { hooks: state.hooks, telemetry: state.telemetry };
    },
    plan: (_level, input) => {
      const file = settingsFile(input.env);
      return asPlan(file, planClaudeCodeSetup({ text: input.texts[file], port: input.port, token: input.token }));
    },
    undo: (input) => {
      const file = settingsFile(input.env);
      return asPlan(file, planClaudeCodeUndo({ text: input.texts[file] }));
    },
    mask: (text, token) => (token ? text.split(token).join(HIDDEN) : text),
  },
  pricing: claudeCodePricing,
  describeTool,
};
