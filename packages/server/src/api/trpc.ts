import type { DiagramsService } from "../diagrams/service.js";
import { initTRPC, TRPCError } from "@trpc/server";
import type { Registry } from "../components/registry.js";
import type { RootInfo } from "../roots/root-info.js";
import type { RootsService } from "../roots/service.js";
import type { DocCache } from "../docs/doc-cache.js";
import type { SearchService } from "../search/service.js";
import type { DocsService } from "../docs/service.js";
import type { ApiSpecsService } from "../api-specs/service.js";
import type { PermissionMode } from "../servers/bind-host.js";
import { isSameOrigin } from "../http/host.js";
import type { ServerInfoService } from "../server-info/service.js";
import type { AuthMode } from "@mdxserve/shared/auth-mode";
import type { AuthService, Caller, IssuedTokens } from "../auth/service.js";
import type { DeviceConnections } from "../open-request/service.js";

/**
 * The browser's session cookies, as the request adapter (`src/http/credentials.ts`) reads and
 * writes them. A procedure never sees a cookie header.
 */
export interface SessionCookies {
	/** The refresh token the browser sent in its refresh cookie, if any. */
	refreshToken(): string | undefined;
	/** Set both cookies for a paired device's tokens. */
	set(tokens: IssuedTokens): void;
	/** Clear both cookies. */
	clear(): void;
}

/**
 * Everything a procedure resolver needs, built fresh per request by
 * `createContext` in `src/http/server.ts`. `registry` always comes from here,
 * never a module-scope `loadRegistry()` — CI runs tests before `yarn build`,
 * so `dist/registry.json` may not exist yet.
 */
export interface ApiContext {
	diagrams?: DiagramsService;
	/** The per-request snapshot of `roots.list()` at the time this request arrived. */
	rootInfos: RootInfo[];
	/** Per-process state, created once in startServer: owns the mutable set of mounted roots. */
	roots: RootsService;
	registry: Registry;
	/** Whether this request came from the same machine (see src/http/server.ts). */
	isLoopback: boolean;
	/** Immutable process policy: a restricted reader with no mutating or local-only RPCs. */
	permissions?: PermissionMode;
	/** Per-process state, created once in startServer. */
	docCache: DocCache;
	/** Per-process state, created once in startServer. */
	search: SearchService;
	/** Per-process state, created once in startServer: it owns the per-file save lock. */
	docs: DocsService;
	/** Per-process state, created once in startServer: it owns the parsed-spec cache and the spec file index. */
	apiSpecs: ApiSpecsService;
	/** The request's `Origin` header, when the caller sent one (browsers do on every POST). */
	origin?: string;
	/** The `Host` header the request arrived on. */
	host?: string;
	/** Per-process state, created once in startServer: what this server is (`getServerInfo`). */
	serverInfo: ServerInfoService;
	/** Who the caller is, decided once per request. */
	caller: Caller;
	/** Per-process state, created once in startServer. */
	auth: AuthService;
	cookies: SessionCookies;
	/** The connection's remote address, recorded when a pairing is redeemed. */
	remoteAddress?: string;
	/** The request's `User-Agent`, which names a paired browser. */
	userAgent?: string;
	/** The request's `X-Forwarded-For`: a proxy on this computer passed it on (`tailscale serve`). */
	forwardedFor?: string;
	/** The live update connections of the paired devices; absent where there is no socket (tests). */
	deviceConnections?: DeviceConnections;
}

/**
 * Who may call a procedure: `paired-device` needs a paired device or the CLI,
 * `open` needs nothing (it is authenticated by its input, or says nothing private), `cli`
 * needs a CLI credential on a same-machine connection.
 * @internal Exported for its tests.
 */
export type ProcedureAccess = "paired-device" | "open" | "cli";

interface ProcedureMeta {
	/** What this method is used for and by whom — shown in docs and tests. */
	description: string;
	access: ProcedureAccess;
	/** For an `open` procedure: why it needs no token. */
	openBecause?: string;
}

/** The 401 an unpaired caller gets, which an older app or a script shows as is (A6). */
export function pairingRequiredMessage(mode: AuthMode): string {
	return mode === "open"
		? "This server needs this device to pair. Open it in a browser, or add it in the app"
		: "This server requires pairing. On its computer run: mdxserve devices pair";
}

