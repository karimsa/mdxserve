import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { io as connect, type Socket } from "socket.io-client";
import { LIVE_UPDATE_PATH } from "@mdxserve/shared/live-update";
import { handleRequest, type RequestContext } from "../../src/http/server.js";
import { attachLiveUpdates, type LiveUpdates } from "../../src/live-update/server.js";
import { liveUpdatePeerCheck } from "../../src/http/host.js";
import { cookieNames, readSocketCredential } from "../../src/http/credentials.js";
import { sign } from "../../src/auth/jwt.js";
import { hashSecret } from "../../src/auth/secrets.js";
import { openAuth } from "../../src/auth/open.js";
import type { AuthService } from "../../src/auth/service.js";
import { parseAllowHost } from "../../src/host-check/allowlist.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";
import { loopbackHostCheck, makeRequestContext } from "../helpers/http.js";
import {
	memoryAuthModeRecord,
	memoryKeyStore,
	memoryPairedDeviceStore,
	TEST_CLI_CREDENTIAL,
} from "../helpers/auth.js";
import { TEST_IDENTITY, testServerInfo } from "../helpers/server-info.js";
import type { SigningKey } from "../../src/auth/jwt.js";
import { createTRPCClient, httpLink } from "@trpc/client";
import type { AppRouter } from "../../src/api/router.js";

/** Names that must never appear in an answer to a caller without a valid token (L6). */
const FIXTURE_NAMES = [
	"vault-of-notes",
	"secret-plans",
	"photo-of-whiteboard",
	"Quarterly numbers",
];

let root: string;
let base: string;
let server: http.Server;
let liveUpdates: LiveUpdates;
let auth: AuthService;
let key: SigningKey;
const sockets: Socket[] = [];
const logged: string[] = [];
const names = cookieNames(TEST_IDENTITY.id);

beforeAll(async () => {
	for (const method of ["log", "error", "warn", "info"] as const) {
		vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
			logged.push(args.map(String).join(" "));
		});
	}
	const parent = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-auth-e2e-")));
	root = path.join(parent, "vault-of-notes");
	await fs.mkdir(path.join(root, "secret-plans"), { recursive: true });
	await fs.writeFile(
		path.join(root, "secret-plans", "index.md"),
		"# Quarterly numbers\n\nA document.\n",
	);
	await fs.writeFile(
		path.join(root, "photo-of-whiteboard.png"),
		Buffer.from([0x89, 0x50, 0x4e, 0x47]),
	);

	const opened = await openAuth({
		mode: "code",
		serverId: TEST_IDENTITY.id,
		platform: "linux",
		env: {},
		stores: () => ({
			keychain: memoryKeyStore({ failure: "none" }),
			file: memoryKeyStore({ location: "/memory/auth-key" }),
		}),
		pairedDevices: memoryPairedDeviceStore(),
		authModeRecord: memoryAuthModeRecord(),
		cliCredentialHash: hashSecret(TEST_CLI_CREDENTIAL),
	});
	if (opened.kind !== "ok") throw new Error(opened.kind);
	auth = opened.auth;
	// The key the stores hold, so the test can mint expired and tampered tokens.
	key = (auth as unknown as { key: SigningKey }).key;

	const allowed = parseAllowHost("docs.example.com");
	if (allowed.kind !== "ok") throw new Error();
	const hostCheck = loopbackHostCheck({ allowHosts: [allowed.host] });
	const ctx: RequestContext = makeRequestContext(root, registry, {
		auth,
		hostCheck,
		serverInfo: testServerInfo({ auth: "code" }),
	});
	server = http.createServer((req, res) => {
		handleRequest(req, res, ctx).catch((error) => {
			res.statusCode = 500;
			res.end(String(error));
		});
	});
	liveUpdates = attachLiveUpdates(server, {
		docs: ctx.docs,
		permissions: "full",
		acceptsPeer: liveUpdatePeerCheck(hostCheck),
		auth: {
			authenticate: (req, token) =>
				auth.authenticate(readSocketCredential(req, token, names), { sameMachine: false }),
			onPairedDeviceEnded: (listener) => auth.onPairedDeviceEnded(listener),
		},
	});
	await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
	base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
	for (const socket of sockets) socket.disconnect();
	liveUpdates.close();
	await new Promise<void>((resolve) => server.close(() => resolve()));
	await fs.rm(path.dirname(root), { recursive: true, force: true });
	vi.restoreAllMocks();
});

