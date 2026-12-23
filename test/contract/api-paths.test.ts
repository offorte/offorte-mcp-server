import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { apiPath, createOfforteApi, type OfforteApi } from '../../src/utils/requests.js';
import { ACCOUNT, API_KEY, callTool, connectStdio } from './harness.js';
import { CASES } from './cases.js';
import { type MockApi, startMockApi } from './mock-api.js';

const REFUSED = 'Request refused: an id in the input is not valid. Use the id exactly as a tool returned it.';

describe('API paths stay under <apiHost><account>/', () => {
	let mock: MockApi;
	let api: OfforteApi;

	beforeAll(async () => {
		mock = await startMockApi();
		api = createOfforteApi({ apiHost: mock.apiHost, accountName: ACCOUNT, apiKey: API_KEY, timeoutMs: 5000, userAgent: 'test' });
	});

	beforeEach(() => mock.reset());

	afterAll(async () => {
		await mock?.close();
	});

	it.each(['../x', '..', '.', '%2e%2e', '%2E.', '..%2Fx', 'a/b', 'a\\b', ''])('refuses the path parameter %j', (value) => {
		expect(() => apiPath`/contacts/${value}/`).toThrow(REFUSED);
	});

	it('encodes a path parameter as one segment', () => {
		expect(apiPath`/contacts/${'10'}/people/${11}/`).toBe('/contacts/10/people/11/');
		expect(apiPath`/contacts/${'a b?c#d'}`).toBe('/contacts/a%20b%3Fc%23d');
		expect(apiPath`/contacts/${'%252e'}`).toBe('/contacts/%25252e');
	});

	it.each([
		'http://evil.test/x',
		'HTTPS://evil.test/x',
		'//evil.test/x',
		'mailto:x',
		'/../other/x',
		'/%2e%2e/other',
		'/x/../../other',
		'/x/../account/users',
		'/./x',
		'/x\\..\\account/users',
		'/x/..#frag',
		'/x/.\n./account/users',
	])('refuses the URL %j and sends nothing', async (url) => {
		await expect(api.get(url)).rejects.toThrow(REFUSED);
		expect(mock.requests).toEqual([]);
	});

	it('sends a path with a query under the account', async () => {
		await api.get('/proposals/open/?query=a%2F..%2Fb');
		expect(mock.requests.map(({ path, query }) => [path, query])).toEqual([[`/api/v2/${ACCOUNT}/proposals/open/`, { query: 'a/../b' }]]);
	});

	it('adds the missing slash after apiHost, so the account name stays its own segment', async () => {
		const noSlash = createOfforteApi({
			apiHost: mock.apiHost.replace(/\/$/, ''),
			accountName: ACCOUNT,
			apiKey: API_KEY,
			timeoutMs: 5000,
			userAgent: 'test',
		});
		const originOnly = createOfforteApi({ apiHost: mock.origin, accountName: 'evil-test', apiKey: API_KEY, timeoutMs: 5000, userAgent: 'test' });

		await noSlash.get('/account/users');
		await originOnly.get('/account/users');
		expect(mock.requests.map(({ path }) => path)).toEqual([`/api/v2/${ACCOUNT}/account/users`, '/evil-test/account/users']);
	});

	it.each(['.', '..', '', 'a/b', 'a_b', 'a.b', 'a%2Fb', 'acme\n'])('refuses the account name %j', async (accountName) => {
		const other = createOfforteApi({ apiHost: mock.apiHost, accountName, apiKey: API_KEY, timeoutMs: 5000, userAgent: 'test' });

		await expect(other.get('/account/users')).rejects.toThrow('the account name is not valid');
		expect(mock.requests).toEqual([]);
	});

	it('refuses a get_contact_details id that leaves its path, and calls no API', async () => {
		const client = await connectStdio(mock);

		try {
			await callTool(client, mock, CASES[0]);
			for (const contactId of ['../../account/users', '10/../../x', '%2e%2e']) {
				const outcome = await callTool(client, mock, { id: 'path', tool: 'get_contact_details', kind: 'tool-error', args: { contact_id: contactId } });

				expect(outcome.result?.isError).toBe(true);
				expect(outcome.requests).toEqual([]);
			}
		} finally {
			await client.close();
		}
	});
});
