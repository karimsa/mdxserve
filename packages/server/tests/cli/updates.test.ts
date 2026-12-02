import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { updateCheckAllowed } from "../../src/cli/updates.js";

let folder: string;
let file: string;
beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-updates-"));
	file = path.join(folder, "config.json");
});
afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));

const allowed = (
	overrides: { argv?: string[]; env?: NodeJS.ProcessEnv; terminal?: boolean } = {},
) =>
	updateCheckAllowed({
		argv: overrides.argv ?? ["node", "mdxserve", "status"],
		env: overrides.env ?? {},
		terminal: overrides.terminal ?? true,
		config: new ConfigService(file),
	});

it("runs for a person at a terminal by default", () => {
	expect(allowed()).toBe(true);
});

it("does not run when the setting is off, NO_UPDATE_NOTIFIER is set, or the config is not valid", () => {
	fs.writeFileSync(file, JSON.stringify({ updateNotifier: { enabled: false } }));
	expect(allowed()).toBe(false);
	fs.writeFileSync(file, "{}");
	expect(allowed({ env: { NO_UPDATE_NOTIFIER: "" } })).toBe(false);
	fs.writeFileSync(file, "{ broken");
	expect(allowed()).toBe(false);
});

it("does not run without a terminal or for machine output", () => {
	expect(allowed({ terminal: false })).toBe(false);
	for (const flag of ["--json", "--version", "-V", "--help", "-h"])
		expect(allowed({ argv: ["node", "mdxserve", "status", flag] })).toBe(false);
});
