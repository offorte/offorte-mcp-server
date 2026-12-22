import type { Tool } from '../../core/tool.js';
import { idInput, idOrZeroInput, shortTextInput } from '../../utils/schema.js';
import { z } from 'zod';
import { createProposalSchema } from '../../schemas/proposals.js';
import { customFieldValuesSchema, tagsInputSchema } from '../../schemas/shared.js';
import { throwUnexpectedWriteAnswerError } from '../../utils/errors.js';

const parameters = z.object({
	account_user_id: idInput.optional(),
	contact_id: idInput,
	contact_people: z.array(idInput),
	design_template_id: idInput,
	name: shortTextInput,
	proposal_template_id: idInput,
	text_template_id: idInput,
	custom_fields: customFieldValuesSchema.optional(),
	// 0 means no automation set
	automations_set_id: idOrZeroInput.optional().describe('See get_automation_sets'),
	// content: proposalContentSchema.optional(),
	directory_id: idInput.optional().describe('A proposal directory of status edit. See get_proposal_directories'),
	tags: tagsInputSchema.optional().describe('Strings create new tags, { id, name } objects assign existing tags. See get_tags'),
});

export const createProposalTool: Tool<typeof parameters> = {
	name: 'create_proposal',
	description: 'Create a new proposal',
	parameters,
	output: createProposalSchema,
	annotations: {
		title: 'Create Proposal',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false,
	},
	async execute(params, { api }) {
		const result = await api.post('/proposals/', params);
		const parsed = createProposalSchema.safeParse(result);

		if (!parsed.success) {
			return throwUnexpectedWriteAnswerError('The proposal may have been created', 'Check the proposals in Offorte or with search_proposals');
		}

		return parsed.data;
	},
};
