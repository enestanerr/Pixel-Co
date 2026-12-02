// What the update check sends besides the release address (docs/20 §6, decision 0033): the app's
// command name and version, and nothing that tells one install from another.
// - electron-updater 6.8 sends `x-user-staging-id` with every check: a random id it creates once and
//   keeps in the app's data folder. Its own request headers are applied last (`computeFinalHeaders`
//   in AppUpdater.js), so the fixed value here replaces that id, the same for every install.
// - builder-util-runtime names the request "electron-builder" unless a `User-Agent` is given; it is
//   given here, with the same spelling, so only one is sent.
// Kept apart from updates.ts so a test can read it without Electron.

/** The nil UUID: every install sends this same value. */
export const NO_STAGING_ID = '00000000-0000-0000-0000-000000000000';

export function updateRequestHeaders(cli: string, version: string): Record<string, string> {
  return { 'User-Agent': `${cli}/${version}`, 'x-user-staging-id': NO_STAGING_ID };
}
