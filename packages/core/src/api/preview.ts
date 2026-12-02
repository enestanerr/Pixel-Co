// The preview bench (docs/14, docs/18 §6, decision 0030): the project's running app in a frame, its
// screenshots on the visual timeline, and the API try-out. These are the shapes on the wire; the engine
// finds, starts, checks and asks; the Workshop draws and never talks to the previewed app itself, except
// through the frame.
import { z } from 'zod';
import { SetupNote } from './setup.ts';
import { Checkpoint } from './tasks.ts';

const ms = z.number().int().nonnegative();
const id = z.string().min(1).max(200);
const port = z.number().int().min(1).max(65_535);

/** Ports looked at, on 127.0.0.1 only, besides the one the project names (docs/14 §2). */
export const PREVIEW_PORTS = [3000, 5173, 4321, 8000, 8080, 4200] as const;
/** A server the engine starts must open its port within this time, or the start failed (docs/14 §2). */
export const PREVIEW_START_MS = 60_000;
/** Lines of a started server's output kept, each through the secret filter (docs/14 §2). */
export const PREVIEW_OUTPUT_LINES = 200;
/** The status strip's check of the app's root, at most this often (docs/14 §3). */
export const PREVIEW_HEALTH_MS = 15_000;
/** After a file of the interface layer changes, the frame is reloaded if it showed no activity in this time. */
export const PREVIEW_RELOAD_MS = 2_000;
/** How long the start code of `GET …/preview` is good for (docs/18 §6). */
export const PREVIEW_PLAN_MS = 10 * 60_000;
/** The frame's sandbox, never more (docs/14 §3, İ-08). */
export const PREVIEW_SANDBOX = 'allow-scripts allow-forms allow-same-origin allow-popups';
/**
 * The frame's sandbox inside the desktop app: no popups. The app hands a new window's address to the
 * person's own browser, and it cannot tell which frame asked or whether a click did, so a script of the
 * previewed app could open any page there unasked (security finding G14 at the A13 gate). The app's own
 * preview window opens the project's pages instead.
 */
export const PREVIEW_SANDBOX_DESKTOP = 'allow-scripts allow-forms allow-same-origin';

/** The device frames (docs/14 §3): width and height in CSS pixels, upright; `full` takes the pane's width. */
export const PREVIEW_DEVICES = [
  { id: 'phone', width: 390, height: 844 },
  { id: 'tablet', width: 820, height: 1180 },
  { id: 'desktop', width: 1280, height: 800 },
] as const;
export type PreviewDeviceId = (typeof PREVIEW_DEVICES)[number]['id'] | 'full';

/** Screenshots (docs/14 §4): three widths, the first screen only, up to this height. */
export const SHOT_WIDTHS = [390, 820, 1280] as const;
export const SHOT_HEIGHT_MAX = 2000;
/** Pages shot besides the root, from the map or the person's list. */
export const SHOT_PAGES_MAX = 5;
/** All screenshots together, per engine home; past it the oldest checkpoints' shots go. */
export const SHOTS_BYTES_MAX = 500 * 1024 * 1024;
/** Comparison: a pixel has changed when a channel differs by more than this share of its range (docs/14 §5). */
export const SHOT_DIFF_THRESHOLD = 0.02;
/** A shot's file name: `<page>-<width>.png`, the page as a slug the engine makes. */
export const SHOT_NAME = /^[a-z0-9][a-z0-9-]{0,79}-(390|820|1280)\.png$/;

/** What the project can show (docs/14 §1). */
export const PreviewKind = z.enum(['app', 'api', 'static', 'none']);
export type PreviewKind = z.infer<typeof PreviewKind>;

/** Where a start command comes from (docs/14 §2): the desktop app's launch file, a package script, Python, or the engine's own file server. */
export const PreviewSource = z.enum(['launch', 'script', 'python', 'static']);
export type PreviewSource = z.infer<typeof PreviewSource>;

