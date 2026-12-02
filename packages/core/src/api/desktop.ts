// The desktop app's update card (docs/21 §4, A13.4, decision 0033): what the app's main process
// answers the workshop through the bridge, read by the workshop as any outside data.
import { z } from 'zod';

export const UPDATE_STATES = [
  'idle',
  'checking',
  'none',
  'found',
  'downloading',
  'ready',
  'failed',
  'no-feed',
] as const;
export type UpdateState = (typeof UPDATE_STATES)[number];

export const DesktopUpdates = z.object({
  /** The app's own version. */
  version: z.string().min(1).max(64),
  /** The check when the app opens; off by default. */
  auto: z.boolean(),
  state: z.enum(UPDATE_STATES),
  /** The version found or downloaded (`found`, `downloading`, `ready`). */
  found: z.string().min(1).max(64).optional(),
});
export type DesktopUpdates = z.infer<typeof DesktopUpdates>;

/** The words of each state, from the desktop catalog; `idle` and `checking` have none of their own. */
export const UPDATE_STATE_KEYS = {
  none: 'desktop.update.none',
  found: 'desktop.update.found',
  downloading: 'desktop.update.downloading',
  ready: 'desktop.update.ready',
  failed: 'desktop.update.failed',
  'no-feed': 'desktop.update.noFeed',
} as const satisfies Partial<Record<UpdateState, string>>;
