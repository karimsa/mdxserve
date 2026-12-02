import { pairingKindOf } from "@mdxserve/shared/auth-mode";
import { Platform } from "react-native";
import type { SavedServer } from "./store";

/**
 * Whether this phone holds a session with `server`: a server that pairs with a code (`code`,
 * or `jwt` from servers before auth mode `code`) or without one (`open`). A server that needs no
 * pairing, or whose mode this app does not know, has none.
 */
export function holdsSession(server: Pick<SavedServer, "auth">): boolean {
	const kind = pairingKindOf(server.auth);
	return kind === "code" || kind === "open";
}

/** What this device is called in "This iPhone was unpaired from …". */
function deviceKind(): "iPhone" | "iPad" {
	return Platform.OS === "ios" && Platform.isPad ? "iPad" : "iPhone";
}

/** Why an `open` server shows "Unpaired": its pairing with this device ended. */
export function unpairedWords(serverName: string): string {
	return `This ${deviceKind()} was unpaired from ${serverName}`;
}