interface Answer {
	status: number;
	headers: Headers;
	body: string;
}

async function request(
	pathname: string,
	init: RequestInit & { headers?: Record<string, string> } = {},
): Promise<Answer> {
	const response = await fetch(`${base}${pathname}`, { redirect: "manual", ...init });
	return { status: response.status, headers: response.headers, body: await response.text() };
}

function query(name: string, input?: unknown): string {
	return `/__mdxserve/trpc/${name}${input === undefined ? "" : `?input=${encodeURIComponent(JSON.stringify(input))}`}`;
}

function mutate(name: string, input: unknown, headers: Record<string, string> = {}) {
	return request(`/__mdxserve/trpc/${name}`, {
		method: "POST",
		headers: { "content-type": "application/json", ...headers },
		body: JSON.stringify(input),
	});
}

function bearer(token: string) {
	return { authorization: `Bearer ${token}` };
}

function cliHeader() {
	return { authorization: `MdxserveCli ${TEST_CLI_CREDENTIAL}` };
}

function cookie(token: string) {
	return { cookie: `${names.auth}=${token}` };
}

function expectNoFixtureNames(answer: Answer) {
	const text = `${answer.body}\n${[...answer.headers.entries()].map(([name, value]) => `${name}: ${value}`).join("\n")}`;
	for (const name of FIXTURE_NAMES) expect(text, name).not.toContain(name);
}

/** Pair a browser over HTTP, as the CLI and the /pair page do it, and return its cookies. */
async function pairBrowser() {
	const created = await mutate("createPairing", { label: "E2E browser" }, cliHeader());
	expect(created.status).toBe(200);
	const pairing = JSON.parse(created.body).result.data;
	const redeemed = await mutate("redeemPairing", { code: pairing.code, respondWith: "cookie" });
	expect(redeemed.status).toBe(200);
	const setCookies = redeemed.headers.getSetCookie();
	const value = (name: string) =>
		setCookies
			.find((line) => line.startsWith(`${name}=`))
			?.split(";")[0]
			.split("=")[1] ?? "";
	return {
		pairing,
		setCookies,
		authCookie: value(names.auth),
		refreshCookie: value(names.refresh),
		redeemed: JSON.parse(redeemed.body).result.data,
	};
}

const docPath = () => path.join(root, "secret-plans", "index.md");
const imagePath = () => path.join(root, "photo-of-whiteboard.png");

describe("open without a token", () => {
	it("serves the favicon and the client's assets path", async () => {
		// The test bundle has no built favicon, so 404; never 401.
		expect((await request("/favicon.ico")).status).not.toBe(401);
		expect((await request("/__mdxserve/assets/missing.js")).status).toBe(404);
	});

	it("serves /pair as a data-free shell, with no-store and no referrer", async () => {
		const answer = await request("/pair?auth_token=x&refresh_token=y", {
			headers: { accept: "text/html" },
		});
		expect(answer.status).toBe(200);
		expect(answer.body).toContain('{"kind":"pair"}');
		expect(answer.body).toContain('data-auth="code"');
		expect(answer.body).toContain(`data-server-name="${TEST_IDENTITY.name}"`);
		expect(answer.body).toContain('data-root-count="0"');
		expect(answer.headers.get("cache-control")).toBe("no-store");
		expect(answer.headers.get("referrer-policy")).toBe("no-referrer");
		expectNoFixtureNames(answer);
	});

	it("answers getServerInfo with the auth mode", async () => {
		const answer = await request(query("getServerInfo"));
		expect(answer.status).toBe(200);
		expect(JSON.parse(answer.body).result.data.auth).toBe("code");
		expectNoFixtureNames(answer);
	});
});

