import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput } from '../../utils/schema.js';
import { z } from 'zod';
import { productsSchema } from '../../schemas/products.js';
import { throwApiInvalidResponseError } from '../../utils/errors.js';

const parameters = z.object({
	directory_id: idInput.describe('See get_product_directories'),
});

export const getProductsTool: Tool<typeof parameters> = {
	name: 'get_products',
	description: 'Lists the catalog products of one product directory, with name, short description, price, VAT, SKU, selectable and recurring',
	parameters,
	output: productsSchema,
	annotations: {
		title: 'Get Products',
		readOnlyHint: true,
		destructiveHint: false,
		openWorldHint: false,
	},
	async execute({ directory_id }, { api }) {
		const result = await api.get(apiPath`/products/${directory_id}/`);
		const parsed = productsSchema.safeParse(result);

		if (!parsed.success) {
			return throwApiInvalidResponseError(parsed.error);
		}

		return parsed.data;
	},
};
