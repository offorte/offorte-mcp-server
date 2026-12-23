import { z } from 'zod';

export const emptyObject = z.object({});

// Every id in tool input. Result schemas keep z.number(), so an unexpected id from the API does not fail a read.
export const idInput = z.int().positive();
// Only for an id where the API reads 0 as "none"
export const idOrZeroInput = z.int().nonnegative();
export const optionalId = z.union([z.number(), z.null()]).optional();
export const stringOrNumber = z.union([z.number(), z.string()]);

// Text in tool input. Result schemas keep z.string(), so a long text from the API does not fail a read.
export const shortTextInput = z.string().max(255);
export const longTextInput = z.string().max(20_000);

// The API uses false for an unset option, for example selectable: false
export const falseOrString = z.union([z.literal(false), z.string()]);
export const falseOrShortTextInput = z.union([z.literal(false), shortTextInput]);

// The structured result of a tool that answers with a message
export const messageOutput = z.object({ message: z.string() });
