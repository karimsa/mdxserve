import { afterEach, expect, it, vi } from "vitest";
import { printBanner } from "../../src/http/start.js";

afterEach(() => vi.restoreAllMocks());

it.each([
	["127.0.0.1", "http://127.0.0.1:4040"],
	["127.0.0.2", "http://127.0.0.2:4040"],
	["::1", "http://[::1]:4040"],
	["192.168.1.10", "http://192.168.1.10:4040"],
	["2001:db8::1", "http://[2001:db8::1]:4040"],
	["0.0.0.0", "http://127.0.0.1:4040"],
	["::", "http://127.0.0.1:4040"],
])("advertises reachable local, API and document URLs for %s", (host, baseUrl) => {
	const output: string[] = [];
	vi.spyOn(console, "log").mockImplementation((line: string) => {
		output.push(line);
	});
	printBanner(4040, host, false, [{ name: "docs", dir: "/notes" }], "restricted");
	const banner = output.join("\n");
	expect(banner).toContain(`- Local:    ${baseUrl}`);
	expect(banner).toContain(`- API:      ${baseUrl}/__mdxserve/trpc`);
	expect(banner).toContain("- Permissions: restricted");
	expect(banner).toContain(`- docs: ${baseUrl}/notes/`);
	if (host === "127.0.0.2" || host === "::1") expect(banner).not.toContain("- Network:");
	if (host === "2001:db8::1") expect(banner).toContain(`- Network:  ${baseUrl}`);
});

it("names the auth mode, the paired count and where the key is", () => {
	const output: string[] = [];
	vi.spyOn(console, "log").mockImplementation((line: string) => {
		output.push(line);
	});
	printBanner(4040, "127.0.0.1", false, [], "full", {
		mode: "code",
		paired: 3,
		keyLocation: "macOS keychain",
	});
	const banner = output.join("\n");
	expect(banner).toContain("- Auth:     code (3 paired)");
	expect(banner).toContain("- Key:      macOS keychain");
	expect(banner).toContain("Pair this computer's browser: mdxserve devices pair --open");
	output.length = 0;
	printBanner(4040, "127.0.0.1", false, [], "full");
	expect(output.join("\n")).toContain("- Auth:     open (0 paired)");
	expect(output.join("\n")).not.toContain("mdxserve devices pair");
});
