import { AUTH_MODES } from "@mdxserve/shared/auth-mode";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, expect, it } from "vitest";
import * as fc from "fast-check";
import { ConfigService } from "../../src/config/service.js";
import { DEFAULT_CONFIG, configSchema } from "../../src/config/schema.js";

let folder: string;
let runs = 0;
beforeAll(() => {
	folder = fs.mkdtempSync(path.join(os.tmpdir(), "mdxserve-config-property-"));
});
afterAll(() => fs.rmSync(folder, { recursive: true, force: true }));
const freshFile = () => path.join(folder, `config-${++runs}.json`);

/** Keys the schema does not know, at the top level and inside its objects. */
const unknownKey = fc
	.string({ minLength: 1, maxLength: 12 })
	.filter(
		(key) =>
			![
				"roots",
				"serverId",
				"defaultAuthMode",
				"updateNotifier",
				"diagrams",
				"enabled",
				"agent",
				"models",
				"__proto__",
			].includes(key),
	);
// As JSON writes it: -0 is stored as 0.
const unknownValue = fc
	.jsonValue({ maxDepth: 2 })
	.map((value) => JSON.parse(JSON.stringify(value)) as unknown);

const validConfig = fc.record(
	{
		roots: fc.array(fc.string({ minLength: 1, maxLength: 10 }), { maxLength: 3 }),
		serverId: fc.uuid(),
		defaultAuthMode: fc.constantFrom(...AUTH_MODES),
		updateNotifier: fc.record({ enabled: fc.boolean() }, { requiredKeys: [] }),
		diagrams: fc.record(
			{
				agent: fc.constantFrom("codex", "claude", "disabled", "auto"),
				models: fc.record(
					{ codex: fc.constantFrom("gpt-6-luna", "o9"), claude: fc.constantFrom("haiku", "opus") },
					{ requiredKeys: [] },
				),
			},
			{ requiredKeys: [] },
		),
	},
	{ requiredKeys: [] },
);

/** One change a caller might make: each sets one known setting. */
const change = fc.oneof(
	fc.constantFrom(...AUTH_MODES).map((mode) => (raw: Record<string, unknown>) => ({
		...raw,
		defaultAuthMode: mode,
	})),
	fc.boolean().map((enabled) => (raw: Record<string, unknown>) => ({
		...raw,
		updateNotifier: { ...(raw.updateNotifier as object), enabled },
	})),
	fc
		.array(fc.string({ minLength: 1, maxLength: 8 }), { maxLength: 2 })
		.map((roots) => (raw: Record<string, unknown>) => ({ ...raw, roots })),
);

it("parses {} into the default config", () => {
	expect(configSchema.parse({})).toEqual(DEFAULT_CONFIG);
	expect(DEFAULT_CONFIG).toEqual({
		roots: [],
		defaultAuthMode: "code",
		updateNotifier: { enabled: true },
		diagrams: { models: { codex: "gpt-6-luna", claude: "haiku" } },
	});
});

it("parsing a parsed config changes nothing", () => {
	fc.assert(
		fc.property(validConfig, (value) => {
			const parsed = configSchema.parse(value);
			expect(configSchema.parse(parsed)).toEqual(parsed);
		}),
	);
});

it("unknown keys survive any update", () => {
	fc.assert(
		fc.property(
			validConfig,
			fc.dictionary(unknownKey, unknownValue, { maxKeys: 3 }),
			fc.dictionary(unknownKey, unknownValue, { maxKeys: 2 }),
			fc.array(change, { minLength: 1, maxLength: 4 }),
			(value, topLevel, inDiagrams, changes) => {
				const file = freshFile();
				const diagrams = { ...(value.diagrams ?? {}), ...inDiagrams };
				fs.writeFileSync(file, JSON.stringify({ ...topLevel, ...value, diagrams }));
				const config = new ConfigService(file);
				expect(config.load()).toEqual({ kind: "ok" });
				for (const apply of changes) expect(config.update(apply)).toEqual({ kind: "ok" });
				const stored = JSON.parse(fs.readFileSync(file, "utf8"));
				for (const [key, unknown] of Object.entries(topLevel)) expect(stored[key]).toEqual(unknown);
				for (const [key, unknown] of Object.entries(inDiagrams))
					expect(stored.diagrams[key]).toEqual(unknown);
			},
		),
		{ numRuns: 50 },
	);
});

it("no update writes a default the change did not set", () => {
	fc.assert(
		fc.property(fc.array(change, { minLength: 1, maxLength: 4 }), (changes) => {
			const file = freshFile();
			const config = new ConfigService(file);
			expect(config.load()).toEqual({ kind: "ok" });
			const touched = new Set<string>();
			for (const apply of changes) {
				const before = new Set(Object.keys(JSON.parse(JSON.stringify(apply({})))));
				for (const key of before) touched.add(key);
				expect(config.update(apply)).toEqual({ kind: "ok" });
			}
			const stored = JSON.parse(fs.readFileSync(file, "utf8"));
			// Only the keys some change set are in the file: never `diagrams`, never a model.
			for (const key of Object.keys(stored)) expect(touched).toContain(key);
			expect(stored).not.toHaveProperty("diagrams");
		}),
		{ numRuns: 50 },
	);
});

it("a config that does not validate is never written, and the last valid one stays", () => {
	fc.assert(
		fc.property(
			validConfig,
			fc.constantFrom<[string, unknown]>(
				["defaultAuthMode", "none"],
				["roots", 42],
				["serverId", "box"],
				["updateNotifier", { enabled: "no" }],
			),
			(value, [key, bad]) => {
				const file = freshFile();
				const content = JSON.stringify(value);
				fs.writeFileSync(file, content);
				const config = new ConfigService(file);
				config.load();
				const before = config.current();
				expect(config.update((raw) => ({ ...raw, [key]: bad })).kind).toBe("invalid");
				expect(fs.readFileSync(file, "utf8")).toBe(content);
				expect(config.current()).toEqual(before);
			},
		),
		{ numRuns: 30 },
	);
});
