import type { Connection } from "./connection";
import { TREE_SCHEMA_VERSION } from "./tree-schema";
import type { SavedServer } from "./store";
import { isPlainHttp } from "./plain-http";
import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { isSampleOrigin } from "../sample-server/identity";

export interface ServerStatus {
	tone: "ok" | "warn" | "danger" | "muted";
	text: string;
}

/** The line under a server's name in the server list. */
export function describeServer(
	server: SavedServer,
	connection: Connection | undefined,
	checking: boolean,
	hasSession: boolean | undefined = true,
): ServerStatus {
	if (server.treeSchemaVersion > TREE_SCHEMA_VERSION) {
		return { tone: "warn", text: "Update the app to read this server" };
	}
	const kind = pairingKindOf(server.auth);
	if (kind === "unknown") {
		return {
			tone: "warn",
			text: "This server signs in a way this app does not know. Update the app.",
		};
	}
	if (kind === "open" && hasSession === false) {
		return {
			tone: "warn",
			text: server.pairedAt === undefined ? "Needs pairing" : "Unpaired",
		};
	}
	if (kind === "code" && hasSession === false) {
		return {
			tone: "warn",
			text: server.pairedAt === undefined ? "Needs pairing" : "Pair again at your computer",
		};
	}
	if (connection === undefined) {
		return { tone: "muted", text: checking ? "Checking…" : "Not checked yet" };
	}
	switch (connection.kind) {
		case "reachable":
			if (isSampleOrigin(connection.origin)) return { tone: "ok", text: "On this phone" };
			return {
				tone: "ok",
				text: `Reachable at ${new URL(connection.origin).host}${isPlainHttp(connection.origin) ? " · Not encrypted" : ""}`,
			};
		case "changed":
			return {
				tone: "danger",
				text: `${new URL(connection.origins[0]).host} is now a different server`,
			};
		case "unreachable":
			return {
				tone: "danger",
				text: server.addresses.length === 0 ? "No address left" : "Unreachable",
			};
	}
}
