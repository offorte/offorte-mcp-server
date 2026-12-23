import type { Server } from 'node:http';
import { serve } from '@hono/node-server';
import { hostHeaderValidation, localhostOriginValidation } from '@modelcontextprotocol/hono';
import {
	createMcpHandler,
	localhostAllowedHostnames,
	localhostAllowedOrigins,
	PARSE_ERROR,
	readRequestBody,
	validateOriginHeader,
} from '@modelcontextprotocol/server';
import { type Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import type { ContentfulStatusCode } from 'hono/utils/http-status';
import { toAuthInfo } from '../core/auth.js';
import { createServer } from '../core/server.js';
import { ACCOUNT_NAME, type OfforteCredentials } from '../utils/requests.js';

const LOOPBACK_HOSTS = ['localhost', '127.0.0.1', '::1'];
const ACCOUNT_HEADER = 'X-Offorte-Account';
const BEARER_API_KEY = /^Bearer\s+(ofk_\S+)$/i;

// A load balancer that checks /ready every few seconds stops sending traffic within this delay
const DRAIN_DELAY_MS = 5_000;
// Together with the drain below 10 seconds, the default stop grace period of Docker
const SHUTDOWN_WAIT_MS = 4_000;

// Above the time of a tool with three Offorte API calls that all take the full API timeout
const ANSWER_TIMEOUT_MS = 120_000;
const HEADERS_TIMEOUT_MS = 10_000;
const REQUEST_TIMEOUT_MS = 60_000;
// Node checks both timeouts at this interval. Its default of 30 seconds would make 10 seconds up to 40.
const TIMEOUT_CHECK_INTERVAL_MS = 2_000;
const MAX_CONNECTIONS = 100;
const MAX_REQUEST_BODY_BYTES = 1024 * 1024;
// A price row has at most 19 fields and is one element itself, so this fits about 1,000 full rows
const MAX_TOOL_INPUT_ELEMENTS = 20_000;
const MAX_LOG_LINE_LENGTH = 500;

// FastMCP's CORS headers plus the account header and WWW-Authenticate, so localhost browser clients keep working
const CORS_HEADERS = {
	allowMethods: ['GET', 'POST', 'DELETE', 'OPTIONS'],
	allowHeaders: [
		'Content-Type',
		'Authorization',
		'Accept',
		'Mcp-Session-Id',
		'Mcp-Protocol-Version',
		'Last-Event-Id',
		'Mcp-Method',
		'Mcp-Name',
		ACCOUNT_HEADER,
	],
	exposeHeaders: ['Mcp-Session-Id', 'WWW-Authenticate'],
};

const isLoopbackOrigin = (origin: string) => origin !== '' && validateOriginHeader(origin, localhostAllowedOrigins()).ok;

export interface HttpOptions {
	apiHost: string;
	version: string;
	host: string;
	port: number;
	/** Host names that the Host header may carry. On a loopback host, they are added to the localhost names. */
	allowedHosts: string[] | undefined;
	/** Set: every request uses this account. Not set: each request sends its own credentials. */
	credentials: OfforteCredentials | undefined;
	/** The most time for one request and its answer. Then the server closes the connection. */
	answerTimeoutMs?: number;
}

function jsonRpcError(c: Context, status: ContentfulStatusCode, message: string, headers?: Record<string, string>, code = -32000) {
	return c.json({ jsonrpc: '2.0', error: { code, message }, id: null }, status, headers);
}

function requestCredentials(c: Context): OfforteCredentials | undefined {
	const apiKey = BEARER_API_KEY.exec(c.req.header('Authorization') ?? '')?.[1];
	const accountName = c.req.header(ACCOUNT_HEADER);

	if (!apiKey || !accountName || !ACCOUNT_NAME.test(accountName)) {
		return undefined;
	}
	return { accountName, apiKey };
}

// An error can hold text from a request. Without control characters, it cannot add a line to the log.
function logError(error: Error) {
	const text = (error.stack ?? String(error)).replace(/[\p{Cc}\u2028\u2029]+\s*/gu, ' ');
	console.error(text.slice(0, MAX_LOG_LINE_LENGTH));
}

function parseJson(text: string): unknown {
	try {
		return JSON.parse(text);
	} catch {
		return undefined;
	}
}

export function createHttpApp({ apiHost, version, host, allowedHosts, credentials }: HttpOptions) {
	const state = { shuttingDown: false };
	// Each tool call reads the credentials from the authInfo of its own request
	const handler = createMcpHandler(() => createServer({ apiHost, version, maxToolInputElements: MAX_TOOL_INPUT_ELEMENTS }), {
		onerror: logError,
		maxSubscriptions: 0,
		maxRequestBodySize: MAX_REQUEST_BODY_BYTES,
	});

	const app = new Hono();
	const isLoopbackHost = LOOPBACK_HOSTS.includes(host);

	// No shared cache may keep an answer: it holds the data of one account.
	// Keep no-transform on streamed answers, so a proxy does not buffer the stream.
	app.use('/mcp', async (c, next) => {
		await next();
		const noTransform = c.res.headers.get('Cache-Control')?.includes('no-transform') ? ', no-transform' : '';
		c.res.headers.set('Cache-Control', `no-store${noTransform}`);
	});
	// With one fixed account, a request needs no credentials. A page on another site must not be able to send one.
	if (isLoopbackHost || credentials) {
		app.use('/mcp', localhostOriginValidation());
	}
	if (isLoopbackHost || allowedHosts) {
		app.use('/mcp', hostHeaderValidation([...(isLoopbackHost ? localhostAllowedHostnames() : []), ...(allowedHosts ?? [])]));
	}

	// After the /mcp checks, so a refused preflight gets 403 too
	app.use('*', cors({ ...CORS_HEADERS, origin: (origin) => (isLoopbackOrigin(origin) ? origin : null) }));

	app.get('/health', (c) => c.text('✓ Ok'));
	app.get('/ping', (c) => c.text('pong'));
	app.get('/ready', (c) => (state.shuttingDown ? c.json({ status: 'shutting_down' }, 503) : c.json({ status: 'ready' })));

	app.on(['GET', 'DELETE'], '/mcp', (c) => jsonRpcError(c, 405, 'Method not allowed.', { Allow: 'POST' }));

	app.post('/mcp', async (c) => {
		const refusedHeader = credentials && [ACCOUNT_HEADER, 'Authorization'].find((name) => c.req.header(name) !== undefined);

		if (refusedHeader) {
			return jsonRpcError(c, 400, `This server runs in single-account mode. Remove the ${refusedHeader} header.`);
		}

		const requestAccount = credentials ?? requestCredentials(c);

		if (!requestAccount) {
			return jsonRpcError(
				c,
				401,
				`Send Authorization: Bearer <Offorte API key> and ${ACCOUNT_HEADER}: <account name>. An account name has only letters, digits, and hyphens.`,
				{
					'WWW-Authenticate': 'Bearer',
				},
			);
		}

		const request = c.req.raw;
		const body = await readRequestBody(request, MAX_REQUEST_BODY_BYTES).catch(() => undefined);

		if (!body) {
			return jsonRpcError(c, 400, 'Parse error: the request body could not be read', undefined, PARSE_ERROR);
		}
		if (body.tooLarge) {
			// Without a Content-Length, the read stopped halfway. Drop the rest, or the next request on this connection fails.
			// The HTTP server closes the connection when the rest takes too long.
			if (!request.headers.has('Content-Length')) {
				request.body?.pipeTo(new WritableStream()).catch(() => {});
			}
			return jsonRpcError(c, 413, `The request body is larger than ${MAX_REQUEST_BODY_BYTES} bytes.`);
		}

		const parsedBody = parseJson(body.text);

		if (Array.isArray(parsedBody)) {
			return jsonRpcError(c, 400, 'Send one JSON-RPC message per request. Batches are not supported.');
		}
		// The handler answers a body that is not JSON, so it gets the text too.
		// It also gets a new request: with the one that was read, memory grows under a steady load.
		return handler.fetch(new Request(request, { body: body.text }), { authInfo: toAuthInfo(requestAccount), parsedBody });
	});

	return { app, state, handler };
}

export function startHttp(options: HttpOptions) {
	const { app, state, handler } = createHttpApp(options);
	const { answerTimeoutMs = ANSWER_TIMEOUT_MS } = options;
	const mode = options.credentials ? 'one account from the environment' : 'credentials from each request';

	const serverOptions = {
		headersTimeout: HEADERS_TIMEOUT_MS,
		requestTimeout: REQUEST_TIMEOUT_MS,
		connectionsCheckingInterval: TIMEOUT_CHECK_INTERVAL_MS,
	};
	const server = serve({ fetch: app.fetch, hostname: options.host, port: options.port, serverOptions }, ({ port }) => {
		console.error(`Offorte MCP server is running at http://${options.host}:${port}/mcp (${mode})`);
	}) as Server;

	server.maxConnections = MAX_CONNECTIONS;
	server.on('request', (_request, response) => {
		// Closing the connection also stops the running tool call
		const timer = setTimeout(() => response.destroy(), answerTimeoutMs);
		response.once('close', () => clearTimeout(timer));
	});

	const stop = () => handler.close().finally(() => process.exit(0));

	process.once('SIGTERM', () => {
		state.shuttingDown = true;

		setTimeout(() => {
			server.close(stop);
			setTimeout(stop, SHUTDOWN_WAIT_MS);
		}, DRAIN_DELAY_MS);
	});

	return server;
}
