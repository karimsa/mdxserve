import { router } from "expo-router";
import { useEffect } from "react";
import { Alert } from "react-native";
import { anyUnsavedComment } from "../comments/unsaved";
import { baseName, pathSegments } from "../library/paths";
import { setOpenRequestHandler } from "./live-update";

/** What `mdxserve open` asked this device to do, as the server is told. */
type OpenAnswer = "opened" | "asked";

/** Show the document `path` of server `serverId`, whichever tab or server is showing. */
function showDocument(serverId: string, path: string): void {
	router.push({
		pathname: "/s/[serverId]/doc/[...path]",
		params: { serverId, path: pathSegments(path) },
	});
}

/**
 * Answers an open request from server `serverId`: pushes the document's screen, in the Library
 * tab, so it shows even when the app is on another saved server, Search or Settings. While a
 * comment is being written nothing moves: the reader is asked at once, and the answer is
 * `asked`; Open then shows the document, Not now leaves everything as it is.
 * @internal Exported for its tests.
 */
export function answerOpenRequest(serverId: string, path: string): Promise<OpenAnswer> {
	if (!anyUnsavedComment()) {
		showDocument(serverId, path);
		return Promise.resolve("opened");
	}
	Alert.alert(`Open ${baseName(path)}?`, undefined, [
		{ text: "Not now", style: "cancel" },
		{ text: "Open", onPress: () => showDocument(serverId, path) },
	]);
	return Promise.resolve("asked");
}

/** Installs `answerOpenRequest` for the sockets of every saved server, for as long as the root layout lives. */
export function useOpenRequests(): void {
	useEffect(() => {
		setOpenRequestHandler(answerOpenRequest);
		return () => setOpenRequestHandler(null);
	}, []);
}
