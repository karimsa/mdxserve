import { describe, expect, it, jest } from "@jest/globals";
import {
	assert,
	asyncProperty,
	constantFrom,
	integer,
	oneof,
	property,
	string,
	stringMatching,
	webUrl,
} from "fast-check";
import {
	keyHint,
	listTailnetDevices,
	parseApiKey,
	requestTailscale,
	type FetchLike,
} from "../src/tailscale/api";

const KEY = "tskey-api-kExAmPlE1CNTRL-0123456789abcdefABCDEF";

/** A device as the Tailscale API documents it (OpenAPI `Device`, `fields=default`). */
const DOCUMENTED_DEVICE = {
	addresses: ["100.87.74.78", "fd7a:115c:a1e0:ac82:4843:ca90:697d:c36e"],
	id: "92960230385",
	nodeId: "n292kg92CNTRL",
	user: "amelie@example.com",
	name: "pangolin.tailfe8c.ts.net",
	hostname: "pangolin",
	clientVersion: "v1.36.0",
	updateAvailable: false,
	os: "linux",
	created: "2022-12-01T05:23:30Z",
	connectedToControl: true,
	keyExpiryDisabled: true,
	expires: "2023-05-30T04:44:05Z",
	authorized: true,
	isExternal: false,
	machineKey: "",
	nodeKey: "nodekey:01234567890abcdef",
	blocksIncomingConnections: false,
	tags: ["tag:golink"],
};

function answer(status: number, body: unknown, headers: Record<string, string> = {}): Response {
	return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
}

function fetchAnswering(response: Response | Error) {
	return jest.fn<FetchLike>(async () => {
		if (response instanceof Error) throw response;
		return response;
	});
}

describe("parseApiKey", () => {
	it("takes an API access token, trimmed", () => {
		expect(parseApiKey(`  ${KEY}\n`)).toEqual({ kind: "ok", apiKey: KEY });
	});

	it.each([
		"",
		"tskey-auth-kExAmPlE1CNTRL-0123456789",
		"tskey-client-kExAmPlE1CNTRL-0123456789",
		"hello",
		"tskey-api-short",
		`${KEY} extra`,
	])("refuses %j", (input) => {
		expect(parseApiKey(input).kind).toBe("error");
	});

	// The message is one of two fixed sentences, whatever was pasted. "Does not contain the
	// trimmed input" was too strict: a paste of spaces trims to "", which every string contains,
	// and a one-letter paste can be a letter of the sentence (seed -1151113920 found "    ").
	const fixedMessages = [parseApiKey(""), parseApiKey("hello")].map((result) =>
		result.kind === "error" ? result.message : "",
	);

	it("never quotes what was pasted in its message", () => {
		assert(
			property(string({ minLength: 4 }), (input) => {
				const result = parseApiKey(input);
				if (result.kind === "error") expect(fixedMessages).toContain(result.message);
			}),
		);
	});

	it.each(["    ", "a   ", "  tskey-api-oops  "])("answers %j with a fixed message", (input) => {
		const result = parseApiKey(input);
		expect(result.kind).toBe("error");
		if (result.kind === "error") expect(fixedMessages).toContain(result.message);
	});

	it("passes the run of seed -1151113920", () => {
		assert(
			property(string({ minLength: 4 }), (input) => {
				const result = parseApiKey(input);
				if (result.kind === "error") expect(fixedMessages).toContain(result.message);
			}),
			{ seed: -1151113920 },
		);
	});
});

describe("keyHint", () => {
	it("is the last four characters", () => {
		expect(keyHint(KEY)).toBe("CDEF");
	});
});