export const PreviewCandidate = z.object({
  /** Stable within the project (`script:dev`, `launch:<name>`, `python:uvicorn`, `static`). */
  id,
  source: PreviewSource,
  /** The command as one line, to read before approving; for `static` the folder it serves. */
  text: z.string().min(1),
  /**
   * What that command runs, to read before approving (decision 0030 item 18): for a package script its
   * body and the `pre`/`post` scripts the package manager runs with it, as `name: body`, each through the
   * secret filter and cleaned of control, bidi and invisible characters.
   */
  runs: z.array(z.string()).optional(),
  /** Program (absolute path) and arguments, run without a shell; absent for `static`. */
  argv: z.array(z.string().min(1)).min(1).optional(),
  /** The absolute folder it runs in, inside the project root. */
  cwd: z.string().min(1),
  /** The port it should open, when known (launch file, a flag, the map). */
  port: port.optional(),
  /** The path to open first (the launch file's `url`), `/` when not given. */
  path: z.string().min(1).max(2048).optional(),
  /** The candidate saved for this project (docs/14 §2: the person's choice is kept). */
  chosen: z.boolean(),
  /** Why the engine will not run it; the person may run it and connect. */
  blocked: SetupNote.optional(),
});
export type PreviewCandidate = z.infer<typeof PreviewCandidate>;

export const PreviewState = z.enum(['off', 'starting', 'running', 'failed']);
export type PreviewState = z.infer<typeof PreviewState>;
/** `engine`: started by the engine (stopped with it); `agent`: an agent's serve command; `found`: a port answered. */
export const PreviewBy = z.enum(['engine', 'agent', 'found']);
export type PreviewBy = z.infer<typeof PreviewBy>;
/** The status strip (docs/14 §3): 2xx and 3xx green, 4xx yellow, 5xx or no answer red. */
export const PreviewHealth = z.enum(['green', 'yellow', 'red', 'unknown']);
export type PreviewHealth = z.infer<typeof PreviewHealth>;

export const PreviewServer = z.object({
  state: PreviewState,
  by: PreviewBy.optional(),
  candidateId: id.optional(),
  port: port.optional(),
  /**
   * What the frame loads: `http://127.0.0.1:<port>` and the first path; another origin than the
   * Workshop's. For the engine's file server it carries the one-time key of decision 0030.
   */
  src: z.string().min(1).optional(),
  /** `http://127.0.0.1:<port>`: the only origin the address bar may go to. */
  origin: z.string().min(1).optional(),
  startedAt: ms.optional(),
  health: PreviewHealth,
  healthAt: ms.optional(),
  /** The root's HTTP status at the last check. */
  status: z.number().int().optional(),
  /** `false` when the app refuses frames (`X-Frame-Options`, `frame-ancestors`): offer a new tab and screenshots. */
  framable: z.boolean().optional(),
  /** One plain line (docs/14 §2): running, failed to start, did not open its port in time, stopped. */
  note: SetupNote.optional(),
  /** The last lines of a started server's output, secrets filtered; shown in the expert mode. */
  output: z.array(z.string()).max(PREVIEW_OUTPUT_LINES).optional(),
});
export type PreviewServer = z.infer<typeof PreviewServer>;

/** A page to shoot and to jump to: from the map, or set by the person. */
export const PreviewPage = z.object({ path: z.string().min(1).max(2048), from: z.enum(['map', 'person']) });
export type PreviewPage = z.infer<typeof PreviewPage>;

/** An endpoint of the try-out (docs/14 §6), from the map; `sample` from its schema when known, else `{}`. */
export const TryEndpoint = z.object({
  method: z.string().min(1).max(16),
  path: z.string().min(1).max(2048),
  params: z.array(z.string()),
  sample: z.string().optional(),
});
export type TryEndpoint = z.infer<typeof TryEndpoint>;

/** `GET /projects/:id/preview`. */
export const PreviewStatus = z.object({
  projectId: id,
  kind: PreviewKind,
  server: PreviewServer,
  candidates: z.array(PreviewCandidate),
  /** The code `start` needs, good once, until `expiresAt`; present when something can be started or joined. */
  planId: z.string().optional(),
  expiresAt: ms.optional(),
  /** Ports of the known list (and the project's own) answering on 127.0.0.1 now, not started by the engine: offered to join. */
  listening: z.array(port),
  /** The root is always shot; these besides it (at most SHOT_PAGES_MAX), and the frame's quick list. */
  pages: z.array(PreviewPage).max(SHOT_PAGES_MAX),
  /** Every page the map knows, for the quick list (docs/10 §8.3). */
  mapPages: z.array(z.string()),
  /** The project's own API documentation page, when it answers (docs/14 §6). */
  docsPath: z.enum(['/docs', '/swagger', '/redoc']).optional(),
  endpoints: z.array(TryEndpoint),
  /** Whether a system browser was found for screenshots (docs/14 §4). */
  browser: z.enum(['found', 'none']),
  /** For a project with nothing to show (docs/14 §1): its run commands and the last test run. */
  nothing: z
    .object({
      commands: z.array(z.string()),
      lastTest: z.object({ ts: ms, text: z.string() }).optional(),
    })
    .optional(),
});
export type PreviewStatus = z.infer<typeof PreviewStatus>;

