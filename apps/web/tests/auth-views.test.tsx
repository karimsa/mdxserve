// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TRPCClientError } from "@trpc/client";

const redeemPairing = vi.fn();
const refreshSession = vi.fn();
const api = {
	redeemPairing: { mutate: redeemPairing },
	refreshSession: { mutate: refreshSession },
} as never;

const CODE = "Abcdefghijklmnopqrst_-";

let host: HTMLDivElement;
let root: Root;

function trpcError(code: string, message = "refused") {
	return TRPCClientError.from({ error: { message, code: -32001, data: { code } } } as never);
}

async function render(kind: "pair" | "locked", auth: "jwt" | "none" = "jwt") {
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
	sessionStorage.clear();
});

afterEach(() => {
	act(() => root.unmount());
	host.remove();
	vi.unstubAllGlobals();
});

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
		["PRECONDITION_FAILED", "This code has expired", "mdxserve pair"],
		["UNAUTHORIZED", "not valid for this server", "mdxserve pair"],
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

	it("says no pairing is needed in mode none", async () => {
		history.replaceState(null, "", `/pair?code=${CODE}`);
		expect(await render("pair", "none")).toContain("This server needs no pairing");
		expect(redeemPairing).not.toHaveBeenCalled();
	});
});

const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const MAC_SAFARI =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15";
const ANDROID =
	"Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36";
const PAIRED = {
	serverName: "Karim's Mac",
	serverId: "x",
	authTokenExpiresIn: 3600,
	refreshTokenExpiresIn: 86_400,
	tokens: null,
};

function userAgent(value: string) {
	vi.spyOn(navigator, "userAgent", "get").mockReturnValue(value);
}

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
		expect(text).toContain("mdxserve pair --open");
	});

	it("says to pair again when this tab's session found its pairing ended, once", async () => {
		sessionStorage.setItem("mdxserve:session-ended", "1");
		refreshSession.mockRejectedValue(trpcError("UNAUTHORIZED", "This browser is not paired."));
		expect(await render("locked")).toContain("Pair again at your computer");
		expect(sessionStorage.getItem("mdxserve:session-ended")).toBeNull();
		expect(await render("locked")).toContain("This browser is not paired with");
	});

	it("says to pair again when the pairing ended (R3), and warns on plain HTTP off this computer", async () => {
		vi.stubGlobal("location", { ...location, protocol: "http:", hostname: "192.168.1.20" });
		refreshSession.mockRejectedValue(
			trpcError(
				"UNAUTHORIZED",
				"This pairing has ended. Pair again at your computer: mdxserve pair",
			),
		);
		const text = await render("locked");
		expect(text).toContain("Pair again at your computer");
		expect(text).toContain("Not encrypted");
	});
});
