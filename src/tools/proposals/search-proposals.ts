import type { Tool } from '../../core/tool.js';
import { z } from 'zod';
import { proposalsListSchema } from '../../schemas/proposals.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';
import { shortTextInput } from '../../utils/schema.js';
import { PAGE_SIZE } from '../../utils/requests.js';

const parameters = z.object({
	search: shortTextInput,
	page: z.number().int().min(1).optional().describe('Page number, starting at 1'),
});

export const searchProposalsTool: Tool<typeof parameters> = {
	name: 'search_proposals',
	description: 'Search for proposals by query. A page has at most 50 results. A page with fewer than 50 is the last page.',
	parameters,
	output: proposalsListSchema,
	pageSize: PAGE_SIZE,
	annotations: {
		title: 'Search Proposals',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ search, page }, { api }) {
		const result = await api.get(`/proposals/open/?query=${encodeURIComponent(search)}`, { params: { page } });
		const parsed = proposalsListSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
