import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput, idOrZeroInput, shortTextInput } from '../../utils/schema.js';
import { z } from 'zod';
import { createProposalSchema } from '../../schemas/proposals.js';
import { throwUnexpectedWriteAnswerError } from '../../utils/errors.js';

const parameters = z.object({
	proposal_id: idInput,
	name: shortTextInput,
	contact_id: idInput,
	contact_people: z.array(idInput).optional(),
	// 0 means no directory
	directory_id: idOrZeroInput.optional(),
	account_user_id: idInput.optional(),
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
			return throwUnexpectedWriteAnswerError('The copy may have been created', 'Check the proposals in Offorte or with search_proposals');
		}

		return parsed.data;
	},
};
