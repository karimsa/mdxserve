import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ConfigService } from "../../src/config/service.js";
import { DEFAULT_CONFIG } from "../../src/config/schema.js";

let folder: string;
let file: string;
const stops: (() => void)[] = [];

beforeEach(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-config-"));
	file = path.join(folder, "home", "config.json");
});
afterEach(() => {
	for (const stop of stops.splice(0)) stop();
	fs.rmSync(folder, { recursive: true, force: true });
});

function write(value: unknown): string {
	fs.mkdirSync(path.dirname(file), { recursive: true });
	const content = typeof value === "string" ? value : JSON.stringify(value);
	fs.writeFileSync(file, content);
	return content;
}
const stored = () => JSON.parse(fs.readFileSync(file, "utf8"));

describe("load", () => {
	it("reads a missing file as the default config and never creates it", () => {
		const config = new ConfigService(file);
		expect(config.load()).toEqual({ kind: "ok" });
		expect(config.current()).toEqual(DEFAULT_CONFIG);
		expect(fs.existsSync(file)).toBe(false);
	});

	it("reads a 0.8.1 config unchanged: roots, server id and diagram agent", () => {
		const content = write({
			roots: ["/docs", "~/notes"],
			serverId: "6f1f1d4e-8a2b-4c3d-9e8f-0a1b2c3d4e5f",
			diagrams: { agent: "claude", models: { codex: "gpt-6-luna", claude: "sonnet" } },
		});
		const config = new ConfigService(file);
		expect(config.load()).toEqual({ kind: "ok" });
		expect(config.current()).toMatchObject({
			roots: ["/docs", "~/notes"],
			serverId: "6f1f1d4e-8a2b-4c3d-9e8f-0a1b2c3d4e5f",
			defaultAuthMode: "code",
			updateNotifier: { enabled: true },
			diagrams: { agent: "claude", models: { codex: "gpt-6-luna", claude: "sonnet" } },
		});
		expect(fs.readFileSync(file, "utf8")).toBe(content);
	});

	it.each([
		["{", "JSON"],
		["[]", "expected a JSON object"],
		['{"roots":42}', "roots"],
		['{"serverId":"box"}', "serverId"],
		['{"defaultAuthMode":"none"}', "defaultAuthMode"],
		['{"updateNotifier":{"enabled":"no"}}', "updateNotifier.enabled"],
		['{"diagrams":{"agent":"gemini"}}', "diagrams.agent"],
		['{"diagrams":{"models":{"codex":"--bad"}}}', "diagrams.models.codex"],
	])("refuses %s, naming the problem, and keeps the last valid config", (content, named) => {
		const config = new ConfigService(file);
		write({ defaultAuthMode: "open" });
		expect(config.load()).toEqual({ kind: "ok" });
		write(content);
		const loaded = config.load();
		expect(loaded).toEqual({ kind: "error", message: expect.stringContaining(file) });
		expect(loaded.kind === "error" && loaded.message).toContain(named);
		expect(config.current().defaultAuthMode).toBe("open");
	});

	it("reports a file deleted after it was read as an error, not an empty config", () => {
		write({ roots: ["/docs"] });
		const config = new ConfigService(file);
		config.load();
		fs.unlinkSync(file);
		expect(config.load()).toMatchObject({ kind: "error" });
		expect(config.current().roots).toEqual(["/docs"]);
	});
});

describe("isSet", () => {
	it("tells a key the file holds from a default", () => {
		write({ updateNotifier: { enabled: true }, diagrams: { models: { codex: "x" } } });
		const config = new ConfigService(file);
		config.load();
		expect(config.isSet("updateNotifier.enabled")).toBe(true);
		expect(config.isSet("defaultAuthMode")).toBe(false);
		expect(config.isSet("diagrams.models.codex")).toBe(true);
		expect(config.isSet("diagrams.models.claude")).toBe(false);
		expect(config.isSet("diagrams.agent")).toBe(false);
	});
});

