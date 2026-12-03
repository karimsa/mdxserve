import { io } from "socket.io-client";
import {
	CLIENT_EVENTS,
	FOCUSED_EVENT,
	LIVE_UPDATE_PATH,
	OPEN_REQUEST_EVENT,
	SERVER_EVENTS,
	openRequestSchema,
	roomAckSchema,
	roomRequestSchema,
	serverEventArgsSchema,
} from "@mdxserve/shared/live-update";
import type { RefreshOutcome } from "./session";

/**
 * Why the open document may be stale: the server said it changed, or this
 * tab could not hear it change (the socket reconnected, or the tab rejoined a
 * document it had left).
 * @internal Exported for its tests.
 */
export type DocChangeCause = "changed" | "stale";

type DocListener = (path: string, cause: DocChangeCause) => void;
type Listener = () => void;

/**
 * What a client does with an open request: show the document (`opened`), or, with unsaved
 * edits, ask the reader first (`asked`). It resolves as soon as it knows which.
 */
type OpenRequestHandler = (path: string) => Promise<"opened" | "asked">;

/**
 * The part of a socket.io client socket this module uses, so tests can pass a fake.
 * @internal Exported for its tests.
 */
export interface LiveUpdateSocket {
	readonly connected: boolean;
	/** The socket's manager, which owns the reconnection backoff. */
	readonly io: {
		reconnectionDelay(ms: number): unknown;
		reconnectionDelayMax(ms: number): unknown;
	};
	on(event: string, listener: (...args: unknown[]) => void): unknown;
	emit(event: string, ...args: unknown[]): unknown;
	/** Connect again; socket.io does not retry a handshake the server's middleware refused. */
	connect(): unknown;
	/** Disconnect for good: no more reconnection attempts. */
	close(): unknown;
}

/**
 * socket.io's own reconnection backoff, used while the server is merely unreachable.
 * @internal Exported for its tests.
 */
export const RETRY_DELAY_MS = 1000;
/** @internal Exported for its tests. */
export const RETRY_DELAY_MAX_MS = 5000;
/**
 * The retry delay once the server has refused this tab's handshake.
 * @internal Exported for its tests.
 */
export const REFUSED_RETRY_DELAY_MS = 60_000;

/**
 * Whether a connection error is the server refusing the handshake (the
 * engine.io handshake answered 403, see `acceptsLiveUpdatePeer`), as opposed
 * to a server that is down or restarting, which answers nothing.
 */
function isRefusedHandshake(error: unknown): boolean {
	return (
		typeof error === "object" &&
		error !== null &&
		(error as { description?: unknown }).description === 403
	);
}

/**
 * Whether a connection error is auth mode `code` or `open` refusing the handshake's token (the server's
 * socket middleware answers `{ code: "unauthorized" }`).
 */
function isUnauthorized(error: unknown): boolean {
	const data =
		typeof error === "object" && error !== null ? (error as { data?: unknown }).data : undefined;
	return (
		typeof data === "object" &&
		data !== null &&
		(data as { code?: unknown }).code === "unauthorized"
	);
}

/** What the live update connection needs from a session in auth mode `code` or `open`. */
export interface LiveUpdateOptions {
	/**
	 * The auth token the app sends in each handshake (a browser sends its cookie instead);
	 * undefined sends none.
	 */
	auth?: () => Promise<string | undefined>;
	/** Called when the server refuses the handshake's token: refresh the session. */
	onUnauthorized?: () => Promise<RefreshOutcome>;
	/**
	 * Whether this tab (or the app) is in front now. Asked on every connect, so a connection
	 * that starts in front tells the server, which sends an open request to the connection
	 * that came to the front last.
	 */
	isFocused?: () => boolean;
}