const planId = z.string().min(1).max(128);

/** `POST /projects/:id/preview/start`: run a candidate, or join a port already answering. */
export const PreviewStartBody = z.union([
  z.object({ planId, candidateId: id }).strict(),
  z.object({ planId, join: port }).strict(),
]);
export type PreviewStartBody = z.infer<typeof PreviewStartBody>;

/** `PUT /projects/:id/preview/pages`: the pages to shoot besides the root. */
export const PreviewPagesBody = z.object({
  paths: z.array(z.string().min(1).max(2048)).max(SHOT_PAGES_MAX),
});
export type PreviewPagesBody = z.infer<typeof PreviewPagesBody>;

/** The try-out (docs/14 §6). */
export const TRY_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'] as const;
export const TRY_REQUEST_MAX = 64 * 1024;
export const TRY_RESPONSE_MAX = 100 * 1024;
export const TRY_TIMEOUT_MS = 30_000;

/**
 * `POST /projects/:id/preview/request`. Only a path: the engine sends it to the running server's port on
 * 127.0.0.1 and nowhere else. A method other than GET needs `confirm: true` on every request.
 */
export const TryRequest = z.object({
  method: z.enum(TRY_METHODS),
  path: z.string().min(1).max(2048),
  headers: z.record(z.string().min(1).max(256), z.string().max(8192)).optional(),
  body: z.string().max(TRY_REQUEST_MAX).optional(),
  confirm: z.literal(true).optional(),
});
export type TryRequest = z.infer<typeof TryRequest>;

/** The answer: never stored; headers and body through the secret filter; the body cut at TRY_RESPONSE_MAX bytes. */
export const TryResponse = z.object({
  status: z.number().int(),
  ms: z.number().nonnegative(),
  headers: z.array(z.tuple([z.string(), z.string()])),
  body: z.string(),
  truncated: z.boolean(),
  contentType: z.string().optional(),
});
export type TryResponse = z.infer<typeof TryResponse>;

/** `POST /projects/:id/checkpoints` (the button, A10.4): a label is optional. */
export const CheckpointBody = z.object({ label: z.string().min(1).max(200).optional() }).strict();
export type CheckpointBody = z.infer<typeof CheckpointBody>;

export const Shot = z.object({
  page: z.string().min(1),
  width: z.union([z.literal(390), z.literal(820), z.literal(1280)]),
  height: z.number().int().positive(),
  /** File name for `GET …/checkpoints/:cid/shots/:name`. */
  name: z.string().regex(SHOT_NAME),
  bytes: z.number().int().nonnegative(),
});
export type Shot = z.infer<typeof Shot>;

/** `pending` while the engine shoots; `none` with a note (no server, no browser, failed, removed for space). */
export const ShotsState = z.enum(['pending', 'done', 'none']);
export type ShotsState = z.infer<typeof ShotsState>;

/** `GET /projects/:id/checkpoints/:cid/shots`. */
export const CheckpointShots = z.object({
  checkpointId: id,
  state: ShotsState,
  items: z.array(Shot),
  note: SetupNote.optional(),
});
export type CheckpointShots = z.infer<typeof CheckpointShots>;

/** One point of the visual timeline (docs/14 §5): the checkpoint, the step done by then, and what changed since the one before. */
export const TimelineItem = z.object({
  checkpoint: Checkpoint,
  step: z.string().optional(),
  shots: ShotsState,
  /** The root at 1280, for the strip. */
  thumb: z.string().regex(SHOT_NAME).optional(),
  /** Files written between the previous checkpoint and this one (at most 50, then `filesTotal`). */
  files: z.array(z.string()),
  filesTotal: z.number().int().nonnegative(),
});
export type TimelineItem = z.infer<typeof TimelineItem>;

/** `GET /projects/:id/preview/timeline`: oldest first. */
export const Timeline = z.object({ items: z.array(TimelineItem) });
export type Timeline = z.infer<typeof Timeline>;
