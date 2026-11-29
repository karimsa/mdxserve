import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
	redeemPairingResultSchema,
	refreshSessionResultSchema,
	tokenStringSchema,
} from "@mdxserve/shared/pairing";
import { cliProcedure, openProcedure, sessionProcedure, type ApiContext } from "../api/trpc.js";
import type { AuthService } from "./service.js";
import { browserLabel } from "./label.js";

const sessionIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16}$/);
const labelSchema = z.string().min(1).max(63);

/** The session list's times are seconds; procedures answer ISO strings. */
const isoTime = z.iso.datetime();
function iso(seconds: number): string;
function iso(seconds: number | undefined): string | undefined;
function iso(seconds: number | undefined): string | undefined {
	return seconds === undefined ? undefined : new Date(seconds * 1000).toISOString();
}

function authOf(ctx: ApiContext): AuthService {
	if (!ctx.auth) {
		throw new TRPCError({
			code: "PRECONDITION_FAILED",
			message: "this server runs with --auth none",
		});
	}
	return ctx.auth;
}

const redeemPairing = openProcedure(
	"Redeems a pairing link's two tokens, once and within 10 minutes of `createPairing`, for a session of the caller's own. A browser asks for cookies; the app asks for the tokens in the body. Used by the web client's /pair page and the app's scanner.",
	"A caller has no credential before it pairs; this is authenticated by the link's two signed tokens, and accepts them once.",
)
	.input(
		z.object({
			authToken: tokenStringSchema,
			refreshToken: tokenStringSchema,
			deviceName: labelSchema.optional(),
			respondWith: z.enum(["cookie", "body"]),
		}),
	)
	.output(redeemPairingResultSchema)
	.mutation(async ({ ctx, input }) => {
		const result = await authOf(ctx).redeem({
			authToken: input.authToken,
			refreshToken: input.refreshToken,
			deviceName:
				input.deviceName ??
				(input.respondWith === "cookie" ? browserLabel(ctx.userAgent) : undefined),
			from: ctx.remoteAddress,
			transport: input.respondWith,
		});
		switch (result.kind) {
			case "invalid":
				throw new TRPCError({ code: "UNAUTHORIZED", message: result.message });
			case "used":
				throw new TRPCError({ code: "CONFLICT", message: result.message });
			case "expired":
				throw new TRPCError({ code: "PRECONDITION_FAILED", message: result.message });
			case "ok": {
				const info = ctx.serverInfo.info().info;
				if (input.respondWith === "cookie") ctx.cookies.set(result);
				return {
					serverId: info.id,
					serverName: info.name,
					authTokenExpiresIn: result.authTokenExpiresIn,
					refreshTokenExpiresIn: result.refreshTokenExpiresIn,
					tokens:
						input.respondWith === "cookie"
							? null
							: { authToken: result.authToken, refreshToken: result.refreshToken },
				};
			}
			default: {
				const exhaustive: never = result;
				throw new Error(`Unhandled redeem result: ${JSON.stringify(exhaustive)}`);
			}
		}
	});

const refreshSession = openProcedure(
	"Returns a new 1 hour auth token for the holder of a session's refresh token, given in the input (the app) or in the refresh cookie (a browser, which gets the new token as a cookie). Used by both clients when their auth token expires.",
	"An expired auth token cannot prove anything; this is authenticated by the refresh token it is given.",
)
	// An object, never absent: a tRPC client sends no body for an absent input, which a POST
	// with an input parser refuses.
	.input(z.object({ refreshToken: tokenStringSchema.optional() }))
	.output(refreshSessionResultSchema)
	.mutation(async ({ ctx, input }) => {
		const auth = authOf(ctx);
		const fromBody = input.refreshToken;
		const token = fromBody ?? ctx.cookies.refreshToken();
		const result = token === undefined ? undefined : await auth.refresh(token);
		if (!result || result.kind !== "ok") {
			if (fromBody === undefined) ctx.cookies.clear();
			throw new TRPCError({
				code: "UNAUTHORIZED",
				message:
					result?.message ??
					"This browser is not paired. Pair again at your computer: mdxserve pair",
			});
		}
		if (fromBody === undefined) ctx.cookies.set(result);
		return {
			authTokenExpiresIn: result.authTokenExpiresIn,
			refreshTokenExpiresIn: result.refreshTokenExpiresIn,
			tokens:
				fromBody === undefined
					? null
					: { authToken: result.authToken, refreshToken: result.refreshToken },
		};
	});

