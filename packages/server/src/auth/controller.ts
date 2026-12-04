import { z } from "zod";
import { TRPCError } from "@trpc/server";
import {
	pairingCodeSchema,
	redeemPairingResultSchema,
	refreshSessionResultSchema,
	tokenStringSchema,
} from "@mdxserve/shared/pairing";
import { cliProcedure, openProcedure, pairedDeviceProcedure } from "../api/trpc.js";
import { notPairedMessage } from "./service.js";
import { browserLabel } from "./label.js";
import { thisComputerOf } from "./this-computer.js";

const pairedDeviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{16}$/);
const labelSchema = z.string().min(1).max(63);

/** The paired-device list's times are seconds; procedures answer ISO strings. */
const isoTime = z.iso.datetime();
function iso(seconds: number): string;
function iso(seconds: number | undefined): string | undefined;
function iso(seconds: number | undefined): string | undefined {
	return seconds === undefined ? undefined : new Date(seconds * 1000).toISOString();
}

const redeemPairing = openProcedure(
	"Pairs the caller as a device of its own: in auth mode `code`, redeems a pairing link's one-time code, once and within 10 minutes of `createPairing`; in mode `open`, sends no code and pairs at once, at most 5 times a minute per address. A browser asks for cookies; the app asks for the tokens in the body. Used by the web client's /pair page and the app's pairing.",
	"A caller has no credential before it pairs; in mode `code` this is authenticated by the link's one-time code, which the server accepts once, and in mode `open` by nothing, which is what the mode means.",
)
	.input(
		z.object({
			code: pairingCodeSchema.optional(),
			deviceName: labelSchema.optional(),
			respondWith: z.enum(["cookie", "body"]),
		}),
	)
	.output(redeemPairingResultSchema)
	.mutation(async ({ ctx, input }) => {
		const result = await ctx.auth.redeem({
			code: input.code,
			deviceName:
				input.deviceName ??
				(input.respondWith === "cookie" ? browserLabel(ctx.userAgent) : undefined),
			from: ctx.remoteAddress,
			transport: input.respondWith,
			thisComputer: thisComputerOf({
				remoteAddress: ctx.remoteAddress,
				host: ctx.host,
				forwardedFor: ctx.forwardedFor,
				origin: ctx.origin,
				userAgent: ctx.userAgent,
				transport: input.respondWith,
			}),
		});
		switch (result.kind) {
			case "invalid":
				throw new TRPCError({ code: "UNAUTHORIZED", message: result.message });
			case "used":
				throw new TRPCError({ code: "CONFLICT", message: result.message });
			case "expired":
				throw new TRPCError({ code: "PRECONDITION_FAILED", message: result.message });
			case "wrong-mode":
				throw new TRPCError({ code: "BAD_REQUEST", message: result.message });
			case "rate-limited":
			case "too-many":
				throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: result.message });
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
	"Returns a new 1 hour auth token and a new 30 day refresh token, which replaces the one presented, for the holder of a paired device's refresh token given in the input (the app) or in the refresh cookie (a browser, which gets both as cookies). Used by both clients when their auth token expires.",
	"An expired auth token cannot prove anything; this is authenticated by the refresh token it is given.",
)
	// An object, never absent: a tRPC client sends no body for an absent input, which a POST
	// with an input parser refuses.
	.input(z.object({ refreshToken: tokenStringSchema.optional() }))
	.output(refreshSessionResultSchema)
	.mutation(async ({ ctx, input }) => {
		const { auth } = ctx;
		const fromBody = input.refreshToken;
		const token = fromBody ?? ctx.cookies.refreshToken();
		const result = token === undefined ? undefined : await auth.refresh(token);
		if (!result || result.kind !== "ok") {
			if (fromBody === undefined) ctx.cookies.clear();
			throw new TRPCError({
				code: "UNAUTHORIZED",
				message: result?.message ?? notPairedMessage(auth.mode),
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

const endSession = pairedDeviceProcedure(
	"Ends the caller's own pairing (\"Unpair this browser\"), after which its tokens are refused, and clears its cookies. Used by the web client's settings and by the app when a server is removed.",
)
	.output(z.object({ ended: z.boolean() }))
	.mutation(({ ctx }) => {
		ctx.cookies.clear();
		if (ctx.caller.kind !== "paired-device") return { ended: false };
		return ctx.auth.end(ctx.caller.pairedDeviceId);
	});

const createPairing = cliProcedure(
	"Starts a pairing in auth mode `code`: a pending pairing and the one-time code of its link, valid once for 10 minutes. Refused in mode `open`. CLI only (`mdxserve devices pair`), with the CLI credential on this machine; no request from another machine can start one.",
)
	.input(z.object({ label: labelSchema.optional() }))
	.output(
		z.object({
			sessionId: pairedDeviceIdSchema,
			code: pairingCodeSchema,
			expiresInSeconds: z.number().int().positive(),
		}),
	)
	.mutation(({ ctx, input }) => {
		const result = ctx.auth.createPairing(input.label);
		if (result.kind === "wrong-mode")
			throw new TRPCError({ code: "PRECONDITION_FAILED", message: result.message });
		if (result.kind === "too-many")
			throw new TRPCError({ code: "TOO_MANY_REQUESTS", message: result.message });
		return {
			sessionId: result.pairedDeviceId,
			code: result.code,
			expiresInSeconds: result.expiresInSeconds,
		};
	});

const getPairingStatus = cliProcedure(
	"Says whether a pairing is still waiting, was redeemed (and by which device, from which address), expired or ended. CLI only: `mdxserve devices pair` asks every second.",
)
	.input(z.object({ sessionId: pairedDeviceIdSchema }))
	.output(
		z.object({
			state: z.enum(["pending", "paired", "expired", "ended"]),
			label: z.string().optional(),
			redeemedFrom: z.string().optional(),
		}),
	)
	.query(({ ctx, input }) => {
		const status = ctx.auth.pairingStatus(input.sessionId);
		if (status.state === "wrong-mode")
			throw new TRPCError({ code: "PRECONDITION_FAILED", message: status.message });
		return status;
	});

const listSessions = cliProcedure(
	"Lists every paired device and waiting pairing: id, label, times, the address it was redeemed from and whether it paired on this computer and whether it is connected now. No token. CLI only (`mdxserve devices list`).",
)
	.output(
		z.object({
			sessions: z.array(
				z.object({
					id: pairedDeviceIdSchema,
					label: z.string(),
					state: z.enum(["pending", "active"]),
					createdAt: isoTime,
					redeemedAt: isoTime.optional(),
					redeemedFrom: z.string().optional(),
					lastRefreshAt: isoTime.optional(),
					refreshExpiresAt: isoTime,
					thisComputer: z.boolean(),
					/** Whether the device holds a live update connection now. */
					connected: z.boolean(),
				}),
			),
		}),
	)
	.query(({ ctx }) => ({
		sessions: ctx.auth.list().map((pairedDevice) => ({
			id: pairedDevice.id,
			label: pairedDevice.label,
			state: pairedDevice.state,
			createdAt: iso(pairedDevice.createdAt),
			redeemedAt: iso(pairedDevice.redeemedAt),
			redeemedFrom: pairedDevice.redeemedFrom,
			lastRefreshAt: iso(pairedDevice.lastRefreshAt),
			refreshExpiresAt: iso(pairedDevice.refreshExpiresAt),
			thisComputer: pairedDevice.thisComputer !== undefined,
			connected: (ctx.deviceConnections?.presence(pairedDevice.id) ?? "none") !== "none",
		})),
	}));

const revokeSessions = cliProcedure(
	"Ends the named paired devices, or every one; their next request is refused and their live update connections are dropped. CLI only (`mdxserve devices unpair`).",
)
	.input(
		z.union([
			z.object({ ids: z.array(pairedDeviceIdSchema).min(1).max(64) }),
			z.object({ all: z.literal(true) }),
		]),
	)
	.output(z.object({ ended: z.array(z.string()) }))
	.mutation(({ ctx, input }) => ctx.auth.revoke("all" in input ? "all" : new Set(input.ids)));

const rotateSigningKey = cliProcedure(
	"Replaces the server's signing key; every device and browser must pair again. CLI only (`mdxserve devices rotate-key`).",
)
	.output(z.object({ keyId: z.string() }))
	.mutation(async ({ ctx }) => {
		const result = await ctx.auth.rotateKey();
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
