// The product name lives only here (docs/04 §8). Other code reads these constants;
// a literal product name anywhere else fails BRM-MIMARI. Package names are the exception.

export const brand = {
  /** Display name. */
  name: 'Pixel-Co',
  /** Command name on the user's PATH. */
  cli: 'seyir',
  /** Folder under the user's home directory (`~/.seyir`). */
  homeDir: '.seyir',
  /** Name of the MCP server as registered in agent settings. */
  mcpServerName: 'seyir',
  /** Claude Code plugin name. */
  pluginName: 'seyir',
  /** Name of the plugin marketplace the repository is (.claude-plugin/marketplace.json). */
  marketplaceName: 'seyir',
  /** Prefix of every environment variable the product reads (`SEYIR_HOME`, `SEYIR_PORT`...). */
  envPrefix: 'SEYIR_',
  /** Default engine port on 127.0.0.1. */
  defaultPort: 47318,
  /** The desktop app's id (Windows notifications, the installer); Enes may change it before the first release. */
  appId: 'seyir.desktop',
} as const;

export type Brand = typeof brand;

/** Environment variable names derived from the brand prefix. */
export const envVar = {
  home: `${brand.envPrefix}HOME`,
  port: `${brand.envPrefix}PORT`,
  lang: `${brand.envPrefix}LANG`,
  logLevel: `${brand.envPrefix}LOG_LEVEL`,
  noOpen: `${brand.envPrefix}NO_OPEN`,
  /** The engine token as the agent settings carry it (docs/06 §2.1). */
  token: `${brand.envPrefix}TOKEN`,
  /** Development and tests only: the published package an unpackaged desktop app starts from (decision 0033). */
  desktopPackage: `${brand.envPrefix}DESKTOP_PACKAGE`,
  /** Tests: the desktop app makes its window but never shows it, so a test run takes no screen or focus. */
  desktopHidden: `${brand.envPrefix}DESKTOP_HIDDEN`,
} as const;
