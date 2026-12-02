import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { z } from "zod";
import { configSchema, DEFAULT_CONFIG, type Config } from "./schema.js";

type RawConfig = Record<string, unknown>;

export type UpdateResult =
	{ kind: "ok" } | { kind: "invalid"; message: string } | { kind: "error"; message: string };

type ConfigListener = (next: Config, previous: Config) => void;

/** What the file held when it was read: its text (null when there is no file) and its parse. */
type Reading =
	| { kind: "ok"; content: string | null; raw: RawConfig; config: Config }
	| { kind: "error"; content: string | null; message: string };

/** Each issue on one line, led by the dotted key it is about, so a person can find it. */
function describeIssues(error: z.ZodError): string {
	return error.issues
		.map((issue) => {
			const key = issue.path.map(String).join(".");
			return key ? `${key}: ${issue.message}` : issue.message;
		})
		.join("; ");
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

function isRecord(value: unknown): value is RawConfig {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * The config: `config.json` in `MDXSERVE_HOME`, read through one schema. It keeps the raw object
 * it read beside the parsed one, and every write changes the raw object, so a key the schema does
 * not know survives and a default is never written. The whole file is valid or it is not: an
 * invalid file leaves the last valid config in place.
 */
export class ConfigService {
	private raw: RawConfig = {};
	private parsed: Config = DEFAULT_CONFIG;
	/** The text the state came from; null while there is no file. */
	private content: string | null = null;
	private listeners: ConfigListener[] = [];

	constructor(readonly file: string) {}

	private readContent(): string | null {
		try {
			return fs.readFileSync(this.file, "utf8");
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
			throw error;
		}
	}

	private parseContent(content: string | null): Reading {
		if (content === null) {
			// A file that existed and is gone was moved or deleted: that is an error, not an empty
			// config, so the roots do not vanish with it.
			if (this.content !== null)
				return { kind: "error", content, message: `${this.file}: the file was deleted` };
			return { kind: "ok", content, raw: {}, config: DEFAULT_CONFIG };
		}
		let raw: unknown;
		try {
			raw = JSON.parse(content);
		} catch (error) {
			return { kind: "error", content, message: `${this.file}: ${errorMessage(error)}` };
		}
		if (!isRecord(raw))
			return { kind: "error", content, message: `${this.file}: expected a JSON object` };
		const parsed = configSchema.safeParse(raw);
		if (!parsed.success)
			return { kind: "error", content, message: `${this.file}: ${describeIssues(parsed.error)}` };
		return { kind: "ok", content, raw, config: parsed.data };
	}

	private read(): Reading {
		let content: string | null;
		try {
			content = this.readContent();
		} catch (error) {
			return { kind: "error", content: null, message: `${this.file}: ${errorMessage(error)}` };
		}
		return this.parseContent(content);
	}

	private apply(reading: Extract<Reading, { kind: "ok" }>): void {
		const previous = this.parsed;
		this.raw = reading.raw;
		this.parsed = reading.config;
		this.content = reading.content;
		if (isDeepStrictEqual(previous, reading.config)) return;
		for (const listener of [...this.listeners]) listener(reading.config, previous);
	}

	/** Read and parse the file; a missing file is `{}`. Never creates it. */
	load(): { kind: "ok" } | { kind: "error"; message: string } {
		const reading = this.read();
		if (reading.kind === "error") return { kind: "error", message: reading.message };
		this.apply(reading);
		return { kind: "ok" };
	}

	/** The last valid config, defaults applied. Call it at each use; never keep the result. */
	current(): Config {
		return this.parsed;
	}

	/** Whether the file itself holds this key (dotted path), for `config list`. */
	isSet(key: string): boolean {
		let node: unknown = this.raw;
		for (const part of key.split(".")) {
			if (!isRecord(node) || !Object.hasOwn(node, part)) return false;
			node = node[part];
		}
		return true;
	}

	/**
	 * Change the raw file: read, apply, validate, write. Creates the file on first write. A file
	 * that changes between the read and the write is read again once; `change` may throw to give
	 * up, which is an `error`.
	 */
	update(change: (raw: RawConfig) => RawConfig): UpdateResult {
		for (let attempt = 0; attempt < 2; attempt++) {
			const reading = this.read();
			if (reading.kind === "error") return { kind: "error", message: reading.message };
			let next: RawConfig;
			try {
				next = change(structuredClone(reading.raw));
			} catch (error) {
				return { kind: "error", message: `${this.file}: ${errorMessage(error)}` };
			}
			const parsed = configSchema.safeParse(next);
			if (!parsed.success) return { kind: "invalid", message: describeIssues(parsed.error) };
			const content = `${JSON.stringify(next, null, 2)}\n`;
			const written = this.write(reading.content, content);
			if (written.kind === "changed") continue;
			if (written.kind === "error") return written;
			this.apply({ kind: "ok", content, raw: next, config: parsed.data });
			return { kind: "ok" };
		}
		return {
			kind: "error",
			message: `${this.file}: the file kept changing while it was being updated; retry`,
		};
	}

	/** Write through a temporary file, and only when the file still holds what was read. */
	private write(
		expected: string | null,
		content: string,
	): { kind: "ok" } | { kind: "changed" } | { kind: "error"; message: string } {
		const temporary = `${this.file}.${randomUUID()}.tmp`;
		try {
			fs.mkdirSync(path.dirname(this.file), { recursive: true });
			fs.writeFileSync(temporary, content, { mode: 0o600 });
			if (this.readContent() !== expected) return { kind: "changed" };
			fs.renameSync(temporary, this.file);
			return { kind: "ok" };
		} catch (error) {
			return { kind: "error", message: `${this.file}: ${errorMessage(error)}` };
		} finally {
			fs.rmSync(temporary, { force: true });
		}
	}

	/**
	 * Poll the file every 250 ms, so an editor's replace-on-save and a delete-and-recreate both
	 * show up; returns a function that stops. An invalid or deleted file keeps the last valid
	 * config and is reported to `onError` once for each content.
	 */
	watch(onError: (message: string) => void): () => void {
		let closed = false;
		let reported: string | null | undefined;
		const check = () => {
			if (closed) return;
			const reading = this.read();
			if (reading.kind === "error") {
				if (reported !== reading.content) onError(reading.message);
				reported = reading.content;
				return;
			}
			reported = undefined;
			if (reading.content !== this.content) this.apply(reading);
		};
		fs.watchFile(this.file, { interval: 250, persistent: false }, check);
		// The poll compares with a first stat it takes asynchronously, so a write that lands
		// before that stat is not a change to it: look now, and once more after the first poll.
		check();
		const settled = setTimeout(check, 500);
		settled.unref();
		return () => {
			closed = true;
			clearTimeout(settled);
			fs.unwatchFile(this.file, check);
		};
	}

	/** Called after the parsed config changes. Returns a function that unsubscribes. */
	onChange(listener: ConfigListener): () => void {
		this.listeners.push(listener);
		return () => {
			this.listeners = this.listeners.filter((registered) => registered !== listener);
		};
	}
}
