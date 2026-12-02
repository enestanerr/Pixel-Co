// `hook <kind>` (decision 0032 items 6, 7): the forwarder an agent's command hook runs. It reads the
// hook body from standard input, hands it to the engine and ends. It says nothing, whatever happens,
// and its exit code is always 0. bin.ts comes here before the rest of the CLI loads: the agent waits
// for the hook, and the whole CLI takes longer to load than the hook may take.
import { FORWARD_BUDGET_MS, forwardHook, forwardTarget } from '@seyir/engine/forward';

/** At least this long for the engine, however slow the start was; the agent's own limit is 2 s. */
const MIN_BUDGET_MS = 100;

export async function runHook(
  args: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
  home: string,
  input: AsyncIterable<Uint8Array | string>,
  elapsedMs: number,
): Promise<0> {
  try {
    const budget = Math.max(MIN_BUDGET_MS, FORWARD_BUDGET_MS - elapsedMs);
    await forwardHook(args.length === 1 ? args[0] : undefined, input, forwardTarget(env, home), budget);
  } catch {
    // Never reaches the agent.
  }
  return 0;
}
