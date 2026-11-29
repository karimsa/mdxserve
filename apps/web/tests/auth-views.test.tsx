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

const AUTH = `h.${"a".repeat(120)}.s`;
const REFRESH = `h.${"r".repeat(130)}.s`;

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
	it("removes the tokens from the URL before it redeems them, then says it paired (P5, P8)", async () => {
		history.replaceState(null, "", `/pair?auth_token=${AUTH}&refresh_token=${REFRESH}`);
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
			authToken: AUTH,
			refreshToken: REFRESH,
			respondWith: "cookie",
		});
		expect(text).toContain("Paired with Karim's Mac");
	});

	it.each([
		["CONFLICT", "This code was already used", "mdxserve unpair --all"],
		["PRECONDITION_FAILED", "This code has expired", "mdxserve pair"],
		["UNAUTHORIZED", "not valid for this server", "mdxserve pair"],
	])("says what a %s answer means", async (code, title, command) => {
		history.replaceState(null, "", `/pair?auth_token=${AUTH}&refresh_token=${REFRESH}`);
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
		history.replaceState(null, "", `/pair?auth_token=${AUTH}&refresh_token=${REFRESH}`);
		expect(await render("pair", "none")).toContain("This server needs no pairing");
		expect(redeemPairing).not.toHaveBeenCalled();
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
