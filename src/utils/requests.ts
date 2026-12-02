/* eslint-disable @typescript-eslint/no-explicit-any */
import axios, { AxiosRequestConfig, Method } from 'axios';
import type { z } from 'zod';
import { type HostedErrorDetails, hostedErrorMessage, UserError } from './errors.js';

export interface OfforteCredentials {
	accountName: string;
	apiKey: string;
}

export interface OfforteApiOptions extends OfforteCredentials {
	apiHost: string;
	timeoutMs: number;
	signal?: AbortSignal;
	/** Sent as the User-Agent header */
	userAgent: string;
}

interface RequestOptions {
	url: string;
	method?: Method;
	data?: unknown;
	params?: Record<string, unknown>;
	headers?: Record<string, string>;
}

type ReadOptions = Omit<RequestOptions, 'url' | 'method' | 'data'>;

export interface OfforteApi {
	request(options: RequestOptions): Promise<any>;
	get(url: string, options?: ReadOptions): Promise<any>;
	post(url: string, data?: unknown, options?: ReadOptions): Promise<any>;
	put(url: string, data?: unknown, options?: ReadOptions): Promise<any>;
	patch(url: string, data?: unknown, options?: ReadOptions): Promise<any>;
	/**
	 * Reads a record after a successful write. A failed read must not look like a failed write, or the agent repeats the write.
	 * `saved` names what was saved, for example "The proposal change".
	 */
	getAfterWrite<T extends z.ZodType>(url: string, schema: T, saved: string): Promise<z.output<T>>;
}

const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];

const INVALID_PATH_MESSAGE = 'Request refused: an id in the input is not valid. Use the id exactly as a tool returned it.';
const DOT_SEGMENT = /^\.{1,2}$/;
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:|^\/\//i;

const invalidPath = () => new UserError(INVALID_PATH_MESSAGE, undefined, { code: 'invalid_path' });

/**
 * One path segment for a value from the tool input. It refuses a value that would leave its segment:
 * a slash, a backslash, or a dot segment, also when percent-encoded.
 */
function pathSegment(value: string | number): string {
	const text = String(value);
	let decoded = text;

	try {
		decoded = decodeURIComponent(text);
	} catch {
		// Not valid percent-encoding: encodeURIComponent escapes every % below, so the API sees the text as it is
	}
	if (text === '' || [text, decoded].some((part) => DOT_SEGMENT.test(part) || /[/\\]/.test(part))) {
		throw invalidPath();
	}
	return encodeURIComponent(text);
}

/** The account name as one path segment. Any text is allowed, because it is encoded, except a dot segment. */
function accountSegment(accountName: string): string {
	if (accountName === '' || DOT_SEGMENT.test(accountName)) {
		throw invalidPath();
	}
	return encodeURIComponent(accountName);
}

/** Builds an API path. Every interpolated value becomes exactly one encoded path segment. */
export function apiPath(strings: TemplateStringsArray, ...values: (string | number)[]): string {
	return strings.reduce((path, part, index) => path + pathSegment(values[index - 1]) + part);
}

/** The hosted error for a failed API call. It names the likely cause and no internal details (D-19). */
function hostedRequestError(err: unknown, isRead: boolean, timedOut: boolean, cancelled: boolean): HostedErrorDetails {
	const maybeSaved = isRead ? '' : ' This may have been saved. Check before you try again.';

	if (timedOut) {
		return { code: 'api_timeout', message: `The Offorte API did not answer in time.${maybeSaved || ' Try again.'}` };
	}
	if (cancelled) {
		return { code: 'cancelled', message: `The call was cancelled.${maybeSaved}` };
	}
	if (!axios.isAxiosError(err)) {
		return { code: 'unexpected_error' };
	}

	const status = err.response?.status;

	if (status === undefined) {
		return { code: 'api_unreachable', message: `The Offorte API could not be reached.${maybeSaved || ' Try again later.'}` };
	}
	if (status === 429) {
		return { code: 'rate_limited', status };
	}
	if (status === 401 || status === 403) {
		return {
			code: 'access_denied',
			status,
			message: `Offorte refused access (status ${status}). The account plan may have ended, or this connection lost its access. Check the account in Offorte, or connect the app again.`,
		};
	}
	if (status === 404) {
		return { code: 'not_found', status, message: 'Offorte did not find this item (status 404). Check the id and try again.' };
	}
	if (status >= 500) {
		return { code: 'api_error', status, message: `Offorte could not complete the request (status ${status}).${maybeSaved || ' Try again later.'}` };
	}
	const fieldErrors = err.response?.data?.errors;
	return {
		code: 'invalid_request',
		status,
		message: `Offorte refused the request (status ${status}).${fieldErrors === undefined ? '' : ' See field_errors.'} Fix the input and try again.`,
		...(fieldErrors === undefined ? {} : { fieldErrors }),
	};
}

// The gateway only accepts `Bearer <key>`. Keep a key that already has the prefix as it is.
function authorizationHeader(apiKey: string): string {
	const key = apiKey.trim();
	return /^bearer\s/i.test(key) ? key : `Bearer ${key}`;
}

