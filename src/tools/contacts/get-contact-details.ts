import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { z } from 'zod';
import { contactDetailsSchema } from '../../schemas/contacts.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';
import { shortTextInput } from '../../utils/schema.js';

const parameters = z.object({
	contact_id: shortTextInput.regex(/^\d+$/),
});

export const getContactDetailsTool: Tool<typeof parameters> = {
	name: 'get_contact_details',
	description: 'Get all details for a contact by id',
	parameters,
	output: contactDetailsSchema,
	annotations: {
		title: 'Get Contact Details',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ contact_id }, { api }) {
		const result = await api.get(apiPath`/contacts/${contact_id}`);
		const parsed = contactDetailsSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
