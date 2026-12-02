import type { ToolContext } from '../../core/tool.js';

export const RECEIVER_LINKS_NOTE =
	'Each receiver has a personal proposal link that works as their password. This server does not share it. Open the proposal in Offorte to get the link.';

/**
 * Proposal details as a tool result. Hosted: each receiver's `pass` viewer link is removed, because it works as the
 * receiver's password, and a fixed note says where to get the link (D-40). Self-hosted: the details as the API sent them.
 */
export function proposalDetailsResult<T extends Record<string, unknown>>(details: T, { hosted }: ToolContext) {
	if (!hosted) {
		return details;
	}

	const receivers = Array.isArray(details.receivers)
		? details.receivers.map((receiver) =>
				receiver !== null && typeof receiver === 'object' ? Object.fromEntries(Object.entries(receiver).filter(([key]) => key !== 'pass')) : receiver,
			)
		: details.receivers;

	return { ...details, ...(receivers === undefined ? {} : { receivers }), receiver_links_note: RECEIVER_LINKS_NOTE };
}
