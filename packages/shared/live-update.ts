import { z } from "zod";

/**
 * The live update channel between the server and a viewer: one socket.io
 * connection per tab. The server's signals carry no payload, so a client that
 * receives one refetches what it holds. The client's events ask to receive,
 * or stop receiving, one document's signal. The one event that carries
 * content is the open request (`OPEN_REQUEST_EVENT`): `mdxserve open` asking
 * one connection to show a document.
 *
 * Both packages/server/src/live-update/ and apps/web/src/live-update.ts import these values, and each
 * side validates what it receives against them.
 */

/** The socket.io path, under the server's own prefix so one proxy rule covers the API and the socket. */
export const LIVE_UPDATE_PATH = "/__mdxserve/socket.io";

/** Server to client. None carries a payload. */
export const SERVER_EVENTS = {
	/** A document the connection joined changed on disk. Sent to that document's room. */
	docChanged: "doc-changed",
	/** A file or folder was added or removed under a mounted root. Sent to every connection. */
	listingChanged: "listing-changed",
	/** The set of mounted roots changed. Sent to every connection. */
	rootsChanged: "roots-changed",
} as const;

/** The arguments a server event arrives with: none. */
export const serverEventArgsSchema = z.tuple([]);

/** Client to server. Each takes a `RoomRequest` and is acknowledged with a `RoomAck`. */
export const CLIENT_EVENTS = {
	join: "join",
	leave: "leave",
} as const;

/** The document to join or leave, in the same form `getDocument` takes its `path`. */
export const roomRequestSchema = z.object({ path: z.string().min(1).max(4096) });

/** `ok` is false when the server refused: a malformed request, or a document the peer could not fetch. */
export const roomAckSchema = z.object({ ok: z.boolean() });

type RoomRequest = z.infer<typeof roomRequestSchema>;
export type RoomAck = z.infer<typeof roomAckSchema>;

/**
 * What a client that handles open requests sends in its handshake's `auth`, beside its token.
 * The server sends an open request only to a connection whose handshake declared it.
 */
export const openRequestsHandshakeSchema = z.object({ openRequests: z.literal(true) });

/** Client to server, no payload and no ack: this tab (or the app) came to the front. */
export const FOCUSED_EVENT = "focused";

/**
 * Server to client: show this document. Unlike `SERVER_EVENTS` it carries a payload, an
 * `OpenRequest`, and the client acknowledges it with an `OpenRequestAck`.
 */
export const OPEN_REQUEST_EVENT = "open-document";

/** The document to show, in the same form `getDocument` takes its `path`. */
export const openRequestSchema = z.object({ path: z.string().min(1).max(4096) });

/** `opened`: the document is on screen. `asked`: the reader has unsaved edits and was asked. */
export const openRequestAckSchema = z.object({ result: z.enum(["opened", "asked"]) });

type OpenRequest = z.infer<typeof openRequestSchema>;
type OpenRequestAck = z.infer<typeof openRequestAckSchema>;

/** socket.io's typed-events map for what the server emits. */
export type ServerToClientEvents = {
	[Name in (typeof SERVER_EVENTS)[keyof typeof SERVER_EVENTS]]: () => void;
} & {
	[OPEN_REQUEST_EVENT]: (request: OpenRequest, ack: (result: OpenRequestAck) => void) => void;
};

/**
 * socket.io's typed-events map for what a client emits. The payload is typed
 * as what a client sends; the server still treats it as unknown until
 * `roomRequestSchema` accepts it.
 */
export type ClientToServerEvents = {
	[Name in (typeof CLIENT_EVENTS)[keyof typeof CLIENT_EVENTS]]: (
		request: RoomRequest,
		ack: (result: RoomAck) => void,
	) => void;
} & {
	[FOCUSED_EVENT]: () => void;
};
