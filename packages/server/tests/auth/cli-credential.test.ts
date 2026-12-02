import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cliCredentialFile } from "../../src/auth/adapters/cli-credential.js";
import { newCliCredential } from "../../src/auth/secrets.js";

let parent: string;
let home: string;

beforeEach(() => {
	parent = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-cli-credential-"));
	home = path.join(parent, "home");
});
afterEach(() => fs.rmSync(parent, { recursive: true, force: true }));

describe.runIf(process.platform !== "win32")("the CLI credential file", () => {
	it("is written 0600 in a 0700 folder, replaced at each start and removed", () => {
		const file = cliCredentialFile(home, { warn: () => {} });
		const first = newCliCredential();
		expect(file.write(first)).toEqual({ kind: "ok" });
		expect(fs.statSync(home).mode & 0o777).toBe(0o700);
		expect(fs.statSync(file.path).mode & 0o777).toBe(0o600);
		expect(file.read()).toEqual({ kind: "ok", secret: first });
		const second = newCliCredential();
		file.write(second);
		expect(file.read()).toEqual({ kind: "ok", secret: second });
		file.remove();
		expect(file.read()).toEqual({ kind: "absent" });
	});

	it("refuses a symbolic link, another user's file, an open file and a malformed one, never quoting it", () => {
		const secret = newCliCredential();
		fs.mkdirSync(home, { mode: 0o700 });
		const target = path.join(parent, "elsewhere");
		fs.writeFileSync(target, secret, { mode: 0o600 });
		const file = cliCredentialFile(home, { warn: () => {} });
		fs.symlinkSync(target, file.path);
		expect(file.read().kind).toBe("unavailable");
		fs.rmSync(file.path);
		file.write(secret);
		expect(cliCredentialFile(home, { uid: (process.getuid?.() ?? 0) + 1 }).read().kind).toBe(
			"unavailable",
		);
		fs.chmodSync(file.path, 0o640);
		const open = file.read();
		expect(open.kind).toBe("unavailable");
		expect(JSON.stringify(open)).not.toContain(secret);
		fs.writeFileSync(file.path, "not-a-secret\n", { mode: 0o600 });
		fs.chmodSync(file.path, 0o600);
		expect(file.read().kind).toBe("unavailable");
	});
});

it("makes 256-bit secrets that differ every time", () => {
	const secrets = new Set(Array.from({ length: 100 }, () => newCliCredential()));
	expect(secrets.size).toBe(100);
	for (const secret of secrets) expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
});