export interface LiveUpdateClient {
	/** Receive the open document's change signal. Opening another document leaves this one. */
	joinDocument(path: string): void;
	leaveDocument(path: string): void;
	/** Each returns its unsubscribe function. */
	onDocChanged(listener: DocListener): () => void;
	onListingChanged(listener: Listener): () => void;
	onRootsChanged(listener: Listener): () => void;
	/**
	 * Handle the server's open requests. One handler at a time: a second replaces the first.
	 * Returns the function that removes it; with none, an open request goes unanswered.
	 */
	onOpenRequest(handler: OpenRequestHandler): () => void;
	/** Tell the server this tab (or the app) came to the front. */
	reportFocus(): void;
	/** Disconnect and stop reconnecting (the app, when a server is reached at another address). */
	close(): void;
}

function subscribe<Fn>(set: Set<Fn>, listener: Fn): () => void {
	set.add(listener);
	return () => {
		set.delete(listener);
	};
}

/**
 * The live update connection. The server's signals carry no payload, so
 * this module supplies what each one is about: `doc-changed` only reaches
 * the room of the document this tab has open, which is the path its
 * listeners receive. Signals are best-effort, so whenever this tab may have
 * missed one it signals "stale" itself: on every reconnect (for the open
 * document, the listings and the roots), and when it rejoins a document it
 * had left.
 * @internal Exported for its tests.
 */
