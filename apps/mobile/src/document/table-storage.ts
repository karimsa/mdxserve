import type { BlockStateStorage } from "@mdxserve/ui/block-state/storage";
import type { KeyValueStorage } from "../servers/storage";

/**
 * Where a document's tables keep the reader's sort, filters and display units: the device's own
 * storage, under the table's key (its document path and id) prefixed with the server's id, so the
 * same path on two servers never shares a choice. Nothing here reaches the document or the server.
 */
export function serverBlockStorage(storage: KeyValueStorage, serverId: string): BlockStateStorage {
	const prefix = serverBlockPrefix(serverId);
	return {
		getItem: (key) => storage.getItem(`${prefix}${key}`),
		setItem: (key, value) => storage.setItem(`${prefix}${key}`, value),
	};
}

/** The start of every key `serverBlockStorage` writes for `serverId`. */
export function serverBlockPrefix(serverId: string): string {
	return `mdxserve:server:${JSON.stringify(serverId)}:`;
}
