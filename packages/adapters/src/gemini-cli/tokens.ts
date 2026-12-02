// Gemini's token counts -> the event schema's (docs/07 §5). Both sources give the same six numbers:
// the telemetry's `gemini_cli.api_response` (`input_token_count`, `output_token_count`,
// `cached_content_token_count`, `thoughts_token_count`, `tool_token_count`, `total_token_count`;
// docs/cli/telemetry.md, R-43) and a chat file message's `tokens` (`input`, `output`, `cached`,
// `thoughts`, `tool`, `total`; chatRecordingTypes.ts, R-43).
//
// The schema counts input without the cache read, and every count once (input + cache read +
// output is the request). Whether Gemini's input holds the cached part, and whether thoughts and
// tool-use tokens sit inside the output and input, is read from the total each request carries:
// - total = input + output + thoughts + tool: the cache is part of the input and thoughts and tool
//   prompts are counted apart. Input without cache = input - cached + tool; output = output + thoughts.
// - total = input + cached + output + thoughts + tool: the cache is counted apart from the input.
// - no total, or neither sum: input - cached when the cache fits in the input, output as given, and
//   thoughts and tool tokens are left out. Fewer tokens than spent, never the same ones twice.
import { num } from '../json.ts';

export interface GeminiTokenCounts {
  input?: unknown;
  output?: unknown;
  cached?: unknown;
  thoughts?: unknown;
  tool?: unknown;
  total?: unknown;
}

export interface GeminiUsageTokens {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
}

/** A count as a whole non-negative number; numeric text too (OTLP JSON carries int64 as text). */
export function tokenCount(v: unknown): number | undefined {
  const n = typeof v === 'string' && /^\d{1,15}$/.test(v.trim()) ? Number(v.trim()) : num(v);
  return n !== undefined && n >= 0 ? Math.floor(n) : undefined;
}

/** The request's tokens in the schema's terms; undefined when neither input nor output is there. */
export function geminiUsage(t: GeminiTokenCounts): GeminiUsageTokens | undefined {
  const rawInput = tokenCount(t.input);
  const rawOutput = tokenCount(t.output);
  if (rawInput === undefined && rawOutput === undefined) return undefined;
  const input = rawInput ?? 0;
  const output = rawOutput ?? 0;
  const cached = tokenCount(t.cached) ?? 0;
  const thoughts = tokenCount(t.thoughts) ?? 0;
  const tool = tokenCount(t.tool) ?? 0;
  const total = tokenCount(t.total);
  const withoutCache = cached <= input ? input - cached : input;
  if (total !== undefined && cached > 0 && total === input + cached + output + thoughts + tool) {
    return { inputTokens: input + tool, outputTokens: output + thoughts, cacheReadTokens: cached };
  }
  if (total !== undefined && total === input + output + thoughts + tool) {
    return { inputTokens: withoutCache + tool, outputTokens: output + thoughts, cacheReadTokens: cached };
  }
  return { inputTokens: withoutCache, outputTokens: output, cacheReadTokens: cached };
}
