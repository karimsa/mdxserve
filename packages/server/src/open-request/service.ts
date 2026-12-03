import fsp from "node:fs/promises";
import { resolveRoot } from "../roots/paths.js";
import { isDocFile } from "../roots/servable.js";
import type { RootsService } from "../roots/service.js";
import type { DocsService } from "../docs/service.js";
import type { AuthService } from "../auth/service.js";
import type { ThisComputer } from "../auth/paired-devices.js";
import type { PermissionMode } from "../servers/bind-host.js";

/** How a connected device answered an open request, or that it did not within the wait. */
export type OpenAnswer = "opened" | "asked" | "no-answer";

/**
 * The live update connections of the paired devices, as the open request sees them. The live
 * update adapter implements it (`attachLiveUpdates`).
 */
export interface DeviceConnections {
	/** `none`: no connection. `too-old`: none of its connections declared open requests. */
	presence(pairedDeviceId: string): "none" | "too-old" | "ready";
	/** Send to one connection of the device (S14) and wait at most 5 seconds for its answer (S15). */
	sendOpenRequest(pairedDeviceId: string, path: string): Promise<OpenAnswer>;
}

/** A paired device as an open request names it. */
interface DeviceRef {
	id: string;
	label: string;
}

export type OpenRequestResult =
	| { kind: "ok"; result: "opened" | "asked"; label: string; path: string }
	| { kind: "not-in-root"; path: string }
	| { kind: "not-a-document"; path: string }
	| { kind: "hidden"; path: string }
	| { kind: "no-device" }
	| { kind: "unknown-device"; deviceId: string }
	| { kind: "several-devices"; devices: DeviceRef[] }
	| { kind: "too-old"; label: string }
	| { kind: "no-answer"; label: string }
	| { kind: "not-connected"; label: string; path: string; thisComputer?: ThisComputer };

type Located =
	| { kind: "ok"; path: string }
	| Extract<OpenRequestResult, { kind: "not-in-root" | "not-a-document" | "hidden" }>;

type Chosen =
	| { kind: "ok"; device: DeviceRef & { thisComputer?: ThisComputer } }
	| Extract<OpenRequestResult, { kind: "no-device" | "unknown-device" | "several-devices" }>;

/**
 * `mdxserve open`: ask one paired device to show one document. The path is checked first (a
 * root, a document, the permission mode), then the device is chosen, and only then is anything
 * sent, so a refused request never reaches a device.
 */
export class OpenRequestService {
	constructor(
		private readonly roots: Pick<RootsService, "list">,
		private readonly docs: Pick<DocsService, "locateDocument">,
		private readonly auth: Pick<AuthService, "list">,
		private readonly connections: DeviceConnections,
		private readonly permissions: PermissionMode,
	) {}

	async open(input: { path: string; deviceId?: string }): Promise<OpenRequestResult> {
		const located = await this.locate(input.path);
		if (located.kind !== "ok") return located;
		const chosen = this.choose(input.deviceId);
		if (chosen.kind !== "ok") return chosen;
		const { device } = chosen;
		const presence = this.connections.presence(device.id);
		if (presence === "none") {
			return {
				kind: "not-connected",
				label: device.label,
				path: located.path,
				...(device.thisComputer ? { thisComputer: device.thisComputer } : {}),
			};
		}
		if (presence === "too-old") return { kind: "too-old", label: device.label };
		const answer = await this.connections.sendOpenRequest(device.id, located.path);
		if (answer === "no-answer") return { kind: "no-answer", label: device.label };
		return { kind: "ok", result: answer, label: device.label, path: located.path };
	}

	/** S2, S3, S4: the path is in a root, is a document, and the permission mode lets devices see it. */
	private async locate(inputPath: string): Promise<Located> {
		const rootDirs = this.roots.list().map((rootInfo) => rootInfo.dir);
		let inRoot = resolveRoot(rootDirs, inputPath) !== null;
		if (!inRoot) {
			// Roots are kept as realpaths; the path may reach one through a link.
			const real = await fsp.realpath(inputPath).catch(() => undefined);
			inRoot = real !== undefined && resolveRoot(rootDirs, real) !== null;
		}
		if (!inRoot) return { kind: "not-in-root", path: inputPath };
		const stat = await fsp.stat(inputPath).catch(() => undefined);
		if (!stat?.isFile() || !isDocFile(inputPath))
			return { kind: "not-a-document", path: inputPath };
		const found = await this.docs.locateDocument(inputPath, this.permissions === "restricted");
		if (found.kind === "not-found") return { kind: "hidden", path: inputPath };
		// A document too large to read is still shown: the device says so, as it would on a tap.
		return { kind: "ok", path: found.kind === "ok" ? found.abs : inputPath };
	}

	/** S8–S11: the named paired device, or the one paired device on this computer. */
	private choose(deviceId: string | undefined): Chosen {
		const active = this.auth.list().filter((pairedDevice) => pairedDevice.state === "active");
		const ref = (pairedDevice: (typeof active)[number]) => ({
			id: pairedDevice.id,
			label: pairedDevice.label,
			...(pairedDevice.thisComputer ? { thisComputer: pairedDevice.thisComputer } : {}),
		});
		if (deviceId !== undefined) {
			const named = active.find((pairedDevice) => pairedDevice.id === deviceId);
			return named ? { kind: "ok", device: ref(named) } : { kind: "unknown-device", deviceId };
		}
		const here = active.filter((pairedDevice) => pairedDevice.thisComputer !== undefined);
		if (here.length === 0) return { kind: "no-device" };
		if (here.length > 1) {
			return {
				kind: "several-devices",
				devices: here.map((pairedDevice) => ({ id: pairedDevice.id, label: pairedDevice.label })),
			};
		}
		return { kind: "ok", device: ref(here[0]) };
	}
}
