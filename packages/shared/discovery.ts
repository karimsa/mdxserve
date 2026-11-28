import { z } from "zod";
import { serverInfoSchema } from "./server-info";

/**
 * The local network advert a server publishes and the app browses for. The server builds its
 * TXT record from this schema and the app parses what it finds with it, so the two cannot drift.
 * The record never carries a mounted folder's name or path, nor the version or permissions mode:
 * the app reads those from `getServerInfo` before it shows anything.
 */

/** The DNS-SD service type, without the domain. */
export const BONJOUR_TYPE = "_mdxserve._tcp";

/** The value of the TXT key `v` (`advertTxtSchema.shape.v.value`). An app ignores a record with any other. */
const ADVERT_VERSION = "1";

export const advertTxtSchema = z.object({
	v: z.literal(ADVERT_VERSION),
	/** The server id (`getServerInfo().id`); the app checks the answer against it. */
	id: serverInfoSchema.shape.id,
	/** `http://mdxserve-<id8>.local:<port>`; absent when the server listens only on loopback. */
	lan: z.url().max(128).optional(),
	/** The first `tailscale serve` address that is not a Funnel address, else the first. */
	ts: z.url().max(200).optional(),
});

export type AdvertTxt = z.infer<typeof advertTxtSchema>;

/**
 * The host name label a server advertises itself under, `mdxserve-` and the first eight hex
 * digits of its id. It is stable across DHCP leases and does not collide with the name the
 * computer already answers to.
 */
export function advertHostname(serverId: string): string {
	return `mdxserve-${serverId.replaceAll("-", "").slice(0, 8).toLowerCase()}`;
}
