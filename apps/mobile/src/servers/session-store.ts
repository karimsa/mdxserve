import * as SecureStore from "expo-secure-store";
import { z } from "zod";

/**
 * A server's session in the app: its two tokens, when each expires (milliseconds since the
 * epoch, from the server's relative answer and this phone's clock), and whether it was paired
 * over HTTPS, so it is never sent over plain HTTP afterwards (A2).
 */
const pairedSessionSchema = z.object({
	authToken: z.string().min(1).max(512),
	authExpiresAt: z.number().int(),
	refreshToken: z.string().min(1).max(512),
	refreshExpiresAt: z.number().int(),
	pairedOver: z.enum(["https", "http"]),
});

export type PairedSession = z.infer<typeof pairedSessionSchema>;

/**
 * Only while the phone is unlocked, and only on this phone: the item is left out of backups
 * and never moves to another device (A1). Never AsyncStorage.
 */
const OPTIONS: SecureStore.SecureStoreOptions = {
	keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

/** The keychain item of a server's session: `mdxserve.session.<server id>`. */
function itemName(serverId: string): string {
	return `mdxserve.session.${serverId.replace(/[^A-Za-z0-9._-]/g, "")}`;
}

/** Each server's session in the iOS keychain (expo-secure-store, which Expo Go ships). */
export const sessionStore = {
	async get(serverId: string): Promise<PairedSession | null> {
		const stored = await SecureStore.getItemAsync(itemName(serverId), OPTIONS);
		if (stored === null) return null;
		try {
			const parsed = pairedSessionSchema.safeParse(JSON.parse(stored));
			return parsed.success ? parsed.data : null;
		} catch {
			return null;
		}
	},
	set: (serverId: string, session: PairedSession) =>
		SecureStore.setItemAsync(
			itemName(serverId),
			JSON.stringify(pairedSessionSchema.parse(session)),
			OPTIONS,
		),
	remove: (serverId: string) => SecureStore.deleteItemAsync(itemName(serverId), OPTIONS),
};

export type SessionStore = typeof sessionStore;
