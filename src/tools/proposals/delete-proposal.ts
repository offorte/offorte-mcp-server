import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput, messageOutput } from '../../utils/schema.js';
import { z } from 'zod';

const parameters = z.object({
	proposal_id: idInput,
});

export const deleteProposalTool: Tool<typeof parameters> = {
	name: 'delete_proposal',
	description: 'Move a proposal to the trashcan. Confirm the proposal name with the user first. A user can restore it in Offorte under Settings > Trashcan',
	parameters,
	output: messageOutput,
	annotations: {
		title: 'Delete Proposal',
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: false,
		openWorldHint: false,
	},
	async execute({ proposal_id }, { api }) {
		await api.request({ url: apiPath`/proposals/${proposal_id}/`, method: 'DELETE' });

		return `Proposal ${proposal_id} is in the trashcan. A user can restore it in Offorte under Settings > Trashcan.`;
	},
};
