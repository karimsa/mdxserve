import { createApiClient } from "@mdxserve/client/api";

/**
 * Tell the server at `origin` to end the session `authToken` belongs to. Sent with that token
 * alone, never through a saved session, so it ends exactly that pairing. Throws when the server
 * did not answer.
 */
export async function endSessionAt(origin: string, authToken: string): Promise<void> {
	const fetchWithToken: typeof fetch = (input, init) => {
		const headers = new Headers(init?.headers);
		headers.set("Authorization", `Bearer ${authToken}`);
		return fetch(input, { ...init, headers });
	};
	await createApiClient(origin, { fetch: fetchWithToken }).endSession.mutate();
}
