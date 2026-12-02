import type http from "node:http";
import { Server, type Socket } from "socket.io";
import {
	CLIENT_EVENTS,
	LIVE_UPDATE_PATH,
	SERVER_EVENTS,
	roomRequestSchema,
	type ClientToServerEvents,
	type RoomAck,
	type ServerToClientEvents,
} from "@mdxserve/shared/live-update";
import type { DocsService } from "../docs/service.js";
import type { PermissionMode } from "../servers/bind-host.js";
import type { Caller } from "../auth/service.js";
import { AUTH_TOKEN_SECONDS } from "../auth/policy.js";

export interface LiveUpdateDeps {
	/** Resolves a joined path with the rules `getDocument` applies. */
	docs: Pick<DocsService, "locateDocument">;
	/** Restricted mode applies its path rules to a join, as it does to `getDocument`. */
	permissions: PermissionMode;
	/** Runs on every handshake; false refuses the connection. */
	acceptsPeer: (req: http.IncomingMessage) => Promise<boolean>;
	/**
	 * Auth mode jwt: who a handshake is, from the app's `auth.token` or the browser's cookie.
	 * Only a paired device may connect; the connection is dropped when its auth token expires, and
	 * when `onPairedDeviceEnded` reports its paired device ended (L9). Absent in auth mode `none`.
	 */
	auth?: {
		authenticate: (req: http.IncomingMessage, handshakeToken: unknown) => Promise<Caller>;
		onPairedDeviceEnded: (listener: (pairedDeviceId: string) => void) => () => void;
	};
}

/** The `data` of the `connect_error` a client gets when its handshake has no valid token. */
const UNAUTHORIZED = { code: "unauthorized" } as const;

/** What `start.ts` calls when the watcher or the roots service reports a change. */
export interface LiveUpdates {
	/** Signal the connections that joined the document at this absolute path. */
	docChanged(absPath: string): void;
	/** Signal every connection that a listing may have changed. */
	listingChanged(): void;
	/** Signal every connection that the set of mounted roots changed. */
	rootsChanged(): void;
	/** Drop every connection so clients reconnect later. The http server itself is left to its owner. */
	close(): void;
}

interface SocketData {
	/** Each path this socket joined, mapped to the room it resolved to. */
	joined: Map<string, string>;
	/** Auth mode jwt: the paired device this connection belongs to. */
	pairedDeviceId?: string;
	/** Auth mode jwt: when its auth token expires, in seconds since the epoch. */
	expiresAt?: number;
}

type LiveUpdateSocket = Socket<ClientToServerEvents, ServerToClientEvents, never, SocketData>;

/**
 * The most paths one connection may hold joined at once. A tab holds one
 * (the open document); the cap bounds what a peer of a restricted server can
 * make the server remember.
 * @internal Exported for its tests.
 */
export const MAX_JOINED_PATHS = 16;

/** The room of every connection of one paired device. */
function pairedDeviceRoom(pairedDeviceId: string): string {
	return `paired-device:${pairedDeviceId}`;
}

/** The room for one document, named from its resolved absolute path. */
function documentRoom(absPath: string): string {
	return `doc:${absPath}`;
}

/** An ack callback socket.io handed us, or a no-op when the client sent none. */
function ackOf(value: unknown): (result: RoomAck) => void {
	return typeof value === "function" ? (value as (result: RoomAck) => void) : () => {};
}

/**
 * Attach the live update socket to the server's one http server. Call it
 * after the http server's own `request` listener is registered: engine.io
 * takes over the existing `request` listeners and forwards every request
 * outside `LIVE_UPDATE_PATH` to them.
 *
 * Nothing else upgrades on this http server, so engine.io keeps its default of
 * closing any upgrade outside `LIVE_UPDATE_PATH`.
 */
