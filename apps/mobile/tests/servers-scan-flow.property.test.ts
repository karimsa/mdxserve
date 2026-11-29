import { describe, expect, it } from "@jest/globals";
import * as fc from "fast-check";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import type { ConfirmedCandidate } from "../src/servers/candidate";
import type { ProbeResult } from "../src/servers/connection";
import type { PairResult } from "../src/servers/pair-with";
import { checkScan, completePairing, type ServerCode } from "../src/servers/scan-flow";
import type { TokenAnswer } from "../src/servers/sessions";

/** One scan and everything that happens after it, as the world answers. */
interface Scan {
	server: number;
	kind: "pair" | "address";
	host: "loopback" | "tailnet" | "lan";
	reach: "ok" | "unreachable" | "other-server";
	auth: "jwt" | "none";
	redeem: "ok" | "refused" | "no-answer" | "other-server";
	keychain: "ok" | "fails";
	list: "ok" | "fails";
	endRemote: "ok" | "fails";
}

const scanArbitrary: fc.Arbitrary<Scan> = fc.record({
	server: fc.integer({ min: 0, max: 3 }),
	kind: fc.constantFrom("pair", "address"),
	host: fc.constantFrom("loopback", "tailnet", "lan"),
	reach: fc.constantFrom("ok", "unreachable", "other-server"),
	auth: fc.constantFrom("jwt", "none"),
	redeem: fc.constantFrom("ok", "refused", "no-answer", "other-server"),
	keychain: fc.constantFrom("ok", "fails"),
	list: fc.constantFrom("ok", "fails"),
	endRemote: fc.constantFrom("ok", "fails"),
});

const idOf = (server: number) => `5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4${server}`;
const OTHER = "0d6f3b1a-8c2e-4f5d-a7b9-1e3c5a7b9d0f";

function originOf(scan: Scan): string {
	if (scan.host === "loopback") return "http://127.0.0.1:4040";
	if (scan.host === "tailnet") return `https://box${scan.server}.tail1.ts.net`;
	return `http://192.168.1.${10 + scan.server}:4040`;
}

function info(id: string, auth: Scan["auth"]): ServerInfo {
	return {
		id,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		mermaidVersion: "10.9.8",
		treeSchemaVersion: 1,
		tailnetUrls: [],
		auth,
	};
}

function tokens(serverId: string): TokenAnswer & { serverId: string } {
	return {
		serverId,
		tokens: { authToken: `auth-${serverId}`, refreshToken: `refresh-${serverId}` },
		authTokenExpiresIn: 3600,
		refreshTokenExpiresIn: 86_400,
	};
}

/**
 * The server the scan should end with saved, if any: one that was reached and, if needed,
 * redeemed. An address code names its server, so another one answering is refused; a pairing
 * code names none, and the server that answered is the one paired with.
 */
function shouldSave(scan: Scan): string | undefined {
	if (scan.host === "loopback" || scan.reach === "unreachable" || scan.list !== "ok") {
		return undefined;
	}
	if (scan.kind === "address") {
		return scan.reach === "ok" && scan.auth === "none" ? idOf(scan.server) : undefined;
	}
	if (scan.redeem !== "ok" || scan.keychain !== "ok") return undefined;
	return scan.reach === "other-server" ? OTHER : idOf(scan.server);
}

describe("scanning codes", () => {
	it("saves exactly the servers the phone reached and, for a pairing code, redeemed; and keeps a session only for those", async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(scanArbitrary, { maxLength: 12 }), async (scans) => {
				const saved = new Set<string>();
				const sessions = new Map<string, string>();
				const expected = new Set<string>();
				for (const scan of scans) {
					const id = idOf(scan.server);
					const origin = originOf(scan);
					const code: ServerCode =
						scan.kind === "pair"
							? { kind: "pair", origin, code: "Abcdefghijklmnopqrstuv" }
							: { kind: "address", origin, serverId: id };
					const probed: string[] = [];
					const probe = async (url: string): Promise<ProbeResult> => {
						probed.push(url);
						if (scan.reach === "unreachable") return { kind: "failed", cause: "timed out" };
						return {
							kind: "ok",
							info: info(scan.reach === "other-server" ? OTHER : id, scan.auth),
						};
					};
					const checked = await checkScan(code, probe);
					if (scan.host === "loopback") expect(probed).toEqual([]);
					const add = (check: ConfirmedCandidate) => {
						if (scan.list === "fails") return { kind: "error" as const, message: "disk full" };
						saved.add(check.info.id);
						return { kind: "added" as const, server: {} as never };
					};
					if (checked.kind === "addable") add(checked.check);
					if (checked.kind === "pairable") {
						const redeem = async (): Promise<PairResult> => {
							if (scan.redeem === "refused")
								return { kind: "failed", message: "used", retry: false };
							if (scan.redeem === "no-answer")
								return { kind: "failed", message: "lost", retry: true };
							if (scan.redeem === "other-server")
								return { kind: "different", answer: tokens(OTHER) };
							return { kind: "paired", answer: tokens(checked.check.info.id) };
						};
						await completePairing(checked, {
							redeem,
							saveSession: async (serverId, answer) => {
								if (scan.keychain === "fails") throw new Error("keychain");
								const previous = sessions.get(serverId);
								sessions.set(serverId, answer.tokens.authToken);
								return async () => {
									if (previous === undefined) sessions.delete(serverId);
									else sessions.set(serverId, previous);
								};
							},
							addServer: async (check) => add(check),
							endRemotely: async () => {
								if (scan.endRemote === "fails") throw new Error("offline");
							},
						});
					}
					const savedId = shouldSave(scan);
					if (savedId !== undefined) expected.add(savedId);
				}
				expect([...saved].sort()).toEqual([...expected].sort());
				// A session is kept only for a server that was saved after pairing.
				for (const serverId of sessions.keys()) expect(saved.has(serverId)).toBe(true);
			}),
			{ numRuns: 300 },
		);
	});
});
