import type { Tool } from '../../core/tool.js';
import { z } from 'zod';
import { productDirectoriesSchema } from '../../schemas/products.js';
import { shortTextInput } from '../../utils/schema.js';

const parameters = z.object({
	name: shortTextInput,
});

export const createProductDirectoryTool: Tool<typeof parameters> = {
	name: 'create_product_directory',
	description:
		'Create a directory in the product catalog. The API returns no id, so this returns all product directories. The new directory has the given name and the highest id',
	parameters,
	output: productDirectoriesSchema,
	annotations: {
		title: 'Create Product Directory',
		readOnlyHint: false,
		destructiveHint: false,
		idempotentHint: false,
		openWorldHint: false,
	},
	async execute({ name }, { api }) {
		await api.post('/products/directories/', { name });
		const directories = await api.getAfterWrite('/products/directories/', productDirectoriesSchema, 'The product directory');

		return directories;
	},
};
