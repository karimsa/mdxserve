import { z } from "zod";

/**
 * The one Tailscale API call the app makes: list the devices of the key's tailnet
 * (`GET /api/v2/tailnet/-/devices`, `-` being the key's own tailnet). The key is a secret. It
 * goes only into the `Authorization` header of a request to `https://api.tailscale.com`, the
 * only origin this file ever requests, and no result, message or thrown error carries it or
 * anything Tailscale answered with, since an answer could echo it.
 */

/** The Tailscale API's origin. Nothing else is ever sent the key. */
const TAILSCALE_API_ORIGIN = "https://api.tailscale.com";
const DEVICES_URL = `${TAILSCALE_API_ORIGIN}/api/v2/tailnet/-/devices`;
/** How long the device list has to arrive. */
const LIST_TIMEOUT_MS = 10_000;
/** When Tailscale says 429 without `Retry-After`, wait this long. */
const DEFAULT_RETRY_AFTER_S = 60;

/**
 * An API access token as the Tailscale admin console makes it: `tskey-api-` and letters,
 * digits and dashes. Tailscale's other secrets (`tskey-auth-` auth keys, `tskey-client-` client
 * secrets) are refused, so a key that would not work is never stored.
 */
const API_KEY_PATTERN = /^tskey-api-[A-Za-z0-9-]{8,200}$/;

export type ApiKeyResult = { kind: "ok"; apiKey: string } | { kind: "error"; message: string };

/** The pasted key, trimmed, or why it is not a Tailscale API access token. */
export function parseApiKey(input: string): ApiKeyResult {
	const apiKey = input.trim();
	if (apiKey.length === 0) return { kind: "error", message: "Paste your Tailscale API key." };
	if (!API_KEY_PATTERN.test(apiKey)) {
		return {
			kind: "error",
			message:
				"That is not a Tailscale API access token. Copy the key that starts with tskey-api- from the Keys page of the Tailscale admin console.",
		};
	}
	return { kind: "ok", apiKey };
}

/** The last four characters, the only part of the key the app ever shows. */
export function keyHint(apiKey: string): string {
	return apiKey.slice(-4);
}

/** The fields of a device the app reads (`fields=default` of the Tailscale API). */
const deviceSchema = z.object({
	/** The MagicDNS name, `box.tail1234.ts.net`. */
	name: z.string(),
	hostname: z.string().optional(),
	os: z.string().optional(),
	addresses: z.array(z.string()).optional(),
	connectedToControl: z.boolean().optional(),
	lastSeen: z.string().optional(),
	authorized: z.boolean().optional(),
	isExternal: z.boolean().optional(),
});

export type TailnetDevice = z.infer<typeof deviceSchema>;

/** The answer, with devices that do not have the fields the app needs left out. */
const devicesAnswerSchema = z.object({ devices: z.array(z.unknown()) });

export type DeviceListResult =
	| { kind: "ok"; devices: TailnetDevice[] }
	/** 401 or 403: the key is wrong, expired or revoked. */
	| { kind: "rejected" }
	/** 429: try again after this many seconds. */
	| { kind: "busy"; retryAfterSeconds: number }
	/** No answer from Tailscale (no internet, a timeout), or an answer the app cannot read. */
	| { kind: "failed"; message: string };

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

function retryAfter(response: Response): number {
	const seconds = Number.parseInt(response.headers.get("retry-after") ?? "", 10);
	return Number.isFinite(seconds) && seconds > 0 ? seconds : DEFAULT_RETRY_AFTER_S;
}

/**
 * Send `apiKey` to `url` only when `url` is on the Tailscale API's origin; anything else is
 * refused before a request is made.
 * @internal Exported for its tests.
 */
export async function requestTailscale(
	url: string,
	apiKey: string,
	fetchFn: FetchLike,
	signal: AbortSignal,
): Promise<Response> {
	if (!URL.canParse(url) || new URL(url).origin !== TAILSCALE_API_ORIGIN) {
		throw new Error("The Tailscale API key is only ever sent to api.tailscale.com.");
	}
	return fetchFn(url, {
		method: "GET",
		headers: { Authorization: `Bearer ${apiKey}`, Accept: "application/json" },
		signal,
		credentials: "omit",
	});
}

/** List the devices on the key's tailnet. Never rejects. */
export async function listTailnetDevices(
	apiKey: string,
	fetchFn: FetchLike = fetch,
	timeoutMs = LIST_TIMEOUT_MS,
): Promise<DeviceListResult> {
	const controller = new AbortController();
	const timer = setTimeout(() => controller.abort(), timeoutMs);
	try {
		const response = await requestTailscale(DEVICES_URL, apiKey, fetchFn, controller.signal);
		if (response.status === 401 || response.status === 403) return { kind: "rejected" };
		if (response.status === 429) return { kind: "busy", retryAfterSeconds: retryAfter(response) };
		if (!response.ok) {
			return { kind: "failed", message: `Tailscale answered with HTTP ${response.status}.` };
		}
		const answer = devicesAnswerSchema.safeParse(await response.json());
		if (!answer.success) {
			return { kind: "failed", message: "Tailscale's answer was not a device list." };
		}
		const devices = answer.data.devices.flatMap((device) => {
			const parsed = deviceSchema.safeParse(device);
			return parsed.success ? [parsed.data] : [];
		});
		return { kind: "ok", devices };
	} catch {
		// The error could quote the request; say only what happened.
		return {
			kind: "failed",
			message: controller.signal.aborted
				? `Tailscale did not answer within ${timeoutMs / 1000} seconds.`
				: "Could not reach Tailscale. Check the internet connection.",
		};
	} finally {
		clearTimeout(timer);
	}
}
