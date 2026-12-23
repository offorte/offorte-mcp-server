import { z } from 'zod';
import { idInput, longTextInput, shortTextInput } from '../utils/schema.js';

export const contactType = z.enum(['organisation', 'person']);
export const proposalStatus = z.enum(['edit', 'open', 'won', 'lost', 'closed']);

export const customFieldSchema = z
	.object({
		label: z.string(),
		name: z.string(),
		required: z.boolean(),
		type: z.enum(['text', 'textarea', 'html']),
	})
	.loose();

export const tagsInputSchema = z.array(z.union([shortTextInput, z.object({ id: idInput, name: shortTextInput })]));

// Proposal custom field values
export const customFieldValuesSchema = z.array(z.object({ name: shortTextInput, value: longTextInput }));
