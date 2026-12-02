// Where the shots side meets the server side of the preview bench (decision 0030): the server side
// (server manager, file server) answers where the project's app runs now; the shots side (browser,
// checkpoints, timeline) shoots it. Neither imports the other's files.

/** A running app the browser may shoot: only http://127.0.0.1:<port>, never another host. */
export interface PreviewTarget {
  /** `http://127.0.0.1:<port>`: every request of the headless browser outside it is refused. */
  origin: string;
  /** The first address to open (for the engine's file server it carries the one-time key). */
  src: string;
  /** Paths to shoot, the root first, then the person's or the map's pages (at most 1 + SHOT_PAGES_MAX). */
  paths: string[];
}

export interface PreviewTargets {
  /** The app of this project that answers now, or undefined when none runs. */
  target(projectId: string): PreviewTarget | undefined;
}