describe("update", () => {
	it("creates the file, mode 0600, with only what was changed", () => {
		const config = new ConfigService(file);
		config.load();
		expect(config.update((raw) => ({ ...raw, defaultAuthMode: "open" }))).toEqual({ kind: "ok" });
		expect(stored()).toEqual({ defaultAuthMode: "open" });
		expect(fs.statSync(file).mode & 0o777).toBe(0o600);
		expect(config.current().defaultAuthMode).toBe("open");
	});

	it("keeps unknown keys, and never writes a value that does not validate", () => {
		write({ roots: [], appearance: { theme: "dark" }, diagrams: { extra: 1 } });
		const config = new ConfigService(file);
		config.load();
		config.update((raw) => ({ ...raw, defaultAuthMode: "open" }));
		expect(stored()).toEqual({
			roots: [],
			appearance: { theme: "dark" },
			diagrams: { extra: 1 },
			defaultAuthMode: "open",
		});
		const before = fs.readFileSync(file, "utf8");
		expect(config.update((raw) => ({ ...raw, defaultAuthMode: "none" }))).toEqual({
			kind: "invalid",
			message: expect.stringContaining("defaultAuthMode"),
		});
		expect(fs.readFileSync(file, "utf8")).toBe(before);
	});

	it("reads the file at each update, so an edit made since the load is kept", () => {
		const config = new ConfigService(file);
		config.load();
		write({ roots: ["/edited"] });
		config.update((raw) => ({ ...raw, defaultAuthMode: "open" }));
		expect(stored()).toEqual({ roots: ["/edited"], defaultAuthMode: "open" });
	});

	it("refuses to overwrite a file that is not valid", () => {
		const content = write("bad");
		const config = new ConfigService(file);
		expect(config.update((raw) => ({ ...raw, defaultAuthMode: "open" })).kind).toBe("error");
		expect(fs.readFileSync(file, "utf8")).toBe(content);
	});

	it("reads again when the file changes underneath it, then gives up after one retry", () => {
		write({ roots: [] });
		const config = new ConfigService(file);
		config.load();
		let calls = 0;
		// The first change edits the file between the read and the write: the update retries
		// and the second pass keeps the edit.
		expect(
			config.update((raw) => {
				calls++;
				if (calls === 1) write({ roots: ["/edited"] });
				return { ...raw, defaultAuthMode: "open" };
			}),
		).toEqual({ kind: "ok" });
		expect(calls).toBe(2);
		expect(stored()).toEqual({ roots: ["/edited"], defaultAuthMode: "open" });

		let edits = 0;
		expect(
			config.update((raw) => {
				write({ roots: [`/edit-${++edits}`] });
				return { ...raw, defaultAuthMode: "code" };
			}),
		).toMatchObject({ kind: "error" });
		expect(edits).toBe(2);
		expect(stored()).toEqual({ roots: ["/edit-2"] });
		expect(fs.readdirSync(path.dirname(file)).filter((name) => name.endsWith(".tmp"))).toEqual([]);
	});

	it("turns a change that throws into an error and writes nothing", () => {
		const config = new ConfigService(file);
		expect(
			config.update(() => {
				throw new Error("changed meanwhile");
			}),
		).toEqual({ kind: "error", message: expect.stringContaining("changed meanwhile") });
		expect(fs.existsSync(file)).toBe(false);
	});

	it("calls the listeners after its own write, without waiting for the poll", () => {
		const config = new ConfigService(file);
		config.load();
		const listener = vi.fn();
		config.onChange(listener);
		config.update((raw) => ({ ...raw, updateNotifier: { enabled: false } }));
		expect(listener).toHaveBeenCalledTimes(1);
		expect(listener.mock.calls[0]![0].updateNotifier.enabled).toBe(false);
		expect(listener.mock.calls[0]![1].updateNotifier.enabled).toBe(true);
	});
});

describe("watch", () => {
	it("applies edits and replacements, calls listeners only on a real change, and reports a bad file once", async () => {
		write({ roots: [] });
		const config = new ConfigService(file);
		config.load();
		const listener = vi.fn();
		const unsubscribe = config.onChange(listener);
		const onError = vi.fn();
		stops.push(config.watch(onError));

		write({ roots: ["/one"] });
		await vi.waitFor(() => expect(config.current().roots).toEqual(["/one"]), { timeout: 3000 });
		expect(listener).toHaveBeenCalledTimes(1);

		// An editor's replace-on-save of the same config in other text: no listener.
		fs.writeFileSync(`${file}.new`, '{ "roots": [ "/one" ] }');
		fs.renameSync(`${file}.new`, file);
		await new Promise((resolve) => setTimeout(resolve, 700));
		expect(listener).toHaveBeenCalledTimes(1);

		// An unknown key is part of the config: a listener hears it.
		write({ roots: ["/one"], other: true });
		await vi.waitFor(() => expect(config.isSet("other")).toBe(true), { timeout: 3000 });
		expect(listener).toHaveBeenCalledTimes(2);

		write("{ broken");
		await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1), { timeout: 3000 });
		await new Promise((resolve) => setTimeout(resolve, 700));
		expect(onError).toHaveBeenCalledTimes(1);
		expect(config.current().roots).toEqual(["/one"]);

		write({ roots: ["/two"], defaultAuthMode: "open" });
		await vi.waitFor(() => expect(config.current().roots).toEqual(["/two"]), { timeout: 3000 });
		expect(listener).toHaveBeenCalledTimes(3);
		unsubscribe();
		write({ roots: ["/three"] });
		await vi.waitFor(() => expect(config.current().roots).toEqual(["/three"]), { timeout: 3000 });
		expect(listener).toHaveBeenCalledTimes(3);
	});

	it("reports a deleted file and keeps the last valid config until it comes back", async () => {
		write({ roots: ["/docs"] });
		const config = new ConfigService(file);
		config.load();
		const onError = vi.fn();
		stops.push(config.watch(onError));
		fs.unlinkSync(file);
		await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(1), { timeout: 3000 });
		expect(onError.mock.calls[0]![0]).toContain("deleted");
		expect(config.current().roots).toEqual(["/docs"]);
		write({ roots: ["/back"] });
		await vi.waitFor(() => expect(config.current().roots).toEqual(["/back"]), { timeout: 3000 });
	});

	it("stops polling when stopped", async () => {
		write({ roots: [] });
		const config = new ConfigService(file);
		config.load();
		const stop = config.watch(vi.fn());
		stop();
		write({ roots: ["/later"] });
		await new Promise((resolve) => setTimeout(resolve, 700));
		expect(config.current().roots).toEqual([]);
	});
});
