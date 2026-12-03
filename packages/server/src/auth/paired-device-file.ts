import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { PairedDevice } from "./paired-devices.js";

/** Where `AuthService` keeps its paired-device list between starts. */
export interface PairedDeviceStore {
	/** The paired devices saved for key `kid`; none when there is no list or it belongs to another key. */
	load(kid: string): PairedDevice[];
	save(kid: string, pairedDevices: readonly PairedDevice[]): void;
	/** Delete key `kid`'s list (key rotation), and no other key's. */
	remove(kid: string): void;
	/** The key ids that have a list saved, whichever key is current. */
	kids(): string[];
}

const time = z.iso.datetime();
const pairedDeviceSchema = z.strictObject({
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
	thisComputer: z
		.strictObject({
			origin: z.string().max(512),
			browser: z.enum(["chrome", "safari", "edge", "firefox"]).optional(),
		})
		.optional(),
});
const pairedDeviceFileSchema = z.strictObject({
	v: z.literal(1),
	keyId: z.string(),
	sessions: z.array(pairedDeviceSchema).max(64),
});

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
	pairedDevice: Record<string, unknown>,
	mapTime: (value: From) => To,
): Record<string, unknown> {
	const converted: Record<string, unknown> = { ...pairedDevice };
	for (const field of TIME_FIELDS) {
		if (pairedDevice[field] !== undefined) converted[field] = mapTime(pairedDevice[field] as From);
	}
	return converted;
}

/**
 * The paired-device lists in `home`, one file per key: `auth-sessions-<kid>.json`, mode 0600, written
 * to a temporary file and renamed. A file that does not parse, or that names another key, is
 * treated as empty (and replaced at the next save). `warn` hears about it.
 */
export function pairedDeviceFileStore(
	home: string,
	warn: (line: string) => void,
): PairedDeviceStore {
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
			const parsed = pairedDeviceFileSchema.safeParse(parsedJson);
			if (!parsed.success || parsed.data.keyId !== kid) {
				warn(
					`mdxserve: ${file} is not a paired-device list of this key; starting with no paired devices`,
				);
				return [];
			}
			return parsed.data.sessions.map(
				(pairedDevice) =>
					convert<string, number>(pairedDevice, toSeconds) as unknown as PairedDevice,
			);
		},
		save(kid, pairedDevices) {
			fs.mkdirSync(home, { recursive: true, mode: 0o700 });
			const file = fileFor(kid);
			const body = pairedDeviceFileSchema.parse({
				v: 1,
				keyId: kid,
				sessions: pairedDevices.map((pairedDevice) =>
					convert<number, string>(pairedDevice as unknown as Record<string, unknown>, toIso),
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
		remove(kid) {
			fs.rmSync(fileFor(kid), { force: true });
		},
		kids() {
			try {
				return fs
					.readdirSync(home)
					.flatMap((name) => /^auth-sessions-(.+)\.json$/.exec(name)?.[1] ?? []);
			} catch {
				return [];
			}
		},
	};
}
