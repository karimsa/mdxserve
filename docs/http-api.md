# The HTTP API

Everything the browser UI, and the CLI need
from a running server goes through one [tRPC](https://trpc.io) router, mounted at
`http://127.0.0.1:<port>/__mdxserve/trpc` (the startup banner prints it as `API:`).

Every method has a zod schema on both its input and its output, and a required description.
Each domain module's `controller.ts` in `packages/server/src/` (`roots/`, `listing/`,
`search/`, `validation/`, `docs/`, `trash/`) defines its procedures and schemas;
`packages/server/src/api/router.ts` aggregates them. The browser and the bridge import the router's
`AppRouter` type, so a change to a method's shape fails to compile on every caller.

## Transport rules

| Request                                         | Response                                                                |
| ----------------------------------------------- | ----------------------------------------------------------------------- |
| Query                                           | `GET`                                                                   |
| Mutation                                        | `POST` with a JSON body                                                 |
| `POST` with any other content type              | `415`                                                                   |
| Mutation over `GET`                             | `405`                                                                   |
| Mutation whose `Origin` doesn't match `Host`    | `403` — see [LAN exposure](./remote-access.md#exposing-it-on-a-network) |
| Any mutation in `--permissions restricted` mode | `403`, including calls from loopback or a reverse proxy                 |

The request and response encoding is tRPC's; the reference client is the one the CLI and the
stdio bridge use, in `packages/server/src/servers/`. Reach for that (or any tRPC client pointed at the
`AppRouter` type) before hand-writing requests.

In `--permissions restricted` mode, queries for the reader, tree, search, components, and document source
remain available. The diagram settings (`getDiagramSettings`, `setDiagramSettings`) and every mutation are blocked. The restricted policy is
set at server startup, so a reverse proxy's local upstream connection cannot grant write or
server-side execution privileges.

## Methods

