---
name: mdxserve:run
description: Use when starting, stopping or reaching the mdxserve server, adding or removing its roots, running it under oxmgr, or opening it from another device with tailscale serve. For writing the documents it serves, use the mdxserve skill.
allowed-tools: Bash, Read
---

# Running mdxserve

There is one mdxserve server per user. It listens on `127.0.0.1:4040` by default and serves
every root added to it. Reuse the running server: add a root to it instead of starting
a second one.

## 1. Check for a running server

```sh
mdxserve status
```

It prints the pid, the port and the roots, or says no server is running. Add
`--json` to parse it. If one is running, skip to step 3.

## 2. Start it

With `oxmgr` installed, start it under `oxmgr` (step 4) so it outlives your session.
Otherwise:

```sh
mdxserve serve -w <dir>
```

- `-w <dir>` adds a root; repeat it for more. You can also start with none and add them
  later (step 3).
- `-p <n>` picks the port. When the port is taken, the server falls back to a free one and
  says so; read the port it printed, or `mdxserve status`.
- Pairing is on by default (`--auth code`): a browser or phone reads only after it is paired with
  a pairing code (section 6). The `mdxserve` verbs on this computer need nothing. `--auth open`
  lets any browser or phone that reaches the server pair itself, with no code; use it only when
  the user asks for it. Without `--auth`, `serve` uses `defaultAuthMode` from the config
  (`mdxserve config get <key>`); setting it to `open` with `mdxserve config set <key> <value>`
  makes every later start open, so do that only when the user asks for it.
- `--permissions full` (the default on loopback) lets a paired browser or phone edit, comment and add
  roots. `--permissions restricted` is read-only, serves exactly one `-w` folder, and needs
  its own `MDXSERVE_HOME` when another server is running. It still requires pairing, and
  startup says so.
- `--host <addr>` binds another interface. A non-loopback host defaults to restricted.
- The server answers only requests whose `Host` is one of its own addresses (loopback, its LAN
  and tailnet addresses, `<hostname>.local`, its `tailscale serve` addresses). Anything else
  gets `403 mdxserve refused this request`, which is its DNS rebinding defence. Behind a
  reverse proxy or a custom DNS name, add `--allow-host <name>` (repeatable).
  `--dangerous-allow-network` allows full permissions there, which lets anyone on that
  network edit the documents. A network address serves plain HTTP: anyone on the network path
  can read and change what is sent, so serving on the network this way is not recommended. To reach the server from
  your own devices, use Tailscale (step 5), open its `https://` address, and keep the default
  host.

A foreground `mdxserve serve` stops when the shell that started it exits, and an agent's
shell exits with its session. Without `oxmgr`, ask the user to run it in their own terminal.

To stop a server: `oxmgr stop mdxserve` when `oxmgr` runs it, otherwise `kill <pid>` with
the pid from `mdxserve status`. There is no stop verb.

## 3. Add, list and remove roots

These act on the running server:

```sh
mdxserve roots add <dir> [<dir>...]
mdxserve roots list
mdxserve roots remove <dir> [<dir>...]
```

A root may not be `/`, and may not sit inside or contain another root.

## 4. Run it under oxmgr

```sh
command -v oxmgr
oxmgr list
```

If `oxmgr list` shows an `mdxserve` entry, reuse it: `oxmgr status mdxserve` shows it and
`oxmgr logs mdxserve` shows its output, including the URLs and any Tailscale lines. Start
it if it is stopped: `oxmgr restart mdxserve`.

Otherwise start one:

```sh
oxmgr start --name mdxserve "mdxserve serve -w <dir>"
```

After upgrading mdxserve, run `oxmgr restart mdxserve` so the new version serves.

## 5. Open it from another device with Tailscale

`tailscale serve` publishes the loopback server to the user's tailnet over HTTPS. The
server keeps listening on `127.0.0.1`; live updates work through it.

The CLI is `tailscale` when it is on `PATH`. The Mac App Store build keeps it at
`/Applications/Tailscale.app/Contents/MacOS/Tailscale`, and on Windows it is
`C:\Program Files\Tailscale\tailscale.exe`.

When Tailscale is running and nothing publishes the server yet, the server prints the
command at startup (on stderr), with the CLI path and a free HTTPS port filled in. For a
server on port 4040 it is:

```sh
tailscale serve --bg --https=4040 http://127.0.0.1:4040
```

The tailnet address works from its first request. Restart the server to have it list the
address as `https://<machine>.<tailnet>.ts.net:4040` and advertise it on the local network.

- Check what is published: `tailscale serve status`.
- Turn it off: `tailscale serve --https=4040 off`.
- Mount it at `/` with a target that has no path. A sub-path such as `--set-path=/docs`, or
  a target such as `http://127.0.0.1:4040/docs`, does not work, and the server says so.
- With full permissions, every device on the tailnet can edit the documents. Tell the user
  before running the command on a shared tailnet.
- `tailscale funnel` makes the address public on the internet. The server warns when a
  Funnel address reaches it with full permissions. Turn it off with
  `tailscale funnel --https=<port> off`, or restart with `--permissions restricted`.

Set `MDXSERVE_TAILSCALE_CLI=<path>` to use a specific CLI, or pass `--no-tailscale` to
`mdxserve serve` to skip all of this.

A server with a `tailscale serve` address, or one listening on the network, also advertises
itself on the local network with Bonjour (`_mdxserve._tcp`) so the mdxserve app finds it, and
says so in one stderr line. It advertises the server's name, id, port and tailnet address,
never a root. Pass `--no-advertise` to turn it off. Changing the Tailscale configuration is the user's
call: show them the command rather than running it unasked.

## 6. Pairing

A server in the default mode answers a browser or a phone only once it is paired. The
`mdxserve` verbs (`status`, `roots`, `docs`, `search`, `validate`) work without pairing: the
running server writes a credential to `~/.mdxserve/cli-credential` that they send. Never read,
print or copy that file, and never send its contents anywhere.

- A link you hand the user opens the "not paired" page until their browser is paired. When the
  user asks to pair, run `mdxserve pair --open`: it opens a paired browser on this computer.
- For a phone or another device, run `mdxserve pair` and let the user scan the QR code it
  prints, or open the link on that device. The code works once, for ten minutes. On an `open`
  server it prints the server's address and its QR code instead: opening it pairs the device.
- Never paste a pairing link or code into a document, a commit, an issue or a message. It lets
  whoever has it pair.
- `mdxserve devices list` lists paired devices, and its `CONNECTED` column says which are
  connected now (`--connected` lists only those) and its `THIS COMPUTER` column which are
  browsers on this computer; `mdxserve devices unpair <id>` (or `--all`) ends pairings. Ask the
  user before unpairing anything.
- `mdxserve open <path> --device-id <id>` shows a document to the user on that paired device
  (opening the browser when it is one on this computer whose tab is closed). Without a terminal,
  which is how you run it, `--device-id` is required: without it the command refuses with
  `device-id-required` and lists the paired devices (id, label, connected, this computer). Pick
  the connected one the user means, or ask which. Run it when the user asks to see a document
  you wrote. It says whether the device opened it, asked the reader first (unsaved edits), did
  not answer, or why it was refused; with no paired device, pair one with
  `mdxserve pair --open` first.
- Startup prints `- Auth: code (N paired)` (or `open`) and `- Key:` with where the signing key is kept. On a
  Mac, a server started over SSH or before login keeps the key in a file and says why; devices
  paired under the keychain key do not work in that run. Start it from a logged-in session
  (oxmgr from the user's terminal does).
