import { spawn } from 'node:child_process';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RECEIVER_LINKS_NOTE } from '../../src/tools/proposals/receiver-links.js';
import { HOSTED_UNEXPECTED_ERROR } from '../../src/utils/errors.js';
import { CASES, type ContractCase } from './cases.js';
import { ACCOUNT, API_KEY, callTool, connectHandler, emptyWorkdir, type Era, type Library, libraryHandler, listedOutputCheck, loadLibrary } from './harness.js';
import { type MockApi, startMockApi } from './mock-api.js';

const VERSION = '9.9.9';
const HOSTED_FIELDS = ['code', 'field_errors', 'status'];

const viewerLink = (pass: string) => `https://acme.offorte.test/viewer/100/pp/${pass}`;
const detailsWithLinks = {
	id: 100,
	name: 'Website',
	status: 'open',
	price_total: '1000.00',
	content: { pricetables: [] },
	receivers: [
		{ id: 11, fullname: 'Bo Ek', email: 'bo@acme.test', pass: viewerLink('s3cret1'), signature_allowed: 1, signature_required: 0 },
		{ id: 12, fullname: 'Cy Do', email: 'cy@acme.test', pass: viewerLink('s3cret2'), signature_allowed: 1, signature_required: 1 },
	],
	emails: [{ id: 1, message: `Open it here: ${viewerLink('s3cret1')} and reply`, receivers: [{ fullname: 'Bo Ek', email: 'bo@acme.test' }] }],
};
const detailsCase: ContractCase = {
	id: 'links',
	tool: 'get_proposal_details',
	kind: 'success',
	args: { proposal_id: 100 },
	answers: [{ body: detailsWithLinks }],
};

let library: Library;

beforeAll(async () => {
	library = await loadLibrary();
});

