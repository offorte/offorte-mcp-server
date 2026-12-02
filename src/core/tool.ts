import type { CallToolResult } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { HOSTED_UNEXPECTED_ERROR, UserError } from '../utils/errors.js';
import type { OfforteApi } from '../utils/requests.js';

export interface ToolContext {
	accountName: string;
	api: OfforteApi;
	/** True in the hosted service: results and errors follow the hosted rules (D-19, D-40) */
	hosted: boolean;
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
	execute(args: z.output<P>, context: ToolContext): Promise<ToolValue>;
}

// A receiver's viewer link carries the receiver's viewer password, so it works as that password (D-40)
const VIEWER_PASSWORD_LINK = /(?:https?:\/\/[^\s"'<>]*)?\/viewer\/[^\s"'<>/]+\/pp\/[^\s"'<>]*/gi;
const REMOVED_LINK = '[personal proposal link removed]';

/** Removes every viewer link with a password from a hosted result, wherever the API put one */
function withoutViewerPasswordLinks<T>(value: T): T {
	if (typeof value === 'string') {
		return value.replace(VIEWER_PASSWORD_LINK, REMOVED_LINK) as T;
	}
	if (Array.isArray(value)) {
		return value.map(withoutViewerPasswordLinks) as T;
	}
	if (value !== null && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutViewerPasswordLinks(item)])) as T;
	}
	return value;
}

/**
 * Structured content is always an object: a message becomes { message }, a list becomes { result }.
 * With an array output schema the SDK would wrap every result of the tool on 2025 protocols, also error results,
 * and that would change the self-hosted error shape.
 */
function structuredContentOf(value: ToolValue): Record<string, unknown> {
	if (typeof value === 'string') {
		return { message: value };
	}
	return Array.isArray(value) ? { result: value } : (value as Record<string, unknown>);
}

/** The structured content of a self-hosted API error: the 3.0.0 fields, or `{ err }` for a failure without an HTTP answer */
const SELF_HOSTED_ERROR = z.union([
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

/** The structured content of a hosted error (D-19) */
const HOSTED_ERROR = z.strictObject({ code: z.string(), status: z.number().optional(), field_errors: z.unknown().optional() });

/**
 * The listed output schema for `Tool.output`: the result with the same object rule as the structured content, or the error shape of the mode.
 * MCP clients on SDK 1.x check structured content against the listed schema also on an error result.
 */
export function structuredOutputSchema(output: z.ZodType, hosted: boolean): z.ZodType {
	const result = output instanceof z.ZodArray ? z.object({ result: output }) : output;
	return z.union([result, hosted ? HOSTED_ERROR : SELF_HOSTED_ERROR]);
}

function successResult(value: ToolValue, hosted: boolean): CallToolResult {
	const safe = hosted ? withoutViewerPasswordLinks(value) : value;
	// The text copy is the same text that the tool returned before it had structured content
	const text = typeof safe === 'string' ? safe : JSON.stringify(safe);

	return { content: [{ type: 'text', text }], structuredContent: structuredContentOf(safe) };
}

function selfHostedErrorResult(toolName: string, error: unknown): CallToolResult {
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

/** A hosted error shows only a message, the status, a stable code, and field errors (D-19) */
function hostedErrorResult(error: unknown): CallToolResult {
	const details = error instanceof UserError ? error.hosted : undefined;
	const text = error instanceof UserError ? (details?.message ?? error.message) : HOSTED_UNEXPECTED_ERROR;
	const structuredContent = {
		code: details?.code ?? (error instanceof UserError ? 'tool_error' : 'unexpected_error'),
		...(details?.status === undefined ? {} : { status: details.status }),
		...(details?.fieldErrors === undefined ? {} : { field_errors: withoutViewerPasswordLinks(details.fieldErrors) }),
	};

	return { content: [{ type: 'text', text: withoutViewerPasswordLinks(text) }], isError: true, structuredContent };
}

export function toolErrorResult(toolName: string, error: unknown, hosted: boolean): CallToolResult {
	return hosted ? hostedErrorResult(error) : selfHostedErrorResult(toolName, error);
}

export async function runTool<P extends z.ZodType<Record<string, unknown>>>(tool: Tool<P>, args: z.output<P>, context: ToolContext): Promise<CallToolResult> {
	try {
		return successResult(await tool.execute(args, context), context.hosted);
	} catch (error) {
		return toolErrorResult(tool.name, error, context.hosted);
	}
}
