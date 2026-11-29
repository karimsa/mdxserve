import type { KnownServer } from "../servers/store";

/**
 * The sample server: example documents that come with the app, answered on the phone
 * (`controller.ts`) through the same typed client a real server is reached with. Its id and its
 * address are its own, and nothing found on a network may take either.
 */
export const SAMPLE_SERVER_ID = "4d8f2a6e-1c3b-4e5f-9a7d-2b6c8e0f1a3d";

/**
 * Its one address. `.invalid` never resolves (RFC 6761), so a request that escaped reaches no one.
 * @internal Exported for its tests until Add a server adds the sample.
 */
export const SAMPLE_ORIGIN = "https://sample.mdxserve.invalid";

const SAMPLE_HOST = new URL(SAMPLE_ORIGIN).hostname;

export const SAMPLE_SERVER_NAME = "Sample server";

export function isSampleOrigin(origin: string): boolean {
	return origin === SAMPLE_ORIGIN;
}

export function isSampleServer(server: Pick<KnownServer, "id">): boolean {
	return server.id === SAMPLE_SERVER_ID;
}

/** Why an address a reader typed, scanned or opened is refused: it is the sample's (S8). */
export const SAMPLE_ADDRESS_REFUSED =
	"That address belongs to the sample server. Add it from Add a server.";

/** Whether `origin` is on the sample's host, at any port or scheme. */
export function isSampleHost(origin: string): boolean {
	return URL.canParse(origin) && new URL(origin).hostname === SAMPLE_HOST;
}

/**
 * `parsed` (a scanned code, an opened link), or its refusal when it names the sample's host:
 * only the app answers there.
 */
export function refuseSampleAddress<Parsed extends { kind: string; origin?: string }>(
	parsed: Parsed,
): Parsed | { kind: "error"; message: string } {
	return parsed.origin !== undefined && isSampleHost(parsed.origin)
		? { kind: "error", message: SAMPLE_ADDRESS_REFUSED }
		: parsed;
}

/** Why a server found on a network is refused: it claims the sample's id (S7). */
export const SAMPLE_ID_REFUSED =
	"This server says it is the sample server, which only this app can be.";
