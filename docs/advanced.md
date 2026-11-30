# mdxserve for power users

The [README](../README.md) gets you serving a folder. This page is what sits underneath: how
the single server is found and shared, what the rules for roots and URLs are, what changes
when you expose it on a network, and the full story on the agent CLI and the cache.

## Page metadata

Leading YAML frontmatter can declare `title`, `description`, `canonical`, and `openGraph`. The server reads these fields as data and places them in the initial HTML head. Metadata extraction does not execute document JavaScript, including on restricted servers. The same metadata is available in the browser.

`title` sets the browser title, `description` emits a description meta tag, and `canonical` emits a canonical link. They do not generate Open Graph tags automatically. Declare sharing values explicitly in an ordered `openGraph` list:

```yaml
---
title: A project guide
description: Setup and usage for the project.
canonical: https://docs.example.com/guide
openGraph:
  - property: og:title
    content: A project guide
  - property: og:description
    content: Setup and usage for the project.
  - property: og:type
    content: article
  - property: og:url
    content: https://docs.example.com/guide
  - property: og:image
    content: https://docs.example.com/overview.png
  - property: og:image:width
    content: 1200
  - property: og:image:height
    content: 630
  - property: og:image:alt
    content: Project architecture diagram
  - property: og:image
    content: https://docs.example.com/details.png
  - property: og:image:alt
    content: Detailed component diagram
---
```

Each list entry has a `property` beginning with `og:` and a string or finite numeric `content`. Entries retain their order, including repeated properties. Put an image's width, height, and alt text immediately after that image. Other frontmatter fields remain available for your own metadata and stay hidden from the visible body.

Canonical links and Open Graph URL values must use absolute HTTP or HTTPS URLs. Use public URLs for shared pages. mdxserve does not infer a production hostname or rewrite local filesystem paths into public URLs.

Malformed metadata produces `frontmatter-metadata` warnings from `mdxserve validate`. Invalid metadata falls back to the filename title and omits the declared head metadata, while the document body can still render. YAML aliases, duplicate keys, oversized metadata, and unsupported tags are rejected for metadata extraction. Edit metadata in the source file; saving a body section preserves the leading YAML block.

The frontmatter block must be at the beginning of the document. A YAML example in a code fence or a later thematic break does not declare page metadata. Frontmatter is the only way to set page metadata: a document cannot import components or evaluate expressions, and head tags such as `<title>` and `<meta>` are not supported elements.

## Comments

On a full-permission server, select text inside one block of a page and a comment button
appears next to the selection. Press it, type, and submit; the text stays highlighted. Threads
are listed in a sidebar on the right on screens 768 px and wider, and in a sheet that rises from
the bottom on narrower ones. Each thread shows a quote of its text and its messages, labelled as
written by a human or by an agent. You can reply, edit a message a human wrote, resolve a thread,
switch the panel to Resolved, and reopen one. A selection that crosses blocks is clipped to the
block where it starts. While a section editor is open, the controls that write are disabled.
`.md` and `.mdx` behave the same.

Threads are stored in the doc's leading frontmatter under `comments`, so they travel with the
file and an agent answers by editing it. Page metadata ignores the key.

```yaml
---
title: Getting started
comments:
  - id: k3J9xQ2a
    anchor:
      heading: Installation
      block: Run the installer, then restart your shell so the new PATH entry is picked up.
      quote: restart your shell
    resolved: false
    messages:
      - id: Zp41mD0c
        author: human
        body: Is a restart still needed on fish?
        createdAt: 2026-11-24T19:02:11.000Z
---
```

| Field                   | Rule                                                                                  |
| ----------------------- | ------------------------------------------------------------------------------------- |
| `id` (thread, message)  | 1 to 64 characters of letters, digits, `_` and `-`; unique in the doc / in the thread |
| `anchor.heading`        | 1 to 300 characters, or `null` before the first heading                               |
| `anchor.block`          | 1 to 500 characters                                                                   |
| `anchor.quote`          | 1 to 500 characters                                                                   |
| `resolved`              | `true` or `false`; `false` when absent                                                |
| `messages`              | 1 to 100 entries                                                                      |
| `author`                | `human` or `agent`                                                                    |
| `body`                  | 1 to 4000 characters                                                                  |
| `createdAt`, `editedAt` | ISO 8601 date-time, optional                                                          |

The anchor strings hold rendered text with whitespace collapsed to single spaces. `heading` is
the nearest heading, `block` is the last 500 characters of the block's text, and `quote` is the
highlighted words. When the doc changes, a thread is placed in this order:

