/* eslint-disable @typescript-eslint/no-explicit-any */
import axios, { AxiosRequestConfig, Method } from 'axios';
import type { z } from 'zod';
import { UserError } from './errors.js';

export interface OfforteCredentials {
	accountName: string;
	apiKey: string;
}

/** Offorte makes account names from letters, digits, and hyphens only */
export const ACCOUNT_NAME = /^[a-z0-9-]+$/i;

export function checkedAccountName(accountName: string): string {
	if (!ACCOUNT_NAME.test(accountName)) {
		throw new UserError('Request refused: the account name is not valid. It can only have letters, digits, and hyphens.');
	}
	return accountName;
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

/** The most items that the Offorte API returns on one page of a list */
export const PAGE_SIZE = 50;

const READ_METHODS = ['GET', 'HEAD', 'OPTIONS'];

const MEGABYTE = 1024 * 1024;
const MAX_ANSWER_MB = 10;
const MAX_BODY_MB = 5;

const INVALID_PATH_MESSAGE = 'Request refused: an id in the input is not valid. Use the id exactly as a tool returned it.';
const DOT_SEGMENT = /^\.{1,2}$/;
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:|^\/\//i;

const invalidPath = () => new UserError(INVALID_PATH_MESSAGE);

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

/** Builds an API path. Every interpolated value becomes exactly one encoded path segment. */
export function apiPath(strings: TemplateStringsArray, ...values: (string | number)[]): string {
	return strings.reduce((path, part, index) => path + pathSegment(values[index - 1]) + part);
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
	// Requests go only under <apiHost><account>/
	function buildUrl(url: string): string {
		// The account name is always exactly one path segment, and its characters need no encoding. Without the slash it would join the last segment of apiHost, or its host name.
		const accountUrl = `${apiHost.replace(/\/?$/, '/')}${checkedAccountName(accountName)}`;
		const accountPrefix = new URL(`${accountUrl}/`).href;
		const fullUrl = `${accountUrl}/${url.replace(/^\//, '')}`;

		// Split the path as the URL parser does: it drops tabs and newlines, and reads a backslash as a slash
		const hasDotSegment = url
			.replace(/[\t\n\r]/g, '')
			.split(/[?#]/)[0]
			.split(/[/\\]/)
			.some((segment) => DOT_SEGMENT.test(segment.replace(/%2e/gi, '.')));

		// The prefix check is a second guard: the URL parser resolves dot segments the same way as the HTTP client
		if (HAS_SCHEME.test(url) || hasDotSegment || !new URL(fullUrl).href.startsWith(accountPrefix)) {
			throw invalidPath();
		}
		return fullUrl;
	}

	function failureMessage(err: unknown, method: Method, timedOut: boolean): string {
		const writeNotice = READ_METHODS.includes(method.toUpperCase())
			? ''
			: ' The change may have been saved. Check the current state before you repeat this call.';

		if (timedOut) {
			return `Request failed: The Offorte API did not answer within ${timeoutMs / 1000} seconds.${writeNotice}`;
		}

		const isAxiosError = axios.isAxiosError(err);
		// The Offorte public API never sends 429. The gateway sends it before the call runs, so nothing was saved
		if (isAxiosError && err.response?.status === 429) {
			return 'Request failed: The Offorte API got too many requests (status 429). Wait a few seconds before the next call, and run tool calls one after the other, not at the same time.';
		}
		// axios gives its size limits no error code of their own, only these messages
		if (isAxiosError && err.message.startsWith('maxContentLength')) {
			return `Request failed: The answer of the Offorte API is larger than ${MAX_ANSWER_MB} MB.${writeNotice}`;
		}
		if (isAxiosError && err.message.includes('maxBodyLength')) {
			return `Request failed: The request is larger than ${MAX_BODY_MB} MB. Nothing was sent.`;
		}
		const status = isAxiosError ? err.response?.status : undefined;
		if (status !== undefined && status >= 300 && status < 400) {
			return `Request failed: The Offorte API answered with a redirect (status ${status}), and redirects are not followed.${writeNotice}`;
		}
		// A success status here means that the answer broke off. ECONNRESET can also come after the API got the whole request.
		if (isAxiosError && ((status !== undefined && status < 300) || err.code === 'ECONNRESET')) {
			return `Request failed: The connection to the Offorte API broke before the full answer arrived.${writeNotice}`;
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
			// Every request carries the API key, so it never goes to another address
			maxRedirects: 0,
			maxContentLength: MAX_ANSWER_MB * MEGABYTE,
			maxBodyLength: MAX_BODY_MB * MEGABYTE,
			signal: signal ? AbortSignal.any([signal, timeout.signal]) : timeout.signal,
		};
		try {
			const response = await axios(conf);
			return response.data;
		} catch (err: unknown) {
			const isAxiosError = axios.isAxiosError(err);
			const timedOut = timeout.signal.aborted && !signal?.aborted;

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
				throw new UserError(`${notice} Reading it back failed: ${error.message}`);
			});
			const parsed = schema.safeParse(result);

			if (!parsed.success) {
				throw new UserError(`${notice} The read-back did not match the expected format: ${String(parsed.error)}`);
			}

			return parsed.data;
		},
	};
}
