import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keyFileStore } from "../../src/auth/adapters/key-file.js";
import { encodeSecret, generateSigningKey } from "../../src/auth/jwt.js";

let home: string;
let parent: string;
const warnings: string[] = [];
const warn = (line: string) => warnings.push(line);
const posix = process.platform !== "win32";

beforeEach(() => {
	parent = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-key-file-"));
	home = path.join(parent, "home");
	warnings.length = 0;
});

afterEach(() => {
	fs.rmSync(parent, { recursive: true, force: true });
});

describe.runIf(posix)("keyFileStore", () => {
	it("saves a 0600 file in a 0700 folder it creates (K4), and loads it", async () => {
		const secret = encodeSecret(generateSigningKey());
		const store = keyFileStore(home, "auth-key", { warn });
		expect(store.location).toBe(path.join(home, "auth-key"));
		expect(await store.save("id", secret)).toEqual({ kind: "ok" });
		expect(fs.statSync(home).mode & 0o777).toBe(0o700);
		expect(fs.statSync(path.join(home, "auth-key")).mode & 0o777).toBe(0o600);
		expect(fs.readFileSync(path.join(home, "auth-key"), "utf8")).toBe(`${secret}\n`);
		expect(await store.load("id")).toEqual({ kind: "ok", secret });
		expect(fs.readdirSync(home)).toEqual(["auth-key"]);
	});

	it("is absent when there is no file, and never overwrites one unless replacing", async () => {
		const store = keyFileStore(home, "auth-key", { warn });
		expect(await store.load("id")).toEqual({ kind: "absent" });
		const first = encodeSecret(generateSigningKey());
		await store.save("id", first);
		expect((await store.save("id", encodeSecret(generateSigningKey()))).kind).toBe("unavailable");
		expect(await store.load("id")).toEqual({ kind: "ok", secret: first });
		const second = encodeSecret(generateSigningKey());
		expect(await store.save("id", second, { replace: true })).toEqual({ kind: "ok" });
		expect(await store.load("id")).toEqual({ kind: "ok", secret: second });
	});

	it("refuses a file other users can read, with both ways out, and does not repair it (K5)", async () => {
		const store = keyFileStore(home, "auth-key", { warn });
		await store.save("id", encodeSecret(generateSigningKey()));
		const file = path.join(home, "auth-key");
		fs.chmodSync(file, 0o644);
		const loaded = await store.load("id");
		expect(loaded).toEqual({
			kind: "unavailable",
			message: [
				`the signing key file ${file} can be read by other users (mode 0644), so it is not used.`,
				`  If nobody else uses this computer:  chmod 600 ${file}`,
				"  To replace the key (every device pairs again):  mdxserve devices rotate-key",
			].join("\n"),
		});
		expect(fs.statSync(file).mode & 0o777).toBe(0o644);
		fs.chmodSync(file, 0o620);
		expect((await store.load("id")).kind).toBe("unavailable");
	});

	it("refuses a symbolic link, even to a good file, and a directory", async () => {
		const target = path.join(parent, "elsewhere");
		fs.writeFileSync(target, encodeSecret(generateSigningKey()), { mode: 0o600 });
		fs.mkdirSync(home, { mode: 0o700 });
		fs.symlinkSync(target, path.join(home, "auth-key"));
		const loaded = await keyFileStore(home, "auth-key", { warn }).load("id");
		expect(loaded.kind).toBe("unavailable");
		if (loaded.kind === "unavailable") expect(loaded.message).toContain("symbolic link");
		fs.rmSync(path.join(home, "auth-key"));
		fs.mkdirSync(path.join(home, "auth-key"));
		expect((await keyFileStore(home, "auth-key", { warn }).load("id")).kind).toBe("unavailable");
	});

	it("refuses a file that belongs to another user", async () => {
		await keyFileStore(home, "auth-key", { warn }).save("id", encodeSecret(generateSigningKey()));
		const loaded = await keyFileStore(home, "auth-key", {
			warn,
			uid: (process.getuid?.() ?? 0) + 1,
		}).load("id");
		expect(loaded.kind).toBe("unavailable");
		if (loaded.kind === "unavailable") expect(loaded.message).toContain("belongs to another user");
	});

	it("closes an open MDXSERVE_HOME to 0700 and says so once", async () => {
		fs.mkdirSync(home, { mode: 0o755 });
		fs.chmodSync(home, 0o755);
		await keyFileStore(home, "auth-key", { warn }).save("id", encodeSecret(generateSigningKey()));
		expect(fs.statSync(home).mode & 0o777).toBe(0o700);
		expect(warnings).toEqual([
			`mdxserve: ${home} could be entered by other users; set it to mode 0700`,
		]);
	});

	it("replaces a symbolic link at the path on save instead of writing through it", async () => {
		const target = path.join(parent, "victim");
		fs.writeFileSync(target, "keep me");
		fs.mkdirSync(home, { mode: 0o700 });
		fs.symlinkSync(target, path.join(home, "auth-key"));
		await keyFileStore(home, "auth-key", { warn }).save("id", encodeSecret(generateSigningKey()), {
			replace: true,
		});
		expect(fs.readFileSync(target, "utf8")).toBe("keep me");
		expect(fs.lstatSync(path.join(home, "auth-key")).isFile()).toBe(true);
	});
});

it("skips the mode and owner checks on Windows", async () => {
	fs.mkdirSync(home, { recursive: true });
	const secret = encodeSecret(generateSigningKey());
	fs.writeFileSync(path.join(home, "auth-key"), secret, { mode: 0o644 });
	if (posix) fs.chmodSync(path.join(home, "auth-key"), 0o644);
	expect(
		await keyFileStore(home, "auth-key", { platform: "win32", warn, uid: 12_345 }).load("id"),
	).toEqual({
		kind: "ok",
		secret,
	});
});
