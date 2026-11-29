import type { QueryClient } from "@tanstack/react-query";
import type { ServerInfo } from "@mdxserve/shared/server-info";
import { serverBlockPrefix } from "../document/table-storage";
import { removeDeviceKeys } from "../servers/device-storage";
import { forgetSampleChanges, sampleServer } from "./controller";
import { SAMPLE_SERVER_ID } from "./identity";

/** What the sample server says about itself, to store when it is added. */
export function sampleServerInfo(): ServerInfo {
	return sampleServer().info();
}

/**
 * Undo every change the reader made to the sample (U19): its comments, ticks and deletions, and
 * its tables' choices. Every query of it then starts again from the bundled data.
 */
export async function resetSampleServer(queryClient: QueryClient): Promise<void> {
	await sampleServer().reset();
	await removeDeviceKeys(serverBlockPrefix(SAMPLE_SERVER_ID));
	await queryClient.resetQueries({ queryKey: [SAMPLE_SERVER_ID] });
}

/**
 * Delete what the sample server keeps on this phone, once it is removed (S23): the reader's
 * changes and its tables' choices. Nothing of it is in the keychain (S11).
 */
export async function forgetSampleServer(): Promise<void> {
	await forgetSampleChanges();
	await removeDeviceKeys(serverBlockPrefix(SAMPLE_SERVER_ID));
}