describe("listTailnetDevices", () => {
	it("asks for the key's own tailnet's devices with the key as a bearer token", async () => {
		const fetchFn = fetchAnswering(answer(200, { devices: [DOCUMENTED_DEVICE] }));
		const result = await listTailnetDevices(KEY, fetchFn);
		expect(result).toEqual({
			kind: "ok",
			devices: [
				expect.objectContaining({
					name: "pangolin.tailfe8c.ts.net",
					os: "linux",
					connectedToControl: true,
				}),
			],
		});
		const [url, init] = fetchFn.mock.calls[0] ?? [];
		expect(url).toBe("https://api.tailscale.com/api/v2/tailnet/-/devices");
		expect(url).not.toContain(KEY);
		expect(init?.headers).toEqual({ Authorization: `Bearer ${KEY}`, Accept: "application/json" });
		expect(init?.method).toBe("GET");
	});

	it("leaves out a device without a name and keeps the others", async () => {
		const result = await listTailnetDevices(
			KEY,
			fetchAnswering(answer(200, { devices: [{ id: "1" }, DOCUMENTED_DEVICE] })),
		);
		expect(result.kind === "ok" && result.devices).toHaveLength(1);
	});

	it.each([401, 403])("says the key was rejected on %i", async (status) => {
		expect(
			await listTailnetDevices(KEY, fetchAnswering(answer(status, { message: "invalid key" }))),
		).toEqual({ kind: "rejected" });
	});

	it("says Tailscale is busy on 429, with Retry-After or a minute", async () => {
		expect(
			await listTailnetDevices(
				KEY,
				fetchAnswering(answer(429, { message: "too many requests" }, { "Retry-After": "30" })),
			),
		).toEqual({ kind: "busy", retryAfterSeconds: 30 });
		expect(await listTailnetDevices(KEY, fetchAnswering(answer(429, {})))).toEqual({
			kind: "busy",
			retryAfterSeconds: 60,
		});
	});

	it("fails on another status, a body that is not a device list, and no connection", async () => {
		expect(
			await listTailnetDevices(
				KEY,
				fetchAnswering(answer(500, { message: "internal server error" })),
			),
		).toEqual({ kind: "failed", message: "Tailscale answered with HTTP 500." });
		expect((await listTailnetDevices(KEY, fetchAnswering(answer(200, "<html>")))).kind).toBe(
			"failed",
		);
		expect((await listTailnetDevices(KEY, fetchAnswering(answer(200, { nodes: [] })))).kind).toBe(
			"failed",
		);
		expect(
			await listTailnetDevices(KEY, fetchAnswering(new TypeError("Network request failed"))),
		).toEqual({
			kind: "failed",
			message: "Could not reach Tailscale. Check the internet connection.",
		});
	});

	it("gives up after its timeout", async () => {
		const fetchFn = jest.fn<FetchLike>(
			(_url, init) =>
				new Promise((_resolve, reject) => {
					init.signal?.addEventListener("abort", () => reject(new Error("aborted")));
				}),
		);
		expect(await listTailnetDevices(KEY, fetchFn, 10)).toEqual({
			kind: "failed",
			message: "Tailscale did not answer within 0.01 seconds.",
		});
	});
});

describe("the key never leaves for anywhere but api.tailscale.com", () => {
	it("is refused before any request to another origin", async () => {
		await assert(
			asyncProperty(
				oneof(
					webUrl(),
					constantFrom(
						"http://api.tailscale.com/api/v2/tailnet/-/devices",
						"https://api.tailscale.com.evil.example/",
						"https://box.tail1234.ts.net:4040/__mdxserve/trpc/getServerInfo",
						"https://api.tailscale.com:8443/",
						"not a url",
					),
				),
				async (url) => {
					if (url.startsWith("https://api.tailscale.com/")) return;
					const fetchFn = jest.fn<FetchLike>();
					await expect(
						requestTailscale(url, KEY, fetchFn, new AbortController().signal),
					).rejects.toThrow("only ever sent to api.tailscale.com");
					expect(fetchFn).not.toHaveBeenCalled();
				},
			),
		);
	});

	it("is in no result or message, whatever Tailscale answers, even when the answer quotes it", async () => {
		await assert(
			asyncProperty(
				stringMatching(/^tskey-api-[A-Za-z0-9-]{8,40}$/),
				integer({ min: 100, max: 599 }),
				constantFrom("echo", "devices", "garbage", "throw"),
				async (apiKey, status, shape) => {
					const fetchFn = jest.fn<FetchLike>(async () => {
						if (shape === "throw")
							throw new Error(`request to https://api.tailscale.com with Bearer ${apiKey} failed`);
						const body =
							shape === "echo"
								? { message: `bad key ${apiKey}` }
								: shape === "devices"
									? { devices: [{ ...DOCUMENTED_DEVICE, name: apiKey }] }
									: apiKey;
						return answer(status < 200 ? 200 : status, body);
					});
					const result = await listTailnetDevices(apiKey, fetchFn);
					const text = result.kind === "ok" ? "" : JSON.stringify(result);
					expect(text).not.toContain(apiKey);
				},
			),
		);
	});
});
