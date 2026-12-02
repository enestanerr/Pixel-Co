// The adapters this build knows (docs/16 §2). The engine reaches an agent only through this list:
// its receivers, history import and setup are mounted once per adapter.
import type { AdapterEnv, AgentAdapter } from './adapter.ts';
import { claudeCodeAdapter } from './claude-code/adapter.ts';
import { codexAdapter } from './codex/adapter.ts';
import { geminiCliAdapter } from './gemini-cli/adapter.ts';

export const ADAPTERS: readonly AgentAdapter[] = [claudeCodeAdapter, codexAdapter, geminiCliAdapter];

/** The adapter of an agent kind; undefined for `unknown` and for a kind this build lacks. */
export function adapterFor(kind: string): AgentAdapter | undefined {
  return ADAPTERS.find((a) => a.kind === kind);
}

/** Every adapter's own file patterns (decision 0022 item 5): the map and the guard know them all. */
export const AGENT_PRIVATE_FILES: readonly RegExp[] = ADAPTERS.flatMap((a) => a.privateFiles);

/** Every adapter's own folders and files, each once. */
export function agentOwnPaths(env: AdapterEnv): string[] {
  return [...new Set(ADAPTERS.flatMap((a) => a.ownPaths(env)))];
}

/** An agent's name to show; a kind without an adapter shows its own id. */
export function agentDisplayName(kind: string): string {
  return adapterFor(kind)?.displayName ?? kind;
}
