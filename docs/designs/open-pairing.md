# Open pairing: auth mode `open` replaces `none`

Decision record: [ADR 0001](../adr/0001-open-mode-still-pairs.md). Terms: **Auth mode**, **Open pairing**,
**Unpairing**, **Paired device** and **Pairing code** in [`GLOSSARY.md`](../../GLOSSARY.md).

## The problem

A server has two auth modes today:

- `jwt`: every browser and phone must be paired, with a pairing code from `mdxserve pair`, before
  the server answers it.
- `none`: the server answers anyone who can reach it. It builds no `AuthService` at all
  (`ctx.auth` is absent, every caller is `unrestricted`).

Most people who run mdxserve on a laptop or a home network pick `none`, because typing
`mdxserve pair` on the computer for every new browser is friction they do not need. They lose
everything pairing gives them:

- **No inventory.** The person running the server cannot see which browsers and phones read it.
  `mdxserve devices list` refuses with "this server runs with --auth none".
- **No way to cut a device off.** There is nothing to unpair and no key to rotate. A phone that
  was lent, a browser on a shared computer, or a tab left open on a TV keeps reading until the
  server stops.
- **Two code paths.** The server, the web client, the app and the CLI each branch on
  `auth === "jwt"` (about 20 places). Mode `none` takes a path where requests carry no
  credential, so bugs in the paired path (refresh, a lapsed pairing, the live update socket
  closing) never show up for most users. Mode `none` also has none of the paired path's
  protections: CLI-only procedures fail outright on a `none` server instead of checking for the
  CLI credential.

The person running a `none` server does not want access control. They want to know who is
connected and to be able to end that connection. A server whose first contact pairs on its own,
and still issues tokens a person can revoke, gives them that without the pairing code.

## Requirements

### User requirements

Users: the **owner** (the person who runs the server, at its computer) and the **reader** (a
person using a browser or the app).

| ID  | Requirement                                                                                                                                         | Priority |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| U1  | A reader shall be able to read an `open` server from a browser that has never used it, without a pairing code.                                      | P0       |
| U2  | A reader shall be able to add an `open` server to the app, and read it, without a pairing code.                                                     | P0       |
| U3  | A reader shall see a screen naming the server while a first pairing completes.                                                                      | P0       |
| U4  | A reader whose first pairing completes shall arrive at the page they first asked for.                                                               | P0       |
| U5  | The owner shall be able to list every paired device of an `open` server.                                                                            | P0       |
| U6  | The owner shall be able to unpair any paired device of an `open` server.                                                                            | P0       |
| U7  | The owner shall be able to rotate the signing key of an `open` server.                                                                              | P0       |
| U8  | A reader whose device was paired before, and whose pairing ended, shall see a page saying the device is no longer paired.                           | P0       |
| U9  | A reader whose pairing ended shall be able to pair again with one click on that page.                                                               | P0       |
| U10 | A device whose pairing ended shall send no further request that pairs it again until a reader clicks.                                               | P0       |
| U11 | A device paired while a server ran in one auth mode shall not be able to read it after the server restarts in the other auth mode.                  | P0       |
| U12 | The owner shall be able to print, from `mdxserve devices pair`, a QR code of an `open` server's address.                                            | P1       |
| U13 | A reader on a `code` server shall pair exactly as today, with a pairing code.                                                                       | P0       |
| U14 | A reader using the version of the app released before this change shall see "Update the app" for an `open` or `code` server, not a broken document. | P1       |
| U15 | A reader using the app released with this change shall be able to read a server released before this change, in mode `none` or `jwt`.               | P0       |

### System requirements

