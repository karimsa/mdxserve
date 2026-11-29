import { describe, expect, it } from "@jest/globals";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ConfirmedCandidate } from "../src/servers/candidate";
import { completePairing } from "../src/servers/scan-flow";

const ID = "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e";
const ORIGIN = "https://box.tail1.ts.net";
const info: ServerInfo = {
	id: ID,
	name: "box",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [],
	auth: "jwt",
};
const check: ConfirmedCandidate = {
	kind: "confirmed",
	info,
	answered: [{ url: ORIGIN, source: "qr" }],
};
const answer = {
	tokens: { authToken: "auth-new", refreshToken: "refresh-new" },
	authTokenExpiresIn: 3600,
	refreshTokenExpiresIn: 86_400,
};

describe("a pairing whose server cannot be saved", () => {
	it("still ends the new pairing and says what to do when the keychain cannot be put back", async () => {
		const ended: string[] = [];
		const outcome = await completePairing(
			{ kind: "pairable", check, origin: ORIGIN, code: "Abcdefghijklmnopqrstuv" },
			{
				redeem: async () => ({ kind: "paired", answer }),
				saveSession: async () => async () => {
					throw new Error("errSecInteractionNotAllowed");
				},
				addServer: async () => ({ kind: "error", message: "The change was not saved." }),
				endRemotely: async (_origin, authToken) => {
					ended.push(authToken);
				},
			},
		);
		expect(ended).toEqual(["auth-new"]);
		expect(outcome).toEqual({
			kind: "failed",
			message: expect.stringContaining("could not put back its earlier pairing with box"),
			retry: false,
		});
	});
});
