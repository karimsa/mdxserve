import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * The two secrets the auth modes hand out that are not tokens: a pairing link's one-time code,
 * and the CLI credential. The server keeps only their SHA-256 and compares in constant time.
 */

/** 16 random bytes (128 bits) as 22 base64url characters: what `/pair?code=` carries. */
export function newPairingCode(): string {
	return randomBytes(16).toString("base64url");
}

/** 32 random bytes as 43 base64url characters: the CLI credential a server start writes. */
export function newCliCredential(): string {
	return randomBytes(32).toString("base64url");
}

/** The SHA-256 of a secret, as base64url: what the server keeps instead of the secret. */
export function hashSecret(secret: string): string {
	return createHash("sha256").update(secret, "utf8").digest("base64url");
}

/** Whether two hashes from `hashSecret` are equal, in constant time. */
export function sameHash(left: string, right: string): boolean {
	const leftBytes = Buffer.from(left, "base64url");
	const rightBytes = Buffer.from(right, "base64url");
	return leftBytes.length === rightBytes.length && timingSafeEqual(leftBytes, rightBytes);
}