| State           | When                                                 | Shown                                 |
| --------------- | ---------------------------------------------------- | ------------------------------------- |
| Exact text      | The block is found and contains the quote            | The quote is highlighted              |
| Whole block     | The block is found but the quote is not in it        | The whole block is highlighted        |
| Section heading | A matching heading exists but the block is not found | Attached to the heading, no highlight |
| Detached        | No heading has that text                             | Listed last under "Detached"          |

If a quote appears twice in a block, the first occurrence is highlighted. Renaming a heading
detaches the threads under it.

### Comments on table cells

A thread on a table cell or a column header also has `anchor.cell`, which finds the cell by its
table, column and row instead of by text, so it stays on its cell when rows are added, removed
or reordered, and whatever unit, rounding, sort or filter the reader has. `block` and `quote`
then hold the cell's value as written in the document (`1234.5`, not `$1,234.50`), so a server
or client that does not know `cell` still lists the thread and shows it by its text.

```yaml
anchor:
  heading: Service performance
  block: "1234.5"
  quote: "1234.5"
  cell:
    version: 1
    table: service-performance # the table's id
    column:
      key: cost # a DataTable column's key; absent for a Markdown table
      label: Monthly cost
      index: 4
    row: # absent on a column header
      id: Search # the row's id
      occurrence: 2 # which row with that id, from the top; absent when 1
      index: 0
    context: # up to 3 other cells of the row; on a header, other labels with no value
      - column: Requests
        value: "12000"
```

| Field                        | Rule                                                           |
| ---------------------------- | -------------------------------------------------------------- |
| `cell.version`               | `1`                                                            |
| `cell.table`                 | 1 to 200 characters                                            |
| `cell.column.key`            | 1 to 120 characters, optional                                  |
| `cell.column.label`          | up to 120 characters                                           |
| `cell.column.index`          | 0 to 9999                                                      |
| `cell.row.id`                | up to 120 characters                                           |
| `cell.row.occurrence`        | 1 or more; 1 when absent                                       |
| `cell.row.index`             | 0 or more                                                      |
| `cell.context`               | up to 3 entries; empty when absent                             |
| `context[].column`, `.value` | 1 to 80 and up to 80 characters; `value` is absent on a header |

A Markdown table's id is the `markdown-table-v2-…` id it has in the document tree, and a row's
id is the text of its leftmost cell. A `DataTable` row's id is the value of the field its
`rowKey` prop names, which may be a field no column shows, or of its first column without one. The cell is found by its
row's id (rows with the same id are told apart by occurrence, value and context), then, when the
id was edited, by the closest row whose id, value and context all still agree; a column by its
key, then its label, then its position. A thread whose cell is not found shows on the table, and
one whose table is gone shows on its section. When the cell's value has changed since the
comment, the thread stays on the cell. A `cell` the server cannot read is left in the file, and
the thread is shown by its text with a `frontmatter-comments` warning.

A thread made on a cell before cell anchors existed keeps its text anchor until it is next
replied to, edited or resolved; a client that found it on a cell then adds `cell` in that same
write.

Frontmatter is limited to 64 KiB, shared with page metadata. A comment write that would exceed it
is refused; that holds roughly 50 to 80 threads, resolved ones included, so remove old resolved
threads from the file by hand. A write is also refused when the existing frontmatter is not valid
YAML. The first server write re-serializes the frontmatter: keys, values and YAML comments are
kept, but quoting and indentation can change. Body lines are never touched.

Restricted servers show threads read-only, with no control that adds, edits, replies to or
resolves one. Comments are public wherever the doc is served, and they are committed with the
file.

`mdxserve validate` reports a malformed `comments` entry as a `frontmatter-comments` warning and
a thread whose heading or block cannot be found as a `comment-anchor` warning. The anchor check
reads the Markdown tree, so text a component produces from props is invisible to it; a thread
with `anchor.cell` is looked up in the document's tables the way the clients do, and is warned
about when its cell or its table is not found. Both are warnings and never fail validation.

## One server per user

Only one `mdxserve serve` runs per user at a time. On start it takes a pid lockfile at
`~/.mdxserve/server.lock` and writes its record — pid, port, host, and the roots it serves —
to `~/.mdxserve/servers.db`, a SQLite database opened through `better-sqlite3`. Its locks
are OS file locks, so a process that is killed while using the database never leaves it
locked. Every other command finds the server through that record:

| Command                                | Talks to the running server?          |
| -------------------------------------- | ------------------------------------- |
| `mdxserve roots add \| remove \| list` | Yes, over its HTTP API                |
| `mdxserve status`                      | Yes; exits 1 when nothing is running  |
| `mdxserve validate`                    | When one is running; else static only |
| `mdxserve search \| docs`              | Yes; exit 1 when nothing is running   |
| `mdxserve components …`                | No — reads the built registry         |

A second `serve` exits with an error naming the running instance's URL and pointing you at
`roots add` or `status`. A stale lock left by a crashed process is detected by pid and taken
over automatically; a stale row in `servers.db` is pruned the same way.

Roots persist in `~/.mdxserve/config.json` (or `$MDXSERVE_HOME/config.json`).
The `roots` array contains directory paths; `~` expands to your home and relative paths
resolve against the config directory. `serve` restores this list and adds any `-w` paths.
Root commands update the file. You can edit it yourself while the server is running or
stopped; a running server reloads valid changes automatically. Set `roots` to `[]` to
unmount everything. Invalid edits or a deleted config keep the last working roots active
and log an error; correcting the file resumes reloading. Invalid startup configuration
prevents startup.

Set `MDXSERVE_HOME` to move the lock and database somewhere else — useful for running a
throwaway instance side by side with your real one, since each home has its own server.

### Server identity

The first time a server starts it writes a random `serverId` (a UUID) to `config.json` and
keeps it from then on, so a client can tell one server from another however it reaches it:
through `localhost`, a LAN address or a tailnet name. Its name is the computer's hostname
without `.local`, or what you pass with `serve --name <name>` (at most 63 bytes). The id, the
name, the version, the permissions mode and the `tailscale serve` addresses are what
`getServerInfo` answers; it never names a mounted folder. Removing `serverId` makes the server
a new one to every client that knew it. Each `MDXSERVE_HOME` has its own id.

## Roots and URLs

A path given to `-w` or `roots add` is resolved against the current directory (`~` expands),
then checked by the server. It refuses a path that:

- does not exist, or is not a directory
- is `/`
- is already served, or is nested inside (or contains) a served root

URLs mirror the absolute filesystem path: `~/notes/foo.md` is served at
`/Users/you/notes/foo.md`. Anything outside a served root is a 404. The CLI verbs and the
HTTP API use the same absolute-path form.

What `/` shows depends on how many roots there are:

| Roots | `/`                                                                              |
| ----- | -------------------------------------------------------------------------------- |
| 0     | An empty state pointing at `mdxserve roots add`; updates live as roots are added |
| 1     | Redirects straight to that folder's listing                                      |
| 2+    | A list of the served roots                                                       |

Folders always show a listing. `.md` / `.mdx` files render as pages. Everything else in a
folder is listed too, muted and unclickable, so you can see what is there.

## Pairing

A server requires pairing by default (`--auth jwt`): every browser and phone pairs once before
it can read or change anything. `--auth none` turns it off, which is right for a public
read-only site and for a server only you can reach.

| Command                    | What it does                                                                                                  |
| -------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `mdxserve pair --open`     | Pairs this computer's browser: opens a link that works once                                                   |
| `mdxserve pair`            | Prints a QR code and a link for another device, which work once, for ten minutes. `--lan` for the LAN address |
| `mdxserve devices`         | Lists the paired browsers and devices, with when each was last used                                           |
| `mdxserve unpair <ids...>` | Ends those pairings; `--all` ends every one                                                                   |
| `mdxserve auth rotate-key` | Makes a new signing key, which ends every pairing                                                             |

A pairing lasts 30 days, and every use extends it. A browser keeps it in HttpOnly cookies, one
pair per host name, so the tailnet address and `127.0.0.1` are paired separately; the app keeps
it in the iOS keychain. On an iPhone, the pairing page offers "Open in app" or "Continue on
web".

The signing key is kept in the macOS keychain when the server starts in a logged-in session.
Started over SSH, before login or where there is no keychain (Linux, Windows, containers), it is
kept in `~/.mdxserve/auth-key` (mode 0600), and on a Mac startup says why. Devices paired under
one key do not work under the other. Set `MDXSERVE_KEY_STORE=keychain` or `file` to choose. The
paired devices are listed in `~/.mdxserve/auth-sessions-<key id>.json`. In a container, keep
`MDXSERVE_HOME` on a volume: a new home makes a new key and ends every pairing.