describe("refused without a valid auth token (L1, L5, L6)", () => {
	const now = () => Math.floor(Date.now() / 1000);
	async function credentials() {
		const { redeemed, refreshCookie, authCookie } = await pairBrowser();
		const sid = JSON.parse(Buffer.from(authCookie.split(".")[1], "base64url").toString())
			.sid as string;
		const expired = await sign(key, {
			use: "a",
			sid,
			iat: now() - 7200,
			exp: now() - 3600,
		});
		const [header, payload, signature] = authCookie.split(".");
		const tamperedPayload = Buffer.from(
			JSON.stringify({
				...JSON.parse(Buffer.from(payload, "base64url").toString()),
				exp: now() + 999_999,
			}),
		).toString("base64url");
		return {
			redeemed,
			valid: authCookie,
			refresh: refreshCookie,
			expired,
			tampered: `${header}.${tamperedPayload}.${signature}`,
		};
	}

	it("refuses each gated route with no token, an expired one, a refresh token and a tampered one, and answers a valid one", async () => {
		const tokens = await credentials();
		const routes: Array<[string, string, Record<string, string>]> = [
			["getDocTree", query("getDocTree", {}), {}],
			["getDocument", query("getDocument", { path: docPath() }), {}],
			["searchDocs", query("searchDocs", { query: "Quarterly" }), {}],
			["getAsset", `/__mdxserve/getAsset?path=${encodeURIComponent(imagePath())}`, {}],
			["root file", encodeURI(imagePath()), {}],
			["listing page", encodeURI(`${root}/secret-plans/`), { accept: "text/html" }],
			["document page", encodeURI(docPath()), { accept: "text/html" }],
			["/", "/", { accept: "text/html" }],
		];
		for (const [label, url, headers] of routes) {
			for (const [kind, token] of [
				["none", undefined],
				["expired", tokens.expired],
				["refresh", tokens.refresh],
				["tampered", tokens.tampered],
			] as const) {
				for (const send of token === undefined ? [{}] : [cookie(token), bearer(token)]) {
					const answer = await request(url, { headers: { ...headers, ...send } });
					expect(answer.status, `${label} with ${kind}`).toBe(401);
					expectNoFixtureNames(answer);
					expect(answer.headers.get("location")).toBeNull();
				}
			}
			const accepted = await request(url, { headers: { ...headers, ...cookie(tokens.valid) } });
			expect([200, 302], `${label} with a valid token`).toContain(accepted.status);
		}
	});

	it("gives a navigation the locked page, the same for every path, and a fetch plain text", async () => {
		const pages = await Promise.all(
			["/", encodeURI(docPath()), "/no/such/path.md", "/__mdxserve/other"].map((url) =>
				request(url, { headers: { accept: "text/html" } }),
			),
		);
		for (const page of pages) {
			expect(page.status).toBe(401);
			expect(page.body).toContain('{"kind":"locked"}');
			expect(page.headers.get("cache-control")).toBe("no-store");
		}
		expect(new Set(pages.map((page) => page.body)).size).toBe(1);
		const plain = await request(encodeURI(imagePath()));
		expect(plain.body).toBe(
			"This server requires pairing. On its computer run: mdxserve devices pair",
		);
	});

	it("refuses a bad Host with 403 before authentication", async () => {
		const tokens = await credentials();
		const answer = await new Promise<number>((resolve) => {
			const outgoing = http.request(
				`${base}${query("getDocTree", {})}`,
				{ headers: { host: "evil.example", ...cookie(tokens.valid) } },
				(response) => {
					response.resume();
					resolve(response.statusCode ?? 0);
				},
			);
			outgoing.end();
		});
		expect(answer).toBe(403);
	});
});

