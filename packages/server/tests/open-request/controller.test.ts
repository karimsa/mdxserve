import fs from "node:fs/promises";
import path from "node:path";
import { TRPCError } from "@trpc/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createCallerFactory, type ApiContext } from "../../src/api/trpc.js";
import { appRouter } from "../../src/api/router.js";
import type { Caller } from "../../src/auth/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { makeContext } from "../helpers/context.js";
import { testAuth } from "../helpers/auth.js";
import { fakeConnections, makeRoot } from "./fixture.js";

const createCaller = createCallerFactory(appRouter);
const CLI: Caller = { kind: "cli" };
const ANON: Caller = { kind: "anonymous", reason: "missing" };
const CHROME_MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";

let fixture: Awaited<ReturnType<typeof makeRoot>>;
beforeAll(async () => {
	fixture = await makeRoot();
	await fs.writeFile(path.join(fixture.root, "My Plan #2.md"), "# Mine\n");
});
afterAll(() => fixture.cleanup());

function api(overrides: Partial<ApiContext>) {
	return createCaller(
		makeContext(fixture.root, registry, { roots: fixture.roots, docs: fixture.docs, ...overrides }),
	);
}

async function codeOf(promise: Promise<unknown>): Promise<string | undefined> {
	try {
		await promise;
		return undefined;
	} catch (error) {
		return error instanceof TRPCError ? error.code : `not a TRPCError: ${String(error)}`;
	}
}

/** An auth service in mode `open` with one browser paired on this computer and one phone elsewhere. */
async function pairedAuth() {
	const { auth } = testAuth({ mode: "open" });
	await api({
		auth,
		caller: ANON,
		remoteAddress: "127.0.0.1",
		host: "localhost:4040",
		origin: "http://localhost:4040",
		userAgent: CHROME_MAC,
	}).redeemPairing({ respondWith: "cookie" });
	await api({ auth, caller: ANON, remoteAddress: "100.101.4.7" }).redeemPairing({
		deviceName: "iPhone",
		respondWith: "body",
	});
	const [browser, phone] = auth.list();
	return { auth, browser, phone };
}

describe("openDocument", () => {
	it("is for the CLI only", async () => {
		const { auth } = await pairedAuth();
		const input = { path: path.join(fixture.root, "plan.md") };
		expect(await codeOf(api({ auth, caller: ANON }).openDocument(input))).toBe("UNAUTHORIZED");
		expect(
			await codeOf(
				api({
					auth,
					caller: {
						kind: "paired-device",
						pairedDeviceId: "AAAAAAAAAAAAAAAA",
						via: "cookie",
						expiresAt: Number.MAX_SAFE_INTEGER,
						pairedDeviceExpiresAt: Number.MAX_SAFE_INTEGER,
					},
				}).openDocument(input),
			),
		).toBe("FORBIDDEN");
	});

	it("takes only an absolute path and an exact device id (S11)", async () => {
		const { auth } = await pairedAuth();
		const cli = api({ auth, caller: CLI });
		expect(await codeOf(cli.openDocument({ path: "plan.md" }))).toBe("BAD_REQUEST");
		expect(
			await codeOf(
				cli.openDocument({ path: path.join(fixture.root, "plan.md"), deviceId: "AAAA" }),
			),
		).toBe("BAD_REQUEST");
	});

	it("answers a delivered request with the device's answer and label", async () => {
		const { auth, browser } = await pairedAuth();
		const connections = fakeConnections({ [browser.id]: "ready" }, "asked");
		const target = path.join(fixture.root, "plan.md");
		expect(
			await api({ auth, caller: CLI, deviceConnections: connections }).openDocument({
				path: target,
			}),
		).toEqual({ kind: "delivered", result: "asked", label: "Chrome on Mac" });
		expect(connections.sent).toEqual([{ id: browser.id, path: target }]);
	});

	it("answers a browser on this computer that is not connected with its URL and browser (S17)", async () => {
		const { auth } = await pairedAuth();
		const target = path.join(fixture.root, "My Plan #2.md");
		const route = target.split("/").map(encodeURIComponent).join("/");
		expect(await api({ auth, caller: CLI }).openDocument({ path: target })).toEqual({
			kind: "not-connected",
			label: "Chrome on Mac",
			thisComputer: { url: `http://localhost:4040${route}`, browser: "chrome" },
		});
		expect(route).toContain("My%20Plan%20%232.md");
	});

	it("maps every refusal to its outcome, not an error", async () => {
		const { auth, phone } = await pairedAuth();
		const cli = api({ auth, caller: CLI });
		const plan = path.join(fixture.root, "plan.md");
		expect(await cli.openDocument({ path: path.join(fixture.outside, "away.md") })).toMatchObject({
			kind: "not-in-root",
		});
		expect(await cli.openDocument({ path: path.join(fixture.root, "plan.png") })).toMatchObject({
			kind: "not-a-document",
		});
		expect(
			await cli.openDocument({ path: path.join(fixture.root, ".notes", "plan.md") }),
		).toMatchObject({ kind: "hidden" });
		expect(await cli.openDocument({ path: plan, deviceId: phone.id })).toEqual({
			kind: "not-connected",
			label: "iPhone",
		});
		expect(await cli.openDocument({ path: plan, deviceId: "NobodyNobodyNob1" })).toEqual({
			kind: "unknown-device",
			deviceId: "NobodyNobodyNob1",
		});
		const tooOld = fakeConnections({ [phone.id]: "too-old" });
		expect(
			await api({ auth, caller: CLI, deviceConnections: tooOld }).openDocument({
				path: plan,
				deviceId: phone.id,
			}),
		).toEqual({ kind: "too-old", label: "iPhone" });
		const silent = fakeConnections({ [phone.id]: "ready" }, "no-answer");
		expect(
			await api({ auth, caller: CLI, deviceConnections: silent }).openDocument({
				path: plan,
				deviceId: phone.id,
			}),
		).toEqual({ kind: "no-answer", label: "iPhone" });
	});

	it("refuses with no device or several on this computer", async () => {
		const { auth } = testAuth({ mode: "open" });
		const plan = path.join(fixture.root, "plan.md");
		expect(await api({ auth, caller: CLI }).openDocument({ path: plan })).toEqual({
			kind: "no-device",
		});
		for (const port of [4040, 4041]) {
			await api({
				auth,
				caller: ANON,
				remoteAddress: "127.0.0.1",
				host: `localhost:${port}`,
				userAgent: CHROME_MAC,
			}).redeemPairing({ respondWith: "cookie" });
		}
		const result = await api({ auth, caller: CLI }).openDocument({ path: plan });
		expect(result).toEqual({
			kind: "several-devices",
			devices: auth.list().map((pairedDevice) => ({ id: pairedDevice.id, label: "Chrome on Mac" })),
		});
	});
});
