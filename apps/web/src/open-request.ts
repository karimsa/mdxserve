import { hasUnsavedInput } from "./stale-build";
import { pushToast } from "./ui/Toast";

type OpenRequestAction = "navigate" | "ask";

/**
 * What to do when the server asks this tab to show a document: show it, unless the page holds
 * unsaved edits, which leaving the page could lose. Then the reader is asked.
 *
 * @internal Exported for its tests.
 */
export function openRequestAction(unsaved: boolean): OpenRequestAction {
	return unsaved ? "ask" : "navigate";
}

/**
 * A document's route as `navigate` takes it: each segment percent-encoded, so a `#` or `%` in a
 * file name stays part of the path. `navigate` decodes it again.
 */
function routeOf(path: string): string {
	return path.split("/").map(encodeURIComponent).join("/");
}

/** The answer to an open request: `opened` when the document is on its way to the screen. */
export async function handleOpenRequest(
	path: string,
	navigate: (target: string) => void,
	page: ParentNode,
): Promise<"opened" | "asked"> {
	if (openRequestAction(hasUnsavedInput(page)) === "navigate") {
		navigate(routeOf(path));
		return "opened";
	}
	const name = path.slice(path.lastIndexOf("/") + 1);
	pushToast({
		tone: "info",
		icon: "file-text",
		text: `Open ${name}?`,
		dedupeKey: `open-request:${path}`,
		duration: Number.POSITIVE_INFINITY,
		action: { label: "Open", onClick: () => navigate(routeOf(path)) },
	});
	return "asked";
}
