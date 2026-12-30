/** Paths of the MCP server: the short one shown to people and the older one connected agents still use. */
export const MCP_PATHS = ['mcp', 'api/mcp'];

/** Controller paths Nest serves as they are, without the global prefix `api`. */
export const UNPREFIXED: readonly string[] = MCP_PATHS;

/** An address the API answers, never the web app. */
export const isApiPath = (path: string) => /^\/(?:api|mcp)(?:\/|$)/.test(path);
