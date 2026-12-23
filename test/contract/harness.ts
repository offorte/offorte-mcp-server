import { spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { type Agent, type IncomingHttpHeaders, request as httpRequest } from 'node:http';
import { type AddressInfo, createServer as createNetServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client';
import { type AuthInfo, fromJsonSchema, type JsonSchemaType } from '@modelcontextprotocol/server';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { CASES, type ContractCase } from './cases.js';
import { type MockApi, type RecordedRequest, startMockApi } from './mock-api.js';

export const ACCOUNT = 'acme';
export const API_KEY = 'ofk_test_acme';

export const REPO_ROOT = resolve(import.meta.dirname, '../..');
export const BUILT_SERVER = join(REPO_ROOT, 'dist/server.js');
export const BASELINE_FILE = join(REPO_ROOT, 'test/contract/baseline.json');

export const serverPath = () => process.env.CONTRACT_SERVER ?? BUILT_SERVER;

export const BUILT_LIBRARY = join(REPO_ROOT, 'dist/library.js');

/** The library entry of the build, or of the package that CONTRACT_LIBRARY names */
export const libraryUrl = () => pathToFileURL(process.env.CONTRACT_LIBRARY ?? BUILT_LIBRARY).href;

export const loadLibrary = async () => (await import(libraryUrl())) as typeof import('../../src/library.js');

export type Library = Awaited<ReturnType<typeof loadLibrary>>;
type ServerOptions = Parameters<Library['createServer']>[0];

export function libraryHandler(library: Library, options: ServerOptions) {
	return library.createMcpHandler(() => library.createServer(options), { onerror: () => {} });
}

/** A client whose every request reaches `handler` with `authInfo`, without a network listener */
export async function connectHandler(handler: ReturnType<typeof libraryHandler>, authInfo: AuthInfo | undefined, era: Era = 'legacy') {
	const transport = new StreamableHTTPClientTransport(new URL('http://library.test/mcp'), {
		fetch: (input, init) => handler.fetch(new Request(input, init), { authInfo }),
	});
	const client = new Client({ name: 'contract-test', version: '1.0.0' }, clientOptions(era));
	await client.connect(transport);
	return client;
}

/** An empty working folder for a spawned server, so no local file can change a test */
export const emptyWorkdir = () => mkdtempSync(join(tmpdir(), 'offorte-mcp-test-'));

export interface ToolOutcome {
	requests: Omit<RecordedRequest, never>[];
	result?: {
		text: string[];
		isError: boolean;
		structuredContent?: unknown;
	};
	protocolError?: { code: number; message: string };
}

export type Era = 'legacy' | 'modern';

export const MODERN_REVISION = '2026-07-28';

export const clientOptions = (era: Era = 'legacy') => (era === 'modern' ? { versionNegotiation: { mode: { pin: MODERN_REVISION } } } : undefined);

export interface StdioOptions {
	env?: Record<string, string>;
	/** legacy: the 2025-11-25 initialize handshake (the client default). modern: revision 2026-07-28. */
	era?: Era;
}

export async function connectStdio(mock: MockApi, { env = {}, era }: StdioOptions = {}) {
	const transport = new StdioClientTransport({
		command: process.execPath,
		args: [serverPath()],
		cwd: emptyWorkdir(),
		env: {
			PATH: process.env.PATH ?? '',
			OFFORTE_ACCOUNT_NAME: ACCOUNT,
			OFFORTE_API_KEY: API_KEY,
			OFFORTE_API_HOST: mock.apiHost,
			...env,
		},
		stderr: 'pipe',
	});
	const client = new Client({ name: 'contract-test', version: '1.0.0' }, clientOptions(era));
	await client.connect(transport);
	return client;
}

export function normalize<T>(value: T, mock: MockApi): T {
	const text = JSON.stringify(value)
		.replaceAll(mock.origin, 'http://mock')
		.replace(/today: \d{1,2}\/\d{1,2}\/\d{4}/g, 'today: <date>');
	return JSON.parse(text) as T;
}

export async function callTool(client: Client, mock: MockApi, testCase: ContractCase): Promise<ToolOutcome> {
	mock.reset();
	mock.queue(testCase.answers ?? []);
	const outcome: ToolOutcome = { requests: [] };

	try {
		const result = await client.callTool({ name: testCase.tool, arguments: testCase.args });
		const content = (result.content ?? []) as { type: string; text?: string }[];
		outcome.result = {
			text: content.map((part) => part.text ?? `<${part.type}>`),
			isError: result.isError === true,
			...(result.structuredContent === undefined ? {} : { structuredContent: result.structuredContent }),
		};
	} catch (error) {
		const { code, message } = error as { code: number; message: string };
		outcome.protocolError = { code, message };
	}

	outcome.requests = [...mock.requests];
	return normalize(outcome, mock);
}

/** Records the tool list and the outcome of every case. Returns the text of the baseline file. */
export async function recordContract(): Promise<string> {
	const mock = await startMockApi();

	const guardClient = await connectStdio(mock);
	const guard = await callTool(guardClient, mock, { id: 'guard', tool: 'get_account_users', kind: 'tool-error', args: {} });
	await guardClient.close();

	const client = await connectStdio(mock);
	const { tools } = await client.listTools();
	const cases: Record<string, ToolOutcome> = {};

	for (const testCase of CASES) {
		cases[testCase.id] = await callTool(client, mock, testCase);
	}
	const unknownTool = await callTool(client, mock, { id: 'unknown', tool: 'no_such_tool', kind: 'tool-error', args: {} });
	await client.close();
	await mock.close();

	return `${JSON.stringify({ tools: normalize(tools, mock), guard, unknownTool, cases }, splitLines, '\t')}\n`;
}

/** Writes a text of several lines as { lines }, so a change in a long text gives a diff of only the changed lines */
const splitLines = (_key: string, value: unknown) => (typeof value === 'string' && value.includes('\n') ? { lines: value.split('\n') } : value);

const joinLines = (_key: string, value: unknown) => {
	const lines = (value as { lines?: unknown } | null)?.lines;
	return Array.isArray(lines) ? lines.join('\n') : value;
};

export const parseBaseline = (text: string): unknown => JSON.parse(text, joinLines);

/**
 * Checks structured content against the listed outputSchema the way a client on SDK 1.x does: on every result, also on an error result.
 * The v2 client skips the check when isError is set, so it would not see a mismatch. Returns the problem, or undefined.
 */
export async function listedOutputCheck(client: Client) {
	const { tools } = await client.listTools();
	const checks = new Map(tools.filter((tool) => tool.outputSchema).map((tool) => [tool.name, fromJsonSchema(tool.outputSchema as JsonSchemaType)]));

	return async (toolName: string, outcome: ToolOutcome) => {
		const check = checks.get(toolName);
		if (!check || outcome.result?.structuredContent === undefined) {
			return undefined;
		}
		const checked = await check['~standard'].validate(outcome.result.structuredContent);
		return checked.issues ? JSON.stringify(checked.issues) : undefined;
	};
}

export interface HttpServer {
	origin: string;
	port: number;
	stderr: () => string;
	exited: Promise<number | null>;
	signal(signal: NodeJS.Signals): void;
	stop(): Promise<void>;
}

async function freePort(): Promise<number> {
	const server = createNetServer();
	await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
	const { port } = server.address() as AddressInfo;
	await new Promise((resolve) => server.close(resolve));
	return port;
}

export async function startHttpServer(env: Record<string, string>): Promise<HttpServer> {
	const port = await freePort();
	const child = spawn(process.execPath, [serverPath()], {
		cwd: emptyWorkdir(),
		env: { PATH: process.env.PATH ?? '', TRANSPORT_TYPE: 'httpStream', PORT: String(port), ...env },
	});
	let stderr = '';
	child.stderr.on('data', (chunk) => (stderr += chunk));
	const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
	const origin = `http://localhost:${port}`;

	const end = Date.now() + 5000;
	while (Date.now() < end) {
		const ready = await fetch(`${origin}/health`).then(
			() => true,
			() => false,
		);
		if (ready || child.exitCode !== null) {
			break;
		}
		await new Promise((resolve) => setTimeout(resolve, 50));
	}

	return {
		origin,
		port,
		stderr: () => stderr,
		exited,
		signal: (signal) => child.kill(signal),
		async stop() {
			if (child.exitCode === null) {
				child.kill('SIGKILL');
				await exited;
			}
		},
	};
}

export interface CapturedResponse {
	status: number;
	headers: Headers;
	json: unknown;
}

export interface HttpClientOptions {
	era?: Era;
	headers?: Record<string, string>;
	capture?: CapturedResponse[];
}

export async function connectHttp(server: HttpServer, { era, headers = {}, capture }: HttpClientOptions = {}) {
	const captureFetch: typeof fetch = async (input, init) => {
		const response = await fetch(input, init);
		if (capture) {
			const isJson = response.headers.get('content-type')?.includes('application/json');
			capture.push({ status: response.status, headers: response.headers, json: isJson ? await response.clone().json() : undefined });
		}
		return response;
	};
	const transport = new StreamableHTTPClientTransport(new URL(`${server.origin}/mcp`), { requestInit: { headers }, fetch: captureFetch });
	const client = new Client({ name: 'contract-test', version: '1.0.0' }, clientOptions(era));
	await client.connect(transport);
	return client;
}

export interface RawResponse {
	status: number;
	headers: IncomingHttpHeaders;
	body: string;
}

export const INITIALIZE_BODY = JSON.stringify({
	jsonrpc: '2.0',
	id: 1,
	method: 'initialize',
	params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'raw', version: '1.0.0' } },
});

/** A request with exact headers. fetch does not let a caller set Host. */
export function rawRequest(
	server: HttpServer,
	path: string,
	{ method = 'POST', headers = {}, body, agent }: { method?: string; headers?: Record<string, string>; body?: string; agent?: Agent } = {},
) {
	return new Promise<RawResponse>((resolve, reject) => {
		const req = httpRequest(
			{
				host: 'localhost',
				port: server.port,
				path,
				method,
				agent,
				headers: {
					Host: `localhost:${server.port}`,
					...(body === undefined ? {} : { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }),
					...headers,
				},
			},
			(res) => {
				let text = '';
				res.on('data', (chunk) => (text += chunk));
				res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
			},
		);
		req.on('error', reject);
		req.end(body);
	});
}
