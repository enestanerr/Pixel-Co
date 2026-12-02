// `POST /mcp` (docs/12 §1, decision 0028 item 1): the engine's MCP server on its own port, behind the same
// loopback, Host and Origin checks and the same token as every route, then the MCP library's own Host
// and Origin checks. The protocol is stateless, so only POST is served; any other method is `405`.
// The library reads at most 512 KiB of a request body. The plugin's own entry calls `/mcp?via=plugin`:
// a request of it that passed every check is noted, so setup knows the plugin's entry works (A9).
import {
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
  localhostAllowedOrigins,
  type McpHttpHandler,
  originValidationResponse,
} from '@modelcontextprotocol/server';
import type { Hono } from 'hono';
import type { PluginRoute } from '../setup/heard.ts';
import { viaPlugin } from './ingest.ts';

export interface McpRouteDeps {
  handler: Pick<McpHttpHandler, 'fetch'>;
  /** Told when the plugin's own MCP entry (`?via=plugin`) reached the route. */
  heard?: (route: PluginRoute) => void;
}

export const MCP_PATH = '/mcp';

const notAllowed = (): Response => new Response(null, { status: 405, headers: { allow: 'POST' } });

export function mountMcp(app: Hono, deps: McpRouteDeps): void {
  app.post(MCP_PATH, (c) => {
    const request = c.req.raw;
    const refused =
      hostHeaderValidationResponse(request, localhostAllowedHostnames()) ??
      originValidationResponse(request, localhostAllowedOrigins());
    if (refused) return refused;
    if (viaPlugin(c)) {
      try {
        deps.heard?.('mcp');
      } catch {
        // noting it never stands between the agent and its tools
      }
    }
    return deps.handler.fetch(request);
  });
  app.on(['GET', 'HEAD', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'], MCP_PATH, notAllowed);
}
