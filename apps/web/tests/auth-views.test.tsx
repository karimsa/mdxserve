// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCClientError } from "@trpc/client";

const redeemPairing = vi.fn();
const refreshSession = vi.fn();
const getServerInfo = vi.fn();
const api = {
	redeemPairing: { mutate: redeemPairing },
	refreshSession: { mutate: refreshSession },
	getServerInfo: { query: getServerInfo },
} as never;
const SERVER_ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const RECORD = `mdxserve:paired:${SERVER_ID}`;

const CODE = "Abcdefghijklmnopqrst_-";
const PAIRED = {
	serverName: "Karim's Mac",
	serverId: "x",
	authTokenExpiresIn: 3600,
	refreshTokenExpiresIn: 86_400,
	tokens: null,
};

let host: HTMLDivElement;
let root: Root;

function trpcError(code: string, message = "refused") {
	return TRPCClientError.from({ error: { message, code: -32001, data: { code } } } as never);
}

async function render(kind: "pair" | "locked", auth: "code" | "open" = "code") {
	vi.resetModules();
	const { default: AuthView } = await import("../src/auth/AuthView");
	await act(async () =>
		root.render(<AuthView route={{ kind }} api={api} auth={auth} serverName="Karim's Mac" />),
	);
	await act(async () => {
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
	return host.textContent ?? "";
}

beforeEach(() => {
	vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
	host = document.createElement("div");
	document.body.append(host);
	root = createRoot(host);
	redeemPairing.mockReset();
	refreshSession.mockReset();
	getServerInfo.mockReset();
	getServerInfo.mockResolvedValue({ id: SERVER_ID });
	sessionStorage.clear();
	localStorage.clear();
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

function press(name: string) {
	const target = [...host.querySelectorAll("a, button")].find(
		(element) => element.textContent === name,
	);
	if (!(target instanceof HTMLElement)) throw new Error(`no ${name}`);
	return act(async () => {
		target.click();
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

describe("the pairing page", () => {
	it("removes the code from the URL before it redeems it, then says it paired (P5, P8)", async () => {
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockImplementation(async () => {
			expect(location.search).toBe("");
			expect(location.pathname).toBe("/pair");
			return {
				serverName: "Karim's Mac",
				serverId: "x",
				authTokenExpiresIn: 3600,
				refreshTokenExpiresIn: 86_400,
				tokens: null,
			};
		});
		const text = await render("pair");
		expect(redeemPairing).toHaveBeenCalledWith({
			code: CODE,
			respondWith: "cookie",
		});
		expect(text).toContain("Paired with Karim's Mac");
	});

	it.each([
		["CONFLICT", "This code was already used", "mdxserve devices unpair --all"],
		["PRECONDITION_FAILED", "This code has expired", "mdxserve devices pair"],
		["UNAUTHORIZED", "not valid for this server", "mdxserve devices pair"],
	])("says what a %s answer means", async (code, title, command) => {
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockRejectedValue(trpcError(code));
		const text = await render("pair");
		expect(text).toContain(title);
		expect(text).toContain(command);
	});

	it("asks for a new link when the URL carries no tokens, and sends nothing", async () => {
		history.replaceState(null, "", "/pair");
		expect(await render("pair")).toContain("This pairing link is incomplete");
		expect(redeemPairing).not.toHaveBeenCalled();
	});

	it("writes the pairing record on a successful redeem", async () => {
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockResolvedValue({ ...PAIRED, serverId: SERVER_ID });
		await render("pair");
		expect(localStorage.getItem(RECORD)).not.toBeNull();
	});
});

describe("the pairing page on an open server", () => {
	it("redeems with no code, ignores a code in the address, and writes the record", async () => {
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockResolvedValue({ ...PAIRED, serverId: SERVER_ID });
		const text = await render("pair", "open");
		expect(redeemPairing).toHaveBeenCalledWith({ respondWith: "cookie" });
		expect(text).toContain("Paired with Karim's Mac");
		expect(localStorage.getItem(RECORD)).not.toBeNull();
		expect(location.search).toBe("");
	});

	it("names the server while it pairs", async () => {
		history.replaceState(null, "", "/pair");
		redeemPairing.mockReturnValue(new Promise(() => {}));
		expect(await render("pair", "open")).toContain("Pairing with Karim's Mac…");
	});

	it("pairs at once on an iPhone, with no Open in app choice", async () => {
		vi.spyOn(navigator, "userAgent", "get").mockReturnValue(
			"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Safari/604.1",
		);
		history.replaceState(null, "", "/pair");
		redeemPairing.mockResolvedValue(PAIRED);
		const text = await render("pair", "open");
		expect(redeemPairing).toHaveBeenCalledTimes(1);
		expect(text).not.toContain("Open in app");
		vi.restoreAllMocks();
	});

	it.each([
		["/docs/plan?x=1", "/docs/plan?x=1"],
		["//evil.example", "/"],
		["https://evil.example/x", "/"],
		["/\\evil.example", "/"],
		[undefined, "/"],
	])("continues from next=%s to %s, only to a path on this origin", async (next, expected) => {
		redeemPairing.mockResolvedValue(PAIRED);
		// Replaced, not pushed: Back must not reach /pair again and pair a second time.
		const replace = vi.fn();
		const assign = vi.fn();
		history.replaceState(
			null,
			"",
			next === undefined ? "/pair" : `/pair?next=${encodeURIComponent(next)}`,
		);
		vi.stubGlobal("location", { ...location, replace, assign });
		await render("pair", "open");
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 1600));
		});
		expect(replace).toHaveBeenCalledWith(expected);
		expect(assign).not.toHaveBeenCalled();
	});

	it("says why a refusal happened, with Try again", async () => {
		history.replaceState(null, "", "/pair");
		redeemPairing.mockRejectedValueOnce(
			trpcError(
				"TOO_MANY_REQUESTS",
				"This server has 32 paired devices. At its computer, unpair some",
			),
		);
		const full = await render("pair", "open");
		expect(full).toContain("This server has too many paired devices");
		expect(full).toContain("mdxserve devices unpair");
		redeemPairing.mockResolvedValue(PAIRED);
		await press("Try again");
		expect(host.textContent).toContain("Paired with Karim's Mac");
		const buttons = [...host.querySelectorAll("button")].map((button) => button.textContent);
		expect(buttons).toContain("Continue");

		await act(async () => root.render(<></>));
		history.replaceState(null, "", "/pair");
		redeemPairing.mockRejectedValueOnce(
			trpcError("TOO_MANY_REQUESTS", "Too many pairings from this address; try again in a minute"),
		);
		const limited = await render("pair", "open");
		expect(limited).toContain("Too many pairings from here");
		expect([...host.querySelectorAll("button")].map((button) => button.textContent)).toContain(
			"Try again",
		);
	});
});

const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_SAFARI =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";

function userAgent(value: string) {
	vi.spyOn(navigator, "userAgent", "get").mockReturnValue(value);
}

function setHidden(hidden: boolean) {
	vi.spyOn(document, "visibilityState", "get").mockReturnValue(hidden ? "hidden" : "visible");
	return act(async () => {
		document.dispatchEvent(new Event("visibilitychange"));
	});
}

describe("the pairing page on a phone with the app", () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it("offers Open in app and Continue on web, redeeming nothing until one is chosen, with the code off the URL", async () => {
		userAgent(IPHONE);
		history.replaceState(null, "", `/pair?code=${CODE}`);
		const text = await render("pair");
		expect(text).toContain("Open in app");
		expect(text).toContain("Continue on web");
		expect(text).not.toContain("If the app did not open");
		expect(redeemPairing).not.toHaveBeenCalled();
		expect(location.pathname).toBe("/pair");
		expect(location.search).toBe("");
		const open = [...host.querySelectorAll("button")].find(
			(element) => element.textContent === "Open in app",
		);
		expect(open).toBeDefined();
		const web = [...host.querySelectorAll("a")].find(
			(element) => element.textContent === "Continue on web",
		);
		expect(web).toBeDefined();
	});

	it("pairs this browser on Continue on web", async () => {
		userAgent(IPHONE);
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockResolvedValue(PAIRED);
		await render("pair");
		await press("Continue on web");
		expect(redeemPairing).toHaveBeenCalledWith({ code: CODE, respondWith: "cookie" });
		expect(host.textContent).toContain("Paired with Karim's Mac");
	});

	it("opens the app's link, built from this page's own origin, and redeems nothing", async () => {
		userAgent(IPHONE);
		const assign = vi.fn();
		history.replaceState(null, "", `/pair?code=${CODE}`);
		await render("pair");
		vi.stubGlobal("location", { ...location, assign, origin: location.origin });
		await press("Open in app");
		expect(assign).toHaveBeenCalledWith(
			`mdxserve://pair?origin=${encodeURIComponent(location.origin)}&code=${CODE}`,
		);
		expect(redeemPairing).not.toHaveBeenCalled();
		expect(host.textContent).not.toContain("If the app did not open");
		// The app did not open (the page never went to the background): the web is still there.
		await act(async () => {
			await new Promise((resolve) => setTimeout(resolve, 2100));
		});
		expect(host.textContent).toContain("If the app did not open");
		expect(host.textContent).toContain("Continue on web");
	});

	it("leaves the code to the app once it opened, and says so when the reader comes back", async () => {
		userAgent(IPHONE);
		history.replaceState(null, "", `/pair?code=${CODE}`);
		await render("pair");
		vi.stubGlobal("location", { ...location, assign: vi.fn(), origin: location.origin });
		await press("Open in app");
		await setHidden(true);
		await setHidden(false);
		expect(host.textContent).toContain("Continue in the mdxserve app");
		expect(host.textContent).not.toContain("Continue on web");
		expect(redeemPairing).not.toHaveBeenCalled();
	});

	it.each([
		["a Mac, or an iPad asking for desktop sites", MAC_SAFARI],
		["an Android phone, which has no app", ANDROID],
	])("pairs at once on %s", async (_, agent) => {
		userAgent(agent);
		history.replaceState(null, "", `/pair?code=${CODE}`);
		redeemPairing.mockResolvedValue(PAIRED);
		const text = await render("pair");
		expect(redeemPairing).toHaveBeenCalledTimes(1);
		expect(text).not.toContain("Open in app");
	});
});

describe("the locked page", () => {
	it("refreshes once and reloads when the refresh cookie still works (R2)", async () => {
		const reload = vi.fn();
		vi.stubGlobal("location", { ...location, reload, protocol: "http:", hostname: "127.0.0.1" });
		refreshSession.mockResolvedValue({
			authTokenExpiresIn: 3600,
			refreshTokenExpiresIn: 100,
			tokens: null,
		});
		await render("locked");
		expect(refreshSession).toHaveBeenCalledTimes(1);
		// An input object: a tRPC client sends no body for none, which the server refuses.
		expect(refreshSession).toHaveBeenCalledWith({});
		expect(reload).toHaveBeenCalledTimes(1);
		// A second load within 10 seconds does not reload again.
		await act(async () => root.render(<></>));
		await render("locked");
		expect(reload).toHaveBeenCalledTimes(1);
	});

	it("says how to pair when the browser was never paired (L7)", async () => {
		refreshSession.mockRejectedValue(trpcError("UNAUTHORIZED", "This browser is not paired."));
		const text = await render("locked");
		expect(text).toContain("This browser is not paired with Karim's Mac");
		expect(text).toContain("mdxserve devices pair --open");
	});

	it("says to pair again when this browser has a pairing record (code)", async () => {
		localStorage.setItem(RECORD, "2026-12-01T00:00:00.000Z");
		refreshSession.mockRejectedValue(trpcError("UNAUTHORIZED", "This browser is not paired."));
		const text = await render("locked");
		expect(text).toContain("Pair again at your computer");
		expect(text).toContain("mdxserve devices pair");
	});

	it("says to pair again when the pairing ended (R3), and warns on plain HTTP off this computer", async () => {
		vi.stubGlobal("location", { ...location, protocol: "http:", hostname: "192.168.1.20" });
		refreshSession.mockRejectedValue(
			trpcError(
				"UNAUTHORIZED",
				"This pairing has ended. Pair again at your computer: mdxserve devices pair",
			),
		);
		const text = await render("locked");
		expect(text).toContain("Pair again at your computer");
		expect(text).toContain("Not encrypted");
	});

	it("sends a first visit to an open server to /pair with the page it asked for", async () => {
		const replace = vi.fn();
		vi.stubGlobal("location", {
			...location,
			replace,
			pathname: "/docs/plan",
			search: "?a=1",
			hash: "#section",
		});
		refreshSession.mockRejectedValue(trpcError("UNAUTHORIZED", "This browser is not paired."));
		await render("locked", "open");
		expect(replace).toHaveBeenCalledWith("/pair?next=%2Fdocs%2Fplan%3Fa%3D1%23section");
	});

	it("shows the unpaired page, with Pair again, to a browser that has paired before", async () => {
		localStorage.setItem(RECORD, "2026-12-01T00:00:00.000Z");
		const replace = vi.fn();
		const assign = vi.fn();
		vi.stubGlobal("location", {
			...location,
			replace,
			assign,
			pathname: "/docs/plan",
			search: "",
			hash: "",
		});
		refreshSession.mockRejectedValue(
			trpcError("UNAUTHORIZED", "This pairing has ended. Pair again from this device"),
		);
		const text = await render("locked", "open");
		expect(text).toContain("This browser was unpaired from Karim's Mac");
		expect(text).toContain("Its pairing ended. Pair again to keep reading.");
		expect(replace).not.toHaveBeenCalled();
		expect(redeemPairing).not.toHaveBeenCalled();
		await press("Pair again");
		expect(assign).toHaveBeenCalledWith("/pair?next=%2Fdocs%2Fplan");
	});
});
