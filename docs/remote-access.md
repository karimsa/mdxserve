# Using mdxserve remotely

By default the server listens only on this computer. This page covers reaching it from
anywhere else: pairing, which every browser and phone does before it can read anything; the
names the server answers; publishing it to your tailnet with `tailscale serve`, the recommended
way; how the app finds it on the local network; and why listening on a network address
directly is plain HTTP that anyone on the path can read and change.

## Pairing

A server requires pairing in both auth modes: every browser and phone pairs once before it can
read or change anything. Without `--auth`, `serve` uses `defaultAuthMode` from the config (`code` unless changed):
`mdxserve config set defaultAuthMode open` makes every later start open, and `--auth code` still
starts one with codes. A running server keeps the mode it started with. In `--auth code`, a pairing code from `mdxserve devices
pair` proves you are at the computer. In `--auth open`, any browser or phone that reaches the
server pairs itself with no code, and you can still list the paired devices and unpair any of
them (a device that was unpaired can pair again with a click, so `open` is for a server only
people you trust can reach). A mode change ends every pairing: each mode has its own signing key, and a start in one mode deletes the other's, so going back never revives an old pairing.

| Command                               | What it does                                                                                                                                                                                                 |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `mdxserve pair --open`                | Pairs this computer's browser: opens a link that works once (`open`: opens the server's address)                                                                                                             |
| `mdxserve pair`                       | Prints a QR code and a link for another device, which work once, for ten minutes. `--lan` for the LAN address (`open`: the address and its QR code)                                                          |
| `mdxserve devices list`               | Lists the paired browsers and devices, with when each was last used and whether it is connected (`CONNECTED`, `--connected` lists only those) and whether it is a browser on this computer (`THIS COMPUTER`) |
| `mdxserve devices pick [--connected]` | Chooses a paired device with fzf by label or address and prints its id, for `open --device-id`                                                                                                               |
| `mdxserve devices unpair <ids...>`    | Ends those pairings; `--all` ends every one                                                                                                                                                                  |
| `mdxserve devices rotate-key`         | Makes a new signing key, which ends every pairing                                                                                                                                                            |

A pairing lasts 30 days, and every use extends it. A browser keeps it in HttpOnly cookies, one
pair per host name, so the tailnet address and `127.0.0.1` are paired separately; the app keeps
it in the iOS keychain. On an iPhone, the pairing page offers "Open in app" or "Continue on
web".

The signing key is kept in the macOS keychain when the server starts in a logged-in session.
Started over SSH, before login or where there is no keychain (Linux, Windows, containers), it is
kept in `~/.mdxserve/auth-key` (`auth-key-open` in mode `open`; mode 0600), and on a Mac startup says why. Devices paired under
one key do not work under the other. Set `MDXSERVE_KEY_STORE=keychain` or `file` to choose. The
paired devices are listed in `~/.mdxserve/auth-sessions-<key id>.json`. `~/.mdxserve/auth-mode` records the mode of the last start: changing mode deletes the
old mode's key, so on a Mac the keychain must be unlocked to change mode. In a container, keep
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

For a read-only server, use `--permissions restricted`.
It requires one explicit root, ignores saved roots, and denies all HTTP mutations
regardless of the peer address. Select it explicitly when a reverse proxy connects
to a loopback listener:

```bash
mdxserve serve --permissions restricted -w ./docs --allow-host docs.example.com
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
Then restart this server to list the address here and advertise it on the local network.
Open the https:// address from your other devices. Do not use --host for this.
```

