import * as Device from "expo-device";
import { endSessionAt } from "./end-session";
import { closeLiveUpdates } from "./live-update";
import { redeemCode } from "./pair-with";
import type { PairingSteps } from "./scan-flow";
import { serverSessions } from "./sessions";

/** What this phone calls itself in `mdxserve devices list`, at most 63 characters. */
function deviceName(): string | undefined {
	const name = Device.deviceName ?? Device.modelName ?? undefined;
	return name === undefined || name.trim() === "" ? undefined : name.trim().slice(0, 63);
}

/** The real steps of a pairing, for `completePairing`: the scanner, a link and `pair-open` use them. */
export function pairingSteps(addPaired: PairingSteps["addServer"]): PairingSteps {
	return {
		redeem: (check, origin, code) => redeemCode(check, origin, code, deviceName()),
		saveSession: async (serverId, answer, origin) => {
			// The tokens go to the keychain before the server is saved with their address.
			const undo = await serverSessions.save(serverId, answer, origin);
			// A socket from an earlier pairing was closed for good by the server: start a new one.
			closeLiveUpdates(serverId);
			return undo;
		},
		addServer: addPaired,
		endRemotely: endSessionAt,
	};
}
