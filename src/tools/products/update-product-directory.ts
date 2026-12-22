import type { Tool } from '../../core/tool.js';
import { apiPath } from '../../utils/requests.js';
import { idInput, messageOutput, shortTextInput } from '../../utils/schema.js';
import { z } from 'zod';

const parameters = z.object({
	directory_id: idInput,
	name: shortTextInput,
});

export const updateProductDirectoryTool: Tool<typeof parameters> = {
	name: 'update_product_directory',
	description: 'Rename a directory of the product catalog',
	parameters,
	output: messageOutput,
	annotations: {
		title: 'Update Product Directory',
		readOnlyHint: false,
		destructiveHint: true,
		idempotentHint: true,
		openWorldHint: false,
	},
	async execute({ directory_id, name }, { api }) {
		await api.patch(apiPath`/products/directories/${directory_id}/`, { name });

		return `Product directory ${directory_id} is renamed.`;
	},
};