| Method                     | Kind     | Input                                 | What it is used for                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------- | -------- | ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `listRoots`                | query    | (none)                                | Returns every root (name, dir). Used by `mdxserve roots list`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `addRoots`                 | mutation | `{ dirs }`                            | Adds one or more absolute folders as roots of the running server, live — same-machine callers only. Used by `mdxserve roots add`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `removeRoots`              | mutation | `{ dirs }`                            | Removes one or more roots, live — same-machine callers only. Used by `mdxserve roots remove`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `getServerInfo`            | query    | (none)                                | Returns the server's `id` (written once to `config.json`), `name` (`--name`, or the hostname), mdxserve `version`, `permissions`, `mermaidVersion`, `treeSchemaVersion` and `tailnetUrls` (the `https://` origins `tailscale serve` publishes it under). Never a root's name or path. Available in restricted mode and to any caller. Used by the app to identify a server and to check that an address still reaches the same one.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `getFolderListing`         | query    | `{ path }`                            | Lists the entries (subfolders and `.md`/`.mdx` documents, with titles, sizes, and mtimes) of one folder under a root. Used by the folder view and the sidebar when a folder is opened or changes on disk.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `getDocTree`               | query    | `{ path?, maxDepth? }`                | Returns the full listing of every root, or of one folder, up to `maxDepth` levels. Used by the sidebar, `⌘K` search, prev/next navigation, and `mdxserve docs`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `searchDocs`               | query    | `{ query }`                           | Full-text search across the titles, headings, and bodies of every document, ranked, capped at 30 results. Each result carries `targetId`, the id of the innermost section or tab that holds the matching line (or `null`), which the `⌘K` dialog opens the page at. Used by the `⌘K` search dialog and `mdxserve search`; an empty query returns documents in listing order.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `moveDocsToTrash`          | mutation | `{ paths }`                           | Moves the given documents (never folders) to the OS Trash, so they are recoverable. Used by the folder view's multi-select Trash action; returns which paths were trashed and which failed, with a reason each.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `validateDoc`              | mutation | `{ path }`                            | Validates one `.md`/`.mdx` file statically, with the parser that builds the document tree: syntax per section, the document rules, unknown components and props, prop values, ids, mermaid fences that draw charts (`pie`, `xychart-beta`, `quadrantChart`, `sankey-beta` — use `<Chart>` instead), comments and the spec files each `ApiExplorer` names. Returns `ok`, `diagnostics` and `hints`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `getDocument`              | query    | `{ path }`                            | Returns one document parsed into its JSON document tree (`schemaVersion`, `metadata`, `toc`, and block and inline nodes with stable ids) and the `version` token of the bytes it was parsed from. Nothing in it is executable, so it needs no same-machine connection; restricted mode applies the same path rules as `getNodeSource`. `NOT_FOUND` for a path outside the roots, `PAYLOAD_TOO_LARGE` above 2 MiB.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `getApiExplorer`           | query    | `{ path, id }`                        | Returns what the `ApiExplorer` block `id` of document `path` shows: `{ kind: "ok", spec, before, beforeLabel, differences, operations }` with the spec in the format-neutral model (`packages/server/src/api-specs/model.ts`), the before spec's model, the differences and a compatibility verdict per operation (the last four `null` with no before spec, or one that cannot be read); `{ kind: "no-block" }`; or `{ kind: "spec-unavailable", reason, message }`, where `reason` is `invalid-prop` for a block with no valid `interfaceType` (no spec is read) and otherwise says why the spec file cannot be shown. The model carries the block's `interfaceType`, and a before spec gets the spec's. It takes no file path: the server reads only the files the block names, under the `getAsset` rules, inside the document's root. The same errors as `getDocument` for the document itself. Used by the `ApiExplorer` block when it is shown. |
| `getNodeSource`            | query    | `{ path, id }`                        | Returns the source lines of one editable node of the document tree (a section, the content before the first heading, a mermaid diagram, a block builtin, a tab) by its id, with the version token of the file. `NOT_FOUND` for an unknown path or id. Used when the section, diagram or builtin editor opens.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `saveDocNode`              | mutation | `{ path, id, version, markdown }`     | Replaces the lines of node `id` with edited markdown. `CONFLICT` when the file no longer has `version`; `NOT_FOUND` when the id is not in the document; `UNPROCESSABLE_CONTENT` when the result has a validation error the file did not already have (an error that was there before the edit does not block it). The write is atomic. Used by the editors' Save.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `getDocComments`           | query    | `{ path }`                            | Returns the comment threads stored in one document's frontmatter, with `diagnostics` for entries that failed the schema. Available in restricted mode. Used by the comments panel.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `addCommentThread`         | mutation | `{ path, anchor, body }`              | Starts a thread on the anchored text, with one human comment. Returns the document's threads and the new `threadId`. Used by the selection comment button.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `addCommentReply`          | mutation | `{ path, threadId, body }`            | Appends a human comment to a thread. Returns the document's threads. Used by the thread's reply box.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `editComment`              | mutation | `{ path, threadId, messageId, body }` | Changes the text of a human comment and sets its `editedAt`; an agent's comment is `FORBIDDEN`. Returns the document's threads. Used by a comment's Edit action.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `setCommentThreadResolved` | mutation | `{ path, threadId, resolved }`        | Resolves or reopens a whole thread. Returns the document's threads. Used by Resolve and Reopen.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |

Paths are absolute, in the same form as the reader's URLs (`/Users/you/notes/foo.md`).

## Files: `getAsset`

`getAsset` is not a tRPC method, because its result is a file's bytes. It is a plain HTTP
endpoint, `GET /__mdxserve/getAsset?path=<absolute path>`, and it is how a page loads an
image or other non-document file that sits in a root. `path` is required, absolute,
and at most 4096 characters; other query parameters are ignored. `HEAD` works too, and any
other method gets `405`. The query is validated by `getAssetInputSchema` in `packages/server/src/http/asset.ts`.

| Request                                                        | Response                                                    |
| -------------------------------------------------------------- | ----------------------------------------------------------- |
| Missing, empty or relative `path`                              | `400` with the reason                                       |
| `Origin` that does not match `Host`                            | `403`                                                       |
| A path outside every root, a missing file, or a non-file       | `404`                                                       |
| A `.md` or `.mdx` file (read documents with `getDocument`)     | `404`                                                       |
| Anything under `.git`, `.env` files, `.pem` and `.crt` keys    | `404`                                                       |
| A symlink that leaves its root                                 | `404`                                                       |
| `--permissions restricted`: a hidden or `node_modules` segment | `404`                                                       |
| Anything else                                                  | `200` with the bytes, or `304` when `If-None-Match` matches |

A successful response sets these headers:

- `Content-Type`, from the file's extension.
- `Cache-Control: no-cache`, so a browser revalidates and gets a `304` when the file did not change.
- A weak `ETag` and `Last-Modified`.
- `X-Content-Type-Options: nosniff` and `Cross-Origin-Resource-Policy: same-origin`.
- `Content-Security-Policy: sandbox`, for types that can run script in a page (SVG, HTML and XML).

