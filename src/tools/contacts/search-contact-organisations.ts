import type { Tool } from '../../core/tool.js';
import { z } from 'zod';
import { contactOrganisationsListSchema } from '../../schemas/contacts.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';
import { shortTextInput } from '../../utils/schema.js';
import { PAGE_SIZE } from '../../utils/requests.js';

const parameters = z.object({
	search: shortTextInput,
	page: z.number().int().min(1).optional().describe('Page number, starting at 1'),
});

export const searchContactOrganisationsTool: Tool<typeof parameters> = {
	name: 'search_contact_organisations',
	description: 'Search for organisations by name in the contacts. A page has at most 50 results. A page with fewer than 50 is the last page.',
	parameters,
	output: contactOrganisationsListSchema,
	pageSize: PAGE_SIZE,
	annotations: {
		title: 'Search Contact Organisations',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ search, page }, { api }) {
		const result = await api.get(`/contacts/organisations/?query=${encodeURIComponent(search)}`, { params: { page } });
		const parsed = contactOrganisationsListSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
