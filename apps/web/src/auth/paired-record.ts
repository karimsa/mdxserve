/**
 * What this browser remembers, per server, about having paired: `mdxserve:paired:<serverId>`
 * holds the time of its last pairing. It is why an `open` server's locked page pairs a browser
 * on its own once (no record) and shows "unpaired" afterwards (a record), whatever ended the
 * pairing. Nothing deletes it.
 */

function keyOf(serverId: string): string {
	return `mdxserve:paired:${serverId}`;
}

/** Remember that this browser paired with `serverId` just now. */
export function writePairedRecord(serverId: string): void {
	try {
		localStorage.setItem(keyOf(serverId), new Date().toISOString());
	} catch {
		// No storage: the next locked page pairs on its own again, as for a new browser.
	}
}

/** Whether this browser has ever paired with `serverId`. */
export function hasPairedRecord(serverId: string): boolean {
	try {
		return localStorage.getItem(keyOf(serverId)) !== null;
	} catch {
		return false;
	}
}

/** Where `/pair` returns the reader: `next` when it is a path on this origin, else `/`. */
export function safeNext(search: string): string {
	const next = new URLSearchParams(search).get("next");
	if (next === null || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) {
		return "/";
	}
	return next;
}