The server reads the Tailscale configuration when it starts. An entry added later is answered
from its first request (see [Which names it answers](#which-names-it-answers)); restart the
server to have startup list it and the advert carry it.

Once an entry proxies `/` to the server's port, startup lists its address as
`- Tailnet:  https://…`. The server looks for the CLI on `PATH`, then in
`/Applications/Tailscale.app/Contents/MacOS/Tailscale` on macOS and
`%ProgramFiles%\Tailscale\tailscale.exe` on Windows. Set `MDXSERVE_TAILSCALE_CLI` to use
another one, `MDXSERVE_DEBUG=1` to see why detection failed, or pass `--no-tailscale` to skip
it. Detection runs once, after the server is listening, and never delays it.

What anyone on the tailnet gets:

- Pages and live updates. The server answers the addresses `tailscale serve status --json`
  reports as proxying `/` to this port, only on connections from loopback, where
  `tailscale serve` connects from.
- Reading and editing, with full permissions, for each device you pair; with `--auth open`,
  every device on the tailnet can pair and edit.
- Not the same-machine privileges: a request with a tailnet `Host` cannot add or remove
  roots.

### Found on the local network

A server another device can reach advertises itself on the local network with Bonjour
(multicast DNS, service type `_mdxserve._tcp`), so the mdxserve app lists it without typing an
address. It advertises when it listens on the network (`--host`) or has a `tailscale serve`
address, and prints one line on stderr when it does:

```text
Advertising on the local network as "my-laptop" (_mdxserve._tcp): tailnet address only. Turn off with --no-advertise.
```

A server on loopback with no `tailscale serve` address advertises nothing, and opens no
multicast socket. The advert never changes what the server listens on: a phone on the
same Wi-Fi learns the tailnet address from it and connects over Tailscale, as it would have
from a typed address. `--no-advertise` turns it off.

What anyone on the network can read from the advert:

| Item                                                                                                                                | Example                                   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| The server's name (`--name`, or this computer's hostname)                                                                           | `my-laptop`                               |
| The server id, which `getServerInfo` gives anyone who can reach the server                                                          | `7f0c2c1e-…`                              |
| A host name of the server's own, `mdxserve-` and the id's first eight hex digits, and this computer's IPv4 addresses on the network | `mdxserve-7f0c2c1e.local`, `192.168.1.10` |
| The port                                                                                                                            | `4040`                                    |
| The `tailscale serve` address, which names the machine and the tailnet                                                              | `https://my-laptop.tail1234.ts.net:4040`  |
| With `--host`, the LAN address                                                                                                      | `http://mdxserve-7f0c2c1e.local:4040`     |

It carries no root name or path, no version and no permission mode. The server id is not a
secret and authorises nothing: the app uses it to check that an address reaches the server it
was told about. Anyone who can reach a full server can still read and edit it, advertised or
not.

The responder is part of mdxserve (no extra dependency): it shares UDP port 5353 with the
system's own responder, takes `my-laptop (2)` when another server already has the name,
follows Wi-Fi changes within 10 seconds, and withdraws the advert when the server
stops. If the network refuses it (a firewall, or macOS local network privacy), startup prints
`mdxserve: could not advertise on the local network: …` and the server runs without it.

| Platform | Notes                                                                                                                                                                                                       |
| -------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| macOS    | The app that starts the server needs Local Network access (System Settings, Privacy & Security, Local Network), as a terminal or process manager usually has. Without it sending fails with `EHOSTUNREACH`. |
| Linux    | Works with or without `avahi-daemon`; a host firewall must allow UDP 5353. Inside Docker's default bridge network or WSL2's NAT the advert does not reach the LAN.                                          |
| Windows  | Windows Firewall asks once to allow Node on private networks. On a network marked Public the advert is not seen.                                                                                            |

Mount the proxy at `/` with a target that has no path; a sub-path (`--set-path`) or a target
such as `http://127.0.0.1:4040/docs` does not work, and startup says so.
`tailscale funnel` makes the address public on the internet; startup warns when a Funnel
address reaches a server with full permissions. Turn it off with
`tailscale funnel --https=<port> off`, or run with `--permissions restricted`.

### On a trusted network

Listening on a network address serves plain HTTP: anyone on that network path can read
everything sent and change it on the way, a man-in-the-middle attack. serving on the network this way is not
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

Network clients can read and search the roots. Two things are held back for callers that are not on the same machine:

| Capability                                                 | Loopback caller | Remote caller                                                          |
| ---------------------------------------------------------- | --------------- | ---------------------------------------------------------------------- |
| `mdxserve roots add \| remove`, `addRoots` / `removeRoots` | Allowed         | `FORBIDDEN`                                                            |
| Any mutation                                               | Allowed         | Rejected with 403 when the request's `Origin` doesn't match its `Host` |

The `Origin` check means a page on another site cannot drive the write endpoints even when
the server is bound to `0.0.0.0`. The section editor and the Trash action are mutations too,
so they follow the same rule.

A remote caller of a full server can read any file in a root through `getAsset`
(`/__mdxserve/getAsset?path=<absolute path>`), the endpoint images load from, except
documents, anything under `.git`, `.env` files and `.pem`/`.crt` keys. A restricted server
also refuses hidden and `node_modules` paths. Use full permissions on a network interface
only on a network you trust.