The mdxserve CLI on the same computer needs no pairing: a running server writes a random
credential to `~/.mdxserve/cli-credential` (mode 0600) that the verbs send, and removes it when
it stops. Pairing decides who may read; it does not encrypt (see
[On a trusted network](#on-a-trusted-network)).

## Exposing it on a network

The server binds to `127.0.0.1` by default. Permission mode defaults to `full` on
loopback and `restricted` on other interfaces. Startup prints the effective mode.
`localhost` is pinned to `127.0.0.1` without DNS resolution. IPv4 loopback addresses
and `::1` also default to full permissions. Other hostnames default to restricted,
even if they currently resolve to loopback.

For a public site, use [`--permissions restricted`](../README.md#hosting-a-public-reader).
It requires one explicit root, ignores saved roots, and denies all HTTP mutations
regardless of the peer address. Select it explicitly when a reverse proxy connects
to a loopback listener:

```bash
mdxserve serve --permissions restricted -w ./public --allow-host docs.example.com
```

### Which names it answers

Every request, in both permission modes, must carry a `Host` that is one of the server's own
addresses. Anything else gets `403` with a one-line `text/plain` reason, before the server
looks at the path or reads any file; the live update socket refuses it too. This is the
defence against DNS rebinding: a page on `evil.example` can make its own name resolve to
`127.0.0.1` or to your LAN address, but its requests still say `Host: evil.example`. A request
with no `Host` (HTTP/1.0) or one that is not a host name is refused the same way.

The server works out its own addresses, with no configuration:

| Answered                                                                         | When                                      | Port                                  |
| -------------------------------------------------------------------------------- | ----------------------------------------- | ------------------------------------- |
| `localhost`, `127.0.0.1`, `[::1]`, and the address the connection arrived on     | Always                                    | The listening port                    |
| The `--host` value, when it is a name                                            | Always                                    | The listening port                    |
| Every address on the network interfaces (LAN and tailnet), or only the bound one | When it listens on the network (`--host`) | The listening port                    |
| This computer's host name, with and without `.local`, and `mdxserve-<id8>.local` | When it listens on the network            | The listening port                    |
| This machine's MagicDNS name (`my-laptop.tail1234.ts.net`) and its first label   | When it listens on the network            | The listening port                    |
| The addresses `tailscale serve` publishes the server under                       | On connections from loopback              | As published (`:443` may be left out) |
| Each `--allow-host` value                                                        | Always                                    | Any, or the one the value names       |

Names compare without regard to letter case. A `Host` without a port matches the listening port
only when that port is 80. A server that listens only on loopback answers no `.local` name:
anyone on the LAN can answer multicast DNS, and could point that name at your `127.0.0.1`.

The interface addresses are read again every 10 seconds, and on a refused request at most once
a second, so a new Wi-Fi address works at once. A refused `*.ts.net` name makes the server ask
Tailscale again, at most once every 30 seconds (5 seconds after a detection that failed), so a
`tailscale serve` entry added while the server runs, or one the startup detection missed
because the CLI was slow, works from its first request. The Tailscale CLI never runs per request.

Each refused `Host` is logged once on stderr with the address it came from, for the first 20
different ones:

```text
mdxserve: refused a request with Host "evil.example:4040" from 127.0.0.1; it is not one of this server's addresses (--allow-host adds one)
```

To use a name the server cannot find (a reverse proxy, a DNS record of your own, an
`/etc/hosts` alias), restart it with `--allow-host <name>`, repeated for each name. A bare name
(`--allow-host docs.example.com`) is answered on any port; `--allow-host docs.example.com:8443`
only on that port (or with no port, when it is 80 or 443). Only allow names whose DNS you
control: a name someone else controls is what a rebinding page uses.

### Through `tailscale serve`

To read and edit from your other devices, keep the server on loopback and publish it to your
tailnet with `tailscale serve`, which proxies HTTPS on the tailnet to the local port. When
Tailscale is running and nothing publishes the server yet, startup prints the command on
stderr, for example:

```text
Tailscale is running. To open this server from your other devices over HTTPS:
  tailscale serve --bg --https=4040 http://127.0.0.1:4040
It will be at https://my-laptop.tail1234.ts.net:4040 (tailnet only).
Then restart this server to list the address here and announce it on the local network.
Open the https:// address from your other devices. Do not use --host for this.
```

The server reads the Tailscale configuration when it starts. An entry added later is answered
from its first request (see [Which names it answers](#which-names-it-answers)); restart the
server to have startup list it and the announcement carry it.

Once an entry proxies `/` to the server's port, startup lists its address as
`- Tailnet:  https://…`. The server looks for the CLI on `PATH`, then in
`/Applications/Tailscale.app/Contents/MacOS/Tailscale` on macOS and
`%ProgramFiles%\Tailscale\tailscale.exe` on Windows. Set `MDXSERVE_TAILSCALE_CLI` to use
another one, `MDXSERVE_DEBUG=1` to see why detection failed, or pass `--no-tailscale` to skip
it. Detection runs once, after the server is listening, and never delays it.

What a tailnet reader gets:

- Pages and live updates. The server answers the addresses `tailscale serve status --json`
  reports as proxying `/` to this port, only on connections from loopback, where
  `tailscale serve` connects from.
- Reading and editing, with full permissions, for each device you pair; with `--auth none`,
  every device on the tailnet can edit.
- Not the same-machine privileges: a request with a tailnet `Host` cannot mount or unmount
  roots.

### Found on the local network

A server another device can reach announces itself on the local network with Bonjour
(multicast DNS, service type `_mdxserve._tcp`), so the mdxserve app lists it without typing an
address. It announces when it listens on the network (`--host`) or has a `tailscale serve`
address, and prints one line on stderr when it does:

```text
Advertising on the local network as "my-laptop" (_mdxserve._tcp): tailnet address only. Turn off with --no-advertise.
```

A server on loopback with no `tailscale serve` address announces nothing, and opens no
multicast socket. The announcement never changes what the server listens on: a phone on the
same Wi-Fi learns the tailnet address from it and connects over Tailscale, as it would have
from a typed address. `--no-advertise` turns it off.

What anyone on the network can read from the announcement:

| Item                                                                                                                                | Example                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| The server's name (`--name`, or this computer's hostname)                                                                           | `my-laptop`                               |
| The server id, which `getServerInfo` gives anyone who can reach the server                                                          | `7f0c2c1e-…`                              |
| A host name of the server's own, `mdxserve-` and the id's first eight hex digits, and this computer's IPv4 addresses on the network | `mdxserve-7f0c2c1e.local`, `192.168.1.10` |
| The port                                                                                                                            | `4040`                                    |
| The `tailscale serve` address, which names the machine and the tailnet                                                              | `https://my-laptop.tail1234.ts.net:4040`  |
| With `--host`, the LAN address                                                                                                      | `http://mdxserve-7f0c2c1e.local:4040`     |

It carries no folder name or path, no version and no permissions mode. The server id is not a
secret and authorises nothing: the app uses it to check that an address reaches the server it
was told about. Anyone who can reach a full server can still read and edit it, announced or
not.

The responder is part of mdxserve (no extra dependency): it shares UDP port 5353 with the
system's own responder, takes `my-laptop (2)` when another server already has the name,
follows Wi-Fi changes within 10 seconds, and withdraws the announcement when the server
stops. If the network refuses it (a firewall, or macOS local network privacy), startup prints
`mdxserve: could not advertise on the local network: …` and the server runs without it.

| Platform | Notes                                                                                                                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS    | The app that starts the server needs Local Network access (System Settings, Privacy & Security, Local Network), as a terminal or process manager usually has. Without it sending fails with `EHOSTUNREACH`. |
| Linux    | Works with or without `avahi-daemon`; a host firewall must allow UDP 5353. Inside Docker's default bridge network or WSL2's NAT the announcement does not reach the LAN.                                    |
| Windows  | Windows Firewall asks once to allow Node on private networks. On a network marked Public the announcement is not seen.                                                                                      |

Mount the proxy at `/` with a target that has no path; a sub-path (`--set-path`) or a target
such as `http://127.0.0.1:4040/docs` does not work, and startup says so.
`tailscale funnel` makes the address public on the internet; startup warns when a Funnel
address reaches a server with full permissions. Turn it off with
`tailscale funnel --https=<port> off`, or run with `--permissions restricted`.

### On a trusted network

Listening on a network address serves plain HTTP: anyone on that network path can read
everything sent and change it on the way, a man-in-the-middle attack. LAN mode is not
recommended; use [`tailscale serve`](#through-tailscale-serve), which serves over HTTPS, and
open the `https://` address it gives. Startup prints a warning whenever the server listens on a
network address.

To allow full permissions on a trusted network, specify both options:

```bash
mdxserve serve --host 0.0.0.0 --permissions full --dangerous-allow-network
```

Full permissions on a non-loopback interface are rejected without the dangerous flag.
The dangerous flag alone does not change the default permission mode. These options
apply to the current invocation and are not stored in the JSON config.

Full network access exposes **all configured roots**, including roots saved during
earlier local sessions and roots added through later config edits. The following
caller restrictions still apply in full mode.

Network clients can read and search the served roots. Two things are held back for callers that are not on the same machine:

| Capability                                                 | Loopback caller | Remote caller                                                          |
| ---------------------------------------------------------- | --------------- | ---------------------------------------------------------------------- |
| `mdxserve roots add \| remove`, `addRoots` / `removeRoots` | Allowed         | `FORBIDDEN`                                                            |
| Any mutation                                               | Allowed         | Rejected with 403 when the request's `Origin` doesn't match its `Host` |

The `Origin` check means a page on another site cannot drive the write endpoints even when
the server is bound to `0.0.0.0`. The section editor and the Trash action are mutations too,
so they follow the same rule.

A remote caller of a full server can read any file in a mounted root through `getAsset`
(`/__mdxserve/getAsset?path=<absolute path>`), the endpoint images load from, except
documents, anything under `.git`, `.env` files and `.pem`/`.crt` keys. A restricted server
also refuses hidden and `node_modules` paths. Use full permissions on a network interface
only on a network you trust.

## The agent CLI

Every verb below is a thin client of the running server's HTTP API (except where noted), and
each takes `--json` for scripting. Paths are absolute, in the same form as the site's URLs.

### Verbs

| Verb                                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| -------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mdxserve validate <paths...>`         | Parses each `.md`/`.mdx` file with the same parser that builds the document tree a reader gets, and reports syntax errors (per `#`/`##` section), every break of the [document rules](#document-rules), unknown props, prop values of the wrong type, the [`id` rules](#ids-and-anchors), mermaid chart fences (`pie`/`xychart-beta`/`quadrantChart`/`sankey-beta` — use `<Chart>` instead), and comment threads in the frontmatter (malformed entries and anchors that no longer match, as warnings). Exits 1 on any error |
| `mdxserve document <file>`             | Parses one file into the JSON document tree a client receives from `getDocument`, with no server. `--json` prints the tree; without it, the table of contents with each entry's anchor                                                                                                                                                                                                                                                                                                                                      |
| `mdxserve search <query>`              | The `⌘K` search: one `<path> — <title>` line per match, with an excerpt                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `mdxserve docs [dir] [--depth n]`      | The doc tree of every served root, or of one directory                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `mdxserve roots list \| add \| remove` | Every served root; serves or stops serving absolute directories on the running server                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `mdxserve components search [q]`       | Lists the builtin components, filtered by name, description, or prop name                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `mdxserve components show <name>`      | Props table (types, defaults) and when to use a builtin                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

### What happens with no server, or no roots

| State                    | `search`, `docs`                                                                                            | `validate`                                           |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| No server running        | "No mdxserve server is running; start one with `mdxserve serve -w <dir>`", exit 1                           | Validates the file directly; the checks are the same |
| Server running, no roots | "The mdxserve server is running but serves no folders yet; add one with `mdxserve roots add <dir>`", exit 1 | Absolute path works fully                            |

### What `mdxserve validate` checks

`validate` reads the file with the parser that builds the document tree a reader gets and
checks it statically: syntax (per `#`/`##` section), the document rules, component and prop
names, prop values against each builtin's schema, ids, mermaid chart fences and comments. It
does not run or render the document; a document is data, so a builtin that throws for props it
accepted is a bug in mdxserve, shown on the page as an error box in place of that builtin.

A `pie`, `xychart-beta`, `quadrantChart`, or `sankey-beta` mermaid fence is always an `error`
diagnostic with code `mermaid-chart` — mdxserve doesn't render these, so the doc should use the
builtin `<Chart>` component (bar, line, area, histogram) or a table instead. Every other mermaid
diagram (flow, sequence, class, state, ER, gantt, timeline, gitGraph, mindmap, journey, …) is
unaffected.

### Document rules

A document can use only the builtin components, a fixed set of lowercase elements, and literal
values. `.md` and `.mdx` follow the same rules. Each break is an `error` diagnostic whose message
names the fix, and the page still renders without the offending part:

| Code                     | Raised for                                                                                           | What renders                                                    |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| `esm-not-supported`      | An `import` or `export` statement                                                                    | Nothing; the statement is ignored                               |
| `non-literal-expression` | A brace expression that is not an array, object, string, number, boolean or null, or a `{...spread}` | Nothing; a prop is dropped                                      |
| `unknown-component`      | A capitalized tag that is not a builtin                                                              | The tag's children                                              |
| `removed-component`      | `Button`, `Dropdown` or `Option`, which are no longer builtins                                       | The tag's children                                              |
| `unsupported-element`    | A lowercase tag outside the supported list; `script` and `style` lose their children too             | The tag's children                                              |
| `unsupported-attribute`  | `className`, `style`, any `on*` attribute, or a lowercase element's attribute off its allowlist      | The element, without the attribute                              |
| `invalid-href`           | A link (Markdown, `<a href>` or `Card` `href`) whose scheme is not http, https or mailto             | The link text with an empty target; a `Card` without its `href` |
| `invalid-prop`           | A builtin prop whose value does not match the type the builtin declares, or a missing required prop  | The component, without the prop                                 |
| `mdx-syntax`             | A `#`/`##` section that does not parse (a stray `{` or `<`, an unclosed tag)                         | The section's source, as text                                   |

Supported lowercase elements: `kbd`, `abbr`, `sub`, `sup`, `mark`, `b`, `i`, `u`, `s`, `em`,
`strong`, `small`, `br`, `span`, `details`, `summary`, `table`, `a`, `img` and `p`, plus `thead`,
`tbody`, `tr`, `th` and `td` inside a `table`. Their allowed attributes are `title` on `abbr`,
`open` and `id` on `details`, `href` and `title` on `a`, `src`, `alt`, `title`, `width` and
`height` on `img`, and `colspan`, `rowspan` and `align` on `th` and `td`.

A `<p>` becomes an ordinary paragraph, so a GitHub-style README header reads cleanly. Its
content is parsed as a paragraph's: the lines inside it, and the `<img>`, `<a>` and `<br>`
written on lines of their own, join into one paragraph, so a row of `<a><img /></a>` badges
stays one row. A list or a builtin inside it stays a block. Its attributes, such as
`align="center"`, are dropped without a diagnostic, since a paragraph has none; `className`,
`style`, `on*`, a spread or a non-literal value is still `unsupported-attribute` or
`non-literal-expression`, as on any tag. An unclosed `<img>` is still an `mdx-syntax` error:
write `<img … />`.

An image alone in its paragraph (a Markdown image, a reference image or an `<img>`, alone in a
`<p>` too) whose path contains `screenshot`, in any case, is shown as the `Screenshot`
builtin: its `src`, `alt` and `title` carry over, and an `<img>`'s `width` too. An image that
shares its paragraph with text, another image or a link around it stays an inline image, since
a `Screenshot` is a block.

A literal in a prop reaches the component as is. In prose, a string or number shows as its
text, an array or object as its `JSON.stringify` text, and `true`, `false` and `null` show
nothing. An empty or comment-only expression such as `{/* note */}` is allowed and shows
nothing.

### IDs and anchors

Every section, tab and stateful component has an ID in the JSON document tree that stays the
same across edits elsewhere in the document. A stateful component's authored `id` is what the
reader's state for it (the selected tab, a table's sort and filters, an open `details`) is
kept under.

| Node                                                                      | ID                                                                                                                                                 |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| A section whose heading text is unique                                    | The heading's slug: `## Install it` is `install-it`                                                                                                |
| A section whose heading text repeats                                      | Its path of slugs from the top heading, joined with `>`: `guide>install>examples`                                                                  |
| `DataTable`, `Tabs`, `Diff`, `FileTree`, `Chart`, `Screenshot`, `details` | The authored `id`: a letter, then letters, digits, `-` and `_`                                                                                     |
| A tab                                                                     | The `Tabs` id, `>`, and the tab's `value` (the label, lowercased, by default): `os>macos`                                                          |
| A screenshot image shown as `Screenshot`                                  | `~screenshot-` and the slug of its file name: `shots/Reader-Light.png` is `~screenshot-reader-light`; a second image with the same name gets `>~2` |
| Content before the first heading                                          | `~preamble`                                                                                                                                        |

A heading inside a tab is pathed from its tab (`os>macos>install`), so the same heading in
two tabs is not a repeat. These ids are what the JSON document tree (`getDocument`,
`mdxserve document`) carries, and they are the page's URL anchors: a heading, and a tab
(`#os>macos` selects that tab and scrolls to it). A fragment that matches no id goes to the
first heading whose id ends with `>` and the fragment, so `#examples` still
reaches an "Examples" heading after a second one turned both ids into paths. Repeated headings
no longer get the `-1`, `-2` anchors of earlier releases, but those still resolve: when no id
and no `>` suffix matches, `#examples-1` goes to the second heading whose own slug is
`examples`, in document order, and `#examples-2` to the third. A heading whose slug really
ends in a number, such as `## Step 1` (`step-1`), matches exactly first.

Each break of these rules is an `error` that names the fix, and the document still renders:

| Code                        | Raised for                                                                                                  | What renders                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `missing-id`                | A stateful component or `details` with no `id`                                                              | The component, with a generated ID                     |
| `invalid-id`                | An `id` that does not match the pattern                                                                     | The component, with a generated ID                     |
| `duplicate-id`              | An `id` used earlier in the document                                                                        | The later one, with a generated ID                     |
| `id-conflicts-with-heading` | An `id` equal to the slug of any heading, repeated or not                                                   | The heading keeps the anchor                           |
| `duplicate-heading`         | Two headings with the same text under the same parent                                                       | The later one, with a suffixed ID                      |
| `duplicate-tab-value`       | Two tabs with the same `value` in one `Tabs`                                                                | The later tab, with a generated value                  |
| `invalid-tab-default`       | A `defaultValue` that matches no tab                                                                        | The first tab selected                                 |
| `invalid-tabs-structure`    | Content directly inside `Tabs` that is not a `Tab`, a `Tab` outside `Tabs`, or `Tabs` inside a line of text | The content: before the tabs, or in place without tabs |

A `DataTable` names the data field that identifies each row with `rowKey`
(`rowKey="service"`), so a comment on one of its cells stays on its row when rows are added,
removed or reordered. These are errors, so `mdxserve validate` exits 1 on them, but they never
reach the reader: the table renders, sorts, filters and takes cell comments as before, and an
edit in the browser is never refused for one. Each message names the table and the fix,
suggesting a column whose values are all different when there is one:

| Code                | Raised for                                                                                                   | What happens                                                                         |
| ------------------- | ------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------ |
| `missing-row-key`   | A `DataTable` with no `rowKey`                                                                               | Rows are identified by the first column                                              |
| `invalid-row-key`   | A row with no value for `rowKey` (missing, `null` or empty), or a `rowKey` that names no column and no field | Those rows have an empty id; a key that names nothing falls back to the first column |
| `duplicate-row-key` | Two rows with the same `rowKey` value                                                                        | They are told apart by their order and other cells                                   |

The result also carries `hints`: an array of advisory strings that never affect `ok`. There are
two, both about Markdown images. One names the images whose path contains "screenshot" but
that are not alone in their paragraph, so they stay plain images rather than the `Screenshot`
builtin. The other names the images whose alt text or path mentions "screen" without
containing "screenshot", which are probably screenshots: renaming the file or writing
`<Screenshot>` frames them as a macOS window with an expand view. An image already shown as a
`Screenshot` gets no hint. The text output prints each as a `hint:` line after the
diagnostics.

## The agent skill

`skills/mdxserve/SKILL.md` teaches an agent how to write Markdown that renders well here while
staying portable: prefer plain GFM, tag every code fence, keep diagrams small, use a builtin
only when it clarifies, and validate the file afterwards. It points the agent at
`mdxserve components` and `mdxserve validate`. `skills/mdxserve-run/SKILL.md`
(`mdxserve:run`) tells an agent how to run the server: check for one, start it (under `oxmgr`
when it is installed), manage roots, stop it, and publish it with `tailscale serve`.
`mdxserve setup` installs both with
`npx skills add`, which asks in the terminal which skills to install, for which agents, where, and
whether to copy or symlink them; without a terminal it installs both globally for Claude Code,
Codex, and `~/.agents/skills`. Re-run `mdxserve setup` after upgrading (or, in a checkout, after
editing anything under `packages/server/skills/`) unless you chose to symlink them.

## The cache

The browser client ships prebuilt, so the server keeps no cache of its own. Earlier releases
pre-bundled browser dependencies under `~/.cache/mdxserve/vite/` (or
`$XDG_CACHE_HOME/mdxserve/vite/`); nothing reads that folder any more.

```bash
mdxserve cache clean          # remove what older releases left in the cache folder
```

## Environment variables

| Variable                 | Default              | Controls                                                   |
| ------------------------ | -------------------- | ---------------------------------------------------------- |
| `MDXSERVE_HOME`          | `~/.mdxserve`        | Where the server lock and `servers.db` live                |
| `MDXSERVE_CACHE_HOME`    | `~/.cache/mdxserve`  | The cache folder `mdxserve cache clean` removes            |
| `XDG_CACHE_HOME`         | `~/.cache`           | Honoured for the cache when `MDXSERVE_CACHE_HOME` is unset |
| `MDXSERVE_TAILSCALE_CLI` | `PATH`, then the app | The Tailscale CLI the server asks about `tailscale serve`  |
| `MDXSERVE_DEBUG`         | unset                | When set, startup says why Tailscale detection failed      |
| `MDXSERVE_KEY_STORE`     | keychain, then file  | Where the signing key is kept: `keychain` or `file`        |
