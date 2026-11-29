import {
	createHash,
	createPrivateKey,
	createPublicKey,
	generateKeyPairSync,
	randomBytes,
	type KeyObject,
} from "node:crypto";
import { errors, jwtVerify, SignJWT } from "jose";
import { z } from "zod";
import { CLI_TOKEN_SECONDS } from "./policy.js";

/**
 * Tokens are compact JWS (RFC 7515) signed with Ed25519 (`EdDSA`, RFC 8037) through `jose`.
 * `verify` accepts one algorithm (`EdDSA`) and one header (`alg` and this key's `kid`, nothing
 * else), requires `iat` and `exp` against the caller's clock with no tolerance, and then holds
 * the claims to the strict schemas below: `use` says which of the three token types it is.
 */

/** A server's signing key: the private key, its public key and the key id derived from it. */
export interface SigningKey {
	readonly privateKey: KeyObject;
	readonly publicKey: KeyObject;
	/** The first 8 characters of the base64url SHA-256 of the public key's SPKI DER. */
	readonly kid: string;
}

/** The one algorithm a token may name. */
const ALGORITHM = "EdDSA";
/** Longer than any token this server signs (about 270 characters); anything longer is refused unread. */
const MAX_TOKEN_LENGTH = 1024;
/** Three base64url segments, nothing else. */
const COMPACT_JWS = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;

const BASE64URL = /^[A-Za-z0-9_-]+$/;
const ID_PATTERN = /^[A-Za-z0-9_-]{16}$/;
const SECRET_PATTERN = /^v1\.([A-Za-z0-9_-]{8})\.([A-Za-z0-9_-]+)$/;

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

function base64url(bytes: Buffer): string {
	return bytes.toString("base64url");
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
	return { privateKey, publicKey, kid: keyIdOf(publicKey) };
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
export async function sign(key: SigningKey, claims: TokenClaims): Promise<string> {
	const { iat, exp, ...rest } = tokenClaimsSchema.parse(claims);
	return new SignJWT(rest)
		.setProtectedHeader({ alg: ALGORITHM, kid: key.kid })
		.setIssuedAt(iat)
		.setExpirationTime(exp)
		.sign(key.privateKey);
}

/**
 * Check `token` against `key` at `now` (seconds). `expired` is only returned for a token whose
 * signature verifies, so it says nothing about a forged token. Nothing about the token is
 * returned or thrown on failure.
 */
export async function verify(key: SigningKey, token: string, now: number): Promise<VerifyResult> {
	// Every segment must be canonical base64url: a decoder that ignores trailing bits would
	// otherwise accept several spellings of one signature.
	if (token.length > MAX_TOKEN_LENGTH || !COMPACT_JWS.test(token)) return { kind: "invalid" };
	if (!token.split(".").every((segment) => decodeSegment(segment) !== undefined))
		return { kind: "invalid" };
	let verified: Awaited<ReturnType<typeof jwtVerify>>;
	try {
		verified = await jwtVerify(token, key.publicKey, {
			algorithms: [ALGORITHM],
			requiredClaims: ["iat", "exp"],
			currentDate: new Date(now * 1000),
			clockTolerance: 0,
		});
	} catch (error) {
		// jose checks `exp` only after the signature, so a JWTExpired token is genuine. It is
		// `expired` only if it is otherwise one of ours: well-formed claims, issued before it expired.
		if (!(error instanceof errors.JWTExpired)) return { kind: "invalid" };
		const claims = tokenClaimsSchema.safeParse(error.payload);
		return claims.success && claims.data.exp > claims.data.iat
			? { kind: "expired" }
			: { kind: "invalid" };
	}
	const header = verified.protectedHeader;
	if (Object.keys(header).sort().join(",") !== "alg,kid" || header.kid !== key.kid) {
		return { kind: "invalid" };
	}
	const claims = tokenClaimsSchema.safeParse(verified.payload);
	if (!claims.success) return { kind: "invalid" };
	const { iat, exp } = claims.data;
	// Both sides use this machine's clock, so a token issued in the future was not issued here.
	if (exp <= iat || iat > now) return { kind: "invalid" };
	if (exp <= now) return { kind: "expired" };
	return { kind: "ok", claims: claims.data };
}

/** A CLI token: proof, for 60 seconds, that the caller can read the signing key. */
export function mintCliToken(key: SigningKey, now: number): Promise<string> {
	return sign(key, { use: "c", iat: now, exp: now + CLI_TOKEN_SECONDS });
}
