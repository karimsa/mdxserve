import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createServerSessions, mayCarrySession, type TokenAnswer } from "../src/servers/sessions";
import { sessionStore } from "../src/servers/session-store";
import { saveServers, SERVERS_KEY, type KnownServer } from "../src/servers/store";
import { deviceStorage } from "../src/servers/device-storage";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const TAILNET = "https://box.tail1.ts.net:4040";
const LAN = "http://192.168.1.10:4040";
const TOKEN = (name: string) => `${name}.${"x".repeat(120)}.sig`;

function server(addresses: string[]): KnownServer {
	return {
		id: ID,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		treeSchemaVersion: 1,
		auth: "jwt",
		addedAt: "2026-11-28T00:00:00.000Z",
		addresses: addresses.map((url) => ({ url, source: "qr" as const })),
	};
}

function answer(name: string, authSeconds = 3600): TokenAnswer {
	return {
		tokens: { authToken: TOKEN(`auth-${name}`), refreshToken: TOKEN(`refresh-${name}`) },
		authTokenExpiresIn: authSeconds,
		refreshTokenExpiresIn: 30 * 86_400,
	};
}

const keychain = () =>
	(globalThis as { mdxserveSecureStore?: Map<string, string> }).mdxserveSecureStore;

beforeEach(async () => {
	keychain()?.clear();
	await AsyncStorage.clear();
});

describe("where a session may go (A2)", () => {
	it("goes only to a saved address of its server, and never over HTTP once paired over HTTPS", () => {
		const paired = { authToken: "a", authExpiresAt: 0, refreshToken: "r", refreshExpiresAt: 0 };
		expect(mayCarrySession(server([TAILNET]), TAILNET, { ...paired, pairedOver: "https" })).toBe(
			true,
		);
		expect(
			mayCarrySession(server([TAILNET]), "https://evil.example", {
				...paired,
				pairedOver: "https",
			}),
		).toBe(false);
		expect(mayCarrySession(server([TAILNET, LAN]), LAN, { ...paired, pairedOver: "https" })).toBe(
			false,
		);
		expect(mayCarrySession(server([LAN]), LAN, { ...paired, pairedOver: "http" })).toBe(true);
	});

	it("sends no header to an address the server does not have", async () => {
		const sessions = createServerSessions(sessionStore, async () => answer("never"));
		await sessions.save(ID, answer("one"), TAILNET);
		expect(await sessions.token(server([TAILNET]), TAILNET)).toBe(TOKEN("auth-one"));
		expect(await sessions.token(server([TAILNET]), "https://elsewhere.example")).toBeUndefined();
	});
});

describe("refresh", () => {
	it("refreshes a token with under a minute left, and keeps the replaced refresh token nowhere", async () => {
		let now = 1_000_000;
		const refresher = jest.fn(async (_origin: string, refreshToken: string) => {
			expect(refreshToken).toBe(TOKEN("refresh-one"));
			return answer("two");
		});
		const sessions = createServerSessions(sessionStore, refresher, () => now);
		await sessions.save(ID, answer("one", 3600), TAILNET);
		now += 3600_000 - 30_000;
		expect(await sessions.token(server([TAILNET]), TAILNET)).toBe(TOKEN("auth-two"));
		expect(refresher).toHaveBeenCalledTimes(1);
		const stored = [...(keychain()?.values() ?? [])].join("\n");
		expect(stored).toContain(TOKEN("refresh-two"));
		expect(stored).not.toContain(TOKEN("refresh-one"));
	});

	it("refreshes first when asked for a token that must stay valid longer than this one does", async () => {
		let now = 1_000_000;
		const sessions = createServerSessions(
			sessionStore,
			async () => answer("two"),
			() => now,
		);
		await sessions.save(ID, answer("one", 3600), TAILNET);
		now += 3600_000 - 5 * 60_000;
		// Five minutes left: enough for a request, not for an image cached for twenty.
		expect(await sessions.token(server([TAILNET]), TAILNET)).toBe(TOKEN("auth-one"));
		expect(await sessions.token(server([TAILNET]), TAILNET, 25 * 60_000)).toBe(TOKEN("auth-two"));
	});

	it("shares one refresh between requests that need it at once", async () => {
		let resolve: (value: TokenAnswer) => void = () => {};
		const refresher = jest.fn(() => new Promise<TokenAnswer>((done) => (resolve = done)));
		const sessions = createServerSessions(sessionStore, refresher);
		await sessions.save(ID, answer("one"), TAILNET);
		const pending = [1, 2, 3].map(() => sessions.refresh(server([TAILNET]), TAILNET));
		await new Promise((done) => setTimeout(done, 0));
		resolve(answer("two"));
		expect(await Promise.all(pending)).toEqual(["ok", "ok", "ok"]);
		expect(refresher).toHaveBeenCalledTimes(1);
	});

	it("forgets the session and says so when the server refuses the refresh (R3)", async () => {
		const sessions = createServerSessions(sessionStore, async () => undefined);
		const ended: string[] = [];
		sessions.onEnded((serverId) => ended.push(serverId));
		await sessions.save(ID, answer("one"), TAILNET);
		expect(await sessions.refresh(server([TAILNET]), TAILNET)).toBe("unauthorized");
		expect(await sessions.has(ID)).toBe(false);
		expect(ended).toEqual([ID]);
	});

	it("keeps the session when the server does not answer", async () => {
		const sessions = createServerSessions(sessionStore, async () => {
			throw new Error("offline");
		});
		await sessions.save(ID, answer("one"), TAILNET);
		expect(await sessions.refresh(server([TAILNET]), TAILNET)).toBe("unreachable");
		expect(await sessions.has(ID)).toBe(true);
	});
});

