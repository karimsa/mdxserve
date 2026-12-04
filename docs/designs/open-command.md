# `mdxserve open`: show a document on a paired device

Terms: **Open request**, **Connected**, **This computer**, **Paired device**, **Signal** and
**Live update** in [`GLOSSARY.md`](../../GLOSSARY.md). Status: implemented, not yet merged.

## The problem

An agent or a person at the terminal writes a document and then wants someone to read it. Today
the reader has to go and find it: open the web client or the app, walk the listing and tap the
document. The CLI can't put a document in front of a reader.

The server already knows which paired devices hold a live update connection. Every connection of
a paired device joins the room `paired-device:<id>` (`packages/server/src/live-update/server.ts`).
What's missing is a verb that asks one of those devices to show a document, and a way for the
person at the terminal to tell which paired device is the browser on this computer.

Push notifications, and opening documents on a device that isn't connected (other than a browser
on this computer), are out of scope.

## Requirements

### User requirements

Users: the **operator** (the person or agent running `mdxserve` on the server's computer) and the
**reader** (the person using a paired browser or the app).

| ID  | Requirement                                                                                                                                                                                        | Priority |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| U1  | The operator shall be able to show a document on a connected paired device with one command that names the document's path and the device's id.                                                    | P0       |
| U2  | ~~The operator shall be able to show a document with one command that names only its path when exactly one paired device is on this computer.~~ Removed by [`device-picker.md`](device-picker.md). | P0       |
| U3  | The operator shall see, in `mdxserve devices list`, which paired devices are on this computer.                                                                                                     | P0       |
| U4  | The operator shall get a refusal naming `mdxserve roots add` when the path is in no root.                                                                                                          | P0       |
| U5  | The operator shall get a refusal when the path is not an existing document.                                                                                                                        | P0       |
| U6  | The operator shall get a refusal when the server's permission mode hides the document from clients.                                                                                                | P0       |
| U7  | The operator shall get a refusal naming the device when a paired device that is not on this computer is not connected.                                                                             | P0       |
| U8  | The operator shall see, within 6 seconds of running the command, whether the device showed the document, asked the reader, did not answer, or is too old to open documents.                        | P0       |
| U9  | The reader shall see the document within 2 seconds of the operator's command, on a connected device with no unsaved edits.                                                                         | P0       |
| U10 | The reader with unsaved edits shall be asked whether to open the document, and shall lose no edits.                                                                                                | P0       |
| U11 | The reader using the app shall see the document even when the app is showing another saved server or Settings.                                                                                     | P1       |
| U12 | The operator shall be able to show a document in a browser on this computer that is paired but not connected.                                                                                      | P1       |
| U13 | Only the one tab of a connected browser that the reader focused most recently shall show the document.                                                                                             | P1       |

### System requirements

| ID  | Requirement                                                                                                                                                                                                         | Traces to |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| S1  | The CLI shall resolve `<path>` against its working directory and follow symlinks before sending it.                                                                                                                 | U1        |
| S2  | The server shall refuse an open request whose path is in no mounted root.                                                                                                                                           | U4        |
| S3  | The server shall refuse an open request whose path is not an existing `.md` or `.mdx` file.                                                                                                                         | U5        |
| S4  | The server shall refuse an open request for a document `locateDocument` refuses under the server's permission mode.                                                                                                 | U6        |
| S5  | The server shall record, when a pairing is redeemed, whether it was redeemed on this computer: a loopback peer, a loopback `Host` and no `X-Forwarded-For` header.                                                  | U3        |
| S6  | The server shall record, for a pairing redeemed on this computer, the origin it was redeemed at and the browser its `User-Agent` names.                                                                             | U12       |
| S7  | `devices list` shall show a `THIS COMPUTER` column, and `--json` shall carry `thisComputer: boolean` for each paired device.                                                                                        | U3        |
| S8  | ~~Without `--device-id`, the server shall choose the one paired device on this computer, connected or not.~~ Removed by [`device-picker.md`](device-picker.md).                                                     | U2        |
| S9  | ~~Without `--device-id`, the server shall refuse when no paired device is on this computer, and the message shall name `mdxserve devices pair`.~~ Removed by [`device-picker.md`](device-picker.md).                | U2        |
| S10 | ~~Without `--device-id`, the server shall refuse when more than one paired device is on this computer, and the refusal shall list their ids and labels.~~ Removed by [`device-picker.md`](device-picker.md).        | U2        |
| S11 | `--device-id` shall accept only the exact 16-character id of a paired device.                                                                                                                                       | U1        |
| S12 | A live update client shall declare, in its handshake, that it handles open requests.                                                                                                                                | U8        |
| S13 | The server shall refuse an open request to a connected device none of whose connections declared they handle open requests, without waiting.                                                                        | U8        |
| S14 | The server shall send the open request to one connection: the one whose tab reported focus last, or, when none reported focus, the one that connected last.                                                         | U13       |
| S15 | The server shall wait at most 5 seconds for the device's answer.                                                                                                                                                    | U8        |
| S16 | The device shall answer `opened` when it showed the document and `asked` when it asked the reader.                                                                                                                  | U8, U10   |
| S17 | When the chosen device is on this computer and not connected, the CLI shall open its recorded origin's URL for the document in its recorded browser, and in the default browser when that browser is not installed. | U12       |
| S18 | When the chosen device is not on this computer and not connected, the CLI shall exit 1 with `<label> is not connected`.                                                                                             | U7        |
| S19 | Every refusal shall exit 1. `--json` shall print the outcome as one JSON object.                                                                                                                                    | U8        |

### Descoped

- Push notifications, and waking a device that isn't connected.
- Opening folders (listings) and assets.
- Matching `--device-id` by label or by an id prefix.
- Pairing a new browser from `open` when this computer has none: the operator runs
  `mdxserve devices pair --open`.
- Choosing among several paired devices on this computer by focus or by connection.

## Solution

### Overview

```mermaid
sequenceDiagram
    participant C as mdxserve open
    participant S as Server
    participant D as Device (tab or app)
    C->>S: openDocument { path, deviceId? } (CLI credential)
    S->>S: root? document? permission mode? which device?
    alt connected, handles open requests
        S->>D: open-document { path } (one connection)
        D-->>S: ack { result: opened | asked }
        S-->>C: { kind: delivered, result, label }
    else connected, too old
        S-->>C: { kind: too-old, label }
    else not connected, on this computer
        S-->>C: { kind: not-connected, label, thisComputer: { url, browser } }
        C->>C: open -a <browser> <url>
    else not connected, elsewhere
        S-->>C: { kind: not-connected, label }
    end
```

### Data model

`PairedDevice` (`packages/server/src/auth/paired-devices.ts`) gains one optional field, set at
redeem and never changed:

```ts
/** Present when the pairing was redeemed on this computer (S5). */
thisComputer?: {
	/** The origin the browser paired at, e.g. `http://localhost:4242`; its cookie is for that origin only. */
	origin: string;
	/** From the `User-Agent`: the app `open -a` starts. Absent when not recognised. */
	browser?: "chrome" | "safari" | "edge" | "firefox";
};
```

The app never redeems on this computer, so the field only ever describes a browser. Devices paired
before this change have no field: they show as not on this computer until paired again.

`listSessions` output gains `thisComputer: boolean`.

### Live update protocol (`packages/shared/live-update.ts`)

- Handshake `auth` gains `openRequests: true` (S12). The server stores it on `socket.data`.
- Client to server: `focused` (no payload, no ack). The web client sends it on `focus` and on
  `visibilitychange` to visible; the app sends it when it comes to the foreground. The server stores
  `focusedAt` on `socket.data` (S14).
- Server to client: `OPEN_REQUEST_EVENT = "open-document"`, payload `{ path }` in the form
  `getDocument` takes, acked with `{ result: "opened" | "asked" }`. It sits outside
  `SERVER_EVENTS`, whose events carry no payload by definition.

`LiveUpdates` (`live-update/server.ts`) gains a port the service uses:

```ts
interface DeviceConnections {
	/** `none`, or whether any connection of the device declared open requests. */
	presence(pairedDeviceId: string): "none" | "too-old" | "ready";
	/** Emit to the chosen connection (S14) with a 5 s ack timeout (S15). */
	sendOpenRequest(pairedDeviceId: string, path: string): Promise<"opened" | "asked" | "no-answer">;
}
```

### Server

A new domain module `packages/server/src/open-request/`:

- `service.ts`: `OpenRequestService`, constructed per request with `RootsService`, `DocsService`,
  `AuthService`, the `DeviceConnections` port and the permission mode. `open({ path, deviceId })`
  returns a union: `ok` (`opened` / `asked`), `not-in-root`, `not-a-document`, `hidden`,
  `no-device`, `unknown-device`, `several-devices` (with their ids and labels), `too-old`,
  `no-answer`, `not-connected` (with `thisComputer` when set).
- `controller.ts`: `openDocument`, a `cliProcedure` mutation. It maps each refusal to its outcome
  kind, not to a `TRPCError`, so the CLI can word every case. It also builds the URL for
  `not-connected` on this computer from the device's recorded origin.

`auth/controller.ts` `redeemPairing` passes `thisComputer` facts into `ctx.auth.redeem`, from
`ctx.isLoopback`, `ctx.host` and the `X-Forwarded-For` header (S5). `auth/label.ts` gains
`browserKind(userAgent)` next to `browserLabel`.

### CLI

`packages/server/src/cli/open.ts`: `open <path> [--device-id <id>] [--json]`, under
`HELP_GROUPS.documents`. It resolves and checks the path's syntax locally (S1, S11), calls
`openDocument`, and for `not-connected` with `thisComputer` runs `open -a` through the process
runner (S17). The app names it maps to are `Google Chrome`, `Safari`, `Microsoft Edge` and
`Firefox`. It never prints a token: the URL carries only the document's route.

Messages:

| Outcome                      | Output                                                                    |
| ---------------------------- | ------------------------------------------------------------------------- |
| opened                       | `Opened plan.md on Chrome on Mac`                                         |
| asked                        | `Asked Chrome on Mac to open plan.md (it has unsaved edits)`              |
| not-in-root                  | `/x/plan.md is in no root; add its folder with: mdxserve roots add <dir>` |
| not-a-document               | `/x/plan.png is not a document (.md or .mdx)`                             |
| hidden                       | `the server does not show /x/.notes/plan.md to devices`                   |
| no-device                    | removed by `device-picker.md` (`open` asks for `--device-id`)             |
| several-devices              | removed by `device-picker.md` (`device-id-required` refusal)              |
| unknown-device               | `no paired device <id> (see mdxserve devices list)`                       |
| too-old                      | `Chrome on Mac is connected but too old to open documents; update it`     |
| no-answer                    | `Chrome on Mac did not answer`                                            |
| not-connected, elsewhere     | `iPhone is not connected`                                                 |
| not-connected, this computer | `Opened plan.md in Google Chrome` (or `in your default browser`)          |

### Clients

- `@mdxserve/client/live-update`: `createLiveUpdates` sends `openRequests: true` and `focused`,
  and exposes `onOpenRequest(handler: (path) => Promise<"opened" | "asked">)`.
- Web client: navigates to the document's route, or, with unsaved edits, shows a non-blocking
  "Open _plan.md_?" banner and answers `asked` at once.
- App: switches to the server whose socket received it, then pushes the document screen, with the
  same unsaved-edits rule for a comment being drafted.

### Tests

- `tests/open-request/service.test.ts` and `service.property.test.ts`: every refusal, device
  choice (S8–S10), and that a refused request never reaches `sendOpenRequest`.
- `tests/open-request/controller.test.ts`: CLI-only, and the outcome mapping.
- `tests/live-update/`: capability, focus choice, the 5 s timeout, one connection receives it.
- `tests/auth/`: `thisComputer` set only for loopback peer + loopback `Host` + no
  `X-Forwarded-For`; `devices list` column and JSON.
- `tests/cli/open.test.ts`: messages and exit codes, `open -a` fallback.
- Web and app component tests: navigate, banner on unsaved edits, the app switching server.

### Considerations

- A browser that reaches the server at `127.0.0.1` and one that reaches it at `localhost` are
  different origins with different cookies. That's why the recorded origin, not a fixed host, goes
  into the URL.
- A suspended iOS app can keep a socket that looks connected for up to socket.io's ping timeout.
  The request then ends as `no-answer`, which is accurate.
- The open request's path is the server's own resolution of the operator's path, so a device never
  receives a path the operator didn't name.

## Tasks

- [x] Shared: handshake capability, `focused`, `open-document` and their schemas
- [x] Server: `thisComputer` on redeem; `devices list` column and JSON
- [x] Server: `DeviceConnections` in the live update adapter
- [x] Server: `open-request` service and controller
- [x] CLI: `mdxserve open`
- [x] Client package: capability, focus, `onOpenRequest`
- [x] Web client: navigate and unsaved-edits banner
- [x] App: switch server and navigate
- [x] Docs: README / skills mention of `mdxserve open`; AGENTS.md domain module list

## Changelog of design

- 2026-12-03: First draft from the grilling session.

## Changelog of implementation

- 2026-12-03: [`device-picker.md`](device-picker.md) removed U2 and S8–S10: `openDocument` requires `deviceId`, and `no-device` and `several-devices` are gone.

- 2026-12-03: Implemented every task.
  - Shared: `openRequestsHandshakeSchema`, `FOCUSED_EVENT`, `OPEN_REQUEST_EVENT`,
    `openRequestSchema` and `openRequestAckSchema` in `packages/shared/live-update.ts`.
  - Server: `thisComputer` is recorded by `thisComputerOf` (`auth/this-computer.ts`) for a
    browser (`respondWith: "cookie"`) only, since the app is never opened with `open -a`. The
    origin is the request's `Origin`, else `http://<Host>`, and must itself be loopback.
    `ApiContext` gains `forwardedFor` and `deviceConnections`.
  - Server: `DeviceConnections` is declared in `open-request/service.ts` (the domain owns its
    port), and `LiveUpdates` extends it. Connections are ranked by `focusedAt`, then `connectedAt`,
    both from a strictly increasing clock.
  - Server: a document too large to read (`locateDocument` answers `too-large`) is still sent:
    the device shows the same message a tap would. Any other `locateDocument` refusal of an
    existing document in a root is `hidden`, so a dot folder is `hidden` in mode `full` too.
  - Server: `openDocument` answers `delivered` for the service's `ok`, and drops the path from
    `not-connected`, which carries the URL instead.
  - CLI: `--json` adds `openedIn` (the app's name, or `default`) to a `not-connected` outcome the
    CLI opened. Opening a browser works on macOS only, like `pair --open`.
  - Client package: `onOpenRequest`, `reportFocus` and the `isFocused` option. A request with no
    handler, a failing handler or a malformed payload goes unanswered (`no-answer`).
  - Web client: the banner is a toast with Open and Dismiss buttons that stays until one is
    pressed. Unsaved edits are `hasUnsavedInput` (the stale-build reload's rule).
  - App: unsaved edits are a comment being written (a new thread, a reply with text, an edit);
    the reader is asked with an `Alert` (Not now / Open).
