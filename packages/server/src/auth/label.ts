import type { BrowserKind } from "./paired-devices.js";

/** The most characters a paired-device label keeps. */
const LABEL_MAX = 63;
const CONTROL_CHARACTERS = /\p{Cc}/gu;

/** A label as the paired-device list stores it: no control characters, trimmed, at most 63 characters. */
export function cleanLabel(input: string | undefined): string | undefined {
	if (input === undefined) return undefined;
	const cleaned = [...input.replace(CONTROL_CHARACTERS, " ").trim()].slice(0, LABEL_MAX).join("");
	return cleaned.trim().length > 0 ? cleaned.trim() : undefined;
}

const BROWSERS: ReadonlyArray<[RegExp, string, BrowserKind]> = [
	[/Edg\//, "Edge", "edge"],
	[/Firefox\//, "Firefox", "firefox"],
	[/Chrome\//, "Chrome", "chrome"],
	[/Safari\//, "Safari", "safari"],
];
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
	[/iPhone/, "iPhone"],
	[/iPad/, "iPad"],
	[/Android/, "Android"],
	[/Mac OS X|Macintosh/, "Mac"],
	[/Windows/, "Windows"],
	[/Linux/, "Linux"],
];

/** Which browser a `User-Agent` names, the one `mdxserve open` would start; undefined when none is recognised. */
export function browserKind(userAgent: string | undefined): BrowserKind | undefined {
	const agent = userAgent ?? "";
	return BROWSERS.find(([pattern]) => pattern.test(agent))?.[2];
}

/** "Safari on iPhone", from a browser's `User-Agent`; "Browser" when nothing is recognised. */
export function browserLabel(userAgent: string | undefined): string {
	const agent = userAgent ?? "";
	const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1] ?? "Browser";
	const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1];
	return system ? `${browser} on ${system}` : browser;
}
