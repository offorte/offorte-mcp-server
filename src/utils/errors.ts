const MESSAGES = {
	invalidApiResponse: 'The API response did not match the expected format.',
};

/**
 * An error whose message is meant for the agent. The tool result shows the message as it is, and `extras` as structured content.
 * Any other error gets the prefix "Tool '<name>' execution failed: ".
 */
export class UserError extends Error {
	constructor(
		message: string,
		readonly extras?: Record<string, unknown>,
	) {
		super(message);
		this.name = 'UserError';
	}
}

export const message = (type: keyof typeof MESSAGES) => {
	return `Error: ${MESSAGES[type]}`;
};

export const throwApiInvalidResponseError = (error: unknown) => {
	const msg = message('invalidApiResponse');
	throw new UserError(`${msg}: ${String(error)}`);
};

/**
 * For a write that got a success status with an unexpected answer. It must not look like a failed write, or the agent repeats the write.
 * `outcome` names what may have happened, for example "The proposal may have been sent", and `check` how to find out.
 */
export const throwUnexpectedWriteAnswerError = (outcome: string, check: string) => {
	throw new UserError(`${outcome}, but the API answered in an unexpected format. ${check} before you try again.`);
};
