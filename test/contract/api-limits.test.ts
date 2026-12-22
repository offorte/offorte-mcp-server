import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from '../../src/core/server.js';
import { ACCOUNT, API_KEY, callTool } from './harness.js';
import { type MockApi, startMockApi } from './mock-api.js';

const MEGABYTE = 1024 * 1024;
const MAYBE_SAVED = ' The change may have been saved. Check the current state before you repeat this call.';

describe('Offorte API redirects, size limits, and broken connections', () => {
	let mock: MockApi;
	let client: Client;

	beforeAll(async () => {
		mock = await startMockApi();
		const server = createServer({
			credentials: { accountName: ACCOUNT, apiKey: API_KEY },
			apiHost: mock.apiHost,
			version: 'test',
			guard: false,
		});
		const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
		await server.connect(serverTransport);
		client = new Client({ name: 'limits-test', version: '1.0.0' });
		await client.connect(clientTransport);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	const read = { id: 'read', tool: 'get_account_users', kind: 'api-error', args: {} } as const;
	const write = { id: 'write', tool: 'update_product_directory', kind: 'api-error', args: { directory_id: 20, name: 'Renamed' } } as const;
	const send = { id: 'send', tool: 'send_proposal', kind: 'api-error', args: { proposal_id: 100 } } as const;

	it.each([
		['read', read, ''],
		['write', write, MAYBE_SAVED],
	])('does not follow a redirect of a %s', async (_name, testCase, notice) => {
		const redirect = { status: 302, headers: { Location: `${mock.origin}/other` } };
		const outcome = await callTool(client, mock, { ...testCase, answers: [redirect] });

		expect(outcome.result?.isError).toBe(true);
		expect(outcome.result?.text[0]).toBe(`Request failed: The Offorte API answered with a redirect (status 302), and redirects are not followed.${notice}`);
		expect(outcome.requests).toHaveLength(1);
	});

	it.each([
		['read', read, ''],
		['write', write, MAYBE_SAVED],
	])('stops on an answer above 10 MB to a %s', async (_name, testCase, notice) => {
		const outcome = await callTool(client, mock, { ...testCase, answers: [{ body: 'x'.repeat(10 * MEGABYTE) }] });

		expect(outcome.result?.isError).toBe(true);
		expect(outcome.result?.text[0]).toBe(`Request failed: The answer of the Offorte API is larger than 10 MB.${notice}`);
	});

	it.each([
		['read', 'before', read, ''],
		['read', 'halfway', read, ''],
		['send', 'before', send, MAYBE_SAVED],
		['send', 'halfway', send, MAYBE_SAVED],
	] as const)('names a broken connection of a %s, %s the answer', async (_name, breakConnection, testCase, notice) => {
		const outcome = await callTool(client, mock, { ...testCase, answers: [{ status: 201, body: { receivers: [] }, breakConnection }] });

		expect(outcome.result?.isError).toBe(true);
		expect(outcome.result?.text[0]).toBe(`Request failed: The connection to the Offorte API broke before the full answer arrived.${notice}`);
		expect(outcome.requests).toHaveLength(1);
	});

	it('does not send a request above 5 MB', async () => {
		const row = { type: 'title', content: 'x'.repeat(20_000) };
		const outcome = await callTool(client, mock, {
			id: 'rows',
			tool: 'update_proposal_pricetables',
			kind: 'api-error',
			args: { proposal_id: 100, pricetables: [{ id: 'pt1', rows: Array(300).fill(row) }] },
		});

		expect(outcome.result?.text[0]).toBe('Request failed: The request is larger than 5 MB. Nothing was sent.');
		expect(outcome.requests).toEqual([]);
	});
});
