// Claude Code status line stdin JSON -> one usage snapshot (A1.5).
// Field names follow https://code.claude.com/docs/en/statusline.md as read on 2026-11-20.
import type { Draft } from '@seyir/core';
import { num, obj, str } from '../json.ts';

/**
 * Claude Code status line stdin JSON -> one usage snapshot.
 * Field names follow https://code.claude.com/docs/en/statusline.md (2026-11-20).
 * `rate_limits` exists only for claude.ai Pro and Max subscribers, after the first response.
 */
export function mapClaudeCodeStatusLine(payload: unknown): Draft[] {
  const p = obj(payload);
  const sessionId = str(p.session_id);
  if (!sessionId) return [];
  const cw = obj(p.context_window);
  const usage = obj(cw.current_usage);
  const inputSide =
    (num(usage.input_tokens) ?? 0) +
    (num(usage.cache_creation_input_tokens) ?? 0) +
    (num(usage.cache_read_input_tokens) ?? 0);
  const rl = obj(p.rate_limits);
  const rateLimits = Object.entries(rl).flatMap(([kind, v]) => {
    const used = num(obj(v).used_percentage);
    const resets = num(obj(v).resets_at);
    return used === undefined
      ? []
      : [{ kind, usedPct: used, ...(resets !== undefined ? { resetsAt: resets * 1000 } : {}) }];
  });
  return [
    {
      sessionId,
      agent: 'claude-code',
      channel: 'statusline',
      kind: 'usage.snapshot',
      rateLimits,
      ...(str(p.prompt_id) ? { promptId: str(p.prompt_id) } : {}),
      ...(inputSide > 0 ? { contextTokens: inputSide } : {}),
      ...(num(cw.context_window_size) ? { contextWindow: num(cw.context_window_size) } : {}),
      ...(num(cw.used_percentage) !== undefined ? { contextPct: num(cw.used_percentage) } : {}),
      ...(num(obj(p.cost).total_cost_usd) !== undefined ? { costUsd: num(obj(p.cost).total_cost_usd) } : {}),
    },
  ];
}
