import type { Tool } from '../../core/tool.js';
import { messageOutput } from '../../utils/schema.js';
import { outdent } from 'outdent';
import { HOSTED_NOTE, INSTRUCTIONS } from '../../instructions.js';
import { emptyObject as parameters } from '../../utils/schema.js';

export const getInitialContextTool: Tool<typeof parameters> = {
	name: 'get_initial_context',
	description: `IMPORTANT: Call this tool once at the start of each conversation, before any other tool. It returns the usage instructions and the Offorte account context.`,
	parameters,
	output: messageOutput,
	annotations: {
		title: 'Get MCP Server Instructions',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute(_args, { accountName, hosted }) {
		const currentDate = new Date().toLocaleDateString('en-US');
		// The hosted note comes last, so it wins over the send guide above it
		const instructions = hosted ? `${INSTRUCTIONS}\nHOSTED SERVER:\n- ${HOSTED_NOTE}\n` : INSTRUCTIONS;

		const context = outdent`
			${instructions}

			Context for your Offorte instance:

			<context>
			    Account Name: ${accountName}
			    Date today: ${currentDate}
			</context>
		`;

		return context;
	},
};
