import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput } from '../../utils/schema.js';
import { z } from 'zod';
import { proposalDetailsSchema } from '../../schemas/proposals.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';

const parameters = z.object({
	proposal_id: idInput,
});

export const getProposalDetailsTool: Tool<typeof parameters> = {
	name: 'get_proposal_details',
	description: 'Get all details for a proposal by id, including its price tables with their Unique IDs and rows',
	parameters,
	output: proposalDetailsSchema,
	annotations: {
		title: 'Get Proposal Details',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ proposal_id }, { api }) {
		const result = await api.get(apiPath`/proposals/${proposal_id}/details/`);
		const parsed = proposalDetailsSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
