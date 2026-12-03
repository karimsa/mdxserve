import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { DocsService } from "../../src/docs/service.js";
import { RootsService } from "../../src/roots/service.js";
import type { PairedDeviceSummary } from "../../src/auth/service.js";
import type { DeviceConnections, OpenAnswer } from "../../src/open-request/service.js";
import { fixtureRegistry as registry } from "../fixtures/registry.js";

/** A root with a document, an image, a hidden document, a link to a document, and a folder outside it. */
export async function makeRoot() {
	const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-open-")));
	const outside = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), "mdxserve-open-out-")));
	await fs.writeFile(path.join(root, "plan.md"), "# Plan\n");
	await fs.writeFile(path.join(root, "notes.mdx"), "# Notes\n");
	await fs.writeFile(path.join(root, "plan.png"), "png");
	await fs.mkdir(path.join(root, ".notes"));
	await fs.writeFile(path.join(root, ".notes", "plan.md"), "# Hidden\n");
	await fs.writeFile(path.join(outside, "away.md"), "# Away\n");
	await fs.symlink(path.join(root, "plan.md"), path.join(outside, "link.md"));
	const roots = new RootsService(root, os.homedir(), [root]);
	return {
		root,
		outside,
		roots,
		docs: new DocsService(roots, registry),
		cleanup: async () => {
			await fs.rm(root, { recursive: true, force: true });
			await fs.rm(outside, { recursive: true, force: true });
		},
	};
}

/** An active paired device as `AuthService.list` reports it. */
export function device(
	id: string,
	label: string,
	options: { here?: boolean; state?: "pending" | "active" } = {},
): PairedDeviceSummary {
	return {
		id,
		label,
		state: options.state ?? "active",
		createdAt: 1,
		refreshExpiresAt: 2,
		...(options.here
			? { thisComputer: { origin: "http://localhost:4040", browser: "chrome" } }
			: {}),
	};
}

/** Connections whose presence and answer a test sets, recording every request sent. */
export function fakeConnections(
	presence: Record<string, "too-old" | "ready"> = {},
	answer: OpenAnswer = "opened",
): DeviceConnections & { sent: Array<{ id: string; path: string }> } {
	const sent: Array<{ id: string; path: string }> = [];
	return {
		sent,
		presence: (id) => presence[id] ?? "none",
		sendOpenRequest: async (id, requestPath) => {
			sent.push({ id, path: requestPath });
			return answer;
		},
	};
}
