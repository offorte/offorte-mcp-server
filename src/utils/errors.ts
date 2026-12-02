const MESSAGES = {
	invalidApiResponse: 'The API response did not match the expected format.',
};

/** The fixed text of a hosted error that has no safe message of its own */
export const HOSTED_UNEXPECTED_ERROR = 'The tool failed unexpectedly. Try again later. If it keeps failing, contact Offorte support.';

/**
 * What a hosted error result may show (D-19): a message, the HTTP status, a stable code, and field errors.
 * It never holds a request URL, an account name, headers, a raw API body, or a credential.
 */
export interface HostedErrorDetails {
	code: string;
	/** Set only when it differs from the self-hosted message, for example because that message has internal details */
	message?: string;
	status?: number;
	fieldErrors?: unknown;
}

/**
 * An error whose message is meant for the agent. The tool result shows the message as it is, and `extras` as structured content.
 * Any other error gets the prefix "Tool '<name>' execution failed: ".
 * `hosted` replaces both in the hosted service.
 */
export class UserError extends Error {
	constructor(
		message: string,
		readonly extras?: Record<string, unknown>,
		readonly hosted?: HostedErrorDetails,
	) {
		super(message);
		this.name = 'UserError';
	}
}

/** The text that a hosted error result shows for this error */
export function hostedErrorMessage(error: unknown): string {
	if (error instanceof UserError) {
		return error.hosted?.message ?? error.message;
	}
	return HOSTED_UNEXPECTED_ERROR;
}

export const message = (type: keyof typeof MESSAGES) => {
	return `Error: ${MESSAGES[type]}`;
};

export const throwApiInvalidResponseError = (error: unknown) => {
	const msg = message('invalidApiResponse');
	throw new UserError(`${msg}: ${String(error)}`, undefined, { code: 'invalid_api_response', message: msg });
};