const endSession = sessionProcedure(
	"Ends the caller's own session (\"Unpair this browser\"), after which its tokens are refused, and clears its cookies. Used by the web client's settings and by the app when a server is removed.",
)
	.output(z.object({ ended: z.boolean() }))
	.mutation(({ ctx }) => {
		ctx.cookies.clear();
		if (ctx.caller.kind !== "session" || !ctx.auth) return { ended: false };
		return ctx.auth.end(ctx.caller.sessionId);
	});

const createPairing = cliProcedure(
	"Starts a pairing: a pending session and the two tokens of its link, valid once for 10 minutes. CLI only (`mdxserve pair`), with a CLI token on this machine; no request from another machine can start one.",
)
	.input(z.object({ label: labelSchema.optional() }))
	.output(
		z.object({
			sessionId: sessionIdSchema,
			authToken: tokenStringSchema,
			refreshToken: tokenStringSchema,
			expiresInSeconds: z.number().int().positive(),
		}),
	)
	.mutation(async ({ ctx, input }) => {
		const result = await authOf(ctx).createPairing(input.label);
		if (result.kind === "too-many")
			throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: result.message });
		return {
			sessionId: result.sessionId,
			authToken: result.authToken,
			refreshToken: result.refreshToken,
			expiresInSeconds: result.expiresInSeconds,
		};
	});

const getPairingStatus = cliProcedure(
	"Says whether a pairing is still waiting, was redeemed (and by which device, from which address), expired or ended. CLI only: `mdxserve pair` asks every second.",
)
	.input(z.object({ sessionId: sessionIdSchema }))
	.output(
		z.object({
			state: z.enum(["pending", "paired", "expired", "ended"]),
			label: z.string().optional(),
			redeemedFrom: z.string().optional(),
		}),
	)
	.query(({ ctx, input }) => authOf(ctx).pairingStatus(input.sessionId));

const listSessions = cliProcedure(
	"Lists every paired device and waiting pairing: id, label, times and the address it was redeemed from. No token. CLI only (`mdxserve devices`).",
)
	.output(
		z.object({
			sessions: z.array(
				z.object({
					id: sessionIdSchema,
					label: z.string(),
					state: z.enum(["pending", "active"]),
					createdAt: isoTime,
					redeemedAt: isoTime.optional(),
					redeemedFrom: z.string().optional(),
					lastRefreshAt: isoTime.optional(),
					refreshExpiresAt: isoTime,
				}),
			),
		}),
	)
	.query(({ ctx }) => ({
		sessions: authOf(ctx)
			.list()
			.map((session) => ({
				id: session.id,
				label: session.label,
				state: session.state,
				createdAt: iso(session.createdAt),
				redeemedAt: iso(session.redeemedAt),
				redeemedFrom: session.redeemedFrom,
				lastRefreshAt: iso(session.lastRefreshAt),
				refreshExpiresAt: iso(session.refreshExpiresAt),
			})),
	}));

const revokeSessions = cliProcedure(
	"Ends the named sessions, or every session; their next request is refused and their live update connections are dropped. CLI only (`mdxserve unpair`).",
)
	.input(
		z.union([
			z.object({ ids: z.array(sessionIdSchema).min(1).max(64) }),
			z.object({ all: z.literal(true) }),
		]),
	)
	.output(z.object({ ended: z.array(z.string()) }))
	.mutation(({ ctx, input }) => authOf(ctx).revoke("all" in input ? "all" : new Set(input.ids)));

const rotateSigningKey = cliProcedure(
	"Replaces the server's signing key; every device and browser must pair again. CLI only (`mdxserve auth rotate-key`).",
)
	.output(z.object({ keyId: z.string() }))
	.mutation(async ({ ctx }) => {
		const result = await authOf(ctx).rotateKey();
		if (result.kind !== "ok") {
			throw new TRPCError({
				code: "INTERNAL_SERVER_ERROR",
				message: `the new key could not be kept, so the old one stays: ${result.message}`,
			});
		}
		return { keyId: result.keyId };
	});

export const authController = {
	redeemPairing,
	refreshSession,
	endSession,
	createPairing,
	getPairingStatus,
	listSessions,
	revokeSessions,
	rotateSigningKey,
};
