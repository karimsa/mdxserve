import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { serveAuthMode } from "../../src/cli/serve-auth.js";

let folder: string;
let file: string;
beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-serve-auth-"));
	file = path.join(folder, "config.json");
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

it("is jwt with no flag and no setting, and writes no file", () => {
	expect(serveAuthMode(undefined, new ConfigService(file))).toEqual({ kind: "ok", auth: "jwt" });
	expect(fs.existsSync(file)).toBe(false);
});

it("uses defaultAuthMode when --auth is absent, and the flag over it", () => {
	fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: "none" }));
	expect(serveAuthMode(undefined, new ConfigService(file))).toEqual({ kind: "ok", auth: "none" });
	expect(serveAuthMode("jwt", new ConfigService(file))).toEqual({ kind: "ok", auth: "jwt" });
});

it("refuses to start on a config that is not valid, naming the key", () => {
	fs.writeFileSync(file, JSON.stringify({ defaultAuthMode: "open" }));
	expect(serveAuthMode("none", new ConfigService(file))).toEqual({
		kind: "error",
		message: expect.stringContaining("defaultAuthMode"),
	});
});
