import { z } from 'zod';
import { idInput, longTextInput, optionalId, shortTextInput } from '../utils/schema.js';
import { tagsSchema } from './settings.js';
import { proposalsListSchema } from './proposals.js';
import { contactType, tagsInputSchema } from './shared.js';

const addressFields = {
	city: z.string().nullable().optional(),
	country: z.string().nullable().optional(),
	state: z.string().nullable().optional(),
	street: z.string().nullable().optional(),
	zipcode: z.string().nullable().optional(),
};

const socialFields = {
	facebook: z.string().nullable().optional(),
	instagram: z.string().nullable().optional(),
	internet: z.string().nullable().optional(),
	linkedin: z.string().nullable().optional(),
	twitter: z.string().nullable().optional(),
};

const contactFields = {
	email: z.string().nullable().optional(),
	phone: z.string().nullable().optional(),
	mobile: z.string().nullable().optional(),
	fax: z.string().nullable().optional(),
};

const personFields = {
	firstname: z.string().nullable().optional(),
	lastname: z.string().nullable().optional(),
	fullname: z.string().nullable().optional(),
	salutation: z.string().nullable().optional(),
	total_proposals: z.number().nullable().optional(),
};

const organisationFields = {
	name: z.string(),
	coc_number: z.string().nullable().optional(),
	vat_number: z.string().nullable().optional(),
	account_user_id: optionalId,
	account_user_name: z.string().nullable().optional(),
	date_created: z.string(),
	proposals_open: z.number().nullable().optional(),
	proposals_won: z.number().nullable().optional(),
	people: z.array(z.lazy(() => personSchema)).optional(),
	type: contactType,
};

/**
 * Schemas
 */
export const personSchema = z
	.object({
		id: z.number(),
		...addressFields,
		...socialFields,
		...contactFields,
		...personFields,
	})
	.loose();

const organisationSchema = z
	.object({
		id: z.number(),
		...addressFields,
		...socialFields,
		...contactFields,
		...organisationFields,
	})
	.loose();

export const contactOrganisationsListSchema = z.array(organisationSchema);

const personOrOrganisationSchema = z
	.object({
		id: z.number(),
		contact_id: optionalId,
		type: contactType,
		account_user_id: optionalId,
		account_user_name: z.string().nullable().optional(),
		organisation: z.string(),
		date_created: z.string(),
		proposals_open: z.number().nullable().optional(),
		proposals_won: z.number().nullable().optional(),
		...addressFields,
		...socialFields,
		...contactFields,
		firstname: z.string(),
		lastname: z.string(),
		fullname: z.string(),
		salutation: z.string(),
	})
	.loose();

export const contactPeopleListSchema = z.array(personOrOrganisationSchema);

export const contactDetailsSchema = z
	.object({
		id: z.number(),
		...addressFields,
		...socialFields,
		...contactFields,
		...organisationFields,
		people: z.array(personSchema).optional(),
		proposals: proposalsListSchema.optional(),
		tags: tagsSchema.optional(),
	})
	.loose();

/**
 * Create contact schema
 */
export const contactCreateSchema = z.object({
	type: contactType,
	name: shortTextInput,
	street: shortTextInput.optional(),
	zipcode: shortTextInput.optional(),
	city: shortTextInput.optional(),
	state: shortTextInput.optional(),
	country: shortTextInput.optional(),
	phone: shortTextInput.optional(),
	email: shortTextInput.optional(),
	internet: shortTextInput.optional(),
	linkedin: shortTextInput.optional(),
	facebook: shortTextInput.optional(),
	twitter: shortTextInput.optional(),
	instagram: shortTextInput.optional(),
	coc_number: shortTextInput.optional(),
	vat_number: shortTextInput.optional(),
	tags: z.array(z.object({ id: idInput, name: shortTextInput })).optional(),
	firstname: shortTextInput.optional(),
	lastname: shortTextInput.optional(),
	salutation: shortTextInput.optional(),
	mobile: shortTextInput.optional(),
});

/**
 * Contact write schemas
 */
const writeContactFields = {
	street: shortTextInput.optional(),
	zipcode: shortTextInput.optional(),
	city: shortTextInput.optional(),
	state: shortTextInput.optional(),
	country: shortTextInput.optional(),
	phone: shortTextInput.optional(),
	email: shortTextInput.optional(),
	internet: shortTextInput.optional(),
	linkedin: shortTextInput.optional(),
	facebook: shortTextInput.optional(),
	twitter: shortTextInput.optional(),
	instagram: shortTextInput.optional(),
};

const writePersonFields = {
	firstname: shortTextInput.optional(),
	lastname: shortTextInput.optional(),
	salutation: shortTextInput.optional(),
	mobile: shortTextInput.optional(),
};

const writeOrganisationFields = {
	fax: shortTextInput.optional(),
	coc_number: shortTextInput.optional(),
	vat_number: shortTextInput.optional(),
};

const writeTagsAndCustomFields = {
	tags: tagsInputSchema
		.optional()
		.describe('Replaces all tags. Strings create new tags, { id, name } objects assign existing tags. An empty list changes nothing'),
	// The API reads each custom field as its own custom_* key
	custom_fields: z
		.record(z.string().regex(/^custom_[A-Za-z0-9_-]{1,64}$/), longTextInput)
		.optional()
		.describe('Custom field values by their custom_* key from get_contact_details, for example { "custom_hobby": "knitting" }'),
};

export const personWriteSchema = z.object({
	name: shortTextInput.optional().describe('Full name of the person'),
	...writeContactFields,
	...writePersonFields,
	...writeTagsAndCustomFields,
});

export const contactUpdateSchema = z.object({
	name: shortTextInput.optional().describe('Name of the organisation, or full name of a person contact'),
	...writeContactFields,
	...writePersonFields,
	...writeOrganisationFields,
	...writeTagsAndCustomFields,
});