describe("pairing over HTTP", () => {
	it("pairs a browser with cookies, refreshes from the refresh cookie, and is refused once unpaired (P9, P14)", async () => {
		const { setCookies, authCookie, refreshCookie, redeemed, pairing } = await pairBrowser();
		expect(redeemed.tokens).toBeNull();
		expect(redeemed.serverName).toBe(TEST_IDENTITY.name);
		expect(setCookies.find((line) => line.startsWith(names.auth))).toMatch(
			/; Path=\/; HttpOnly; SameSite=Lax; Max-Age=3600$/,
		);
		expect(setCookies.find((line) => line.startsWith(names.refresh))).toMatch(
			/; Path=\/__mdxserve\/trpc\/refreshSession; HttpOnly; SameSite=Strict; Max-Age=2592000$/,
		);
		const again = await mutate("redeemPairing", {
			code: pairing.code,
			respondWith: "cookie",
		});
		expect(again.status).toBe(409);

		const page = await request(encodeURI(docPath()), {
			headers: { accept: "text/html", ...cookie(authCookie) },
		});
		expect(page.body).toMatch(/data-auth-seconds-left="(3600|3599)"/);
		expect(page.body).toMatch(/data-session-seconds-left="(2592000|2591999)"/);
		const tree = await request(query("getDocTree", {}), { headers: cookie(authCookie) });
		expect(tree.status).toBe(200);
		expect(tree.body).toContain("vault-of-notes");

		const refreshed = await mutate(
			"refreshSession",
			{},
			{ cookie: `${names.refresh}=${refreshCookie}` },
		);
		expect(refreshed.status).toBe(200);
		expect(JSON.parse(refreshed.body).result.data.tokens).toBeNull();
		expect(refreshed.headers.getSetCookie().some((line) => line.startsWith(`${names.auth}=`))).toBe(
			true,
		);

		const cli = cliHeader();
		const sessions = JSON.parse((await request(query("listSessions"), { headers: cli })).body)
			.result.data.sessions;
		const sid = JSON.parse(Buffer.from(authCookie.split(".")[1], "base64url").toString()).sid;
		expect(sessions.map((session: { id: string }) => session.id)).toContain(sid);
		expect(JSON.stringify(sessions)).not.toContain(authCookie.split(".")[2]);
		expect((await mutate("revokeSessions", { ids: [sid] }, cli)).status).toBe(200);
		expect((await request(query("getDocTree", {}), { headers: cookie(authCookie) })).status).toBe(
			401,
		);
		expect(
			(await mutate("refreshSession", {}, { cookie: `${names.refresh}=${refreshCookie}` })).status,
		).toBe(401);
	});

	it("answers the refresh a tRPC client sends from a browser, with only the refresh cookie", async () => {
		const { refreshCookie } = await pairBrowser();
		const client = createTRPCClient<AppRouter>({
			links: [
				httpLink({
					url: `${base}/__mdxserve/trpc`,
					headers: { cookie: `${names.refresh}=${refreshCookie}` },
				}),
			],
		});
		expect((await client.refreshSession.mutate({})).tokens).toBeNull();
	});

	it("takes only a code: the old link's tokens are not an input redeemPairing accepts", async () => {
		const { redeemed } = await pairBrowser();
		const old = await mutate("redeemPairing", {
			authToken: "a".repeat(120),
			refreshToken: "b".repeat(120),
			respondWith: "cookie",
		});
		expect(old.status).toBe(400);
		expect(redeemed.tokens).toBeNull();
	});

	it("pairs the app with the tokens in the body and a Bearer header", async () => {
		const created = await mutate("createPairing", {}, cliHeader());
		const pairing = JSON.parse(created.body).result.data;
		const redeemed = await mutate("redeemPairing", {
			code: pairing.code,
			respondWith: "body",
			deviceName: "Phone",
		});
		const { tokens } = JSON.parse(redeemed.body).result.data;
		expect(redeemed.headers.getSetCookie()).toEqual([]);
		expect(
			(await request(query("getDocTree", {}), { headers: bearer(tokens.authToken) })).status,
		).toBe(200);
		const refreshed = await mutate("refreshSession", { refreshToken: tokens.refreshToken });
		const replaced = JSON.parse(refreshed.body).result.data.tokens.refreshToken;
		expect(replaced).not.toBe(tokens.refreshToken);
		expect((await mutate("refreshSession", { refreshToken: replaced })).status).toBe(200);
	});

	it("refuses createPairing without a CLI credential, with a session's token, and from a Host that is not this machine (P2)", async () => {
		const { authCookie } = await pairBrowser();
		expect((await mutate("createPairing", {})).status).toBe(401);
		expect((await mutate("createPairing", {}, cookie(authCookie))).status).toBe(403);
		expect((await mutate("createPairing", {}, bearer(authCookie))).status).toBe(403);
		const fromProxy = await new Promise<number>((resolve) => {
			const outgoing = http.request(
				`${base}/__mdxserve/trpc/createPairing`,
				{
					method: "POST",
					headers: {
						host: "docs.example.com",
						"content-type": "application/json",
						...cliHeader(),
					},
				},
				(response) => {
					response.resume();
					resolve(response.statusCode ?? 0);
				},
			);
			outgoing.end("{}");
		});
		expect(fromProxy).toBe(401);
	});

	it("still refuses a cross-origin mutation with a valid cookie", async () => {
		const { authCookie } = await pairBrowser();
		const answer = await mutate(
			"validateDoc",
			{ path: docPath() },
			{ ...cookie(authCookie), origin: "https://evil.example" },
		);
		expect(answer.status).toBe(403);
	});

	it("writes no token to stdout or stderr (N5)", async () => {
		const { authCookie, refreshCookie, pairing } = await pairBrowser();
		const output = logged.join("\n");
		for (const token of [authCookie, refreshCookie]) {
			expect(output).not.toContain(token.split(".")[2]);
		}
		expect(output).not.toContain(pairing.code);
		expect(output).not.toContain(TEST_CLI_CREDENTIAL);
	});
});

