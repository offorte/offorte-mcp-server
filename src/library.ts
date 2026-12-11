/**
 * The library entry: `@offorte/mcp-server/dist/library.js`.
 * Importing it starts no server and reads no environment. `dist/server.js` stays the command-line program.
 */
// Use this handler with createServer. The createMcpHandler of another copy of the SDK does not recognize the server that createServer builds.
// eslint-disable-next-line no-restricted-imports -- a re-export for library users, not a use in the core
export { createMcpHandler } from '@modelcontextprotocol/server';
export { credentialsFromAuthInfo, toAuthInfo } from './core/auth.js';
export { API_TIMEOUT_MS, createServer, type CreateServerOptions, SERVER_INSTRUCTIONS, SERVER_NAME } from './core/server.js';
export type { Tool, ToolAnnotations, ToolContext, ToolValue } from './core/tool.js';
export { TOOLS } from './tools/register.js';
export { UserError } from './utils/errors.js';
export type { OfforteApi, OfforteCredentials } from './utils/requests.js';
