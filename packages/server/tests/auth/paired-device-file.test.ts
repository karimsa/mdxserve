import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { pairedDeviceFileStore } from "../../src/auth/paired-device-file.js";
import { pairDevice, testAuth } from "../helpers/auth.js";
import { generateSigningKey } from "../../src/auth/jwt.js";

let home: string;
const warnings: string[] = [];

beforeEach(() => {
	home = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-paired-devices-"));
	warnings.length = 0;
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

it("writes a 0600 list per key that a restarted service reads back (R4)", async () => {
	const store = pairedDeviceFileStore(home, (line) => warnings.push(line));
	const key = generateSigningKey();
	const first = testAuth({ key, pairedDevices: store });
	const { redeemed } = await pairDevice(first.auth);
	const file = path.join(home, `auth-sessions-${key.kid}.json`);
	if (process.platform !== "win32") expect(fs.statSync(file).mode & 0o777).toBe(0o600);
	const body = JSON.parse(fs.readFileSync(file, "utf8"));
	expect(body).toMatchObject({ v: 1, keyId: key.kid });
	expect(body.sessions[0].createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
	const second = testAuth({ key, pairedDevices: store, clock: first.clock });
	expect(
		(
			await second.auth.authenticate(
				{ token: redeemed.authToken, via: "cookie" },
				{ sameMachine: false },
			)
		).kind,
	).toBe("paired-device");
	expect(warnings).toEqual([]);
});

it("discards a list that names another key, or does not parse", async () => {
	const store = pairedDeviceFileStore(home, (line) => warnings.push(line));
	const key = generateSigningKey();
	fs.writeFileSync(
		path.join(home, `auth-sessions-${key.kid}.json`),
		JSON.stringify({ v: 1, keyId: "otherkid", sessions: [] }),
	);
	expect(store.load(key.kid)).toEqual([]);
	fs.writeFileSync(path.join(home, `auth-sessions-${key.kid}.json`), "{");
	expect(store.load(key.kid)).toEqual([]);
	expect(warnings).toHaveLength(2);
	expect(store.load("missing1")).toEqual([]);
	expect(warnings).toHaveLength(2);
});

it("removeAll deletes every key's list and nothing else", async () => {
	const store = pairedDeviceFileStore(home, () => {});
	store.save("aaaaaaaa", []);
	store.save("bbbbbbbb", []);
	fs.writeFileSync(path.join(home, "config.json"), "{}");
	store.removeAll();
	expect(fs.readdirSync(home)).toEqual(["config.json"]);
});

it("remove deletes only that key's list, and removeAll every key's", () => {
	const store = pairedDeviceFileStore(home, (line) => warnings.push(line));
	store.save("keyidaaa", []);
	store.save("keyidbbb", []);
	store.remove("keyidaaa");
	expect(fs.readdirSync(home)).toEqual(["auth-sessions-keyidbbb.json"]);
	store.removeAll();
	expect(fs.readdirSync(home)).toEqual([]);
});