| ID  | Requirement                                                                                                                                                                                              | Priority |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| S1  | The server shall accept the auth modes `code` and `open`, and refuse to start with any other value.                                                                                                      | P0       |
| S2  | The CLI shall start `serve` in auth mode `code` when neither `--auth` nor `defaultAuthMode` is given.                                                                                                    | P0       |
| S3  | `startServer` shall run in auth mode `open` when it is called without `auth`.                                                                                                                            | P0       |
| S4  | The server shall answer a request from no one but a paired device or the CLI, in both auth modes.                                                                                                        | P0       |
| S5  | In auth mode `open`, `redeemPairing` shall pair a device that sends no pairing code.                                                                                                                     | P0       |
| S6  | In auth mode `code`, `redeemPairing` shall refuse a request that sends no pairing code.                                                                                                                  | P0       |
| S7  | In auth mode `open`, the server shall refuse a sixth codeless redeem from one remote address within 60 seconds.                                                                                          | P0       |
| S8  | The server shall refuse a new pairing while 32 devices are paired, in both auth modes.                                                                                                                   | P0       |
| S9  | Each auth mode shall sign with its own key, kept under its own keychain account or key file, and only the running mode's key is kept, and a mode change that cannot delete the old key refuses to start. | P0       |
| S10 | Rotating one auth mode's key shall leave the other auth mode's key and paired-device list unchanged.                                                                                                     | P1       |
| S11 | The server shall write the CLI credential in both auth modes.                                                                                                                                            | P0       |
| S12 | `getServerInfo().auth` and the shell's `data-auth` shall be `code` or `open`.                                                                                                                            | P0       |
| S13 | The web client shall record, per server id, that the browser has been paired, in storage that outlives the tab.                                                                                          | P0       |
| S14 | The web client shall go to `/pair` on its own only for an `open` server it has no pairing record for.                                                                                                    | P0       |
| S15 | The `/pair` page shall return the reader only to a path on the same origin.                                                                                                                              | P0       |
| S16 | The app shall treat `open` as open pairing, `code` and `jwt` as pairing with a code, and `none` or an absent mode as no pairing.                                                                         | P0       |
| S17 | The app shall pair with an `open` server on its own only when the saved server has never been paired.                                                                                                    | P0       |

### Descoped

- **Keeping an unpaired device out of an `open` server.** Any device can pair again; unpairing
  works as signing a device out. A blocklist would need a device identity that a browser resets
  by clearing its storage. Owners who need to keep devices out use `code`.
- **Aliases for `none` and `jwt`.** Both names are removed in this release, from the `--auth`
  flag, `defaultAuthMode` and the wire. This is a breaking change.
- **Answering requests that carry no credential during a transition.** Older clients are refused.
- **Switching a running server's auth mode.** A mode change still needs a restart (#207, S3 there).
- **Moving pairings between modes.** A mode change ends every pairing (U11).

## Solution

### Overview

Both modes run the same `AuthService`. The differences between them are:

| Aspect                    | `code`                                                 | `open`                                         |
| ------------------------- | ------------------------------------------------------ | ---------------------------------------------- |
| `redeemPairing` input     | pairing code required                                  | no pairing code; one in the input is refused   |
| Pending pairings          | created by `createPairing` (CLI)                       | none: a redeem creates and redeems in one step |
| Rate limit                | none (a code is the limit)                             | 5 codeless redeems per remote address per 60 s |
| Keychain account          | `<serverId>` (today's, so `jwt` pairings stay)         | `<serverId>-open`                              |
| Key file                  | `MDXSERVE_HOME/auth-key` (today's)                     | `MDXSERVE_HOME/auth-key-open`                  |
| `devices pair` prints     | a one-time pairing link and QR code                    | the server's address and its QR code           |
| Ended-pairing page action | "Pair again at your computer: `mdxserve devices pair`" | **Pair again** button                          |

Everything else is shared: auth token (1 h) and refresh token (30 days) lifetimes, cookies,
`Bearer` header, the paired-device file (`auth-sessions-<kid>.json`, already keyed by key id),
the CLI credential, the live update handshake, `endSession`, `listSessions`, `revokeSessions`,
`rotateSigningKey`, and the 32-device cap.

`code` keeps the keychain account and key file `jwt` uses today, so a `jwt` server that restarts
as `code` keeps its paired devices. A `none` server that restarts as `open` has no key yet;
`openAuth` creates one under the `-open` names, which on a Mac may show a keychain prompt the
first time.

### Data model

```mermaid
erDiagram
    SERVER ||--|| AUTH_MODE : "starts in"
    AUTH_MODE ||--|| SIGNING_KEY : "signs with its own"
    SIGNING_KEY ||--|| PAIRED_DEVICE_FILE : "auth-sessions-<kid>.json"
    PAIRED_DEVICE_FILE ||--o{ PAIRED_DEVICE : "holds up to 32 active"
    SERVER ||--|| CLI_CREDENTIAL : "writes at every start (both modes)"
    AUTH_MODE {
        string mode "code | open"
    }
    SIGNING_KEY {
        string kid "8 chars of SHA-256 of the public key"
        string keychainAccount "<serverId> or <serverId>-open"
        string keyFile "auth-key or auth-key-open"
    }
    PAIRED_DEVICE {
        string id
        string label "device name or browser label"
        string codeHash "absent for an open pairing"
        number refreshExpiresAt
    }
```

Client-side records:

| Where               | Record                                                      | Meaning                                       |
| ------------------- | ----------------------------------------------------------- | --------------------------------------------- |
| Web, `localStorage` | `mdxserve:paired:<serverId>` = ISO time of the last pairing | this browser has been paired with this server |
| App, saved server   | `pairedAt` (exists today, set by `markPaired`)              | this app has been paired with this server     |

The web record replaces the role of `SESSION_ENDED_KEY` (`sessionStorage`, per tab) for
deciding between "pair on your own" and "show the ended page". `SESSION_ENDED_KEY` is deleted.

`packages/shared/server-info.ts`: `auth` stays `z.string().max(16).optional()` (a string, so an
unknown later mode does not make a client reject `getServerInfo`). Its comment lists `code`,
`open`, and the older `jwt` and `none` that servers before this change send.

`packages/shared`: add `auth-mode.ts` with

```ts
export const AUTH_MODES = ["code", "open"] as const;
export type AuthMode = (typeof AUTH_MODES)[number];
/** How a client pairs with a server, from `getServerInfo().auth`; `unknown` means "update the app". */
export function pairingKindOf(auth: string | undefined): "code" | "open" | "none" | "unknown";
// "code" | "jwt" → "code"; "open" → "open"; "none" | undefined → "none"; else "unknown"
```

Every `auth === "jwt"` check in the web client, the app and the CLI uses `pairingKindOf`
instead. `"none"` and `"jwt"` are understood only for servers released before this change (U15);
no server in this release sends them.

### Server changes (`packages/server/src/`)

**Mode parsing**

- `auth/open.ts`: `AuthMode` comes from `@mdxserve/shared/auth-mode`. `parseAuthMode(undefined)`
  is `open`; `code` and `open` parse; anything else (including `none` and `jwt`) is an error:
  `unknown auth mode "<value>": use code or open`. The K9 hint ("start with --auth none") says
  `--auth open`.
- `index.ts`: `--auth <mode>` help: `who may pair: code needs a pairing code from
'mdxserve devices pair'; open lets any browser or phone that reaches the server pair`. Default
  `code`. If #207 merges first, its default chain becomes `--auth`, then `defaultAuthMode`, then
  `code`, and its schema enum becomes `["code", "open"]` with default `"code"`. A
  `config.json` holding `"none"` or `"jwt"` then stops the server at start, naming the key, as
  #207 does for any invalid value.

**`openAuth` always returns an `AuthService`**

- Delete the `{ kind: "none" }` arm of `OpenAuthResult`. `openAuth({ mode, … })` derives the key
  location from the mode: account `serverId` for `code`, `` `${serverId}-open` `` for `open`
  (both match the keychain's `SAFE_ACCOUNT`).
- `auth/adapters/key-file.ts`: `keyFileStore(home, name)` takes the file name: `auth-key` for
  `code`, `auth-key-open` for `open`. `keyPersister` and `rotateOffline` take the mode and use the
  matching account and file.
- `auth/paired-device-file.ts`: `remove(kid)` deletes only the current key's
  `auth-sessions-<kid>.json`, not every `auth-sessions-*.json` (S10). Stale files of an old kid
  are pruned at load, as today, only for the same mode's key.
- Only the current mode's key is kept. `openAuth` starting in mode M deletes the other mode's key
  from the keychain and the key file, and the paired-device list of that key (`remove(kid)`); a
  key that is there and cannot be deleted fails the start. A restart in the same mode keeps its
  key and pairings. So `code`, `open`, `code` makes a new `code` key and the first run's
  pairings stay dead (U11).
- `MDXSERVE_HOME/auth-mode` (`auth/auth-mode-file.ts`, `{ "v": 1, "mode" }`, mode 0600, zod-read, a
  missing or bad file is "unknown") records the mode of the last successful start, written after
  the key is picked. The other mode's key is deleted only when the record is not the current
  mode, so a same-mode restart never touches the other mode's stores. After a mode change a store
  that cannot answer refuses the start, with its name and how to go on (unlock the keychain, or
  start in the previous mode); the keychain off macOS is skipped. Unknown refuses only on macOS
  and only when an `auth-sessions-*.json` exists for a key that is not the current mode's.
- `rotateOffline` (`devices rotate-key` with no server running) rotates the one key that exists
  and deletes the paired-device list of the old key; with no key it does nothing and says so.
  Nothing is half-rotated.
- `AuthService` gets `mode: AuthMode` in its constructor options.
- `http/start.ts`: `cliCredential` is written in both modes (drop the `=== "jwt"` at line 222).
  `auth` is always defined; `HandlerContext.auth`, `ApiContext.auth` and the live update option
  become required.

**`Caller`**

- Delete `{ kind: "unrestricted" }` from `auth/service.ts`, the `ctx.auth ?` branch in
  `http/server.ts:136`, the `unrestricted` arms in `requirePairedDevice`, `requireCli`
  (`api/trpc.ts`) and the live update handshake, and `authOf`'s "this server runs with --auth
  none" error (`auth/controller.ts`). Test helpers that build an `unrestricted` caller build a
  paired-device caller (`tests/helpers/context.ts`).

**`redeemPairing`**

- Input: `code: pairingCodeSchema.optional()`; `deviceName` and `respondWith` as today.
- `AuthService.redeem` takes `code?: string` and returns a new kind, `wrong-mode`, for a code
  sent to an `open` server or no code sent to a `code` server. The controller maps it to
  `BAD_REQUEST` with "This server pairs with a pairing code" / "This server pairs without a
  pairing code".
- `open`, no code:
  1. `rateLimit.take(remoteAddress, now)`; refused → `rate-limited` → `TOO_MANY_REQUESTS`,
     "Too many pairings from this address; try again in a minute".
  2. `transitions.addOpen(list, { id, label: cleanLabel(deviceName) ?? "New device", from,
transport, newJti, now })` adds an active paired device with no `codeHash`. It returns
     `too-many` when 32 are active → `TOO_MANY_REQUESTS`, "This server has 32 paired devices.
     At its computer, unpair some: mdxserve devices unpair".
  3. Commit and `issue()`, as the code path does.
- The rate limiter is a class in `auth/rate-limit.ts`: a `Map<string, number[]>` of redeem times
  per remote address, keeping the last 60 s, an instance field of `AuthService` (no module
  state). Limits are in `auth/policy.ts`: `OPEN_REDEEMS_PER_WINDOW = 5`,
  `OPEN_REDEEM_WINDOW_SECONDS = 60`. The map drops an address whose window is empty, and holds at
  most 1,024 addresses, dropping the oldest. Behind `tailscale serve`, every tailnet client has
  the loopback address and shares one window; five pairings a minute is still enough.
- `createPairing` and `getPairingStatus` on an `open` server return `wrong-mode` →
  `PRECONDITION_FAILED`, "This server pairs without a pairing code".

**Messages**

- `UNAUTHORIZED_MESSAGE` depends on the mode. `code`: "This pairing has ended. Pair again at your
  computer: mdxserve devices pair". `open`: "This pairing has ended. Pair again from this device".
  Both still start with "This pairing has ended", which the web client matches.
- `PAIRING_REQUIRED_MESSAGE` (the plain-text 401): `code` as today; `open`: "This server needs
  this device to pair. Open it in a browser, or add it in the app".

**Shell, server info, banner, notices**

- `http/shell.ts`: `auth: AuthMode`, no default; `data-auth="code|open"`.
- `server-info/service.ts`: `auth: AuthMode`.
- Banner (`http/start.ts:107`): `- Auth:     code (N paired)` or `- Auth:     open (N paired)`. The
  "Pair this computer's browser: mdxserve devices pair --open" line prints in `code` only.
- `http/warnings.ts` `pairingNotice`: `code` + restricted as today. `open` (any permission mode):
  "anyone who can reach this server can pair a browser or phone with it and read it; see who has
  with mdxserve devices list".
- `discovery/startup.ts` and `tailscale/report.ts`: the `=== "jwt"` branches become `=== "code"`;
  `open` takes today's `none` wording, saying "pair and read" instead of "read". `tailscale
funnel` with `open` keeps today's `none` warning (a public address anyone can pair from).
- `GET /pair` stays open in both modes.

**CLI**

- `servers/remote.ts`: send the CLI credential for `code` and `open`. A server that reports
  `none` or `jwt` is from before this change; treat `jwt` as `code`, and `none` as no credential.
- `cli/pair.ts` (`devices pair`): if the server is `open`, print the server's address and its
  QR code (`buildAddressUrl`, the address QR it prints for `none` today) under the line "Any
  browser or phone that opens this address pairs with <name>". `--open` opens the address,
  `--json` prints `{ url }`. Never calls `createPairing`.
- `cli/devices.ts`: delete `NOT_PAIRING`; list and unpair work in both modes.
- `cli/rotate-key.ts`: rotate through the running server in both modes; the "Every device and
  browser must pair again" line stays.
- `packages/shared/pairing.ts`: `buildAddressUrl`'s and `ScannedCode`'s comments say
  "auth mode `open`".

### Control flow

#### Web: first contact with an `open` server

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server (open)
    B->>S: GET /docs/plan (no cookie)
    S-->>B: 401, locked shell (data-auth="open")
    B->>B: LockedView: refreshSession (no cookie) fails
    B->>B: no mdxserve:paired:<serverId>
    B->>B: location.replace("/pair?next=/docs/plan")
    B->>S: GET /pair?next=/docs/plan
    S-->>B: pair shell
    B->>B: AuthView: "Pairing with <server>…"
    B->>S: redeemPairing { respondWith: "cookie" } (no code)
    S-->>B: cookies set, { serverId, … }
    B->>B: localStorage mdxserve:paired:<serverId> = now
    B->>B: "Paired with <server>", location.assign("/docs/plan") after 1.5 s
```

- `entry.tsx:25` reads `data-auth` as `code` or `open` (anything else is `code`, the stricter).
- `AuthView.readLink`: on an `open` server, with no `code` in the query, the kind is
  `open-pairing`, not `not-needed` or "This pairing link is incomplete". It redeems at once on
  every device, iPhone and iPad included: the "Open in app / Continue on web" choice exists to
  hand a one-time code over, and there is none. A `code` query on an `open` server is ignored.
  `next` is read and kept as long as it starts with `/` and not `//` (S15); otherwise `/`.
- After `/pair` and its query are replaced in history, as today.
- The `not-needed` screen ("This server needs no pairing") is deleted.
- Failure titles for `TOO_MANY_REQUESTS` ("This server has too many paired devices" / "Too many
  pairings from here") join the existing `failure()` map. Each has a **Try again** button.

#### Web: a paired browser whose pairing ends

```mermaid
sequenceDiagram
    participant B as Browser
    participant S as Server (open)
    Note over S: owner runs mdxserve devices unpair <id>
    S-->>B: live update socket disconnected
    B->>S: any request
    S-->>B: 401 (ended)
    B->>S: refreshSession
    S-->>B: UNAUTHORIZED "This pairing has ended…"
    B->>B: location.reload()
    S-->>B: 401, locked shell
    B->>B: LockedView: refresh fails, mdxserve:paired:<serverId> exists
    B->>B: "This browser was unpaired from <server>" + Pair again
    B->>B: click → location.assign("/pair?next=<path>")
```

- `auth/session.ts`: `startBrowserSession` no longer returns early for a server without auth (all
  servers have it). On `needs-pairing` it reloads, as today, without writing `SESSION_ENDED_KEY`.
- `LockedView`, after its refresh attempt fails:
  - `open`, no record → `location.replace("/pair?next=" + path)` (first contact).
  - `open`, record → title "This browser was unpaired from {serverName}", body "Its pairing
    ended. Pair again to keep reading.", button **Pair again** → `/pair?next=<path>`.
  - `code` → today's two texts ("Pair again at your computer" when there is a record, "This
    browser is not paired with {serverName}" otherwise), with `mdxserve devices pair`.
- A record is written on every successful redeem in both modes. Nothing deletes it: unpairing
  this browser from Settings (`SessionRow`, now shown for both modes) leads to the ended page too.
- The rule is the same whatever ended the pairing (unpaired, key rotated, lapsed after 30 days,
  refresh token reused, mode changed): a browser with a record never pairs on its own (U10).

#### App

- `src/servers/status.ts`, `server-query.ts`, `use-session.ts`, `live-update.ts`,
  `discovery/found.ts`, `scan-flow.ts`, `ServersProvider.tsx`, `[serverId].tsx`,
  `DocumentScreen.tsx`: branch on `pairingKindOf(server.auth)`. `code` behaves as `jwt` does
  today. `none` behaves as today. `unknown` keeps "This server signs in a way this app does not
  know. Update the app."
- **Adding an `open` server** (found card, typed address, scanned address QR from
  `devices pair`): the found card's action is **Add** (not "Pair at your computer"). Adding goes
  to a new route, `app/(tabs)/servers/pair-open.tsx`, which shows "Pairing with {name}…", calls
  `redeemPairing.mutate({ respondWith: "body", deviceName: deviceName() })` with no code, checks
  `answer.serverId === info.id`, then `saveSession`, then `addPaired` (which sets `pairedAt`), and
  then opens the server. The steps reuse `completePairing` in `scan-flow.ts` with the code made
  optional. A failure shows its message with **Try again**.
- **Opening a saved `open` server with no session:**
  - `pairedAt` absent (saved by an older app, or added before pairing): pair on its own through
    the same route (S17).
  - `pairedAt` present: `NeedsPairingError` shows "This iPhone was unpaired from {name}" with a
    **Pair again** button that goes to `pair-open`. `[serverId].tsx`'s Pairing section shows the
    same, and `status.ts` says "Unpaired".
- The sample server (`sample-server/service.ts`) keeps `auth: "none"`: it is in the app, needs
  no pairing, and `none` stays understood (S16).

#### Release order

1. **App PR**: `pairingKindOf`, open pairing in the app, `code`/`open` understood next to
   `jwt`/`none`. Release it to the App Store (U15: it still reads older servers).
2. **Server PR** (`feat!:`): everything under "Server changes", the web client, `#207`'s
   `defaultAuthMode` enum, docs. Release it once the app release is live.

The web client ships inside the server package, so it never meets a server of another version.

### Tests

Server (`packages/server/tests/`):

- `auth/service.test.ts`: open redeem pairs with no code; `code` redeem with no code is
  `wrong-mode`; `open` redeem with a code is `wrong-mode`; sixth redeem from one address in
  60 s is `rate-limited`, the first after the window passes is ok; 33rd device is `too-many`;
  `createPairing` on `open` is `wrong-mode`.
- `auth/service.property.test.ts`: for any sequence of open redeems, unpairs and refreshes, active
  devices ≤ 32, and an unpaired device's tokens are refused.
- `auth/rate-limit.test.ts` and a property test: never more than 5 accepted per address in any
  60 s window; the map never exceeds 1,024 addresses.
- `auth/open.test.ts`: per-mode keychain account and key file; `parseAuthMode` accepts only
  `code`/`open`, `undefined` is `open`; offline rotation rotates the one key that exists, or nothing; `code`, `open`, `code` refuses the
  first run's token; a restart in the same mode keeps its pairings.
- `auth/paired-device-file.test.ts`: `remove` leaves another kid's file.
- `http/auth.e2e.test.ts`: an `open` server answers 401 to a request with no credential, pairs
  with a codeless redeem, answers the paired device, refuses it after `revokeSessions`, refuses a
  `code`-mode token after a restart in `open` (U11).
- `http/banner.test.ts`, `warnings.test.ts`, `discovery/startup.test.ts`,
  `tailscale/report.test.ts`, `cli/pair.test.ts` (address QR on `open`), `cli/devices.test.ts`
  (list and unpair on `open`), `cli/smoke.test.ts`, `servers/remote-auth.test.ts`, `start.test.ts`.
- Every test and helper that uses `"none"`, `"jwt"` or `unrestricted` (list in the
  implementation notes below) switches to `"open"`, `"code"` or a paired-device caller.

Shared and client: `packages/shared/tests/auth-mode.test.ts` (`pairingKindOf` table).

Web (`apps/web/tests/`): `auth-views.test.tsx`: `open` with no record redirects to `/pair?next=`;
`open` with a record shows **Pair again**; `/pair` on `open` redeems with no code and writes the
record; `next` of `//evil.example` or `https://…` returns to `/`.

App (`apps/mobile/tests/`): `pairingKindOf` across the screens; adding an `open` server pairs and
sets `pairedAt`; an `open` server with `pairedAt` and no session shows **Pair again** and does not
redeem until it is pressed; `jwt`/`none` servers behave as today.

Browser check: `yarn dev` (which today passes `--auth none`: change `scripts/dev.ts` to
`--auth open`, and keep `MDXSERVE_KEY_STORE=file` for both modes), open the Vite URL in a fresh
profile, see the pairing screen and land on the page; `mdxserve devices unpair`, see the
unpaired page; click **Pair again**.

### Considerations

- **A mode change over SSH needs the keychain.** Switching mode on a Mac with a locked keychain
  refuses to start, because the old mode's key might be in it and a later switch back would
  revive its pairings. Unlock the keychain, or start in the previous mode. A restart in the same
  mode is unaffected.
- **Unpairing in `open` mode does not keep anyone out.** A device pairs again with a click. This
  is the decision in ADR 0001; the owner reaches for `code` to keep people out.
- **Clearing storage skips the click.** A browser with no record pairs on its own. Accepted: it is
  the same as a new browser, which may pair anyway.
- **A flood can fill the 32 slots.** Devices already paired keep working; new devices are refused
  until the owner unpairs. The rate limit makes filling them take at least six minutes from one
  address.
- **Older apps stop reading every server of this release**, `code` included, and show "Update the
  app". Keeping the wire value `jwt` for `code` would have spared them on `code` servers; the
  decision was to break once, now.
- **First start of an `open` server on a Mac may show a keychain prompt** where `none` showed none.
- **`config.json` with `defaultAuthMode: "none"`** (from #207) stops the server at start until the
  owner sets `open`.
- **One key on disk.** Only the current mode's key is kept: starting in the other mode deletes
  the key and its paired-device list, so switching back makes a new key and no old pairing
  returns. `devices rotate-key` offline rotates that one key.

### Implementation notes

Files that name the old modes, all to change:

- Server source: `auth/open.ts`, `auth/service.ts`, `auth/controller.ts`, `auth/policy.ts`
  (header comment), `auth/paired-device-file.ts`, `auth/adapters/key-file.ts`, `api/trpc.ts`,
  `http/server.ts`, `http/shell.ts`, `http/start.ts`, `http/warnings.ts`, `live-update/server.ts`,
  `server-info/service.ts`, `discovery/startup.ts`, `tailscale/report.ts`, `servers/remote.ts`,
  `cli/pair.ts`, `cli/devices.ts`, `cli/rotate-key.ts`, `index.ts`.
- Shared/client: `packages/shared/server-info.ts`, `packages/shared/pairing.ts`,
  `packages/client/session.ts` (comments).
- Web: `entry.tsx`, `router.ts`, `auth/page.ts`, `auth/AuthView.tsx`, `auth/session.ts`,
  `Settings.tsx`.
- App: `src/servers/store.ts` (comment), `status.ts`, `server-query.ts`, `use-session.ts`,
  `live-update.ts`, `scan-flow.ts`, `ServersProvider.tsx`, `src/discovery/found.ts`,
  `FoundCard.tsx`, `app/(tabs)/servers/[serverId].tsx`, `src/document/DocumentScreen.tsx`.
- Scripts: `scripts/dev.ts`, `packages/server/scripts/smoke-pack.sh`, `apps/site/scripts/capture.ts`.
- Docs: `AGENTS.md` (the auth paragraph and line 131), `docs/http-api.md`,
  `docs/remote-access.md`, `packages/server/skills/mdxserve-run/SKILL.md`, `README.md`,
  `apps/site/src/pages/GetStarted.tsx`, `Home.tsx`, `Support.tsx`, `Privacy.tsx` (it says what the
  browser stores: add the `mdxserve:paired:<serverId>` record).
- Tests: every file under `packages/server/tests/` that names `"none"`, `"jwt"`, `--auth` or
  `unrestricted`; `packages/server/tests/helpers/context.ts` and `helpers/server-info.ts`;
  `apps/web/tests/auth-views.test.tsx`, `session.test.ts`; the `apps/mobile/tests/servers-*`
  files.

## Productionizing

mdxserve sends no telemetry, so the checks are local:

- The banner's `(N paired)` count, and `mdxserve devices list`, show open pairings arriving.
- The server logs one line per refused codeless redeem (`rate-limited` or `too-many`), with the
  remote address, at most once a minute per address, so a flood is visible in `oxmgr logs`.
- `cli/smoke.test.ts` and `smoke-pack.sh` start the packed server in `open` and pair through
  `redeemPairing` with no code, so a release cannot ship an `open` server that refuses to pair.

## Tasks

- [x] Grill the design; settle Q1–Q17
- [x] `GLOSSARY.md`: Auth mode, Open pairing, Unpairing
- [x] ADR 0001
- [x] Write this design
- [ ] Owner review of this design
- [ ] Rebase onto `origin/main` (#205, #206) and onto #207 if it has merged
- [ ] App PR (release order step 1)
- [ ] App Store release of the app PR
- [ ] Server PR (release order step 2)

## Changelog of design

- 2026-12-02: First draft from the grilling session. Decisions: `open`/`code` replace `none`/`jwt`
  with no aliases (Q2, Q17); one `AuthService` (Q4); a key per mode (Q5); first contact pairs on
  its own behind a pairing screen (Q6); any ended pairing needs a click (Q1, Q9) tracked by a
  lasting per-server record (Q10); the locked page is reused (Q11); `/pair?next=` (Q12); refuse
  at 32 plus a per-address rate limit (Q7, Q13); app first, then server (Q8); `devices pair`
  prints the address QR on `open` (Q16); CLI default `code`, `startServer` default `open` (Q15).
- 2026-12-02: Found while writing: the advert's TXT carries no auth mode (clients read
  `getServerInfo().auth`), so nothing changes in discovery. The app must keep understanding
  `none` and `jwt` because it ships before the server (U15). Offline key rotation rotates the one
  key that exists. #207's `defaultAuthMode` enum changes with this design.
- 2026-12-02: Only the current mode's key is kept: a `code`, `open`, `code` cycle would load the
  old `code` key and revive its pairings (U11). Starting in a mode deletes the other mode's key and
  list; offline rotation rotates the one key that exists.
- 2026-12-02: A mode change that cannot delete the old key refuses to start (review finding): a
  locked keychain hid the old key, so the switch went on and the key survived. The last start's mode
  is recorded in `auth-mode` (S9).

## Changelog of implementation

- 2026-12-02: Rebased onto #207 (`config.json`). The config schema takes `AUTH_MODES` from
  `@mdxserve/shared/auth-mode` and defaults `defaultAuthMode` to `code`; `serve`'s chain is
  `--auth`, `defaultAuthMode`, `code`; a `config.json` holding `none` or `jwt` stops the start,
  naming the key. `--auth` has no commander default, so the config's value can apply.
- 2026-12-02: Only the current mode's key is kept (review finding). `openAuth` takes
  `stores: (mode) => KeyStores` and deletes the other mode's key and its list at start, failing the
  start when it cannot; `rotateOffline` rotates only the key that exists and deletes its list
  (`{ rotated: [{ mode, keyId }] }`, empty when there is none; the CLI says there is no key to
  rotate); `PairedDeviceStore.removeAll` is removed.
- 2026-12-02: `openAuth` takes an `AuthModeRecord` (`auth/auth-mode-file.ts`) and deletes the other
  mode's key only when the recorded mode differs or is unknown; an unreadable store then fails the
  start (not the keychain off macOS; unknown only on macOS with another key's list present).
  `PairedDeviceStore` gains `kids()`.

- 2026-12-02: App half (release order step 1). `pairingKindOf` replaces every `jwt` check in
  `apps/mobile/`; `code` and `jwt` behave alike, `open` pairs through the new `pair-open` route
  (found card **Add**, typed address, scanned address QR, a saved server never paired with, and
  **Pair again** after an unpairing), and `unknown` still says to update the app.
  `addConfirmed` returns `pair-open` for a new `open` server instead of saving it;
  `completePairing` and `redeemCode` take an optional code. `redeemCode` casts its input once,
  because the router type still requires `code` until the server half lands.
- 2026-12-02: Server and web half. `code` and `open` replace `jwt` and `none` (`parseAuthMode`, `--auth`
  default `code`, `startServer` default `open`); `openAuth` always builds an `AuthService`, one key per
  mode (`<serverId>` / `<serverId>-open`, `auth-key` / `auth-key-open`); the `unrestricted` caller and
  the optional `ctx.auth` are gone. `redeemPairing` takes an optional code: `wrong-mode`
  (`BAD_REQUEST`), a per-address `RateLimit` (`auth/rate-limit.ts`, 5 per 60 s, 1,024 addresses),
  `addOpen` with the 32 cap (`TOO_MANY_REQUESTS`), one log line per refused redeem. `createPairing` and
  `getPairingStatus` are `PRECONDITION_FAILED` on `open`. `devices pair` on `open` prints the address
  and its QR (`--open`, `--json { url }`); `devices rotate-key` offline rotates the one key that exists. Web:
  `/pair` redeems with no code on `open`, `next` is kept when it is a path on this origin, the
  `mdxserve:paired:<serverId>` record is written on every redeem, `LockedView` pairs an unknown
  browser on its own and shows "This browser was unpaired from ..." with **Pair again** otherwise.
- Deviations: the paired-device store gains `remove(kid)` (the service's rotation, S10) instead of
  making `removeAll` take the current kid, and `removeAll` is gone (see the 2026-12-02 entry on one key). The
  K9 hint about `--auth none` is dropped rather than rewritten to `--auth open`: `open` needs a key
  too. The web client reads the server id for the pairing record from `getServerInfo` (the shell
  carries no id). `next` also refuses `/\\`, which browsers read as `//`. The `Try again` button
  appears for open-mode failures only.
- Left for the app PR: `apps/mobile/scripts/sample-server/build.mts` builds an `ApiContext` with
  `auth: "none"`, the `unrestricted` caller and no `auth`; it needs an open-mode `AuthService` and a
  paired-device caller now, or `yarn deadcode` (knip loads the app's Metro config, which runs it) and
  the app's typecheck fail.
