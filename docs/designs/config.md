# Config: one schema for the server's settings

## The Problem

A person who runs mdxserve has three kinds of choices to make about their server, and each is
kept in a different way today:

- **The diagram agent** is in `config.json`, validated by hand in `PreferencesService`.
- **The auth mode** is a flag, `serve --auth`. A person who wants a server without a pairing code has to
  pass `--auth open` on every start, and in every `oxmgr` entry and script that starts it.
- **The update check** is a flag, `--no-update-notifier`, on every command. Turning it off for
  good means a shell alias or an environment variable.

`config.json` already exists (`$MDXSERVE_HOME/config.json`, by default `~/.mdxserve/config.json`)
and already holds `roots`, `serverId` and `diagrams`. Three modules read and write it through
`packages/server/src/infra/config.ts`, whose schema knows only `roots`. So:

- Nothing says in one place what the file may contain or what each key defaults to.
- Only the roots reload when the file changes. A diagram agent edited by hand is read on the next
  request by accident of how `PreferencesService` is written, not by design.
- A diagram agent is chosen only when someone runs `mdxserve setup` or opens Settings. A server
  started any other way has no diagram agent, even with Claude Code signed in on the machine.
- The code calls the same idea "preferences" in some places and "settings" in others, on the
  server and in both clients.

The impact is small per person and constant: flags repeated in every start command, a feature
that looks missing until someone finds its setting, and a file whose rules live in three modules.

## Requirements

Terms are the glossary's: a **setting** is one value a person chooses; a **server setting** is
kept by the server; a **client setting** is kept on one device; the **config** is a server's
stored settings.

Priority: P0 must ship in this change, P1 ships in this change unless it blocks P0.

### User requirements

| ID  | Requirement                                                                                                                                          | Priority |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| U1  | The server owner shall be able to make `mdxserve serve` start without pairing by changing one setting once.                                          | P0       |
| U2  | The server owner shall be able to turn the update check off for every later command by changing one setting once.                                    | P0       |
| U3  | The server owner shall be able to read every server setting's current value with one command.                                                        | P0       |
| U4  | The server owner shall be able to tell, for each value that command prints, whether it was set, is the default, or was detected.                     | P1       |
| U5  | The server owner shall be able to change a server setting with one command, without opening a file.                                                  | P0       |
| U6  | The server owner shall be able to change a root, the update check or the diagram agent in `config.json` and have a running server use it within 2 s. | P0       |
| U7  | The server owner who has one signed-in diagram agent shall be able to convert a diagram without choosing an agent first.                             | P0       |
| U8  | The server owner who has two signed-in diagram agents shall be able to choose which one `mdxserve setup` saves.                                      | P1       |
| U9  | The server owner whose script passes `--no-update-notifier` shall be shown the command that replaces it.                                             | P1       |
| U10 | The server owner with a `config.json` written by mdxserve 0.8.1 shall keep their roots, server id and diagram agent after upgrading.                 | P0       |
| U11 | A paired device shall not be able to change the default auth mode.                                                                                   | P0       |

### System requirements

| ID  | Requirement                                                                                                               | Priority |
| --- | ------------------------------------------------------------------------------------------------------------------------- | -------- |
| S1  | The config schema shall parse `{}` into the default config.                                                               | P0       |
| S2  | The server shall resolve its auth mode as the `--auth` flag, then `defaultAuthMode`, then `code`.                         | P0       |
| S3  | A running server shall keep the auth mode it started with when `defaultAuthMode` changes.                                 | P0       |
| S4  | A server shall refuse to start when `config.json` is not valid, printing the reason.                                      | P0       |
| S5  | A running server shall keep its last valid config when `config.json` becomes invalid, and log the reason once per change. | P0       |
| S6  | A write to `config.json` shall keep every key the schema does not know.                                                   | P0       |
| S7  | A write to `config.json` shall not add a key whose value is only its default.                                             | P0       |
| S8  | The server shall not write a detected diagram agent to `config.json`.                                                     | P0       |
| S9  | The server shall be listening before diagram agent detection starts.                                                      | P0       |
| S10 | The update check shall not run when `NO_UPDATE_NOTIFIER` is set.                                                          | P0       |
| S11 | The HTTP API shall offer no procedure that writes `defaultAuthMode` or `updateNotifier.enabled`.                          | P0       |
| S12 | The clients' stored client settings shall keep their storage keys.                                                        | P0       |
| S13 | No mutable config state shall live at module scope: a test shall be able to build a `ConfigService` on a temporary file.  | P0       |

