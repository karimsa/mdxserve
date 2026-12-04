# mdxserve for power users

The [README](../README.md) gets you serving a folder. This page is what sits underneath: how
the single server is found and shared, what the rules for roots and URLs are, and the full
story on the agent CLI and the cache. Two topics have pages of their own:

- [The mdxserve document format](./document-spec.md): the document rules, node ids,
  document metadata, comments and what `mdxserve validate` checks
- [Using mdxserve remotely](./remote-access.md): pairing, the names the server answers,
  `tailscale serve`, discovery on the local network and plain HTTP on a trusted network

## One server per user

Only one `mdxserve serve` runs per user at a time. On start it takes a pid lockfile at
`~/.mdxserve/server.lock` and writes its record — pid, port, host, and its roots —
to `~/.mdxserve/servers.db`, a SQLite database opened through `better-sqlite3`. Its locks
are OS file locks, so a process that is killed while using the database never leaves it
locked. Every other command finds the server through that record:

| Command                                | Talks to the running server?          |
| -------------------------------------- | ------------------------------------- |
| `mdxserve roots add \| remove \| list` | Yes, over its HTTP API                |
| `mdxserve status`                      | Yes; exits 1 when nothing is running  |
| `mdxserve validate`                    | When one is running; else static only |
| `mdxserve search \| docs`              | Yes; exit 1 when nothing is running   |
| `mdxserve open`                        | Yes; exit 1 when nothing is running   |
| `mdxserve components …`                | No — reads the built registry         |
| `mdxserve config …`                    | No — reads and writes `config.json`   |

A second `serve` exits with an error naming the running server's URL and pointing you at
`roots add` or `status`. A stale lock left by a crashed process is detected by pid and taken
over automatically; a stale row in `servers.db` is pruned the same way.

Set `MDXSERVE_HOME` to move the lock, the database and the config somewhere else — useful for
running a throwaway server side by side with your real one, since each home has its own server.

### The config

The server settings live in `~/.mdxserve/config.json` (or `$MDXSERVE_HOME/config.json`). Every
key is optional; a key that is not in the file has its default:

| Key                      | Default      | What it does                                                                                                           | A change under a running server |
| ------------------------ | ------------ | ---------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| `roots`                  | `[]`         | The folders the server serves                                                                                          | Applies within 2 s              |
| `serverId`               | none         | The server's id, written on its first start (see [Server identity](#server-identity))                                  | Ignored until restart           |
| `defaultAuthMode`        | `"code"`     | The auth mode `serve` starts with when `--auth` is not given: `code` (pairing code) or `open`                          | Ignored until restart           |
| `updateNotifier.enabled` | `true`       | Whether the CLI checks npm for a newer version, at most once a day. `NO_UPDATE_NOTIFIER` also turns it off             | The next command uses it        |
| `diagrams.agent`         | detected     | The diagram agent: `codex`, `claude` or `disabled`. Unset, the server uses the first signed-in agent it finds at start | The next conversion uses it     |
| `diagrams.models.codex`  | `gpt-6-luna` | The model Codex converts diagrams with                                                                                 | The next conversion uses it     |
| `diagrams.models.claude` | `haiku`      | The model Claude Code converts diagrams with                                                                           | The next conversion uses it     |

`mdxserve config` reads and changes it, with or without a running server; a running server
sees the change through its watch on the file:

| Command                             | Does                                                                             |
| ----------------------------------- | -------------------------------------------------------------------------------- |
| `mdxserve config list [--json]`     | Every setting, its value and whether it was `(set)`, `(default)` or `(detected)` |
| `mdxserve config get <key>`         | One setting's value                                                              |
| `mdxserve config set <key> <value>` | Checks and writes one setting                                                    |
| `mdxserve config unset <key>`       | Removes one setting from the file, so its default (or detection) applies again   |

For example, `mdxserve config set defaultAuthMode open` makes every later `mdxserve serve`
start with browsers pairing themselves, without a code, and `mdxserve config set updateNotifier.enabled false` turns the update
check off. `roots` changes with `mdxserve roots add` and `remove`, and `serverId` cannot be
set. A default is never written to the file, and a key mdxserve does not know is kept.

The whole file is valid or it is not. A server refuses to start on an invalid file and prints
the reason, naming the key. A running server keeps its last valid config when the file becomes
invalid or is deleted, logs the reason once, and picks the file up again once it is fixed.

