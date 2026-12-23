import { readFileSync } from 'node:fs';
import type { Client } from '@modelcontextprotocol/client';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVER_INSTRUCTIONS } from '../../src/core/server.js';
import { CASES, type ContractCase } from './cases.js';
import { BASELINE_FILE, callTool, connectStdio, type Era, listedOutputCheck, normalize, parseBaseline, recordContract, type ToolOutcome } from './harness.js';
import { type MockApi, startMockApi } from './mock-api.js';

interface ListedTool {
	name: string;
	title?: string;
	description: string;
	annotations: Record<string, unknown> & { title: string };
	inputSchema: { properties?: Record<string, unknown>; required?: string[] };
	outputSchema?: { type?: string };
}

interface Baseline {
	tools: ListedTool[];
	guard: ToolOutcome;
	unknownTool: ToolOutcome;
	cases: Record<string, ToolOutcome>;
}

const baselineText = readFileSync(BASELINE_FILE, 'utf8');
const baseline = parseBaseline(baselineText) as Baseline;

type Hints = [readOnlyHint: boolean, destructiveHint: boolean, openWorldHint: boolean];

// Every tool declares all three hints
const READ: Hints = [true, false, false];
const EXPECTED_HINTS: Record<string, Hints> = {
	...Object.fromEntries(
		[
			'get_initial_context',
			'get_account_users',
			'get_automation_sets',
			'get_contact_details',
			'search_contact_organisations',
			'search_contact_people',
			'get_proposal_templates',
			'get_product_directories',
			'get_products',
			'get_proposal_details',
			'get_proposal_directories',
			'list_proposals',
			'search_proposals',
			'get_design_templates',
			'get_email_templates',
			'get_tags',
			'get_text_templates',
			'get_vat_groups',
		].map((name) => [name, READ]),
	),
	...Object.fromEntries(
		['create_proposal', 'copy_proposal', 'create_contact', 'create_contact_person', 'create_product', 'create_product_directory'].map((name) => [
			name,
			[false, false, false],
		]),
	),
	...Object.fromEntries(
		['update_contact', 'update_contact_person', 'update_product', 'update_product_directory', 'delete_proposal'].map((name) => [
			name,
			[false, true, false],
		]),
	),
	update_proposal: [false, true, true],
	update_proposal_pricetables: [false, true, true],
	update_proposal_status: [false, true, true],
	send_proposal: [false, true, true],
};

// Tools without a stable result shape: create_contact returns the API answer as it is
const WITHOUT_OUTPUT_SCHEMA = ['create_contact'];

/** The structured content of a success: an object as it is, a list as { result }, a message as { message } */
function expectedStructuredContent(text: string): unknown {
	try {
		const value: unknown = JSON.parse(text);
		return Array.isArray(value) ? { result: value } : value;
	} catch {
		return { message: text };
	}
}

// The fixed part of a wrong-format error. The rest lists the Zod issues.
const formatErrorPrefix = (text: string) => /^.*?expected format\.?: /s.exec(text)?.[0];

function expectSameOutcome(testCase: ContractCase, actual: ToolOutcome) {
	const expected = baseline.cases[testCase.id];

	expect(expected, `baseline has case ${testCase.id}`).toBeDefined();
	expect(actual.requests).toEqual(expected.requests);
	expect(actual.result?.isError).toBe(expected.result?.isError);

	if (testCase.kind === 'invalid-input') {
		// The SDK writes the validation message
		expect(actual.result?.text[0]).toMatch(new RegExp(`^Input validation error: Invalid arguments for tool ${testCase.tool}`));
		return;
	}
	if (testCase.kind === 'wrong-format') {
		const actualPrefix = formatErrorPrefix(actual.result?.text[0] ?? '');
		expect(actualPrefix).toBeDefined();
		expect(actualPrefix).toBe(formatErrorPrefix(expected.result?.text[0] ?? ''));
		return;
	}
	if (expected.result?.isError) {
		expect(actual.result).toEqual(expected.result);
		return;
	}
	// A success has the baseline text, and the same data as structured content
	expect(actual.result?.text).toEqual(expected.result?.text);
	expect(actual.result?.structuredContent).toEqual(expectedStructuredContent(expected.result?.text[0] ?? ''));
}

describe('baseline file', () => {
	it('is the same as a new recording. After a contract change on purpose, run record-baseline.ts and review the diff', async () => {
		expect(await recordContract()).toBe(baselineText);
	});
});

