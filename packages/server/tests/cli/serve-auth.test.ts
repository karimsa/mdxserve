import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { parseAuthMode } from "../../src/auth/open.js";
import { serveAuthMode } from "../../src/cli/serve-auth.js";

let folder: string;
let file: string;
beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-serve-auth-"));
	file = path.join(folder, "config.json");
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

it("is code with no flag and no setting, and writes no file", () => {
	expect(serveAuthMode(undefined, new ConfigService(file))).toEqual({ kind: "ok", auth: "code" });
	expect(fs.existsSync(file)).toBe(false);
});

it("uses defaultAuthMode when --auth is absent, and the flag over it", () => {
	fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: "open" }));
	expect(serveAuthMode(undefined, new ConfigService(file))).toEqual({ kind: "ok", auth: "open" });
	expect(serveAuthMode("code", new ConfigService(file))).toEqual({ kind: "ok", auth: "code" });
});

it("starts an open server from defaultAuthMode open, and a code one from code, with no flag", () => {
	for (const mode of ["open", "code"] as const) {
		fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: mode }));
		const resolved = serveAuthMode(undefined, new ConfigService(file));
		expect(resolved).toEqual({ kind: "ok", auth: mode });
		if (resolved.kind === "ok") expect(parseAuthMode(resolved.auth)).toEqual({ kind: "ok", mode });
	}
});

it.each(["none", "jwt"])("refuses a config holding the old mode %s, naming the key", (old) => {
	fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: old }));
	expect(serveAuthMode(undefined, new ConfigService(file))).toEqual({
		kind: "error",
		message: expect.stringContaining("defaultAuthMode"),
	});
});

it("refuses to start on a config that is not valid, naming the key", () => {
	fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: "none" }));
	expect(serveAuthMode("open", new ConfigService(file))).toEqual({
		kind: "error",
		message: expect.stringContaining("defaultAuthMode"),
	});
});