it("keeps tokens in the keychain only, never in AsyncStorage (A1)", async () => {
	const sessions = createServerSessions(sessionStore, async () => answer("two"));
	await sessions.save(ID, answer("one"), TAILNET);
	await saveServers(deviceStorage, [
		{ ...server([TAILNET]), pairedAt: "2026-11-28T00:00:00.000Z" },
	]);
	const everything = (await AsyncStorage.multiGet(await AsyncStorage.getAllKeys()))
		.map(([, value]) => value ?? "")
		.join("\n");
	expect(await AsyncStorage.getItem(SERVERS_KEY)).toContain("pairedAt");
	expect(everything).not.toMatch(/xxxxxxxx/);
	expect(keychain()?.has(`mdxserve.session.${ID}`)).toBe(true);
});

describe("ending a session when its server is removed", () => {
	it("forgets the session before telling the server, so a pairing made meanwhile is kept", async () => {
		const sessions = createServerSessions(sessionStore, async () => answer("never"));
		await sessions.save(ID, answer("old"), TAILNET);
		const asked: string[] = [];
		let told = () => {};
		let calledBack = () => {};
		const called = new Promise<void>((resolve) => (calledBack = resolve));
		const ending = sessions.end(server([TAILNET]), (origin, authToken) => {
			asked.push(`${origin} ${authToken}`);
			calledBack();
			return new Promise<void>((resolve) => (told = resolve));
		});
		await called;
		// The reader pairs again while the slow endSession is still out.
		await sessions.save(ID, answer("new"), TAILNET);
		told();
		await ending;
		expect(asked).toEqual([`${TAILNET} ${TOKEN("auth-old")}`]);
		expect((await sessionStore.get(ID))?.authToken).toBe(TOKEN("auth-new"));
	});
});

describe("a refresh that ends after a new pairing", () => {
	it.each([
		["refused", undefined],
		["answered", "late"],
	])("is ignored when %s, so the new pairing's tokens stay", async (_, lateName) => {
		let answerRefresh: (value: TokenAnswer | undefined) => void = () => {};
		const sessions = createServerSessions(
			sessionStore,
			() => new Promise<TokenAnswer | undefined>((resolve) => (answerRefresh = resolve)),
		);
		await sessions.save(ID, answer("old"), TAILNET);
		const refreshing = sessions.refresh(server([TAILNET]), TAILNET);
		await new Promise((resolve) => setTimeout(resolve, 0));
		// The reader pairs again while the old session's refresh is still out.
		await sessions.save(ID, answer("new"), TAILNET);
		answerRefresh(lateName === undefined ? undefined : answer(lateName));
		await refreshing;
		expect((await sessionStore.get(ID))?.authToken).toBe(TOKEN("auth-new"));
	});
});

describe("a token read while the session is replaced", () => {
	it("never sends over plain HTTP a session paired again over HTTPS meanwhile (A2)", async () => {
		let answerRefresh: (value: TokenAnswer | undefined) => void = () => {};
		const now = 1_000_000;
		const sessions = createServerSessions(
			sessionStore,
			() => new Promise<TokenAnswer | undefined>((resolve) => (answerRefresh = resolve)),
			() => now,
		);
		// Paired over the LAN, with under a minute left: the read refreshes first.
		await sessions.save(ID, answer("lan", 30), LAN);
		const reading = sessions.token(server([TAILNET, LAN]), LAN);
		await new Promise((resolve) => setTimeout(resolve, 0));
		// The reader pairs again over HTTPS while that refresh is out.
		await sessions.save(ID, answer("tailnet"), TAILNET);
		answerRefresh(answer("late"));
		expect(await reading).toBeUndefined();
	});
});

describe("a refresh whose tokens the keychain refuses to keep", () => {
	it("keeps the rotated tokens in memory and saves them later, never sending the replaced refresh token again", async () => {
		let now = 1_000_000;
		const sent: string[] = [];
		let refusals = 1;
		const flaky = {
			...sessionStore,
			set: async (...args: Parameters<typeof sessionStore.set>) => {
				if (refusals > 0 && args[1].refreshToken !== TOKEN("refresh-one")) {
					refusals -= 1;
					throw new Error("errSecInteractionNotAllowed");
				}
				return sessionStore.set(...args);
			},
		};
		let next = 1;
		const sessions = createServerSessions(
			flaky,
			async (_origin, refreshToken) => {
				sent.push(refreshToken);
				next += 1;
				return answer(next === 2 ? "two" : "three", 30);
			},
			() => now,
		);
		await sessions.save(ID, answer("one", 30), TAILNET);
		expect(await sessions.token(server([TAILNET]), TAILNET)).toBe(TOKEN("auth-two"));
		now += 120_000;
		expect(await sessions.token(server([TAILNET]), TAILNET)).toBe(TOKEN("auth-three"));
		expect(sent).toEqual([TOKEN("refresh-one"), TOKEN("refresh-two")]);
		expect((await sessionStore.get(ID))?.refreshToken).toBe(TOKEN("refresh-three"));
	});
});