describe('tool list, compared with the baseline', () => {
	let mock: MockApi;
	let client: Client;

	beforeAll(async () => {
		mock = await startMockApi();
		client = await connectStdio(mock);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	it('sends the short server instruction', () => {
		expect(client.getInstructions()).toBe(SERVER_INSTRUCTIONS);
	});

	it('lists the same 33 tools with the same descriptions, titles, and inputs, and all three hints', async () => {
		const { tools } = (await client.listTools()) as unknown as { tools: ListedTool[] };
		const listed = normalize(tools, mock);

		expect(listed.map((tool) => tool.name).sort()).toEqual(baseline.tools.map((tool) => tool.name).sort());
		expect(listed).toHaveLength(33);

		for (const expected of baseline.tools) {
			const actual = listed.find((tool) => tool.name === expected.name)!;
			const [readOnlyHint, destructiveHint, openWorldHint] = EXPECTED_HINTS[expected.name];

			expect(actual.description, expected.name).toBe(expected.description);
			expect(actual.annotations, expected.name).toEqual({ ...expected.annotations, readOnlyHint, destructiveHint, openWorldHint });
			expect(actual.title, expected.name).toBe(expected.annotations.title);
			expect(Object.keys(actual.inputSchema.properties ?? {}).sort(), expected.name).toEqual(Object.keys(expected.inputSchema.properties ?? {}).sort());
			expect((actual.inputSchema.required ?? []).sort(), expected.name).toEqual((expected.inputSchema.required ?? []).sort());
			// An object root on every protocol, so the SDK never wraps an error result of the tool
			expect(actual.outputSchema?.type, expected.name).toBe(WITHOUT_OUTPUT_SCHEMA.includes(expected.name) ? undefined : 'object');
		}
	});
});

describe.each<Era>(['legacy', 'modern'])('tool contract over stdio on a %s-era client, compared with the baseline', (era) => {
	let mock: MockApi;
	let client: Client;
	let outputProblem: Awaited<ReturnType<typeof listedOutputCheck>>;

	beforeAll(async () => {
		mock = await startMockApi();
		client = await connectStdio(mock, { era });
		// The client checks structured content against the listed outputSchema only after tools/list
		outputProblem = await listedOutputCheck(client);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	// get_initial_context is the first case, so the guard lets every later case through
	it.each(CASES.map((testCase) => [testCase.id, testCase] as const))('%s', async (_id, testCase) => {
		const outcome = await callTool(client, mock, testCase);

		expectSameOutcome(testCase, outcome);
		// Also an error result, so a client on SDK 1.x shows the error instead of a protocol error
		expect(await outputProblem(testCase.tool, outcome)).toBeUndefined();
	});

	it('answers an unknown tool with a protocol error with the same code', async () => {
		const outcome = await callTool(client, mock, { id: 'unknown', tool: 'no_such_tool', kind: 'tool-error', args: {} });

		expect(outcome.protocolError?.code).toBe(baseline.unknownTool.protocolError?.code);
		expect(outcome.requests).toEqual([]);
	});
});

describe('starter guard over stdio', () => {
	it('blocks other tools until get_initial_context has run on the connection', async () => {
		const mock = await startMockApi();
		const client = await connectStdio(mock);
		const usersCase: ContractCase = { id: 'guard', tool: 'get_account_users', kind: 'tool-error', args: {} };

		try {
			expect(await callTool(client, mock, usersCase)).toEqual(baseline.guard);

			await callTool(client, mock, CASES[0]);
			mock.queue([{ body: [] }]);
			const after = await callTool(client, mock, { ...usersCase, answers: [{ body: [] }] });
			expect(after.result).toEqual({ text: ['[]'], isError: false, structuredContent: { result: [] } });
		} finally {
			await client.close();
			await mock.close();
		}
	});
});

describe('ids in tool input', () => {
	let mock: MockApi;
	let client: Client;

	beforeAll(async () => {
		mock = await startMockApi();
		client = await connectStdio(mock);
		await callTool(client, mock, CASES[0]);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	const refused = (tool: string, args: Record<string, unknown>) => callTool(client, mock, { id: 'id', tool, kind: 'invalid-input', args });

	it.each([
		['update_proposal', { name: 'New name' }],
		['delete_proposal', {}],
		['send_proposal', {}],
	])('%s refuses a proposal_id that is not a whole number above zero, and calls no API', async (tool, args) => {
		for (const proposalId of [55.6, 0, -1, '55']) {
			const outcome = await refused(tool, { ...args, proposal_id: proposalId });

			expect(outcome.result?.text[0], String(proposalId)).toMatch(/^Input validation error/);
			expect(outcome.requests).toEqual([]);
		}
	});

	it.each([
		['update_proposal', { proposal_id: 100, contact_people: [1.5] }],
		['update_proposal', { proposal_id: 100, tags: [{ id: 0, name: 'vip' }] }],
		['create_contact', { type: 'person', name: 'Bo', tags: [{ id: 0, name: 'vip' }] }],
		['update_proposal_pricetables', { proposal_id: 100, pricetables: [{ id: 'pt1', rows: [{ type: 'price', content: 'Hour', product_id: 1.5 }] }] }],
		['get_contact_details', { contact_id: '10x' }],
		['create_proposal', { ...CASES.find(({ id }) => id === 'create_proposal')!.args, directory_id: 0 }],
	])('%s refuses a wrong id in %j, and calls no API', async (tool, args) => {
		const outcome = await refused(tool, args);

		expect(outcome.result?.text[0]).toMatch(/^Input validation error/);
		expect(outcome.requests).toEqual([]);
	});

	it.each([
		['create_proposal', { automations_set_id: 0 }],
		['copy_proposal', { directory_id: 0 }],
	])('%s accepts 0 for none in %j', async (id, none) => {
		const testCase = CASES.find((candidate) => candidate.id === id)!;
		const outcome = await callTool(client, mock, { ...testCase, args: { ...testCase.args, ...none } });

		expect(outcome.result?.isError).toBe(false);
		expect(outcome.requests[0].body).toMatchObject(none);
	});
});

describe('text in tool input', () => {
	it('refuses a text above its limit and a wrong custom field key, and calls no API', async () => {
		const mock = await startMockApi();
		const client = await connectStdio(mock);
		const call = (tool: string, args: Record<string, unknown>) => callTool(client, mock, { id: 'text', tool, kind: 'invalid-input', args });
		const customFields = (custom_fields: Record<string, string>) => call('update_contact', { contact_id: 10, custom_fields });
		const priceRow = (values: Record<string, string>) =>
			call('update_proposal_pricetables', { proposal_id: 100, pricetables: [{ id: 'pt1', rows: [{ type: 'price', content: 'Hour', ...values }] }] });
		const shortTexts = (length: number) => [
			...['unique_id', 'discount_type', 'recurring_type', 'selectable', 'discount_value'].map((key) => () => priceRow({ [key]: '1'.repeat(length) })),
			() => call('get_contact_details', { contact_id: '1'.repeat(length) }),
		];

		try {
			await callTool(client, mock, CASES[0]);

			for (const outcome of [
				await call('create_contact', { type: 'person', name: 'x'.repeat(256) }),
				await call('send_proposal', { proposal_id: 100, send_message: 'x'.repeat(20_001) }),
				await customFields({ custom_hobby: 'x'.repeat(20_001) }),
				await customFields({ 'custom_a b': 'x' }),
				await customFields({ custom_: 'x' }),
				await customFields({ [`custom_${'x'.repeat(65)}`]: 'x' }),
			]) {
				expect(outcome.result?.text[0]).toMatch(/^Input validation error/);
				expect(outcome.requests).toEqual([]);
			}
			for (const send of shortTexts(256)) {
				const outcome = await send();
				expect(outcome.result?.text[0]).toMatch(/^Input validation error/);
				expect(outcome.requests).toEqual([]);
			}
			for (const send of shortTexts(255)) {
				expect((await send()).requests).not.toEqual([]);
			}

			expect((await call('create_contact', { type: 'person', name: 'x'.repeat(255) })).requests).toHaveLength(1);
			expect((await customFields({ [`custom_${'x'.repeat(64)}`]: 'x'.repeat(20_000) })).requests).not.toEqual([]);
		} finally {
			await client.close();
			await mock.close();
		}
	});
});

describe('full page of a search tool', () => {
	it.each(['search_proposals', 'search_contact_people', 'search_contact_organisations'])('%s marks a page of 50, and keeps the text', async (tool) => {
		const mock = await startMockApi();
		const client = await connectStdio(mock);
		const { args, answers } = CASES.find(({ id }) => id === tool)!;
		const [item] = answers![0].body as unknown[];
		const itemText = baseline.cases[tool].result!.text[0].slice(1, -1);

		try {
			await callTool(client, mock, CASES[0]);
			const outputProblem = await listedOutputCheck(client);

			for (const [count, marker] of [
				[49, {}],
				[50, { full_page: true }],
			] as const) {
				const outcome = await callTool(client, mock, { id: tool, tool, kind: 'success', args, answers: [{ body: Array(count).fill(item) }] });
				const text = `[${Array(count).fill(itemText).join(',')}]`;

				expect(outcome.result).toEqual({ text: [text], isError: false, structuredContent: { result: JSON.parse(text), ...marker } });
				expect(await outputProblem(tool, outcome)).toBeUndefined();
			}
		} finally {
			await client.close();
			await mock.close();
		}
	});
});

describe('send_proposal over stdio', () => {
	let mock: MockApi;
	let client: Client;
	const receiver = { email: 'bo@acme.test', fullname: 'Bo Ek', id: 11, proposal_link: 'https://acme.offorte.test/viewer/100/pp/secret' };

	beforeAll(async () => {
		mock = await startMockApi();
		client = await connectStdio(mock);
		await callTool(client, mock, CASES[0]);
	});

	afterAll(async () => {
		await client?.close();
		await mock?.close();
	});

	it('requires only proposal_id, and recipients is no input', async () => {
		const { tools } = (await client.listTools()) as unknown as { tools: ListedTool[] };
		const send = tools.find(({ name }) => name === 'send_proposal')!;

		expect(send.inputSchema.required).toEqual(['proposal_id']);
		expect(Object.keys(send.inputSchema.properties ?? {}).sort()).toEqual([
			'include_proposal_links',
			'password_reset',
			'proposal_id',
			'send_message',
			'send_message_id',
			'send_method',
		]);
	});

	it.each(['offorte', 'self'] as const)('keeps id, fullname, email, and proposal_link of every receiver for send_method %s', async (sendMethod) => {
		const outcome = await callTool(client, mock, {
			id: 'send',
			tool: 'send_proposal',
			kind: 'success',
			args: { proposal_id: 100, send_method: sendMethod },
			answers: [{ body: { receivers: [receiver] } }],
		});

		expect(outcome.requests).toEqual([
			expect.objectContaining({ method: 'POST', path: '/api/v2/acme/proposals/100/send/', body: { send_method: sendMethod } }),
		]);
		expect(outcome.result?.structuredContent).toEqual({ receivers: [receiver] });
		expect(JSON.parse(outcome.result?.text[0] ?? '')).toEqual({ receivers: [receiver] });
	});

	it('passes include_proposal_links false on, and accepts receivers without a proposal_link', async () => {
		const withoutLink = { email: receiver.email, fullname: receiver.fullname, id: receiver.id };
		const outputProblem = await listedOutputCheck(client);
		const outcome = await callTool(client, mock, {
			id: 'send',
			tool: 'send_proposal',
			kind: 'success',
			args: { proposal_id: 100, include_proposal_links: false },
			answers: [{ body: { receivers: [withoutLink] } }],
		});

		expect(outcome.requests.map(({ body }) => body)).toEqual([{ include_proposal_links: false }]);
		expect(outcome.result).toMatchObject({ isError: false, structuredContent: { receivers: [withoutLink] } });
		expect(await outputProblem('send_proposal', outcome)).toBeUndefined();
	});

	it('sends only the fields that the caller set, and no recipients field', async () => {
		const outcome = await callTool(client, mock, {
			id: 'send',
			tool: 'send_proposal',
			kind: 'success',
			args: { proposal_id: 100 },
			answers: [{ body: { receivers: [] } }],
		});

		expect(outcome.requests.map(({ body }) => body)).toEqual([{}]);
	});

	it('never repeats a failed send', async () => {
		for (const answer of [
			{ status: 500, body: { message: 'failed' } },
			{ status: 200, body: {}, delayMs: 50 },
		]) {
			const outcome = await callTool(client, mock, {
				id: 'send',
				tool: 'send_proposal',
				kind: 'api-error',
				args: { proposal_id: 100 },
				answers: [answer],
			});

			expect(outcome.result?.isError).toBe(true);
			expect(outcome.requests).toHaveLength(1);
		}
	});
});