The `roots` array contains folder paths; `~` expands to your home and relative paths
resolve against the config directory. `serve` restores this list and adds any `-w` paths.
Root commands update the file. You can edit it yourself while the server is running or
stopped; a running server reloads valid changes automatically. Set `roots` to `[]` to
remove every root. A root that does not exist, is `/` or is nested in another keeps the last
working roots active and logs an error; correcting the file resumes reloading.

### Server identity

The first time a server starts it writes a random `serverId` (a UUID) to `config.json` and
keeps it from then on, so a client can tell one server from another however it reaches it:
through `localhost`, a LAN address or a tailnet name. Its name is the computer's hostname
without `.local`, or what you pass with `serve --name <name>` (at most 63 bytes). The id, the
name, the version, the permission mode and the `tailscale serve` addresses are what
`getServerInfo` answers; it never names a root. Removing `serverId` makes the server
a new one to every client that knew it. Each `MDXSERVE_HOME` has its own id.

## Roots and URLs

A path given to `-w` or `roots add` is resolved against the current directory (`~` expands),
then checked by the server. It refuses a path that:

- does not exist, or is not a folder
- is `/`
- is already a root, or is nested inside (or contains) a root

URLs mirror the absolute filesystem path: `~/notes/foo.md` is served at
`/Users/you/notes/foo.md`. Anything outside every root is a 404. The CLI verbs and the
HTTP API use the same absolute-path form.

What `/` shows depends on how many roots there are:

| Roots | `/`                                                                              |
| ----- | -------------------------------------------------------------------------------- |
| 0     | An empty state pointing at `mdxserve roots add`; updates live as roots are added |
| 1     | Redirects straight to that folder's listing                                      |
| 2+    | A list of the roots                                                              |

Folders always show a listing. `.md` / `.mdx` files render as documents. Everything else in a
folder is listed too, muted and unclickable, so you can see what is there.

## The agent CLI

Every verb below is a thin client of the running server's HTTP API (except where noted), and
each takes `--json` for scripting. Paths are absolute, in the same form as the reader's URLs.

### Verbs

| Verb                                      | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mdxserve validate <paths...>`            | Parses each `.md`/`.mdx` file with the same parser that builds the document tree a reader gets, and reports syntax errors (per `#`/`##` section), every break of the [document rules](./document-spec.md#document-rules), unknown props, prop values of the wrong type, the [`id` rules](./document-spec.md#node-ids), mermaid chart fences (`pie`/`xychart-beta`/`quadrantChart`/`sankey-beta` — use `<Chart>` instead), and comment threads in the frontmatter (malformed entries and anchors that no longer match, as warnings). Exits 1 on any error |
| `mdxserve search <query>`                 | The `⌘K` search: one `<path> — <title>` line per match, with an excerpt                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `mdxserve docs [dir] [--depth n]`         | The listing of every root, or of one folder                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `mdxserve open <path> [--device-id <id>]` | Shows the document on a paired device: the one `--device-id` names (ids from `mdxserve devices list` or `mdxserve devices pick`), or, at a terminal without it, the connected device you choose with fzf. Without a terminal it refuses with `device-id-required` and lists the paired devices. A connected device opens it, or asks first when it has unsaved edits; a browser on this computer that is not connected is opened at the document. Waits at most 5 s for the device; exit 1 for every refusal, `--json` for one JSON object               |
| `mdxserve roots list \| add \| remove`    | Every root; adds or removes roots (absolute folders) on the running server                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `mdxserve components search [q]`          | Lists the builtin components, filtered by name, description, or prop name                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `mdxserve components show <name>`         | Props table (types, defaults) and when to use a builtin                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |

### What happens with no server, or no roots

| State                    | `search`, `docs`                                                                                          | `validate`                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| No server running        | "No mdxserve server is running; start one with `mdxserve serve -w <dir>`", exit 1                         | Validates the file directly; the checks are the same |
| Server running, no roots | "The mdxserve server is running but serves no roots yet; add one with `mdxserve roots add <dir>`", exit 1 | Absolute path works fully                            |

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

The web client ships prebuilt, so the server keeps no cache of its own. Earlier releases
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
| `NO_UPDATE_NOTIFIER`     | unset                | When set, the CLI never checks for a newer version         |