describe("the live update socket", () => {
	function open(options: { cookie?: string; token?: string } = {}): Socket {
		const socket = connect(base, {
			path: LIVE_UPDATE_PATH,
			transports: ["websocket"],
			reconnection: false,
			forceNew: true,
			extraHeaders: options.cookie ? { cookie: `${names.auth}=${options.cookie}` } : {},
			auth: options.token ? { token: options.token } : {},
		});
		sockets.push(socket);
		return socket;
	}

	function outcome(
		socket: Socket,
	): Promise<{ connected: true } | { connected: false; data: unknown }> {
		return new Promise((resolve) => {
			socket.once("connect", () => resolve({ connected: true }));
			socket.once("connect_error", (error) =>
				resolve({ connected: false, data: (error as { data?: unknown }).data }),
			);
		});
	}

	it("refuses a handshake with no token or a refresh token, and accepts the cookie or auth.token", async () => {
		const { authCookie, refreshCookie } = await pairBrowser();
		expect(await outcome(open())).toEqual({ connected: false, data: { code: "unauthorized" } });
		expect(await outcome(open({ token: refreshCookie }))).toEqual({
			connected: false,
			data: { code: "unauthorized" },
		});
		expect(await outcome(open({ cookie: authCookie }))).toEqual({ connected: true });
		expect(await outcome(open({ token: authCookie }))).toEqual({ connected: true });
	});

	it("drops a session's connections when it is unpaired (L9)", async () => {
		const { authCookie } = await pairBrowser();
		const socket = open({ cookie: authCookie });
		expect(await outcome(socket)).toEqual({ connected: true });
		const disconnected = new Promise<string>((resolve) =>
			socket.once("disconnect", (reason) => resolve(reason)),
		);
		const sessions = auth.list().filter((session) => session.label === "E2E browser");
		auth.revoke(new Set(sessions.map((session) => session.id)));
		expect(await disconnected).toBe("io server disconnect");
	});
});