// An error answer keeps its message and code and never carries a stack trace: tRPC adds one
// outside production, and its frames name this machine's files to whoever asked, paired or not.
const trpc = initTRPC
	.context<ApiContext>()
	.meta<ProcedureMeta>()
	.create({
		errorFormatter({ shape }) {
			const { stack: _, ...data } = shape.data;
			return { ...shape, data };
		},
	});

export const router = trpc.router;
/** For its tests, and the app's sample server generator, which records procedures' answers. */
export const createCallerFactory = trpc.createCallerFactory;

/** See `isSameOrigin` in src/http/host.ts; the live update socket applies the same rule. */
function isCrossOrigin(ctx: ApiContext): boolean {
	return !isSameOrigin(ctx.origin, ctx.host);
}

// Mutations are write surfaces, and the server may be bound to 0.0.0.0 for
// LAN sharing — a cross-origin page must not be able to reach them. The
// JSON-only body requirement already forces a CORS preflight (which this
// server never answers), so this is belt-and-braces for callers that skip
// preflight rules; queries stay reachable since nothing they return can be
// read cross-origin without CORS headers either.
const rejectCrossOriginMutations = trpc.middleware(({ ctx, type, next }) => {
	if (type === "mutation" && isCrossOrigin(ctx)) {
		throw new TRPCError({ code: "FORBIDDEN", message: "Cross-origin write rejected" });
	}
	return next();
});

const rejectRestrictedMutations = trpc.middleware(({ ctx, type, next }) => {
	if (type === "mutation" && ctx.permissions === "restricted") {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Mutations are disabled in restricted mode",
		});
	}
	return next();
});

// A paired device, or a CLI verb on this machine.
const requirePairedDevice = trpc.middleware(({ ctx, next }) => {
	const { kind } = ctx.caller;
	if (kind !== "paired-device" && kind !== "cli") {
		throw new TRPCError({ code: "UNAUTHORIZED", message: pairingRequiredMessage(ctx.auth.mode) });
	}
	return next();
});

// Pairing and the paired-device list are the operator's, at the computer: a CLI credential, which
// needs the signing key and a same-machine connection (P2).
const requireCli = trpc.middleware(({ ctx, next }) => {
	const { kind } = ctx.caller;
	if (kind === "anonymous") {
		throw new TRPCError({ code: "UNAUTHORIZED", message: pairingRequiredMessage(ctx.auth.mode) });
	}
	if (kind !== "cli") {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "Only mdxserve on the server's computer may do this",
		});
	}
	return next();
});

// Mutating the mounted root set is a same-machine operation, same reasoning
// as the loopback checks in src/http/server.ts: a LAN caller (--host 0.0.0.0)
// must not be able to make this process start reading/watching arbitrary
// directories the operator didn't choose.
export const requireLoopback = trpc.middleware(({ ctx, next }) => {
	if (ctx.permissions === "restricted" || !ctx.isLoopback) {
		throw new TRPCError({
			code: "FORBIDDEN",
			message: "This operation requires a same-machine connection",
		});
	}
	return next();
});

// The only ways to start a procedure: a description is a required argument.
// `t.procedure` itself is deliberately not exported, so a description-less
// procedure doesn't compile. Each one states who may call it.

/** A procedure for a paired device (or the CLI). Every procedure that reads or changes documents. */
export function procedure(description: string) {
	return trpc.procedure
		.meta({ description, access: "paired-device" })
		.use(requirePairedDevice)
		.use(rejectRestrictedMutations)
		.use(rejectCrossOriginMutations);
}

/**
 * A paired device's mutation of its own pairing, which a restricted (read-only) server allows
 * too: `endSession`.
 */
export function pairedDeviceProcedure(description: string) {
	return trpc.procedure
		.meta({ description, access: "paired-device" })
		.use(requirePairedDevice)
		.use(rejectCrossOriginMutations);
}

/** A procedure anyone who can reach the server may call; `because` says why that is safe. */
export function openProcedure(description: string, because: string) {
	return trpc.procedure
		.meta({ description, access: "open", openBecause: because })
		.use(rejectCrossOriginMutations);
}

/** A procedure only `mdxserve` on the server's computer may call (pairing, devices, the key). */
export function cliProcedure(description: string) {
	return trpc.procedure
		.meta({ description, access: "cli" })
		.use(requireCli)
		.use(rejectCrossOriginMutations);
}