export function createLiveUpdateClient(
	socket: LiveUpdateSocket,
	options: LiveUpdateOptions = {},
): LiveUpdateClient {
	const docListeners = new Set<DocListener>();
	const listingListeners = new Set<Listener>();
	const rootsListeners = new Set<Listener>();
	let openPath: string | null = null;
	const joinedBefore = new Set<string>();
	let connectedBefore = false;
	let missedSignals = false;
	let openRequestHandler: OpenRequestHandler | null = null;

	function send(event: string, path: string): void {
		if (!socket.connected) return;
		const request = roomRequestSchema.safeParse({ path });
		if (!request.success) return;
		socket.emit(event, request.data, (result: unknown) => {
			const ack = roomAckSchema.safeParse(result);
			if (!ack.success || !ack.data.ok) {
				console.warn(`mdxserve: the server refused to ${event} live updates for ${path}`);
			}
		});
	}

	function notifyDoc(path: string, cause: DocChangeCause): void {
		for (const listener of [...docListeners]) listener(path, cause);
	}

	function onSignal(event: string, listeners: () => void): void {
		socket.on(event, (...args: unknown[]) => {
			if (!serverEventArgsSchema.safeParse(args).success) {
				console.warn(`mdxserve: ignored a malformed ${event} signal`);
				return;
			}
			listeners();
		});
	}

	// A server that is down or restarting is retried at socket.io's usual
	// pace, so a restart is picked up within seconds. A refusal is decided by
	// this tab's Host and Origin, which a retry does not change, so retrying
	// every few seconds only adds load; it can still change if the server is
	// restarted with other permissions or a proxy is fixed, so keep retrying,
	// once a minute, rather than stop and require a reload.
	socket.on("connect_error", (error: unknown) => {
		// The tab is now running without signals, whatever the reason.
		missedSignals = true;
		// The token expired or the session ended. A refresh decides: with a new token,
		// connect again at once; a server that did not answer is tried again later; a refused
		// refresh leaves it to the session (pair again).
		if (isUnauthorized(error) && options.onUnauthorized) {
			void options.onUnauthorized().then((outcome) => {
				if (outcome === "ok") socket.connect();
				else if (outcome === "unreachable") setTimeout(() => socket.connect(), RETRY_DELAY_MAX_MS);
			});
			return;
		}
		if (!isRefusedHandshake(error)) return;
		socket.io.reconnectionDelay(REFUSED_RETRY_DELAY_MS);
		socket.io.reconnectionDelayMax(REFUSED_RETRY_DELAY_MS);
	});

	socket.on("connect", () => {
		socket.io.reconnectionDelay(RETRY_DELAY_MS);
		socket.io.reconnectionDelayMax(RETRY_DELAY_MAX_MS);
		// Stale after any connection that was lost, and after a first connection
		// that only succeeded after failing: the page loaded what it shows before
		// signals were available. A first connection that succeeds at once
		// races only the page's own load, so it refreshes nothing.
		const stale = connectedBefore || missedSignals;
		connectedBefore = true;
		missedSignals = false;
		if (options.isFocused?.()) socket.emit(FOCUSED_EVENT);
		if (openPath !== null) send(CLIENT_EVENTS.join, openPath);
		if (!stale) return;
		if (openPath !== null) notifyDoc(openPath, "stale");
		for (const listener of [...listingListeners]) listener();
		for (const listener of [...rootsListeners]) listener();
	});

	onSignal(SERVER_EVENTS.docChanged, () => {
		if (openPath !== null) notifyDoc(openPath, "changed");
	});
	onSignal(SERVER_EVENTS.listingChanged, () => {
		for (const listener of [...listingListeners]) listener();
	});
	onSignal(SERVER_EVENTS.rootsChanged, () => {
		for (const listener of [...rootsListeners]) listener();
	});

	// An open request the client cannot handle, or that arrives malformed, goes unanswered:
	// the server reports that the device did not answer.
	socket.on(OPEN_REQUEST_EVENT, (payload: unknown, ack: unknown) => {
		const request = openRequestSchema.safeParse(payload);
		if (!request.success || typeof ack !== "function") {
			console.warn("mdxserve: ignored a malformed open request");
			return;
		}
		const handler = openRequestHandler;
		if (handler === null) return;
		handler(request.data.path).then(
			(result) => (ack as (reply: { result: "opened" | "asked" }) => void)({ result }),
			(error: unknown) => console.warn("mdxserve: could not open the requested document", error),
		);
	});

	return {
		joinDocument(path) {
			if (openPath === path) return;
			if (openPath !== null) send(CLIENT_EVENTS.leave, openPath);
			openPath = path;
			send(CLIENT_EVENTS.join, path);
			if (joinedBefore.has(path)) notifyDoc(path, "stale");
			joinedBefore.add(path);
		},
		leaveDocument(path) {
			if (openPath !== path) return;
			openPath = null;
			send(CLIENT_EVENTS.leave, path);
		},
		onDocChanged: (listener) => subscribe(docListeners, listener),
		onListingChanged: (listener) => subscribe(listingListeners, listener),
		onRootsChanged: (listener) => subscribe(rootsListeners, listener),
		onOpenRequest(handler) {
			openRequestHandler = handler;
			return () => {
				if (openRequestHandler === handler) openRequestHandler = null;
			};
		},
		reportFocus() {
			if (socket.connected) socket.emit(FOCUSED_EVENT);
		},
		close() {
			socket.close();
		},
	};
}

/**
 * Open the live update connection to the server at `baseUrl` (an origin, or `""` for the
 * origin the page came from).
 */
export function createLiveUpdates(
	baseUrl: string,
	liveUpdateOptions: LiveUpdateOptions = {},
): LiveUpdateClient {
	const { auth } = liveUpdateOptions;
	// Every handshake says this client handles open requests.
	const capabilities = { openRequests: true } as const;
	const options = {
		// socket.io calls it before every handshake, so a reconnect sends the current token.
		auth: auth
			? (callback: (data: object) => void) => {
					void auth().then(
						(token) => callback(token === undefined ? capabilities : { ...capabilities, token }),
						() => callback(capabilities),
					);
				}
			: capabilities,
		path: LIVE_UPDATE_PATH,
		reconnectionDelay: RETRY_DELAY_MS,
		reconnectionDelayMax: RETRY_DELAY_MAX_MS,
	};
	const socket = baseUrl === "" ? io(options) : io(baseUrl, options);
	return createLiveUpdateClient(socket as unknown as LiveUpdateSocket, liveUpdateOptions);
}