## Who may call what

In both auth modes (`code`, the CLI's default, and `open`), every method needs a credential
except `getServerInfo` and the pairing methods (`redeemPairing`, `refreshSession`): a paired
browser's cookies, a device's `Authorization: Bearer <token>`, or, from the same computer, the
CLI's `Authorization: MdxserveCli <credential>` from `~/.mdxserve/cli-credential`. Without one
the answer is `401` with the message `This server requires pairing. On its computer run:
mdxserve devices pair` (`code`) or `This server needs this device to pair. Open it in a
browser, or add it in the app` (`open`); `getAsset` and the live update socket are refused the
same way.

`redeemPairing` takes a `code` in mode `code` and none in mode `open`, where it pairs the caller
at once: a code sent to an `open` server, or none to a `code` server, is `BAD_REQUEST`; a sixth
codeless redeem from one address within 60 seconds, or a 33rd paired device, is
`TOO_MANY_REQUESTS`. `createPairing` and `getPairingStatus` answer `PRECONDITION_FAILED` in mode
`open`. `getServerInfo().auth` is `code` or `open`; servers before this change sent `jwt` or
`none`.

`addRoots` and `removeRoots` are loopback-only: a caller elsewhere on the LAN gets `FORBIDDEN`.

The comment mutations (`addCommentThread`, `addCommentReply`, `editComment`,
`setCommentThreadResolved`) are open to the same callers as `saveDocNode` and are rejected on
restricted servers. `getDocComments` is a query and works in restricted mode. A comment write
that cannot be applied returns `NOT_FOUND` (document, thread or comment missing),
`UNPROCESSABLE_CONTENT` (the frontmatter is not valid YAML), `PAYLOAD_TOO_LARGE` (the frontmatter
would pass 64 KiB), or `CONFLICT` (the file kept changing during the write).

## Live updates

A browser tab learns that something changed on disk over one [socket.io](https://socket.io)
connection at the path `/__mdxserve/socket.io` (`LIVE_UPDATE_PATH` in `packages/shared/live-update.ts`). It
shares the server's port with the API.

The server sends three signals, none with a payload. Each one means "what you hold may be
stale", and a client refetches through the API when it gets one:

| Signal            | Sent to                                      | When                                                                                                                                                                                                    |
| ----------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doc-changed`     | Connections that joined that document's room | A document's file changed, or a spec file an `ApiExplorer` in it named was changed, added or removed (since its block last loaded); at most once per document per 100 ms. A moved git ref sends nothing |
| `listing-changed` | Every connection                             | A document or folder was added or removed under a root                                                                                                                                                  |
| `roots-changed`   | Every connection                             | A root was added or removed                                                                                                                                                                             |

A client sends `join` and `leave` with `{ path }`, in the form `getDocument` takes, and gets
an acknowledgement of `{ ok: boolean }`. A join is refused (`ok: false`) when the payload is
malformed or when `getDocument` would refuse the same path for the same caller, including the
restricted-mode path rules. Both sides validate what they receive against the zod schemas in
`packages/shared/live-update.ts`.

### Open requests

`mdxserve open` asks one paired device to show a document (`openDocument`, CLI only). Unlike a
signal, an open request carries content:

- A client that handles open requests says so in its handshake's `auth`: `openRequests: true`.
  A connected device none of whose connections said so is refused as too old, without waiting.
- A client sends `focused` (no payload, no ack) when its tab or the app comes to the front.
- The server sends `open-document` with `{ path }`, in the form `getDocument` takes, to one
  connection of the device: the one that sent `focused` last, or, when none did, the one that
  connected last. The client acknowledges `{ result: "opened" | "asked" }` (`asked`: it has
  unsaved edits and asked the reader). The server waits at most 5 seconds.

Signals are best-effort. A client that reconnects rejoins its document and refetches the
document, the listings and the roots, which repairs any signal it missed while disconnected.

The handshake check is the same in both permission modes: `Origin`, when present, must match
`Host`, and `Host` must be one of the server's own addresses (the host check every HTTP request
passes).

A refused handshake gets `403`. The `Host` rule keeps a DNS-rebinding page from listening, and
the `Origin` rule keeps another site's page from listening. The modes differ afterwards: in
restricted mode a join is refused for a document the restricted-mode path rules refuse.

One connection may hold at most 16 joined paths. A further join is refused until it leaves one.
The web client retries at socket.io's usual pace while the server is unreachable, and once
a minute after the server refuses its handshake.
