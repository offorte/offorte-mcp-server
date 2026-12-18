import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { UserError } from '../utils/errors.js';
import type { OfforteApi } from '../utils/requests.js';

export interface ToolContext {
	accountName: string;
	api: OfforteApi;
}

interface ReadToolAnnotations {
	title: string;
	readOnlyHint: true;
	destructiveHint: false;
	openWorldHint: boolean;
	idempotentHint?: boolean;
}

interface WriteToolAnnotations {
	title: string;
	readOnlyHint: false;
	destructiveHint: boolean;
	openWorldHint: boolean;
	idempotentHint?: boolean;
}

export type ToolAnnotations = ReadToolAnnotations | WriteToolAnnotations;

/** A tool result. A string is a message for the user, any other value is JSON data. */
export type ToolValue = string | object;

export interface Tool<P extends z.ZodType<Record<string, unknown>> = z.ZodType<Record<string, unknown>>> {
	name: string;
	description: string;
	parameters: P;
	annotations: ToolAnnotations;
	/** The shape of the structured result. Set it only when the result shape is stable. */
	output?: z.ZodType;
	/** For a list with pages: the most items on one page. A full page adds full_page to the structured content. */
	pageSize?: number;
	execute(args: z.output<P>, context: ToolContext): Promise<ToolValue>;
}

/**
 * Structured content is always an object: a message becomes { message }, a list becomes { result }.
 * With an array output schema the SDK would wrap every result of the tool on 2025 protocols, also error results,
 * and that would change the error shape.
 */
function structuredContentOf(value: ToolValue, pageSize = Infinity): Record<string, unknown> {
	if (typeof value === 'string') {
		return { message: value };
	}
	if (Array.isArray(value)) {
		return value.length >= pageSize ? { result: value, full_page: true } : { result: value };
	}
	return value as Record<string, unknown>;
}

/** The structured content of a failed API call: the 3.0.0 fields, or `{ err }` for a failure without an HTTP answer */
const ERROR_CONTENT = z.union([
	z.strictObject({
		method: z.string().optional(),
		url: z.string().optional(),
		status: z.number().optional(),
		statusText: z.string().optional(),
		data: z.unknown().optional(),
		code: z.string().optional(),
		errors: z.unknown().optional(),
	}),
	z.strictObject({ err: z.unknown() }),
]);

const FULL_PAGE = z.literal(true).optional().describe('Set when the page is full. The next page can have more results');

/**
 * The listed output schema for `Tool.output`: the result with the same object rule as the structured content, or the error shape.
 * MCP clients on SDK 1.x check structured content against the listed schema also on an error result.
 */
export function structuredOutputSchema(output: z.ZodType, paged: boolean): z.ZodType {
	const result = output instanceof z.ZodArray ? z.object({ result: output, ...(paged ? { full_page: FULL_PAGE } : {}) }) : output;
	return z.union([result, ERROR_CONTENT]);
}

function successResult(value: ToolValue, pageSize?: number): CallToolResult {
	// The text copy is the same text that the tool returned before it had structured content
	const text = typeof value === 'string' ? value : JSON.stringify(value);

	return { content: [{ type: 'text', text }], structuredContent: structuredContentOf(value, pageSize) };
}

export function toolErrorResult(toolName: string, error: unknown): CallToolResult {
	if (error instanceof UserError) {
		return {
			content: [{ type: 'text', text: error.message }],
			isError: true,
			...(error.extras ? { structuredContent: error.extras } : {}),
		};
	}

	const errorMessage = error instanceof Error ? error.message : String(error);
	return {
		content: [{ type: 'text', text: `Tool '${toolName}' execution failed: ${errorMessage}` }],
		isError: true,
	};
}

export async function runTool<P extends z.ZodType<Record<string, unknown>>>(tool: Tool<P>, args: z.output<P>, context: ToolContext): Promise<CallToolResult> {
	try {
		return successResult(await tool.execute(args, context), tool.pageSize);
	} catch (error) {
		return toolErrorResult(tool.name, error);
	}
}