### Descoped

- **Switching the auth mode of a running server.** It would create or discard the signing key,
  the paired devices, the CLI credential and the Bonjour advert mid-flight. A restart does it.
- **A general "set server settings" procedure.** It would let any paired device turn pairing off
  for the next start (U11).
- **Shared storage or a schema for client settings.** Each client keeps its own; nothing about a
  layout setting needs the server.
- **Changing a client's behaviour.** The clients are renamed only.

## Solution

### Data model

`config.json` keeps its place and its existing keys. Two keys are new.

```mermaid
classDiagram
    class Config {
        roots: string[] = []
        serverId?: uuid
        defaultAuthMode: "code" | "open" = "code"
        updateNotifier: UpdateNotifier
        diagrams: Diagrams
    }
    class UpdateNotifier {
        enabled: boolean = true
    }
    class Diagrams {
        agent?: "codex" | "claude" | "disabled" | "auto"
        models: Models
    }
    class Models {
        codex: string = "gpt-6-luna"
        claude: string = "haiku"
    }
    Config --> UpdateNotifier
    Config --> Diagrams
    Diagrams --> Models
```

`packages/server/src/config/schema.ts` holds the one schema (zod 4):

```ts
export const AUTH_MODES = ["code", "open"] as const; // from @mdxserve/shared/auth-mode
export const DIAGRAM_AGENT_SETTINGS = ["codex", "claude", "disabled"] as const;

const diagramModel = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/);

export const configSchema = z.looseObject({
	roots: z.array(z.string().min(1)).default([]),
	serverId: z.uuid().optional(),
	defaultAuthMode: z.enum(AUTH_MODES).default("code"),
	updateNotifier: z.looseObject({ enabled: z.boolean().default(true) }).prefault({}),
	diagrams: z
		.looseObject({
			agent: z.enum([...DIAGRAM_AGENT_SETTINGS, "auto"]).optional(),
			models: z
				.object({
					codex: diagramModel.default("gpt-6-luna"),
					claude: diagramModel.default("haiku"),
				})
				.prefault({}),
		})
		.prefault({}),
});
export type Config = z.infer<typeof configSchema>;
export const DEFAULT_CONFIG: Config = configSchema.parse({});
```

Rules the schema and the service enforce together:

- **Defaults apply at parse, never on disk.** A missing file reads as `{}`. A write changes the
  raw object that was read, not the parsed one, so a default is never written (S7).
- **Unknown keys survive.** Every object is loose; the raw object is what gets written (S6).
- **`serverId` has no default.** It is identity the server creates on its first start, not a
  setting. An invalid one makes the file invalid, which stops the start as it does today.
- **`diagrams.agent` unset, or the old `"auto"`, means "detect".** `"disabled"` is a choice.
- **The whole file is valid or it is not.** No per-key fallback: a typo in `defaultAuthMode`
  must not silently turn pairing on or off.

Where each setting takes effect:

| Key                      | Read                                   | A change under a running server |
| ------------------------ | -------------------------------------- | ------------------------------- |
| `roots`                  | at start, and on every change          | applies within 2 s, as today    |
| `serverId`               | at start                               | ignored until restart           |
| `defaultAuthMode`        | by `serve`, when `--auth` is absent    | ignored until restart, silently |
| `updateNotifier.enabled` | once by each CLI command               | the next command uses it        |
| `diagrams.*`             | at every diagram conversion or request | the next conversion uses it     |