export function attachLiveUpdates(httpServer: http.Server, deps: LiveUpdateDeps): LiveUpdates {
	const io = new Server<ClientToServerEvents, ServerToClientEvents, never, SocketData>(httpServer, {
		path: LIVE_UPDATE_PATH,
		serveClient: false,
		allowRequest: (req, callback) => {
			deps.acceptsPeer(req).then(
				(accepted) => callback(null, accepted),
				() => callback(null, false),
			);
		},
	});
	const restrictedPaths = deps.permissions === "restricted";
	const { auth } = deps;
	let stopEndedListener: (() => void) | undefined;
	if (auth) {
		// After `allowRequest` (Host and Origin), before the connection exists.
		io.use((socket, next) => {
			const refuse = () => next(Object.assign(new Error("unauthorized"), { data: UNAUTHORIZED }));
			auth.authenticate(socket.request, socket.handshake.auth?.token).then((caller) => {
				if (caller.kind === "unrestricted") return next();
				if (caller.kind !== "paired-device") return refuse();
				socket.data.pairedDeviceId = caller.pairedDeviceId;
				socket.data.expiresAt = caller.expiresAt;
				return next();
			}, refuse);
		});
		stopEndedListener = auth.onPairedDeviceEnded((pairedDeviceId) => {
			io.in(pairedDeviceRoom(pairedDeviceId)).disconnectSockets(true);
		});
	}

	io.on("connection", (socket: LiveUpdateSocket) => {
		socket.data.joined = new Map();
		const { pairedDeviceId, expiresAt } = socket.data;
		if (pairedDeviceId !== undefined && expiresAt !== undefined) {
			void socket.join(pairedDeviceRoom(pairedDeviceId));
			// A connection never outlives its token. Dropping the transport (not a server
			// disconnect) makes the client reconnect, with a fresh token or not at all.
			// At most a token's lifetime, so a clock far ahead cannot overflow the timer.
			const left = Math.min(Math.max(0, expiresAt * 1000 - Date.now()), AUTH_TOKEN_SECONDS * 1000);
			const expiry = setTimeout(() => socket.conn.close(), left);
			socket.on("disconnect", () => clearTimeout(expiry));
		}
		// A join resolves the path asynchronously. Handle one request at a time
		// so a leave sent right after a join cannot be overtaken by it.
		let pending: Promise<void> = Promise.resolve();
		const inOrder =
			(handler: (request: unknown) => Promise<RoomAck>) => (request: unknown, ack: unknown) => {
				const reply = ackOf(ack);
				pending = pending.then(() => handler(request)).then(reply, () => reply({ ok: false }));
			};

		socket.on(
			CLIENT_EVENTS.join,
			inOrder(async (request) => {
				const parsed = roomRequestSchema.safeParse(request);
				if (!parsed.success) return { ok: false };
				const { joined } = socket.data;
				if (!joined.has(parsed.data.path) && joined.size >= MAX_JOINED_PATHS) return { ok: false };
				const located = await deps.docs.locateDocument(parsed.data.path, restrictedPaths);
				if (located.kind !== "ok") return { ok: false };
				const room = documentRoom(located.abs);
				socket.data.joined.set(parsed.data.path, room);
				await socket.join(room);
				return { ok: true };
			}),
		);

		// Leaving is looked up by the path the client joined with, not resolved
		// again: the document may be gone by now, and the room must still close.
		socket.on(
			CLIENT_EVENTS.leave,
			inOrder(async (request) => {
				const parsed = roomRequestSchema.safeParse(request);
				if (!parsed.success) return { ok: false };
				const room = socket.data.joined.get(parsed.data.path);
				socket.data.joined.delete(parsed.data.path);
				const stillJoined = room !== undefined && [...socket.data.joined.values()].includes(room);
				if (room !== undefined && !stillJoined) await socket.leave(room);
				return { ok: true };
			}),
		);
	});

	return {
		docChanged(absPath) {
			io.to(documentRoom(absPath)).emit(SERVER_EVENTS.docChanged);
		},
		listingChanged() {
			io.emit(SERVER_EVENTS.listingChanged);
		},
		rootsChanged() {
			io.emit(SERVER_EVENTS.rootsChanged);
		},
		// Close the transports only. `disconnectSockets` would tell each
		// client the server disconnected it on purpose, and a socket.io client
		// does not reconnect after that; a dropped transport makes it reconnect
		// to the next server on this port, which is the restart case.
		close() {
			stopEndedListener?.();
			io.engine.close();
		},
	};
}
