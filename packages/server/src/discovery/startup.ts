import { BONJOUR_TYPE } from "@mdxserve/shared/discovery";
import type { AuthMode } from "@mdxserve/shared/auth-mode";
import type { PermissionMode } from "../servers/bind-host.js";
import type { SyncResult } from "./service.js";

/**
 * What the operator should read about the advert, for stderr: one line when it goes out, with
 * a warning when anyone on the network could now find and edit the documents, and one line
 * when it could not be put out. Nothing for updates, withdrawals or when nothing is advertised.
 */
export function discoveryReport(
	result: SyncResult,
	permissions: PermissionMode,
	auth: AuthMode,
): string[] {
	if (result.kind === "failed") {
		return [
			`mdxserve: could not advertise on the local network: ${result.message}. The server runs without it.`,
		];
	}
	if (result.kind !== "published") return [];
	const { lan } = result.advert.txt;
	const lines = [
		`Advertising on the local network as "${result.instanceName}" (${BONJOUR_TYPE}): ${lan ?? "tailnet address only"}. Turn off with --no-advertise.`,
	];
	if (lan !== undefined && auth === "code") {
		lines.push(
			"Anyone on this network can find this server. Reading it needs pairing; the connection is not encrypted.",
		);
	} else if (lan !== undefined && permissions === "full") {
		lines.push(
			"Anyone on this network can find this server, pair with it and edit the documents it serves.",
		);
	}
	return lines;
}
