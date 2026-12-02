// Gemini CLI's built-in tool names -> the common tool classes (docs/16 §4, decision 0032 item 16).
// Tool names follow packages/core/src/tools/tool-names.ts of google-gemini/gemini-cli (main, read on
// 2026-11-22, R-44). The fields inside `tool_input` are not documented (the hook reference says
// nothing of them): only a field that is there is read, and no path is made up. A field that may
// hold a prompt or a file's content (`prompt`, `content`, `new_string`) is never read.
import { classifyCommand, isSensitivePath, redactClip, type ToolCategory } from '@seyir/core';
import { clipPath, MAX_EVENT_PATH, type ToolView } from '../claude-code/hook-map.ts';
import { arr, type Json, obj, str } from '../json.ts';

const safe = (s: string | undefined, max: number): string | undefined =>
  s === undefined ? undefined : redactClip(s, max);

/** Tools that name one file or folder. */
const PATH_TOOLS: Readonly<Record<string, ToolCategory>> = {
  write_file: 'create',
  replace: 'edit',
  read_file: 'read',
  list_directory: 'read',
};
/** Tools that search under a folder for a pattern. */
const SEARCH_TOOLS: ReadonlySet<string> = new Set(['glob', 'grep_search', 'search_file_content']);
const PLAN_TOOLS: ReadonlySet<string> = new Set(['write_todos', 'enter_plan_mode', 'exit_plan_mode']);

/** The first path-like field the input carries, cut to what an event holds. */
function pathOf(input: Json): string | undefined {
  const raw = str(input.file_path) ?? str(input.absolute_path) ?? str(input.dir_path) ?? str(input.path);
  return raw === undefined ? undefined : clipPath(raw, MAX_EVENT_PATH);
}

/** What a Gemini CLI tool call touches, reduced to what is safe to store and useful to narrate. */
export function describeGeminiTool(tool: string, input: Json): ToolView {
  const i = obj(input);
  if (tool === 'run_shell_command') {
    const command = str(i.command);
    const category = classifyCommand(command ?? '').category;
    return { category, ...(command ? { target: safe(command, 300) } : {}), paths: [], shell: true };
  }
  const pathCategory = PATH_TOOLS[tool];
  if (pathCategory) {
    const p = pathOf(i);
    return { category: pathCategory, ...(p ? { target: p } : {}), paths: p ? [p] : [] };
  }
  if (tool === 'read_many_files') {
    // A list of globs, not paths: only the first one, as the target.
    const first = [...arr(i.include), ...arr(i.paths)].map(str).find((x) => x !== undefined);
    const target = first === undefined ? undefined : clipPath(first, 300);
    return { category: 'read', ...(target ? { target } : {}), paths: [] };
  }
  if (SEARCH_TOOLS.has(tool)) {
    const p = pathOf(i);
    const target = p ?? str(i.pattern);
    return { category: 'search', ...(target ? { target } : {}), paths: p ? [p] : [] };
  }
  if (tool === 'web_fetch') {
    let host: string | undefined;
    try {
      host = new URL(str(i.url) ?? '').host || undefined;
    } catch {
      host = undefined;
    }
    return { category: 'web', ...(host ? { target: host } : {}), paths: [] };
  }
  if (tool === 'google_web_search') {
    const target = safe(str(i.query), 120);
    return { category: 'web', ...(target ? { target } : {}), paths: [] };
  }
  if (PLAN_TOOLS.has(tool)) return { category: 'plan', paths: [] };
  if (tool === 'ask_user') return { category: 'ask', paths: [] };
  if (tool === 'invoke_agent') {
    const target = safe(str(i.description) ?? str(i.agent_name), 120);
    return { category: 'delegate', ...(target ? { target } : {}), paths: [] };
  }
  if (tool.startsWith('mcp_') && tool.length > 4) {
    // `mcp_<server>_<tool>`: a server name has no underscore, so the first one after the prefix splits.
    const rest = tool.slice(4);
    const at = rest.indexOf('_');
    const target = at > 0 ? `${rest.slice(0, at)} · ${rest.slice(at + 1)}` : rest;
    return { category: 'mcp', target: redactClip(target, 300), paths: [] };
  }
  return { category: 'other', paths: [] };
}

/** The tool.started fields of a call; the target is filtered unless it is only a sensitive path. */
export function geminiToolStartFields(
  tool: string,
  input: Json,
): { category: ToolCategory; paths: string[]; target?: string; shell?: true } {
  const view = describeGeminiTool(tool, input);
  const target =
    view.paths.some(isSensitivePath) && view.target !== undefined ? clipPath(view.target, 300) : safe(view.target, 300);
  return {
    category: view.category,
    paths: view.paths,
    ...(target ? { target } : {}),
    ...(view.shell ? { shell: true as const } : {}),
  };
}