describe.each<Era>(['legacy', 'modern'])('hosted mode through the library factory, %s-era client', (era) => {
	let mock: MockApi;
	let client: Client;
	let outputProblem: Awaited<ReturnType<typeof listedOutputCheck>>;

	beforeAll(async () => {
		mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, hosted: true, userAgent: `offorte-mcp-server/${VERSION} hosted` });
		client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }), era);
		outputProblem = await listedOutputCheck(client);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	it('lists 32 tools without send_proposal, and says why in the instructions', async () => {
		const { tools } = await client.listTools();

		expect(tools).toHaveLength(32);
		expect(tools.map(({ name }) => name)).not.toContain('send_proposal');
		expect(client.getInstructions()).toBe(library.HOSTED_SERVER_INSTRUCTIONS);
	});

	it('answers send_proposal with the unknown-tool error and calls no API', async () => {
		const outcome = await callTool(client, mock, { id: 'send', tool: 'send_proposal', kind: 'tool-error', args: { proposal_id: 100 } });
		const unknown = await callTool(client, mock, { id: 'unknown', tool: 'no_such_tool', kind: 'tool-error', args: {} });

		expect(outcome.protocolError?.code).toBe(unknown.protocolError?.code);
		expect(outcome.protocolError?.message).toContain('send_proposal not found');
		expect(outcome.requests).toEqual([]);
	});

	it.each(CASES.filter(({ kind, tool }) => kind === 'success' && tool !== 'send_proposal').map((testCase) => [testCase.id, testCase] as const))(
		'%s returns structured content and its text copy',
		async (_id, testCase) => {
			const outcome = await callTool(client, mock, testCase);
			const structured = outcome.result?.structuredContent as Record<string, unknown>;

			expect(outcome.result?.isError).toBe(false);
			expect(structured).toBeTypeOf('object');
			expect(await outputProblem(testCase.tool, outcome)).toBeUndefined();
			const text = outcome.result?.text[0] ?? '';
			expect(JSON.stringify('message' in structured ? structured.message : 'result' in structured ? structured.result : structured)).toBe(
				'message' in structured ? JSON.stringify(text) : text,
			);
		},
	);

	it.each(
		CASES.filter(({ kind, tool }) => kind !== 'success' && kind !== 'invalid-input' && tool !== 'send_proposal').map(
			(testCase) => [testCase.id, testCase] as const,
		),
	)('%s returns only status, code, and field errors, without the URL, the account, or the raw body', async (_id, testCase) => {
		const outcome = await callTool(client, mock, testCase);
		const text = outcome.result?.text.join('\n') ?? '';

		expect(outcome.result?.isError).toBe(true);
		expect(Object.keys(outcome.result?.structuredContent as object).every((key) => HOSTED_FIELDS.includes(key))).toBe(true);
		// A client on SDK 1.x checks error results against the listed outputSchema too
		expect(await outputProblem(testCase.tool, outcome)).toBeUndefined();
		for (const internal of ['http://', 'mock', `/${ACCOUNT}/`, API_KEY, 'Request failed with status code', 'ERR_BAD', '"message":"failed"']) {
			expect(JSON.stringify(outcome.result), internal).not.toContain(internal);
		}
		expect(text).not.toMatch(/Tool '.*' execution failed/);
	});

	it('maps API errors to a stable code, the status, and field errors', async () => {
		const users = await callTool(client, mock, CASES.find(({ id }) => id === 'get_account_users/api-error')!);
		const create = await callTool(client, mock, CASES.find(({ id }) => id === 'create_proposal/api-error')!);
		const products = await callTool(client, mock, CASES.find(({ id }) => id === 'get_products/api-error')!);

		expect(users.result?.structuredContent).toEqual({ code: 'not_found', status: 404 });
		expect(create.result?.structuredContent).toEqual({ code: 'invalid_request', status: 422, field_errors: { name: ['is required'] } });
		expect(create.result?.text).toEqual(['Offorte refused the request (status 422). See field_errors. Fix the input and try again.']);
		expect(products.result?.structuredContent).toEqual({ code: 'api_error', status: 500 });
	});

	it('names the likely cause of a 401 or 403 without internal details', async () => {
		const outcome = await callTool(client, mock, {
			id: 'denied',
			tool: 'get_tags',
			kind: 'api-error',
			args: {},
			answers: [{ status: 403, body: { message: 'plan ended' } }],
		});

		expect(outcome.result?.structuredContent).toEqual({ code: 'access_denied', status: 403 });
		expect(outcome.result?.text[0]).toContain('The account plan may have ended');
		expect(outcome.result?.text[0]).not.toContain('plan ended');
	});

	it('removes every receiver viewer link from get_proposal_details and adds the fixed note (D-40)', async () => {
		const outcome = await callTool(client, mock, detailsCase);
		const structured = outcome.result?.structuredContent as { receivers: Record<string, unknown>[]; receiver_links_note: string };

		expect(outcome.requests).toEqual([expect.objectContaining({ method: 'GET', path: `/api/v2/${ACCOUNT}/proposals/100/details/` })]);
		expect(JSON.stringify(outcome.result)).not.toContain('/pp/');
		expect(JSON.stringify(outcome.result)).not.toContain('s3cret');
		expect(structured.receivers).toEqual([
			{ id: 11, fullname: 'Bo Ek', email: 'bo@acme.test', signature_allowed: 1, signature_required: 0 },
			{ id: 12, fullname: 'Cy Do', email: 'cy@acme.test', signature_allowed: 1, signature_required: 1 },
		]);
		expect(structured.receiver_links_note).toBe(RECEIVER_LINKS_NOTE);
	});

	it('removes the viewer links from the details that update_proposal and update_proposal_status return', async () => {
		const update = await callTool(client, mock, {
			id: 'update',
			tool: 'update_proposal',
			kind: 'success',
			args: { proposal_id: 100, name: 'New' },
			answers: [{ body: {} }, { body: detailsWithLinks }],
		});
		const status = await callTool(client, mock, {
			id: 'status',
			tool: 'update_proposal_status',
			kind: 'success',
			args: { proposal_id: 100, status: 'open' },
			answers: [{ body: detailsWithLinks }],
		});

		for (const outcome of [update, status]) {
			expect(outcome.result?.isError).toBe(false);
			expect(JSON.stringify(outcome.result)).not.toContain('/pp/');
			expect((outcome.result?.structuredContent as { receiver_links_note: string }).receiver_links_note).toBe(RECEIVER_LINKS_NOTE);
		}
	});

	it('tells the model in get_initial_context that it cannot send or share links', async () => {
		const outcome = await callTool(client, mock, CASES[0]);

		expect(outcome.result?.text[0]).toContain('This server cannot send proposals');
		expect(outcome.result?.text[0]).toContain(`Name: ${ACCOUNT}\n`);
	});

	it('sends the User-Agent from the factory option', async () => {
		await callTool(client, mock, CASES.find(({ id }) => id === 'get_tags')!);

		expect(mock.headers.map((headers) => headers['user-agent'])).toEqual([`offorte-mcp-server/${VERSION} hosted`]);
	});
});

