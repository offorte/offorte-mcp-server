import type { AuthInfo } from '@modelcontextprotocol/server';
import { ACCOUNT_NAME, checkedAccountName, type OfforteCredentials } from '../utils/requests.js';

/**
 * The request-scoped credentials of a server built without fixed credentials.
 * `token` is the Offorte API token and `extra.accountName` the account. The SDK gives authInfo only to the request that carries it.
 * Throws a UserError for an account name with other characters than letters, digits, and hyphens.
 */
export function toAuthInfo({ accountName, apiKey }: OfforteCredentials): AuthInfo {
	return { token: apiKey, clientId: 'offorte-mcp-server', scopes: [], extra: { accountName: checkedAccountName(accountName) } };
}

export function credentialsFromAuthInfo(authInfo: AuthInfo | undefined): OfforteCredentials | undefined {
	const accountName = authInfo?.extra?.accountName;

	if (!authInfo?.token || typeof accountName !== 'string' || !ACCOUNT_NAME.test(accountName)) {
		return undefined;
	}
	return { accountName, apiKey: authInfo.token };
}
