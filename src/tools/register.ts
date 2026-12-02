import { fromJsonSchema, type JsonSchemaType, type McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { credentialsFromAuthInfo } from '../core/auth.js';
import { runTool, structuredOutputSchema, type Tool, toolErrorResult } from '../core/tool.js';
import { UserError } from '../utils/errors.js';
import { createOfforteApi, type OfforteCredentials } from '../utils/requests.js';
import { createInitialContextGuard } from './context/initial-context-guard.js';
import { getInitialContextTool } from './context/get-initial-context.js';
import { getProposalTemplatesTool } from './favorites/get-proposal-templates.js';
import { getAutomationSetsTool } from './automations/get-automation-sets.js';
import { getDesignTemplatesTool } from './settings/get-design-templates.js';
import { getEmailTemplatesTool } from './settings/get-email-templates.js';
import { getTextTemplatesTool } from './settings/get-text-templates.js';
import { getVatGroupsTool } from './settings/get-vat-groups.js';
import { getTagsTool } from './settings/get-tags.js';
import { getAccountUsersTool } from './account/get-users.js';
import { getContactDetailsTool } from './contacts/get-contact-details.js';
import { searchContactOrganisationsTool } from './contacts/search-contact-organisations.js';
import { searchContactPeopleTool } from './contacts/search-contact-people.js';
import { createContactTool } from './contacts/create-contact.js';
import { createContactPersonTool } from './contacts/create-contact-person.js';
import { updateContactTool } from './contacts/update-contact.js';
import { updateContactPersonTool } from './contacts/update-contact-person.js';
import { searchProposalsTool } from './proposals/search-proposals.js';
import { listProposalsTool } from './proposals/list-proposals.js';
import { getProposalDetailsTool } from './proposals/get-proposal-details.js';
import { getProposalDirectoriesTool } from './proposals/get-proposal-directories.js';
import { createProposalTool } from './proposals/create-proposal.js';
import { copyProposalTool } from './proposals/copy-proposal.js';
import { sendProposalTool } from './proposals/send-proposal.js';
import { updateProposalPricetablesTool } from './proposals/update-proposal-pricetables.js';
import { updateProposalTool } from './proposals/update-proposal.js';
import { updateProposalStatusTool } from './proposals/update-proposal-status.js';
import { deleteProposalTool } from './proposals/delete-proposal.js';
import { getProductDirectoriesTool } from './products/get-product-directories.js';
import { getProductsTool } from './products/get-products.js';
import { createProductTool } from './products/create-product.js';
import { updateProductTool } from './products/update-product.js';
import { createProductDirectoryTool } from './products/create-product-directory.js';
import { updateProductDirectoryTool } from './products/update-product-directory.js';

/** All tools of the package. The hosted server leaves out send_proposal (see createServer). */
export const TOOLS: readonly Tool[] = [
	getInitialContextTool,
	getAccountUsersTool,
	getAutomationSetsTool,
	getContactDetailsTool,
	getDesignTemplatesTool,
	getEmailTemplatesTool,
	getProposalDetailsTool,
	getProposalDirectoriesTool,
	getProposalTemplatesTool,
	getProductDirectoriesTool,
	getProductsTool,
	getTagsTool,
	getTextTemplatesTool,
	getVatGroupsTool,
	listProposalsTool,
	searchContactOrganisationsTool,
	searchContactPeopleTool,
	searchProposalsTool,
	createContactTool,
	createContactPersonTool,
	createProductTool,
	createProductDirectoryTool,
	createProposalTool,
	copyProposalTool,
	sendProposalTool,
	updateContactTool,
	updateContactPersonTool,
	updateProductTool,
	updateProductDirectoryTool,
	updateProposalTool,
	updateProposalPricetablesTool,
	updateProposalStatusTool,
	deleteProposalTool,
];

const outputSchemas = {
	selfHosted: new WeakMap<z.ZodType, ReturnType<typeof fromJsonSchema>>(),
	hosted: new WeakMap<z.ZodType, ReturnType<typeof fromJsonSchema>>(),
};

/**
 * The listed and checked output schema. Zod cannot write a transform as JSON Schema, so a transformed value accepts any JSON value.
 * The root states type object, so the SDK never wraps a result of the tool, also not an error result.
 * Built once per schema and mode, because the HTTP entries build a server per request.
 */
function outputSchema(schema: z.ZodType, hosted: boolean) {
	const cache = hosted ? outputSchemas.hosted : outputSchemas.selfHosted;
	let converted = cache.get(schema);

	if (!converted) {
		const json = z.toJSONSchema(structuredOutputSchema(schema, hosted), { io: 'output', unrepresentable: 'any' });
		converted = fromJsonSchema({ ...json, type: 'object' } as JsonSchemaType);
		cache.set(schema, converted);
	}
	return converted;
}

const NO_CREDENTIALS = new UserError('This request has no Offorte credentials. Connect the app to Offorte again, then try again.', undefined, {
	code: 'no_credentials',
});

export interface RegisterToolsOptions {
	server: McpServer;
	tools: readonly Tool[];
	/** Not set: each call takes the credentials from the authInfo of its own request */
	credentials: OfforteCredentials | undefined;
	apiHost: string;
	apiTimeoutMs: number;
	guard: boolean;
	hosted: boolean;
	userAgent: string;
}

export function registerTools({ server, tools, credentials, apiHost, apiTimeoutMs, guard, hosted, userAgent }: RegisterToolsOptions) {
	const guardTool = guard ? createInitialContextGuard() : (tool: Tool) => tool;

	for (const tool of tools.map(guardTool)) {
		server.registerTool(
			tool.name,
			{
				title: tool.annotations.title,
				description: tool.description,
				inputSchema: tool.parameters,
				...(tool.output ? { outputSchema: outputSchema(tool.output, hosted) } : {}),
				annotations: tool.annotations,
			},
			(args, ctx) => {
				const callCredentials = credentials ?? credentialsFromAuthInfo(ctx.http?.authInfo);

				if (!callCredentials) {
					return toolErrorResult(tool.name, NO_CREDENTIALS, hosted);
				}
				const api = createOfforteApi({ ...callCredentials, apiHost, timeoutMs: apiTimeoutMs, signal: ctx.mcpReq.signal, userAgent });
				return runTool(tool, args, { accountName: callCredentials.accountName, api, hosted });
			},
		);
	}
}
