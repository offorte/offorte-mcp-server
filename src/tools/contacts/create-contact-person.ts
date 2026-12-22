import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput, shortTextInput } from '../../utils/schema.js';
import { z } from 'zod';
import { personSchema, personWriteSchema } from '../../schemas/contacts.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';

const parameters = z
	.object({ contact_id: idInput.describe('The organisation that the person joins') })
	.extend(personWriteSchema.shape)
	.extend({ name: shortTextInput.describe('Full name of the person') });

export const createContactPersonTool: Tool<typeof parameters> = {
	name: 'create_contact_person',
	description:
		'Add a new person to an existing organisation. The new person id works as a receiver (contact_people) in create_proposal, copy_proposal and update_proposal. Returns the created person',
	parameters,
	output: personSchema,
	annotations: {
		title: 'Create Contact Person',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false,
	},
	async execute({ contact_id, custom_fields, ...fields }, { api }) {
		const result = await api.post(apiPath`/contacts/${contact_id}/people/`, { ...fields, ...custom_fields });
		const parsed = personSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