/**
 * An Offorte API client for one set of credentials. Create one per request, so a call can never use the account of another request.
 */
export function createOfforteApi({ apiHost, accountName, apiKey, timeoutMs, signal, userAgent }: OfforteApiOptions): OfforteApi {
	// Requests go only under <apiHost><account>/ (D-20)
	function buildUrl(url: string): string {
		// The account name is always exactly one path segment
		const apiUrl = `${apiHost}${accountSegment(accountName)}`;
		const accountPrefix = new URL(`${apiUrl.replace(/\/$/, '')}/`).href;
		const fullUrl = `${apiUrl.replace(/\/$/, '')}/${url.replace(/^\//, '')}`;

		const hasDotSegment = url
			.split('?')[0]
			.split('/')
			.some((segment) => DOT_SEGMENT.test(segment.replace(/%2e/gi, '.')));

		// The prefix check is a second guard: the URL parser resolves dot segments the same way as the HTTP client
		if (HAS_SCHEME.test(url) || hasDotSegment || !new URL(fullUrl).href.startsWith(accountPrefix)) {
			throw invalidPath();
		}
		return fullUrl;
	}

	function failureMessage(err: unknown, method: Method, timedOut: boolean): string {
		if (timedOut) {
			const writeNotice = READ_METHODS.includes(method.toUpperCase())
				? ''
				: ' The change may have been saved. Check the current state before you repeat this call.';
			return `Request failed: The Offorte API did not answer within ${timeoutMs / 1000} seconds.${writeNotice}`;
		}

		const isAxiosError = axios.isAxiosError(err);
		// The Offorte public API never sends 429. The gateway sends it before the call runs, so nothing was saved
		if (isAxiosError && err.response?.status === 429) {
			return 'Request failed: The Offorte API got too many requests (status 429). Wait a few seconds before the next call, and run tool calls one after the other, not at the same time.';
		}
		const errorsString = isAxiosError && err.response?.data?.errors ? ` | Errors: ${JSON.stringify(err.response.data.errors)}` : '';
		return `Request failed: ${(err as any)['message'] || 'Unknown error'}${errorsString}`;
	}

	async function request({ url, method = 'GET', data, params, headers = {} }: RequestOptions) {
		// Before the timer, so a refused path leaves no timer behind
		const fullUrl = buildUrl(url);
		// Not AbortSignal.timeout(): its timer would stay alive for the full timeout after the call ends
		const timeout = new AbortController();
		const timer = setTimeout(() => timeout.abort(), timeoutMs);
		const conf: AxiosRequestConfig = {
			url: fullUrl,
			method,
			data,
			params,
			headers: {
				Authorization: authorizationHeader(apiKey),
				Accept: 'application/json',
				'User-Agent': userAgent,
				...headers,
			},
			signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
		};
		try {
			const response = await axios(conf);
			return response.data;
		} catch (err: unknown) {
			const isAxiosError = axios.isAxiosError(err);
			const timedOut = timeout.signal.aborted && !signal?.aborted;
			const cancelled = signal?.aborted === true;

			throw new UserError(
				failureMessage(err, method, timedOut),
				isAxiosError
					? {
							method,
							url: conf.url,
							status: err.response?.status,
							statusText: err.response?.statusText,
							data: err.response?.data,
							code: err.code,
							errors: err.response?.data?.errors,
						}
					: { err },
				hostedRequestError(err, READ_METHODS.includes(method.toUpperCase()), timedOut, cancelled),
			);
		} finally {
			clearTimeout(timer);
		}
	}

	const get = (url: string, options: ReadOptions = {}) => request({ url, method: 'GET', ...options });

	return {
		request,
		get,
		post: (url, data, options = {}) => request({ url, method: 'POST', data, ...options }),
		put: (url, data, options = {}) => request({ url, method: 'PUT', data, ...options }),
		patch: (url, data, options = {}) => request({ url, method: 'PATCH', data, ...options }),
		async getAfterWrite(url, schema, saved) {
			const notice = `${saved} was saved. Do not repeat it.`;
			const result = await get(url).catch((error: Error) => {
				const prefix = `${notice} Reading it back failed: `;
				throw new UserError(`${prefix}${error.message}`, undefined, readBackFailed(prefix, error));
			});
			const parsed = schema.safeParse(result);

			if (!parsed.success) {
				throw new UserError(`${notice} The read-back did not match the expected format: ${String(parsed.error)}`, undefined, {
					code: 'invalid_api_response',
					message: `${notice} The read-back did not have the expected format.`,
				});
			}

			return parsed.data;
		},
	};
}

/** The hosted error for a failed read after a saved write. `prefix` keeps the do-not-repeat notice. */
export function readBackFailed(prefix: string, error: unknown): HostedErrorDetails {
	const inner = error instanceof UserError ? error.hosted : undefined;
	return { code: 'read_back_failed', status: inner?.status, message: `${prefix}${hostedErrorMessage(error)}` };
}
