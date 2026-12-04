# `mdxserve devices pick`: choose a paired device by name or address

Terms: **Paired device**, **Connected**, **This computer** and **Open request** in
[`GLOSSARY.md`](../../GLOSSARY.md). Status: implemented. Changes [`open-command.md`](open-command.md):
drops U2 and S8–S10.

## The problem

`mdxserve open` takes a paired device's 16-character id. Nobody remembers those: today the
operator runs `mdxserve devices list`, finds the row by its label or the address it paired from,
and copies the id. Without `--device-id`, `open` guesses (the one paired device on this computer)
and refuses when there are several, which is the case that most needs help.

## Requirements

### User requirements

| ID  | Requirement                                                                                                                                | Priority |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| U1  | The operator shall be able to choose a paired device by typing part of its label or address, and get its id on stdout.                     | P0       |
| U2  | The operator at a terminal shall be able to run `mdxserve open <path>` without an id and choose the connected paired device to show it on. | P0       |
| U3  | An agent, or anything without a terminal, shall be told to pass `--device-id`, with the paired devices it can name, in one refusal.        | P0       |
| U4  | The operator shall see, in `mdxserve devices list`, which paired devices are connected, and be able to list only those.                    | P1       |

### System requirements

| ID  | Requirement                                                                                                                                                                           | Traces to |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| S1  | `listSessions` shall return `connected: boolean` for each paired device: whether it holds a live update connection now.                                                               | U4        |
| S2  | `devices list` shall show a `CONNECTED` column, and `--json` shall carry `connected`.                                                                                                 | U4        |
| S3  | `devices list --connected` and `devices pick --connected` shall show only connected paired devices.                                                                                   | U2, U4    |
| S4  | `devices pick` shall list redeemed pairings only (no waiting pairing), connected first, then on this computer, then the most recently refreshed.                                      | U1        |
| S5  | `devices pick` shall match on label and the address the device paired from, never on the id, and print only the chosen id on stdout.                                                  | U1        |
| S6  | `devices pick` shall choose without showing the picker when exactly one paired device is listed.                                                                                      | U1        |
| S7  | `devices pick` shall exit non-zero with empty stdout when the operator cancels, nothing matches, or no paired device is listed.                                                       | U1        |
| S8  | `devices pick` shall fail with `fzf not found (brew install fzf)` when fzf is not on the `PATH`.                                                                                      | U1        |
| S9  | Without `--device-id`, with stdin and stderr both terminals and no `--json`, `open` shall run the picker with `--connected` and send the open request to the paired device chosen.    | U2        |
| S10 | When the operator cancels that picker, `open` shall send nothing and exit 130.                                                                                                        | U2        |
| S11 | Otherwise, without `--device-id`, `open` shall refuse with `device-id-required`, listing every paired device's id, label, whether it is connected and whether it is on this computer. | U3        |
| S12 | With no connected paired device, or without fzf, the terminal case shall give the S11 refusal; without fzf it adds the S8 line.                                                       | U2, U3    |
| S13 | `openDocument` shall require `deviceId`; the server no longer chooses a paired device.                                                                                                | U3        |

## Design

### `devices pick`

`runDevicesPick` lives in `src/cli/devices.ts` beside `runDevices` and calls the same
`listSessions`. It writes one tab-separated line per paired device to fzf's stdin:

```
<id>\t<label>\t<redeemedFrom>\t<connected>\t<this computer>\t<last refresh>
```

and runs:

```
fzf --delimiter '\t' --with-nth 2.. --header '<column names>' --select-1 --exit-0
```

`--with-nth 2..` hides the id but fzf returns the whole line; the verb prints the first field.
fzf draws its interface on `/dev/tty`, so `mdxserve open x.md --device-id "$(mdxserve devices pick)"`
works. `devices pick` has no `--json`: its output is already only the id.

### Running fzf

`src/infra/process-runner.ts` stays the only process-spawning adapter, and neither of its runners
fits: `runInteractive` inherits stdout, so the choice cannot be read, and `runProcess` spawns
`detached`, which on macOS and Linux starts a new session with no controlling terminal, so fzf
cannot open `/dev/tty`; it also has a timeout. A third runner, `runPicker(command, args, input)`:

- stdio `["pipe", "pipe", "inherit"]`, not detached, no timeout
- writes `input` to stdin and closes it
- ignores `SIGINT` while the child runs, as `runInteractive` does, and resolves `{ code, stdout }`

The verb takes it through `deps`, so tests script fzf's answer.

### `open`

`runOpen` gains a `picker` dependency and a `terminal: boolean` (stdin and stderr both TTYs).
Without `--device-id`:

1. With a terminal and no `--json`: ask `listSessions`, keep the connected paired devices, run the
   same picker function `devices pick` uses, in-process. Chosen: send the open request with that
   id. Cancelled: exit 130.
2. Otherwise, or with no connected paired device, or without fzf: refuse with
   `device-id-required`, built from the same `listSessions` answer:

```
mdxserve: pass --device-id; paired devices:
<id>  <label>  connected  this computer
```

With `--json`, that is `{ "kind": "device-id-required", "devices": [...] }`. With no paired device
at all, the refusal names `mdxserve devices pair`.

### Server

`listSessions` reads `connected` from the live update rooms (`paired-device:<id>`) through the
`DeviceConnections` port. `openDocument`'s input requires `deviceId`; `OpenRequestService` loses
its choice of device and the `no-device` and `several-devices` outcomes. A browser on this
computer that is paired but not connected is still started with `--device-id` (U12 in
`open-command.md`).

## Tasks

- [x] `connected` in `listSessions`, `CONNECTED` column and `--connected` in `devices list`
- [x] `runPicker` in `src/infra/process-runner.ts`
- [x] `devices pick` with `--connected`
- [x] `open`: terminal picker, `device-id-required` refusal
- [x] `openDocument` requires `deviceId`; delete the server's choice of device
- [x] Update `open-command.md` (drop U2 and S8–S10) and the `open` help text
- [x] Tests in `tests/cli/`, `tests/open-request/`, `tests/auth/`; `yarn deadcode`

## Changelog

- 2026-12-03: First draft.
- 2026-12-03: Implemented every task. `connected` is `presence !== "none"` from the existing `DeviceConnections` port, so the port is unchanged. `devices pick` and `open` share `pickDevice` in `src/cli/devices.ts`; `CommandOutcome.exitCode` is now any number so `open` can exit 130.
