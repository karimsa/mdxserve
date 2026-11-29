import type { ServerInfo } from "@mdxserve/shared/server-info";
import { serverBlockPrefix } from "../document/table-storage";
import { removeDeviceKeys } from "../servers/device-storage";
import { sampleServer } from "./controller";
import { SAMPLE_SERVER_ID } from "./identity";

/** What the sample server says about itself, to store when it is added. */
export function sampleServerInfo(): ServerInfo {
	return sampleServer().info();
}

/**
 * Delete what the sample server keeps on this phone, once it is removed: its tables' choices
 * (`serverBlockStorage`'s keys). Nothing of it is in the keychain (S11).
 */
export async function forgetSampleServer(): Promise<void> {
	await removeDeviceKeys(serverBlockPrefix(SAMPLE_SERVER_ID));
}
