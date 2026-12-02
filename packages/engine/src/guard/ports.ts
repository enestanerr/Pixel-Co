// Where A11's engine parts meet (decision 0031). The guard's prompt hook asks the budget brake whether
// the next prompt in a session is to be stopped; the brake answers from what it has already counted,
// at once, without waiting on the store. Each side implements its own half.

export type PromptVerdict = { block: false } | { block: true; thresholdId: string; reason: string };

export interface PromptBrake {
  /** The reason is in the engine's own language (decision 0029 item 19), at most `GUARD_REASON_MAX`. */
  check(sessionId: string, now: number): PromptVerdict;
}
