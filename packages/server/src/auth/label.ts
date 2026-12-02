/** The most characters a paired-device label keeps. */
const LABEL_MAX = 63;
const CONTROL_CHARACTERS = /\p{Cc}/gu;

/** A label as the paired-device list stores it: no control characters, trimmed, at most 63 characters. */
export function cleanLabel(input: string | undefined): string | undefined {
	if (input === undefined) return undefined;
	const cleaned = [...input.replace(CONTROL_CHARACTERS, " ").trim()].slice(0, LABEL_MAX).join("");
	return cleaned.trim().length > 0 ? cleaned.trim() : undefined;
}

const BROWSERS: ReadonlyArray<[RegExp, string]> = [
	[/Edg\//, "Edge"],
	[/Firefox\//, "Firefox"],
	[/Chrome\//, "Chrome"],
	[/Safari\//, "Safari"],
];
const SYSTEMS: ReadonlyArray<[RegExp, string]> = [
	[/iPhone/, "iPhone"],
	[/iPad/, "iPad"],
	[/Android/, "Android"],
	[/Mac OS X|Macintosh/, "Mac"],
	[/Windows/, "Windows"],
	[/Linux/, "Linux"],
];

/** "Safari on iPhone", from a browser's `User-Agent`; "Browser" when nothing is recognised. */
export function browserLabel(userAgent: string | undefined): string {
	const agent = userAgent ?? "";
	const browser = BROWSERS.find(([pattern]) => pattern.test(agent))?.[1] ?? "Browser";
	const system = SYSTEMS.find(([pattern]) => pattern.test(agent))?.[1];
	return system ? `${browser} on ${system}` : browser;
}