### Control flow

#### `ConfigService` (`packages/server/src/config/service.ts`)

The module is `src/config/` with `schema.ts` and `service.ts`, and no `controller.ts` (like
`setup/`). It replaces `src/infra/config.ts` and `src/preferences/`, both deleted.

```ts
class ConfigService {
	constructor(file: string);
	/** Read and parse the file; a missing file is `{}`. Never creates it. */
	load(): { kind: "ok" } | { kind: "error"; message: string };
	/** The last valid config, defaults applied. Call it at each use; never keep the result. */
	current(): Config;
	/** Whether the file itself holds this key (dotted path), for `config list`. */
	isSet(key: string): boolean;
	/** Change the raw file: read, apply, validate, write. Creates the file on first write. */
	update(change: (raw: Record<string, unknown>) => Record<string, unknown>): UpdateResult;
	/** Poll the file every 250 ms; returns a function that stops. */
	watch(onError: (message: string) => void): () => void;
	/** Called after the parsed config changes. Returns a function that unsubscribes. */
	onChange(listener: (next: Config, previous: Config) => void): () => void;
}
type UpdateResult =
	{ kind: "ok" } | { kind: "invalid"; message: string } | { kind: "error"; message: string };
```

- **State** is on the instance: the raw object, the parsed config, the file content it came from,
  the listeners (S13).
- **`update`** keeps the guard `writeConfig` has today: write a temporary file (mode `0600`),
  compare the file's content with what was read, rename. When the content changed underneath it,
  it reads again and retries once, then returns `error`. It validates the changed raw object with
  `configSchema` before writing and returns `invalid` with the zod message otherwise. After a
  write it updates its own state and calls the listeners, without waiting for the poll.
- **`watch`** uses `fs.watchFile(file, { interval: 250, persistent: false })`, the poll
  `RootsService.watchConfig` uses today, so an editor's replace-on-save and a delete-and-recreate
  both show up. On a change it loads; an invalid file keeps the last valid config and calls
  `onError` once for that content (S5). Listeners run only when the parsed config differs
  (`node:util` `isDeepStrictEqual`).