describe('hosted mode, unexpected errors and missing credentials', () => {
	let mock: MockApi;

	beforeAll(async () => {
		mock = await startMockApi();
	});

	afterAll(async () => {
		await mock?.close();
	});

	it('shows the fixed message for an unexpected error', async () => {
		const failing = {
			...library.TOOLS.find(({ name }) => name === 'get_tags')!,
			execute: () => Promise.reject(new Error('connect ECONNREFUSED 10.0.0.7:443')),
		};
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, hosted: true, tools: [failing] });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			const outcome = await callTool(client, mock, { id: 'boom', tool: 'get_tags', kind: 'tool-error', args: {} });
			expect(outcome.result).toEqual({ text: [HOSTED_UNEXPECTED_ERROR], isError: true, structuredContent: { code: 'unexpected_error' } });
		} finally {
			await client.close();
		}
	});

	it('does not register send_proposal, also when the tools option names it', async () => {
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, hosted: true, tools: library.TOOLS });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			expect((await client.listTools()).tools.map(({ name }) => name)).not.toContain('send_proposal');
		} finally {
			await client.close();
		}
	});

	it('answers a tool call without credentials with an actionable error and calls no API', async () => {
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, hosted: true });
		const client = await connectHandler(handler, undefined);

		try {
			const outcome = await callTool(client, mock, CASES.find(({ id }) => id === 'get_tags')!);
			expect(outcome.result?.structuredContent).toEqual({ code: 'no_credentials' });
			expect(outcome.result?.text[0]).toContain('Connect the app to Offorte again');
			expect(outcome.requests).toEqual([]);
		} finally {
			await client.close();
		}
	});
});

describe('request-scoped credentials through authInfo', () => {
	it('calls each account with its own token, also in parallel', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, hosted: true });
		const accounts = ['alpha', 'bravo'];
		const clients = await Promise.all(
			accounts.map((account) => connectHandler(handler, library.toAuthInfo({ accountName: account, apiKey: `token-${account}` }))),
		);
		mock.respond = (request) => ({ body: [{ id: 1, name: request.path.split('/')[3] }] });

		try {
			const results = await Promise.all(
				Array.from({ length: 8 }, (_, index) => clients[index % 2].callTool({ name: 'get_tags', arguments: {} }).then((result) => ({ index, result }))),
			);

			for (const { index, result } of results) {
				expect(result.structuredContent).toEqual({ result: [{ id: 1, name: accounts[index % 2] }] });
			}
			expect(mock.requests).toHaveLength(8);
			for (const request of mock.requests) {
				expect(request.authorization).toBe(`Bearer token-${request.path.split('/')[3]}`);
			}
		} finally {
			await Promise.all(clients.map((client) => client.close()));
			await mock.close();
		}
	});
});

describe('self-hosted mode through the library factory', () => {
	it('keeps the receiver viewer links and sends the default User-Agent', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			expect((await client.listTools()).tools).toHaveLength(33);
			const outcome = await callTool(client, mock, detailsCase);

			expect(JSON.parse(outcome.result?.text[0] ?? '')).toEqual(detailsWithLinks);
			expect(outcome.result?.structuredContent).toEqual(detailsWithLinks);
			expect(mock.headers[0]['user-agent']).toBe(`offorte-mcp-server/${VERSION}`);
		} finally {
			await client.close();
			await mock.close();
		}
	});

	it('starts no server and reads no environment on import', async () => {
		const libraryUrl = new URL(`file://${process.env.CONTRACT_LIBRARY ?? `${import.meta.dirname}/../../dist/library.js`}`).href;
		const script = `const lib = await import(${JSON.stringify(libraryUrl)}); console.log(typeof lib.createServer, lib.TOOLS.length);`;
		const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
			cwd: emptyWorkdir(),
			// A server would read these, then wait for stdin or listen on the port
			env: { PATH: process.env.PATH ?? '', TRANSPORT_TYPE: 'httpStream', OFFORTE_API_KEY: 'only-one' },
		});
		let stdout = '';
		child.stdout.on('data', (chunk) => (stdout += chunk));
		const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));

		expect(code).toBe(0);
		expect(stdout).toBe('function 33\n');
	});
});
