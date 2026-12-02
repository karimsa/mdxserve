import { describe, expect, it } from "@jest/globals";
import { describeServer } from "../src/servers/status";
import { isPlainHttp } from "../src/servers/plain-http";
import type { SavedServer } from "../src/servers/store";
import type { ServerInfo } from "@mdxserve/shared/server-info";

const INFO: ServerInfo = {
	id: "5b0c7a4e-2f1d-4c8b-9a3e-6d2f1b0c7a4e",
	name: "box",
	version: "0.7.0",
	permissions: "full",
	mermaidVersion: "10.9.8",
	treeSchemaVersion: 1,
	tailnetUrls: [],
	auth: "jwt",
};

function server(overrides: Partial<SavedServer> = {}): SavedServer {
	return {
		id: INFO.id,
		name: "box",
		version: "0.7.0",
		permissions: "full",
		treeSchemaVersion: 1,
		auth: "jwt",
		addedAt: "2026-11-28T00:00:00.000Z",
		addresses: [{ url: "https://box.tail1.ts.net:4040", source: "qr" }],
		...overrides,
	};
}

const reachable = (origin: string) => ({ kind: "reachable" as const, origin, info: INFO });

describe("a saved server's status line", () => {
	it("says Needs pairing, or Pair again at your computer once a pairing ended (A4, R3)", () => {
		expect(describeServer(server(), undefined, false, false).text).toBe("Needs pairing");
		expect(
			describeServer(server({ pairedAt: "2026-11-28T00:00:00.000Z" }), undefined, false, false)
				.text,
		).toBe("Pair again at your computer");
		expect(
			describeServer(server(), reachable("https://box.tail1.ts.net:4040"), false, true).text,
		).toBe("Reachable at box.tail1.ts.net:4040");
	});

	it("marks a plain HTTP address Not encrypted (A5), but not this phone's loopback", () => {
		expect(describeServer(server(), reachable("http://192.168.1.10:4040"), false, true).text).toBe(
			"Reachable at 192.168.1.10:4040 · Not encrypted",
		);
		expect(isPlainHttp("http://127.0.0.1:4040")).toBe(false);
		expect(isPlainHttp("https://box.tail1.ts.net")).toBe(false);
	});

	it("asks for an update for an auth mode it does not know", () => {
		expect(describeServer(server({ auth: "passkeys" }), undefined, false, true).text).toBe(
			"This server signs in a way this app does not know. Update the app.",
		);
		expect(describeServer(server({ auth: undefined }), undefined, false, undefined).text).toBe(
			"Not checked yet",
		);
	});
});

describe("a saved server's status by auth mode", () => {
	it.each(["jwt", "code"])("treats %s as a server that pairs with a code", (auth) => {
		expect(describeServer(server({ auth }), undefined, false, false).text).toBe("Needs pairing");
		expect(
			describeServer(
				server({ auth, pairedAt: "2026-11-28T00:00:00.000Z" }),
				undefined,
				false,
				false,
			).text,
		).toBe("Pair again at your computer");
	});

	it("says Needs pairing for an open server never paired, and Unpaired once its pairing ended", () => {
		expect(describeServer(server({ auth: "open" }), undefined, false, false).text).toBe(
			"Needs pairing",
		);
		expect(
			describeServer(
				server({ auth: "open", pairedAt: "2026-11-28T00:00:00.000Z" }),
				undefined,
				false,
				false,
			).text,
		).toBe("Unpaired");
		expect(
			describeServer(server({ auth: "open" }), reachable("http://192.168.1.10:4040"), false, true)
				.text,
		).toBe("Reachable at 192.168.1.10:4040 · Not encrypted");
	});

	it("never asks for pairing when the server needs none", () => {
		expect(describeServer(server({ auth: "none" }), undefined, false, false).text).toBe(
			"Not checked yet",
		);
	});
});
