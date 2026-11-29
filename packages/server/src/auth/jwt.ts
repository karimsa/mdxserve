import {
	createHash,
	createPrivateKey,
	createPublicKey,
	generateKeyPairSync,
	randomBytes,
	sign as signBytes,
	verify as verifyBytes,
	type KeyObject,
} from "node:crypto";
import { z } from "zod";
import { CLI_TOKEN_SECONDS } from "./policy.js";

/**
 * Tokens are compact JWS (RFC 7515) signed with Ed25519 (`EdDSA`, RFC 8037), with one fixed
 * header per key. `verify` compares the header segment with the one string it accepts before it
 * reads anything else, so another algorithm (`none`, `HS256`), another key id or an extra
 * header field is refused without being parsed.
 */

/** A server's signing key: the private key, its public key and the key id derived from it. */
export interface SigningKey {
	readonly privateKey: KeyObject;
	readonly publicKey: KeyObject;
	/** The first 8 characters of the base64url SHA-256 of the public key's SPKI DER. */
	readonly kid: string;
	/** The base64url header segment every token of this key carries. */
	readonly header: string;
}

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const SECRET_PATTERN = /^v1\.([A-Za-z0-9_-]{8})\.([A-Za-z0-9_-]+)$/;
const ED25519_SIGNATURE_BYTES = 64;

const seconds = z.number().int().nonnegative();
const id = z.string().regex(ID_PATTERN);
const generation = z.union([z.literal(0), z.literal(1)]);

/** The claims of an auth token (`use: "a"`). */
const authClaimsSchema = z.strictObject({
	use: z.literal("a"),
	sid: id,
	gen: generation,
	iat: seconds,
	exp: seconds,
});
/** The claims of a refresh token (`use: "r"`). */
const refreshClaimsSchema = z.strictObject({
	use: z.literal("r"),
	sid: id,
	jti: id,
	gen: generation,
	iat: seconds,
	exp: seconds,
});
/** The claims of a CLI token (`use: "c"`): no session. */
const cliClaimsSchema = z.strictObject({ use: z.literal("c"), iat: seconds, exp: seconds });

const tokenClaimsSchema = z.discriminatedUnion("use", [
	authClaimsSchema,
	refreshClaimsSchema,
	cliClaimsSchema,
]);

export type TokenClaims = z.infer<typeof tokenClaimsSchema>;

export type VerifyResult =
	{ kind: "ok"; claims: TokenClaims } | { kind: "invalid" } | { kind: "expired" };

function base64url(bytes: Buffer | string): string {
	return Buffer.from(bytes).toString("base64url");
}

/** Decode a base64url segment, refusing anything that does not re-encode to itself. */
function decodeSegment(segment: string): Buffer | undefined {
	if (!BASE64URL.test(segment)) return undefined;
	const bytes = Buffer.from(segment, "base64url");
	return bytes.toString("base64url") === segment ? bytes : undefined;
}

function keyIdOf(publicKey: KeyObject): string {
	const spki = publicKey.export({ format: "der", type: "spki" });
	return createHash("sha256").update(spki).digest("base64url").slice(0, 8);
}

function signingKeyFrom(privateKey: KeyObject): SigningKey {
	const publicKey = createPublicKey(privateKey);
	const kid = keyIdOf(publicKey);
	return {
		privateKey,
		publicKey,
		kid,
		header: base64url(JSON.stringify({ alg: "EdDSA", kid })),
	};
}

/** A new Ed25519 key pair. */
export function generateSigningKey(): SigningKey {
	return signingKeyFrom(generateKeyPairSync("ed25519").privateKey);
}

/** The string either key store holds: `v1.<kid>.<base64url of the PKCS#8 DER private key>`. */
export function encodeSecret(key: SigningKey): string {
	const der = key.privateKey.export({ format: "der", type: "pkcs8" });
	return `v1.${key.kid}.${base64url(der)}`;
}

/**
 * Read a stored secret. Its key id must be the one its key derives, so a truncated or edited
 * secret is refused. The result never repeats the secret.
 */
export function decodeSecret(
	secret: string,
): { kind: "ok"; key: SigningKey } | { kind: "invalid"; message: string } {
	const match = SECRET_PATTERN.exec(secret.trim());
	const der = match ? decodeSegment(match[2]) : undefined;
	if (!match || !der)
		return { kind: "invalid", message: "the stored signing key is not in the v1 form" };
	let key: SigningKey;
	try {
		const privateKey = createPrivateKey({ key: der, format: "der", type: "pkcs8" });
		if (privateKey.asymmetricKeyType !== "ed25519") {
			return { kind: "invalid", message: "the stored signing key is not an Ed25519 key" };
		}
		key = signingKeyFrom(privateKey);
	} catch {
		return { kind: "invalid", message: "the stored signing key cannot be read" };
	}
	if (key.kid !== match[1]) {
		return { kind: "invalid", message: "the stored signing key does not match its key id" };
	}
	return { kind: "ok", key };
}

/**
 * 12 random bytes as 16 base64url characters: a session id or a refresh token id. Never one
 * that starts with "-", which `mdxserve unpair <id>` would read as an option.
 */
export function randomId(): string {
	for (;;) {
		const candidate = randomBytes(12).toString("base64url");
		if (!candidate.startsWith("-")) return candidate;
	}
}

/** Sign `claims` with `key`. */
export function sign(key: SigningKey, claims: TokenClaims): string {
	const payload = base64url(JSON.stringify(tokenClaimsSchema.parse(claims)));
	const input = `${key.header}.${payload}`;
	const signature = signBytes(null, Buffer.from(input), key.privateKey);
	return `${input}.${base64url(signature)}`;
}

/**
 * Check `token` against `key` at `now` (seconds). `expired` is only returned for a token whose
 * header and signature verify, so it says nothing about a forged token.
 */
export function verify(key: SigningKey, token: string, now: number): VerifyResult {
	const parts = token.split(".");
	if (parts.length !== 3) return { kind: "invalid" };
	const [header, payload, signature] = parts;
	if (header !== key.header) return { kind: "invalid" };
	const payloadBytes = decodeSegment(payload);
	const signatureBytes = decodeSegment(signature);
	if (!payloadBytes || signatureBytes?.length !== ED25519_SIGNATURE_BYTES) {
		return { kind: "invalid" };
	}
	if (!verifyBytes(null, Buffer.from(`${header}.${payload}`), key.publicKey, signatureBytes)) {
		return { kind: "invalid" };
	}
	let parsedJson: unknown;
	try {
		parsedJson = JSON.parse(payloadBytes.toString("utf8"));
	} catch {
		return { kind: "invalid" };
	}
	const claims = tokenClaimsSchema.safeParse(parsedJson);
	if (!claims.success) return { kind: "invalid" };
	const { iat, exp } = claims.data;
	// Both sides use this machine's clock, so a token issued in the future was not issued here.
	if (exp <= iat || iat > now) return { kind: "invalid" };
	if (exp <= now) return { kind: "expired" };
	return { kind: "ok", claims: claims.data };
}

/** A CLI token: proof, for 60 seconds, that the caller can read the signing key. */
export function mintCliToken(key: SigningKey, now: number): string {
	return sign(key, { use: "c", iat: now, exp: now + CLI_TOKEN_SECONDS });
}
