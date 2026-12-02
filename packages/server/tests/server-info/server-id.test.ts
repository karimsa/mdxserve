import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { readOrCreateServerId, readServerId } from "../../src/server-info/server-id.js";

let folder: string;
let file: string;

beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-server-id-"));
	file = path.join(folder, "home", "config.json");
});

afterEach(() => {
	fs.rmSync(folder, { recursive: true, force: true });
});

function loaded(): ConfigService {
	const config = new ConfigService(file);
	expect(config.load()).toEqual({ kind: "ok" });
	return config;
}

describe("readOrCreateServerId", () => {
	it("creates a UUID on first start and returns the same one afterwards", () => {
		const first = readOrCreateServerId(loaded());
		expect(first.kind).toBe("ok");
		const id = first.kind === "ok" ? first.id : "";
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
		expect(readOrCreateServerId(loaded())).toEqual({ kind: "ok", id });
		expect(readServerId(loaded())).toBe(id);
		// Only the id: the roots' default is not written.
		expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({ serverId: id });
	});

	it("keeps the roots and every other key in an existing config", () => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const existing = { roots: ["/notes"], diagrams: { agent: "codex" }, unknown: [1] };
		fs.writeFileSync(file, JSON.stringify(existing));
		const result = readOrCreateServerId(loaded());
		expect(result.kind).toBe("ok");
		expect(JSON.parse(fs.readFileSync(file, "utf8"))).toEqual({
			...existing,
			serverId: result.kind === "ok" ? result.id : undefined,
		});
	});

	it("never gets a serverId that is not a UUID: the config does not load", () => {
		fs.mkdirSync(path.dirname(file), { recursive: true });
		const content = JSON.stringify({ roots: [], serverId: "box" });
		fs.writeFileSync(file, content);
		expect(new ConfigService(file).load()).toMatchObject({
			kind: "error",
			message: expect.stringContaining("serverId"),
		});
		expect(fs.readFileSync(file, "utf8")).toBe(content);
	});

	it("has no id to read before the first start", () => {
		expect(readServerId(loaded())).toBeUndefined();
		expect(fs.existsSync(file)).toBe(false);
	});
});
