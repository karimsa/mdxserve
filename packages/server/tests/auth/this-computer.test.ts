import { describe, expect, it } from "vitest";
import { thisComputerOf } from "../../src/auth/this-computer.js";
import { browserKind } from "../../src/auth/label.js";

const CHROME_MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const SAFARI_MAC =
	"Mozilla/5.0 (Macintosh; Intel Mac OS X 15_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Safari/605.1.15";

const HERE = {
	remoteAddress: "127.0.0.1",
	host: "localhost:4040",
	origin: "http://localhost:4040",
	userAgent: CHROME_MAC,
	transport: "cookie" as const,
};

describe("thisComputerOf (S5, S6)", () => {
	it("records the origin and the browser for a loopback peer at a loopback Host", () => {
		expect(thisComputerOf(HERE)).toEqual({ origin: "http://localhost:4040", browser: "chrome" });
		expect(
			thisComputerOf({ ...HERE, remoteAddress: "::1", host: "[::1]:4040", origin: undefined }),
		).toEqual({ origin: "http://[::1]:4040", browser: "chrome" });
		expect(
			thisComputerOf({
				...HERE,
				remoteAddress: "::ffff:127.0.0.1",
				host: "127.0.0.1:4040",
				origin: "http://127.0.0.1:4040",
				userAgent: "curl/8",
			}),
		).toEqual({ origin: "http://127.0.0.1:4040" });
	});

	it("is not this computer through a proxy, at another Host, from another peer, or for the app", () => {
		// `tailscale serve` arrives over loopback, at a loopback Host, with X-Forwarded-For.
		expect(thisComputerOf({ ...HERE, forwardedFor: "100.101.4.7" })).toBeUndefined();
		expect(thisComputerOf({ ...HERE, forwardedFor: "" })).toBeUndefined();
		expect(
			thisComputerOf({ ...HERE, host: "mac.local:4040", origin: "http://mac.local:4040" }),
		).toBeUndefined();
		expect(
			thisComputerOf({ ...HERE, host: "192.168.1.10:4040", origin: undefined }),
		).toBeUndefined();
		expect(thisComputerOf({ ...HERE, remoteAddress: "192.168.1.20" })).toBeUndefined();
		expect(thisComputerOf({ ...HERE, remoteAddress: undefined })).toBeUndefined();
		expect(thisComputerOf({ ...HERE, host: undefined })).toBeUndefined();
		expect(thisComputerOf({ ...HERE, origin: "http://evil.example" })).toBeUndefined();
		expect(thisComputerOf({ ...HERE, transport: "body" })).toBeUndefined();
	});
});

describe("browserKind", () => {
	it("names the browser open -a would start", () => {
		expect(browserKind(CHROME_MAC)).toBe("chrome");
		expect(browserKind(SAFARI_MAC)).toBe("safari");
		expect(browserKind(`${CHROME_MAC} Edg/140.0.0.0`)).toBe("edge");
		expect(
			browserKind(
				"Mozilla/5.0 (Macintosh; Intel Mac OS X 15.0; rv:140.0) Gecko/20100101 Firefox/140.0",
			),
		).toBe("firefox");
		expect(browserKind("curl/8")).toBeUndefined();
		expect(browserKind(undefined)).toBeUndefined();
	});
});
