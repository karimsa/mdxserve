import { parseAppLink } from "@mdxserve/shared/pairing";
import { holdAppLink } from "../src/servers/app-link";
import { refuseSampleAddress } from "../src/sample-server/identity";

/** The route that shows a held pairing link: no parameters, so the code is never in a route. */
const LINK_ROUTE = "/open-link";

/**
 * Every link the system opens the app with passes here (expo-router's native intent). An
 * `mdxserve://pair` link, which any web page or app can open, is read with the shared parser,
 * held in memory and shown at `/open-link`; a malformed one is held as its refusal. Every other
 * link goes on as it came.
 */
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
	if (!/^mdxserve:\/\/pair(?:[/?#]|$)/i.test(path)) return path;
	holdAppLink(refuseSampleAddress(parseAppLink(path)));
	return LINK_ROUTE;
}
