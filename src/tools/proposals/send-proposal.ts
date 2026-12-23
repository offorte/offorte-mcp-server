import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { sendProposalSchema } from '../../schemas/proposals.js';
import { throwUnexpectedWriteAnswerError } from '../../utils/errors.js';
import { idInput, longTextInput } from '../../utils/schema.js';
import { z } from 'zod';

const parameters = z.object({
	proposal_id: idInput,
	send_message_id: idInput.optional(),
	// Advertise the API default, but do not send it: Zod 4 would apply .default() inside .optional() and add send_method to the request
	send_method: z.enum(['offorte', 'self']).optional().meta({ default: 'offorte' }),
	send_message: longTextInput.optional(),
	password_reset: z.boolean().optional(),
	include_proposal_links: z
		.boolean()
		.optional()
		.describe('Set to false to leave the proposal_link of each receiver out of the result. Can only be false with send_method offorte. Default: true'),
});

export const sendProposalTool: Tool<typeof parameters> = {
	name: 'send_proposal',
	description: 'Send a proposal to its assigned contacts. Ask the user to confirm first.',
	parameters,
	output: sendProposalSchema,
	annotations: {
		title: 'Send Proposal',
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: false,
		openWorldHint: true,
	},
	async execute({ proposal_id, ...body }, { api }) {
		const result = await api.post(apiPath`/proposals/${proposal_id}/send/`, body);
		const parsed = sendProposalSchema.safeParse(result);

		if (!parsed.success) {
			return throwUnexpectedWriteAnswerError('The proposal may have been sent', 'Check its status with get_proposal_details');
		}

		return parsed.data;
	},
};