describe("auth mode open", () => {
	let openServer: http.Server;
	let openBase: string;
	let openAuthService: AuthService;
	const stores = {
		keychain: memoryKeyStore({ failure: "none" }),
		file: memoryKeyStore({ location: "/memory/auth-key-open" }),
	};
	const pairedDevices = memoryPairedDeviceStore();
	const authModeRecord = memoryAuthModeRecord();

	async function start(mode: "code" | "open") {
		const opened = await openAuth({
			mode,
			serverId: TEST_IDENTITY.id,
			platform: "linux",
			env: {},
			stores: () => stores,
			pairedDevices,
			authModeRecord,
			cliCredentialHash: hashSecret(TEST_CLI_CREDENTIAL),
		});
		if (opened.kind !== "ok") throw new Error(opened.kind);
		const ctx = makeRequestContext(root, registry, {
			auth: opened.auth,
			serverInfo: testServerInfo({ auth: mode }),
		});
		const started = http.createServer((req, res) => {
			handleRequest(req, res, ctx).catch((error) => {
				res.statusCode = 500;
				res.end(String(error));
			});
		});
		await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
		return {
			server: started,
			auth: opened.auth,
			base: `http://127.0.0.1:${(started.address() as AddressInfo).port}`,
		};
	}

	async function send(target: string, pathname: string, init: RequestInit = {}) {
		const response = await fetch(`${target}${pathname}`, { redirect: "manual", ...init });
		return { status: response.status, headers: response.headers, body: await response.text() };
	}

	const post = (
		target: string,
		name: string,
		input: unknown,
		headers: Record<string, string> = {},
	) =>
		send(target, `/__mdxserve/trpc/${name}`, {
			method: "POST",
			headers: { "content-type": "application/json", ...headers },
			body: JSON.stringify(input),
		});

	beforeAll(async () => {
		const started = await start("open");
		openServer = started.server;
		openBase = started.base;
		openAuthService = started.auth;
	});

	afterAll(async () => {
		await new Promise<void>((resolve) => openServer.close(() => resolve()));
	});

	it("answers 401 to a request with no credential, and says how an open server pairs", async () => {
		const page = await send(openBase, encodeURI(docPath()), { headers: { accept: "text/html" } });
		expect(page.status).toBe(401);
		expect(page.body).toContain('data-auth="open"');
		const plain = await send(openBase, encodeURI(imagePath()));
		expect(plain.status).toBe(401);
		expect(plain.body).toBe(
			"This server needs this device to pair. Open it in a browser, or add it in the app",
		);
		const info = await send(openBase, query("getServerInfo"));
		expect(JSON.parse(info.body).result.data.auth).toBe("open");
	});

	it("pairs with a codeless redeem, answers the paired device, and refuses it after revokeSessions", async () => {
		const redeemed = await post(openBase, "redeemPairing", { respondWith: "cookie" });
		expect(redeemed.status).toBe(200);
		const setCookies = redeemed.headers.getSetCookie();
		const authCookie =
			setCookies
				.find((line) => line.startsWith(`${names.auth}=`))
				?.split(";")[0]
				.split("=")[1] ?? "";
		const tree = await send(openBase, query("getDocTree", {}), { headers: cookie(authCookie) });
		expect(tree.status).toBe(200);
		expect(openAuthService.activeCount()).toBe(1);

		const revoked = await post(openBase, "revokeSessions", { all: true }, cliHeader());
		expect(revoked.status).toBe(200);
		const after = await send(openBase, query("getDocTree", {}), { headers: cookie(authCookie) });
		expect(after.status).toBe(401);
	});

	it("refuses a code sent to an open server and createPairing, and a sixth redeem in a minute", async () => {
		const coded = await post(openBase, "redeemPairing", {
			code: "A".repeat(22),
			respondWith: "cookie",
		});
		expect(coded.status).toBe(400);
		const created = await post(openBase, "createPairing", {}, cliHeader());
		expect(created.status).toBe(412);
		let last = 200;
		for (let index = 0; index < 6; index += 1)
			last = (await post(openBase, "redeemPairing", { respondWith: "body" })).status;
		expect(last).toBe(429);
	});

	it("refuses a code-mode token after a restart in open, and after open and code again (U11)", async () => {
		const code = await start("code");
		let token: string;
		try {
			const created = await post(code.base, "createPairing", {}, cliHeader());
			const pairing = JSON.parse(created.body).result.data;
			const redeemed = await post(code.base, "redeemPairing", {
				code: pairing.code,
				respondWith: "body",
			});
			token = JSON.parse(redeemed.body).result.data.tokens.authToken;
			expect(
				(await send(code.base, query("getDocTree", {}), { headers: bearer(token) })).status,
			).toBe(200);
		} finally {
			await new Promise<void>((resolve) => code.server.close(() => resolve()));
		}
		const reopened = await start("open");
		try {
			expect(
				(await send(reopened.base, query("getDocTree", {}), { headers: bearer(token) })).status,
			).toBe(401);
		} finally {
			await new Promise<void>((resolve) => reopened.server.close(() => resolve()));
		}
		// Only the current mode's key is kept, so code again is a new key: the old pairing stays dead.
		const again = await start("code");
		try {
			expect(
				(await send(again.base, query("getDocTree", {}), { headers: bearer(token) })).status,
			).toBe(401);
		} finally {
			await new Promise<void>((resolve) => again.server.close(() => resolve()));
		}
	});
});
