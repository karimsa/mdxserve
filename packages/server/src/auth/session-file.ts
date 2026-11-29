import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { Session } from "./sessions.js";

/** Where `AuthService` keeps its session list between starts. */
export interface SessionStore {
	/** The sessions saved for key `kid`; none when there is no list or it belongs to another key. */
	load(kid: string): Session[];
	save(kid: string, sessions: readonly Session[]): void;
	/** Delete every key's list (key rotation). */
	removeAll(): void;
}

const time = z.iso.datetime();
const sessionSchema = z.strictObject({
	id: z.string().length(16),
	label: z.string().min(1).max(63),
	state: z.enum(["pending", "active"]),
	createdAt: time,
	pairingExpiresAt: time,
	codeHash: z
		.string()
		.regex(/^[A-Za-z0-9_-]{43}$/)
		.optional(),
	redeemedAt: time.optional(),
	redeemedFrom: z.string().max(64).optional(),
	transport: z.enum(["cookie", "body"]).optional(),
	refreshJti: z.string().length(16),
	previousRefreshJti: z.string().length(16).optional(),
	rotatedAt: time.optional(),
	refreshExpiresAt: time,
	lastRefreshAt: time.optional(),
});
const sessionFileSchema = z.strictObject({
	v: z.literal(1),
	keyId: z.string(),
	sessions: z.array(sessionSchema).max(64),
});

const FILE_PATTERN = /^auth-sessions-[A-Za-z0-9_-]{8}\.json$/;
const TIME_FIELDS = [
	"createdAt",
	"pairingExpiresAt",
	"redeemedAt",
	"rotatedAt",
	"refreshExpiresAt",
	"lastRefreshAt",
] as const;

function toIso(seconds: number): string {
	return new Date(seconds * 1000).toISOString();
}

function toSeconds(iso: string): number {
	return Math.floor(Date.parse(iso) / 1000);
}

function convert<From, To>(
	session: Record<string, unknown>,
	mapTime: (value: From) => To,
): Record<string, unknown> {
	const converted: Record<string, unknown> = { ...session };
	for (const field of TIME_FIELDS) {
		if (session[field] !== undefined) converted[field] = mapTime(session[field] as From);
	}
	return converted;
}

/**
 * The session lists in `home`, one file per key: `auth-sessions-<kid>.json`, mode 0600, written
 * to a temporary file and renamed. A file that does not parse, or that names another key, is
 * treated as empty (and replaced at the next save). `warn` hears about it.
 */
export function sessionFileStore(home: string, warn: (line: string) => void): SessionStore {
	const fileFor = (kid: string) => path.join(home, `auth-sessions-${kid}.json`);
	return {
		load(kid) {
			const file = fileFor(kid);
			let content: string;
			try {
				content = fs.readFileSync(file, "utf8");
			} catch (error) {
				if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
					warn(`mdxserve: could not read ${file}; starting with no paired devices`);
				}
				return [];
			}
			let parsedJson: unknown;
			try {
				parsedJson = JSON.parse(content);
			} catch {
				parsedJson = undefined;
			}
			const parsed = sessionFileSchema.safeParse(parsedJson);
			if (!parsed.success || parsed.data.keyId !== kid) {
				warn(
					`mdxserve: ${file} is not a session list of this key; starting with no paired devices`,
				);
				return [];
			}
			return parsed.data.sessions.map(
				(session) => convert<string, number>(session, toSeconds) as unknown as Session,
			);
		},
		save(kid, sessions) {
			fs.mkdirSync(home, { recursive: true, mode: 0o700 });
			const file = fileFor(kid);
			const body = sessionFileSchema.parse({
				v: 1,
				keyId: kid,
				sessions: sessions.map((session) =>
					convert<number, string>(session as unknown as Record<string, unknown>, toIso),
				),
			});
			const temporary = `${file}.${randomUUID()}.tmp`;
			try {
				fs.writeFileSync(temporary, `${JSON.stringify(body, null, 2)}\n`, {
					mode: 0o600,
					flag: "wx",
				});
				fs.renameSync(temporary, file);
			} finally {
				fs.rmSync(temporary, { force: true });
			}
		},
		removeAll() {
			let names: string[];
			try {
				names = fs.readdirSync(home);
			} catch {
				return;
			}
			for (const name of names) {
				if (FILE_PATTERN.test(name)) fs.rmSync(path.join(home, name), { force: true });
			}
		},
	};
}
