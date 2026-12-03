import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { authModeFile } from "../../src/auth/auth-mode-file.js";

let home: string;

beforeEach(() => {
	home = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-auth-mode-"));
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

it("reads back the mode it saved, from a 0600 file", () => {
	const record = authModeFile(home);
	expect(record.load()).toBeUndefined();
	expect(record.save("open")).toEqual({ kind: "ok" });
	expect(record.load()).toBe("open");
	expect(record.save("code")).toEqual({ kind: "ok" });
	expect(record.load()).toBe("code");
	if (process.platform !== "win32")
		expect(fs.statSync(path.join(home, "auth-mode")).mode & 0o777).toBe(0o600);
	expect(fs.readdirSync(home)).toEqual(["auth-mode"]);
});

it("counts a file that does not parse, or names another mode, as no record", () => {
	const record = authModeFile(home);
	for (const content of ["", "not json", '{"v":1,"mode":"jwt"}', '{"mode":"code"}', "[]"]) {
		fs.writeFileSync(path.join(home, "auth-mode"), content);
		expect(record.load()).toBeUndefined();
	}
});

it("reports a home it cannot write to", () => {
	const blocker = path.join(home, "file");
	fs.writeFileSync(blocker, "");
	expect(authModeFile(path.join(blocker, "inside")).save("code").kind).toBe("unavailable");
});
