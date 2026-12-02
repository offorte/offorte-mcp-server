import { McpServer } from '@modelcontextprotocol/server';
import { HOSTED_NOTE } from '../instructions.js';
import { registerTools, TOOLS } from '../tools/register.js';
import type { OfforteCredentials } from '../utils/requests.js';
import type { Tool } from './tool.js';

export const SERVER_NAME = 'Offorte Proposals';

/** Short on purpose: clients add server instructions to every prompt. get_initial_context returns the full instructions. */
export const SERVER_INSTRUCTIONS =
	'Call get_initial_context once at the start of each conversation. It returns the account context and the guide for tasks with several steps.';

export const HOSTED_SERVER_INSTRUCTIONS = `${SERVER_INSTRUCTIONS} ${HOSTED_NOTE}`;

/** Not on the hosted server, and no option turns it on (D-34) */
export const HOSTED_EXCLUDED_TOOLS: readonly string[] = ['send_proposal'];

/** Far above a normal API answer, and below the 60-second default request timeout of the SDK client */
export const API_TIMEOUT_MS = 30_000;

// tools/list is the same for every account, but only the requesting client may cache it
const TOOLS_LIST_CACHE_TTL_MS = 5 * 60 * 1000;

export interface CreateServerOptions {
	/** Not set: each tool call takes the credentials from the authInfo of its own request (see toAuthInfo) */
	credentials?: OfforteCredentials;
	apiHost: string;
	version: string;
	/** Require get_initial_context before other tools. Use it only for a server that lives as long as its connection. */
	guard?: boolean;
	apiTimeoutMs?: number;
	/** The hosted service rules: lean results and errors, no viewer links, no send_proposal (D-19, D-34, D-40). The self-hosted entries never set it. */
	hosted?: boolean;
	/** The tools to register. Default: all tools. */
	tools?: readonly Tool[];
	/** Default: offorte-mcp-server/<version> */
	userAgent?: string;
}

/** Builds a new server for one connection (stdio) or one request (HTTP). It holds no state that another instance can see. */
export function createServer({
	credentials,
	apiHost,
	version,
	guard = false,
	apiTimeoutMs = API_TIMEOUT_MS,
	hosted = false,
	tools = TOOLS,
	userAgent = `offorte-mcp-server/${version}`,
}: CreateServerOptions): McpServer {
	const server = new McpServer(
		{ name: SERVER_NAME, version },
		{
			instructions: hosted ? HOSTED_SERVER_INSTRUCTIONS : SERVER_INSTRUCTIONS,
			cacheHints: { 'tools/list': { ttlMs: TOOLS_LIST_CACHE_TTL_MS, cacheScope: 'private' } },
		},
	);
	const registered = hosted ? tools.filter((tool) => !HOSTED_EXCLUDED_TOOLS.includes(tool.name)) : tools;

	registerTools({ server, tools: registered, credentials, apiHost, apiTimeoutMs, guard, hosted, userAgent });

	return server;
}
