// Where Claude Code keeps its session logs (docs/06 §5): `<config>/projects/<project>/<session>.jsonl`
// and `<session>/subagents/agent-<id>.jsonl`. Only `seyir import` reads them; this lists them.
import { type Dirent, existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { HistoryFile } from '../adapter.ts';

const dirs = (p: string): Dirent[] => {
  try {
    return readdirSync(p, { withFileTypes: true });
  } catch {
    return [];
  }
};

function fileOf(p: string, sessionId: string, agentId?: string): HistoryFile | undefined {
  try {
    const st = statSync(p);
    return { path: p, sessionId, ...(agentId ? { agentId } : {}), size: st.size, mtimeMs: st.mtimeMs };
  } catch {
    return undefined;
  }
}

/** Every session log under the config folder, sorted by path. */
export function discoverClaudeCodeTranscripts(configDir: string): HistoryFile[] {
  const projects = path.join(configDir, 'projects');
  if (!existsSync(projects)) return [];
  const out: HistoryFile[] = [];
  const add = (f: HistoryFile | undefined) => {
    if (f) out.push(f);
  };
  for (const project of dirs(projects)) {
    if (!project.isDirectory()) continue;
    const dir = path.join(projects, project.name);
    for (const entry of dirs(dir)) {
      if (entry.isFile() && entry.name.endsWith('.jsonl')) {
        add(fileOf(path.join(dir, entry.name), entry.name.slice(0, -'.jsonl'.length)));
      } else if (entry.isDirectory()) {
        const sub = path.join(dir, entry.name, 'subagents');
        for (const f of dirs(sub)) {
          const m = /^agent-(.+)\.jsonl$/.exec(f.name);
          if (f.isFile() && m?.[1]) add(fileOf(path.join(sub, f.name), entry.name, m[1]));
        }
      }
    }
  }
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
