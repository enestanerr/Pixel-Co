// The preview's journey (decision 0045): how the app came to look as it does now. For an app that runs
// in the bench, one frame of its first screen at each turn's end; for a desktop or mobile app, the
// screenshots its tests and the agent left in the project. Frames are kept by the engine outside the
// project; a project's screenshots are only read where they are.
import { z } from 'zod';
import { CommonQuery } from './schemas.ts';

const count = z.number().int().nonnegative();
const ms = z.number().int().nonnegative();

/** Frames kept per project; past it every second frame between the first and the last goes. */
export const JOURNEY_FRAMES_MAX = 160;
/** Bytes of frames kept per project; past it the same thinning. */
export const JOURNEY_BYTES_MAX = 80 * 1024 * 1024;
/** The shortest time between two frames of a project; a turn in between is shot when it is over. */
export const JOURNEY_GAP_MS = 60_000;
/** The width a frame is shot at. */
export const JOURNEY_WIDTH = 1280;
/** A frame's id: its time and the start of its digest. */
export const JOURNEY_FRAME_ID = /^\d{13}-[0-9a-f]{8}$/;
/** A project's screenshots listed at most, the newest kept. */
export const JOURNEY_SHOTS_MAX = 200;
/** Bytes of a project's screenshot served at most. */
export const JOURNEY_SHOT_BYTES_MAX = 10 * 1024 * 1024;

export const JourneyFrame = z.object({
  id: z.string().regex(JOURNEY_FRAME_ID),
  ts: ms,
  sessionId: z.string().min(1).optional(),
  width: count,
  height: count,
  bytes: count,
});
export type JourneyFrame = z.infer<typeof JourneyFrame>;

export const JOURNEY_IMAGE_TYPES = ['png', 'jpeg', 'webp'] as const;
export type JourneyImageType = (typeof JOURNEY_IMAGE_TYPES)[number];

/** A screenshot a project's tests or agent left: its path from the root and when it was written. */
export const ProjectShot = z.object({
  path: z.string().min(1),
  ts: ms,
  bytes: count,
  type: z.enum(JOURNEY_IMAGE_TYPES),
});
export type ProjectShot = z.infer<typeof ProjectShot>;

/**
 * Whether a frame is taken at each turn's end: `on` while the app runs in the bench and a browser is
 * installed; else why not.
 */
export const JourneyTaking = z.enum(['on', 'no-app', 'no-browser']);
export type JourneyTaking = z.infer<typeof JourneyTaking>;

/** `GET /projects/:id/journey`: the frames and the project's screenshots, each oldest first. */
export const Journey = z.object({
  projectId: z.string(),
  taking: JourneyTaking,
  frames: z.array(JourneyFrame),
  shots: z.array(ProjectShot),
  /** More screenshots were there than the list holds, or the search stopped early. */
  shotsTruncated: z.literal(true).optional(),
});
export type Journey = z.infer<typeof Journey>;

export const JourneyShotQuery = CommonQuery.extend({ path: z.string().min(1).max(1024) });
export type JourneyShotQuery = z.infer<typeof JourneyShotQuery>;
