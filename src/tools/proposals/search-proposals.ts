import type { Tool } from '../../core/tool.js';
import { z } from 'zod';
import { proposalsListSchema } from '../../schemas/proposals.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';

const parameters = z.object({
	search: z.string(),
});

export const searchProposalsTool: Tool<typeof parameters> = {
	name: 'search_proposals',
	description: 'Search for proposals by query',
	parameters,
	output: proposalsListSchema,
	annotations: {
		title: 'Search Proposals',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ search }, { api }) {
		const result = await api.get(`/proposals/open/?query=${encodeURIComponent(search)}`);
		const parsed = proposalsListSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
