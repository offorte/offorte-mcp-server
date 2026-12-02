import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { z } from 'zod';
import { createProposalSchema } from '../../schemas/proposals.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';

const parameters = z.object({
	proposal_id: z.number(),
	name: z.string(),
	contact_id: z.number(),
	contact_people: z.array(z.number()).optional(),
	directory_id: z.number().optional(),
	account_user_id: z.number().optional(),
});

export const copyProposalTool: Tool<typeof parameters> = {
	name: 'copy_proposal',
	description: 'Copy a proposal into a new proposal with status edit, a new proposal number and a new link',
	parameters,
	output: createProposalSchema,
	annotations: {
		title: 'Copy Proposal',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false,
	},
	async execute({ proposal_id, ...body }, { api }) {
		const result = await api.post(apiPath`/proposals/${proposal_id}/copy/`, body);
		const parsed = createProposalSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
