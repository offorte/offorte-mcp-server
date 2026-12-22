import { spawn } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { CASES } from './cases.js';
import {
	ACCOUNT,
	API_KEY,
	callTool,
	connectHandler,
	emptyWorkdir,
	type Library,
	libraryHandler,
	libraryUrl,
	listedOutputCheck,
	loadLibrary,
} from './harness.js';
import { startMockApi } from './mock-api.js';

const VERSION = '9.9.9';
const GET_TAGS = CASES.find(({ id }) => id === 'get_tags')!;

let library: Library;

beforeAll(async () => {
	library = await loadLibrary();
});

describe('the library factory', () => {
	it('lists all 33 tools and sends the default User-Agent', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			expect((await client.listTools()).tools).toHaveLength(33);
			await callTool(client, mock, GET_TAGS);
			expect(mock.headers.map((headers) => headers['user-agent'])).toEqual([`offorte-mcp-server/${VERSION}`]);
		} finally {
			await client.close();
			await mock.close();
		}
	});

	it('sends the User-Agent from the factory option', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, userAgent: 'my-service/1.2.3' });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			await callTool(client, mock, GET_TAGS);
			expect(mock.headers.map((headers) => headers['user-agent'])).toEqual(['my-service/1.2.3']);
		} finally {
			await client.close();
			await mock.close();
		}
	});

	it('registers only the tools from the tools option, and shows the UserError of a tool as it is', async () => {
		const mock = await startMockApi();
		const refusing = {
			...library.TOOLS.find(({ name }) => name === 'get_tags')!,
			execute: () => Promise.reject(new library.UserError('Not allowed here.', { code: 'not_allowed', status: 403 })),
		};
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, tools: [refusing] });
		const client = await connectHandler(handler, library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY }));

		try {
			expect((await client.listTools()).tools.map(({ name }) => name)).toEqual(['get_tags']);
			const outputProblem = await listedOutputCheck(client);
			const outcome = await callTool(client, mock, { id: 'refusing', tool: 'get_tags', kind: 'tool-error', args: {} });

			expect(outcome.result).toEqual({ text: ['Not allowed here.'], isError: true, structuredContent: { code: 'not_allowed', status: 403 } });
			expect(await outputProblem('get_tags', outcome)).toBeUndefined();
			expect(outcome.requests).toEqual([]);
		} finally {
			await client.close();
			await mock.close();
		}
	});

	it('refuses a call above maxToolInputElements, and accepts the same call without the option', async () => {
		const mock = await startMockApi();
		const authInfo = library.toAuthInfo({ accountName: ACCOUNT, apiKey: API_KEY });
		const searchPage = CASES.find(({ id }) => id === 'search_proposals/page')!;
		const limited = await connectHandler(libraryHandler(library, { apiHost: mock.apiHost, version: VERSION, maxToolInputElements: 1 }), authInfo);
		const unlimited = await connectHandler(libraryHandler(library, { apiHost: mock.apiHost, version: VERSION }), authInfo);

		try {
			const refused = await callTool(limited, mock, searchPage);
			expect(refused.result?.isError).toBe(true);
			expect(refused.result?.text[0]).toContain('arguments contain more than the maximum of 1 elements');
			expect(refused.requests).toEqual([]);

			const accepted = await callTool(unlimited, mock, searchPage);
			expect(accepted.result?.isError).toBe(false);
			expect(accepted.requests).toHaveLength(1);
		} finally {
			await Promise.all([limited.close(), unlimited.close()]);
			await mock.close();
		}
	});

	it('starts no server and reads no environment on import', async () => {
		const script = `const lib = await import(${JSON.stringify(libraryUrl())}); console.log(typeof lib.createServer, lib.TOOLS.length);`;
		const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
			cwd: emptyWorkdir(),
			// A server would read these and exit with an error, because only one credential variable is set
			env: { PATH: process.env.PATH ?? '', TRANSPORT_TYPE: 'httpStream', OFFORTE_API_KEY: 'only-one' },
		});
		let stdout = '';
		child.stdout.on('data', (chunk) => (stdout += chunk));
		const code = await new Promise<number | null>((resolve) => child.on('exit', resolve));

		expect(code).toBe(0);
		expect(stdout).toBe('function 33\n');
	});
});

describe('request-scoped credentials through authInfo', () => {
	it('calls each account with its own token, also in parallel', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION });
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

	it('refuses an account name with other characters than letters, digits, and hyphens', async () => {
		const credentials = { accountName: 'a/b', apiKey: API_KEY };
		const authInfo = library.toAuthInfo({ ...credentials, accountName: ACCOUNT });

		expect(() => library.toAuthInfo(credentials)).toThrow(library.UserError);
		expect(library.credentialsFromAuthInfo({ ...authInfo, extra: { accountName: 'a/b' } })).toBeUndefined();
	});

	it('answers a tool call without credentials with an error and calls no API', async () => {
		const mock = await startMockApi();
		const handler = libraryHandler(library, { apiHost: mock.apiHost, version: VERSION });
		const client = await connectHandler(handler, undefined);

		try {
			const outcome = await callTool(client, mock, GET_TAGS);

			expect(outcome.result).toEqual({ text: ['This request has no Offorte credentials.'], isError: true });
			expect(outcome.requests).toEqual([]);
		} finally {
			await client.close();
			await mock.close();
		}
	});
});