- **A deleted file while running** is an error to `onError`, not an empty config: the roots must
  not vanish because a file was moved. (Today's rule, kept.)

#### Who holds it

`startServer` (`src/http/start.ts`) creates one `ConfigService` for `mdxserveHome()/config.json`
right after it takes the server lock, calls `load()` (an error releases the lock and is returned,
S4), starts `watch` once the server listens, and stops it on close. It is passed to:

```text
startServer
  config = new ConfigService(home/config.json); config.load()
  readOrCreateServerId(config)                 # server-info/server-id.ts, via config.update
  new RootsService(cwd, home, [], restricted ? undefined : config)
    roots.initialize(inputs)                   # reads config.current().roots, adds -w inputs
    config.onChange -> roots.reload()          # when next.roots differs from previous.roots
  new DiagramsService(config, localAgentPort(), ...)
  listen
  config.watch(logError)
  diagrams.detect()                            # not awaited (S9); getDiagramSettings waits for it
```

- **`RootsService`** takes a `ConfigService` where it took a path. It reads
  `config.current().roots` and writes with `config.update`. Its `watchConfig` and its own
  `watchFile` are deleted; it subscribes with `onChange`. A restricted server still passes
  `undefined`: it ignores the file's roots and never writes them.
- **`readOrCreateServerId(config)`** and **`readServerId(config)`** take the service. The offline
  path of `devices rotate-key` builds a `ConfigService`, calls `load()` and reads the id.
- **One-shot readers** (CLI commands) build a `ConfigService`, call `load()` and `current()`, and
  never watch. Two processes constructing it is fine: there is no container.
- `AGENTS.md`'s architecture section lists `config/` among the domain modules without a
  controller, drops `preferences/`, and adds `ConfigService` to the per-process state.

#### Auth mode

- `serve --auth <mode>` loses its commander default. The `serve` action builds a `ConfigService`,
  loads it, and passes `auth: opts.auth ?? config.current().defaultAuthMode` to `startServer`
  (S2). An invalid file prints `mdxserve: <message>` and exits 1.
- The flag's help says: `(default: defaultAuthMode in the config, code unless changed)`.
- `startServer` itself is unchanged: called without `auth` (tests, embedders) it is `open`.
- Nothing subscribes to `defaultAuthMode` (S3).

#### Update check

- `notifyAboutUpdates` (`src/cli/updates.ts`) builds a `ConfigService` and loads it. The check
  runs only when the config loads, `updateNotifier.enabled` is true, `NO_UPDATE_NOTIFIER` is
  unset (S10), both streams are terminals and the arguments have no `--json`, `--version`, `-V`,
  `--help` or `-h`. An invalid config skips the notice silently: it must never stop a command.
- The `--no-update-notifier` option is removed from `src/index.ts`. Before `parseAsync`, when
  `process.argv` contains it, the CLI prints
  `mdxserve: --no-update-notifier is now a setting. Run: mdxserve config set updateNotifier.enabled false`
  to stderr and exits 1 (U9).

#### Diagram agent

`DiagramsService` (already per-process) takes the `ConfigService` and holds the detected agent:

```text
effective agent = diagrams.agent when it is codex, claude or disabled
                  else the detected agent, when detection has finished
                  else disabled
configured      = diagrams.agent is codex, claude or disabled
```

- **`detect()`** calls `agents.probe()` and keeps the first provider whose state is `ready`, in
  the probe's order (Codex, then Claude), or `disabled`. `startServer` calls it after `listen`
  and does not await it. It runs at every start while no agent is chosen, and writes nothing (S8).
  A probe that throws leaves `disabled`.
- **Reading** uses `config.current().diagrams` at every conversion and request, so a file edit or
  a `config set` applies to the next one.
- **Writing** (`setDiagramSettings`) calls `config.update` with the chosen agent and models. It
  still removes the legacy `diagrams.liveConversion` key when it writes.
- The message "Enable it in Preferences or mdxserve setup" becomes "Enable it in Settings or with
  `mdxserve setup`".

`mdxserve setup` (`SetupService.configureDiagrams`, `src/cli/setup-diagrams.ts`):

```text
if an agent is chosen in the config: print it, stop
statuses = agents.probe()
ready = providers whose state is ready
if none is ready: write nothing; say none is signed in
else if interactive:
    choice = prompter.select("Diagram agent", [...ready, "disabled"], default: ready[0] ?? "disabled")
    cancelled -> write nothing
    else config.update(diagrams.agent = choice)
else:
    write nothing; print what the server will detect
```

`Prompter` (`src/cli/prompt.ts`) gains `select`, built on `@inquirer/select` (a new dependency,
pinned like the other two). The scripted prompter in the tests gains it too.

#### `mdxserve config`

`src/cli/config.ts`, registered in `src/index.ts` (under "Setup and maintenance" once #206 is
merged). Every command works with or without a running server: it reads and writes the file, and
a running server sees the change through its watch.

| Command                             | Does                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------ |
| `mdxserve config list [--json]`     | Prints every key, its effective value and where it came from                   |
| `mdxserve config get <key>`         | Prints one effective value                                                     |
| `mdxserve config set <key> <value>` | Validates and writes one setting                                               |
| `mdxserve config unset <key>`       | Removes one setting from the file, so its default (or detection) applies again |

Settable keys, and how the text value is read:

| Key                      | Values                          |
| ------------------------ | ------------------------------- |
| `defaultAuthMode`        | `code`, `open`                  |
| `updateNotifier.enabled` | `true`, `false`                 |
| `diagrams.agent`         | `codex`, `claude`, `disabled`   |
| `diagrams.models.codex`  | a model name the schema accepts |
| `diagrams.models.claude` | a model name the schema accepts |

- `set` and `unset` refuse `roots` ("use `mdxserve roots add` or `mdxserve roots remove`"),
  `serverId` ("the server id cannot be set") and any other key ("unknown setting"), and exit 1.
- `set` reports the schema's message for a value it rejects and writes nothing.
- `list` prints one row per settable key plus `roots` and `serverId`, with `(set)`, `(default)`
  or `(detected)`. For `diagrams.agent` with no choice in the file it runs `localAgentPort().probe()`
  itself and prints the detected agent, for example `diagrams.agent  claude (detected)` (U4).
  `--json` prints `{ key: { value, source } }`.
- An invalid `config.json` makes every `config` command print the reason and exit 1, except that
  nothing else is touched.

`unset` was not discussed in the design review. It is here because, without it, a person who
chose a diagram agent has no command that returns them to detection.

#### HTTP API

- `getDiagramPreferences` and `setDiagramPreferences` become `getDiagramSettings` and
  `setDiagramSettings` (`src/diagrams/controller.ts`), with the same inputs, outputs and loopback
  rule. Only the web client calls them, and it ships with the server, so no old client breaks.
- No procedure reads or writes the rest of the config (S11).

#### Naming in the clients

"Preferences" becomes "settings" in the web client, the app and `@mdxserve/ui`: file and folder
names, identifiers, comments, test names and copy a person reads. No behaviour changes.

- Web: `apps/web/src/diagrams/Preferences.tsx` becomes `Settings.tsx` (`DiagramSettings`), with
  its callers in `AppShell.tsx`, `TopBar.tsx`, `Dialog.tsx`, `MdSectionEditor.tsx`, the classes in
  `app.css`, and the tests. The window event `mdxserve-diagram-preferences` becomes
  `mdxserve-diagram-settings`: it is not stored.
- App: `apps/mobile/src/preferences/` becomes `apps/mobile/src/settings/`.
- `@mdxserve/ui`: the wording in `block-state/`, `data-table/table-state.ts` and
  `document/MarkdownTableView.tsx`.
- **Storage keys do not change** (`localStorage`, the app's storage), even where a key's text
  says "preferences" (S12). Check each renamed file for a key before renaming a constant's value.

#### Docs and the site

- `docs/advanced.md`: the `config.json` section lists every key and default, and the command
  table gains `mdxserve config`.
- `docs/remote-access.md`: `--auth` defaults to `defaultAuthMode`.
- `docs/http-api.md`: the two renamed procedures.
- `README.md` and `packages/server/skills/mdxserve-run/SKILL.md`: any mention of
  `--no-update-notifier`, and how to run without pairing for good.
- `apps/site/src/pages/Privacy.tsx`: "Set `NO_UPDATE_NOTIFIER` or run
  `mdxserve config set updateNotifier.enabled false` to turn it off."

#### Tests

| File                                                 | Covers                                                                                                                                  |
| ---------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `tests/config/service.test.ts`                       | load of a missing, valid and invalid file; update; the changed-underneath retry; watch; a deleted file; listeners only on a real change |
| `tests/config/service.property.test.ts`              | `parse({})` is the default config; parsing a parsed config changes nothing; unknown keys survive any update; no update writes a default |
| `tests/cli/config.test.ts`                           | `get`, `set`, `unset`, `list`, the refused keys, `(detected)`                                                                           |
| `tests/cli/smoke.test.ts`                            | `--no-update-notifier` exits 1 with the replacement; `config` is listed                                                                 |
| `tests/roots/*`, `tests/diagrams/*`, `tests/setup/*` | moved from a path or `PreferencesService` to a `ConfigService` on a temporary file; detection; the `setup` choice                       |
| `tests/http/*`                                       | a server refuses to start on an invalid config; `serve` uses `defaultAuthMode` when `--auth` is absent                                  |
| `tests/preferences/*`                                | deleted; their cases move to `tests/config/` and `tests/diagrams/`                                                                      |

Tests never touch a real `MDXSERVE_HOME`: each builds its `ConfigService` on a temporary file.

### Considerations

- **Flag users see a failure.** A script that passes `--no-update-notifier` exits 1 until it is
  changed. The message names the replacement, and `NO_UPDATE_NOTIFIER` keeps working.
- **`defaultAuthMode: "open"` is one line away from an open server.** It is the owner's file on
  the owner's machine, mode `0600`, and no procedure writes the key. The start banner already
  says when a server lets any browser pair.
- **Detection runs at every start while no agent is chosen**: up to four short CLI calls, each
  capped at 5 s, off the start path. Until it finishes, a diagram conversion says conversion is
  disabled.
- **Detection can pick the agent a person did not want** when both are signed in. `mdxserve
setup`, Settings and `config set diagrams.agent` each save a choice, which always wins.
- **A file with a bad value now stops the server from starting**, where today only a bad `roots`
  or `serverId` does. The message names the key.
- **The poll costs one `stat` every 250 ms**, as the roots watch does today; there is now one
  poll, not one per consumer.
- **Two mdxserve versions sharing a home folder** keep each other's keys, but a 0.8.1 server
  ignores `defaultAuthMode` and `updateNotifier`.

## Productionizing

mdxserve runs on a person's own computer and reports nothing, so there are no metrics or alerts
to add. The checks are:

- `yarn test`, `yarn lint`, `yarn typecheck`, `yarn deadcode` and `yarn build` pass.
- By hand, with a scratch `MDXSERVE_HOME`:
  1. With no `config.json`, `mdxserve config list` prints the defaults and creates no file.
  2. `mdxserve config set defaultAuthMode open`, then `mdxserve serve -w .` starts open;
     `mdxserve serve -w . --auth code` starts with pairing codes.
  3. With a server running, adding a root to `config.json` by hand shows it in the reader within
     2 s; writing broken JSON logs one error and the server keeps serving.
  4. `mdxserve --no-update-notifier status` exits 1 and names the replacement.
  5. With one signed-in agent and no `diagrams.agent`, a diagram converts, and `config.json`
     still has no `diagrams.agent`.
- A `config.json` copied from a 0.8.1 home folder loads, and its roots, server id and diagram
  agent are unchanged after a start.

## Changelog of design

- 2026-12-02: Written from the design review. Decisions: evolve the existing `config.json`
  rather than add a file; top-level `defaultAuthMode` as a default the `--auth` flag overrides,
  with no live switch; keep `NO_UPDATE_NOTIFIER`; whole-file validation; defaults and detected
  values never written; `preferences/` folds into `config/`; no general settings procedure;
  `setup` asks which agent; client code renamed with no behaviour change; one pull request with
  stacked commits; no ADR.
- 2026-12-02: Added `config unset`, which the review did not cover.
- 2026-12-02: Auth modes `jwt` and `none` became `code` and `open` (open-pairing design); the
  text above uses the new names.

## Changelog of implementation

- 2026-12-02: Design and glossary terms committed on `design/config-module`.
- 2026-12-02: Server change implemented. Where the build differs from the text above:
  `RootsService.followConfig(onError)` subscribes the roots to `ConfigService.onChange`;
  `ConfigService` exposes its `file`; a file that existed and is then deleted is an error to
  `load` and `update` too (not only to `watch`), so a root added after a delete cannot replace
  the roots; `watch` looks once more 500 ms after it starts, since `fs.watchFile` takes its first
  stat asynchronously; `DiagramsService.detect` also runs when the config changes and no agent
  is chosen, at most once per process; `setDiagramSettings` adds a model to the file only when it
  differs from the default or is already there (S7); `config set` of a default value that is
  not in the file writes nothing (S7); `serve`'s auth resolution is `cli/serve-auth.ts` so a test
  can reach it without starting a server; the agent is `localDiagramAgentPort()`.
