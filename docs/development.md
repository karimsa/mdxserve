# Developing mdxserve

How to build, test, and change mdxserve itself. The rules the code follows — the hexagonal
layout, what a service may and may not import, how tests are organised — live in
[`AGENTS.md`](../AGENTS.md), which is written for coding agents but is the architecture
reference for people too. This page is the practical layer on top of it.

## Setup

```bash
git clone git@github.com:karimsa/mdxserve.git
cd mdxserve
yarn
yarn build
```

`yarn build` writes `packages/server/dist/`, which is what the published package ships. To make
your checkout the `mdxserve` on your `PATH`, run `npm link` once in `packages/server` (it points
npm's global `mdxserve` at this checkout's `packages/server/dist/cli.js`), then `yarn build`
after each change. `mdxserve setup` installs the skill from `packages/server/skills/` into
Claude Code and Codex; re-run it after editing anything there, since the skills CLI copies
rather than symlinks.

The project has no native modules and is installed with `enableScripts: false`, so a
dependency that needs a postinstall build will not work. Pick a WASM or pure-JS alternative.

For a git worktree, `./worktree-setup.sh` runs `yarn` so the tree is ready to build.

## Day to day

| Command          | What it does                                                                                                       |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `yarn dev`       | Builds, then serves `example/` from source with `tsx` behind a Vite dev server for `apps/web` with HMR (see below) |
| `yarn build`     | Bundles the CLI and diagram worker, then writes `dist/registry.json` and builds the client into `dist/client/`     |
| `yarn registry`  | Only the registry step                                                                                             |
| `yarn typecheck` | `tsc --noEmit` at the root and in every workspace                                                                  |
| `yarn lint`      | `oxlint` — includes the no-single-letter-names rule                                                                |
| `yarn deadcode`  | `knip` (configured in `knip.ts`): unused files, exports, types and dependencies, and unlisted dependencies         |
| `yarn format`    | `prettier --write .` (`format:check` is what CI runs)                                                              |
| `yarn test`      | `vitest run` at the root, then in every workspace                                                                  |
| `yarn smoke`     | Packs the tarball, installs it without dev dependencies (no `vite`), runs the CLI and serves `example/` from there |

CI (`.github/workflows/verify-pr.yml`) runs, in order: `yarn constraints`, `format:check`,
`lint`, `deadcode`, `typecheck`, `test`, `build`, `smoke`. Run the same set before opening a PR. Every command runs from the repository root; the
`dist/` paths in the table are in `packages/server/`.

### Dead code

`yarn deadcode` runs knip twice. The first run covers everything, tests included, and reports
unused files, exports, types, dependencies and devDependencies, and packages imported without
being listed, for each workspace. The second, `knip --production`, starts from what ships (the
server's `src/index.ts` and diagram worker, the web client's `src/index.html` and
`scripts/build-registry.ts`, and the website) and leaves the tests out, so it also reports an
export that only a test uses. Delete what either reports.

A test that needs a helper the product keeps private should go through the public function
when it can. When it cannot, tag the export `/** @internal Exported for its tests. */`; the
production run accepts it. `knip.ts` keeps a short ignore list, each entry with its reason.
knip cannot see a CSS selector that matches nothing the client renders, or a comment about
code that is gone, so check those by hand when you remove something.

### The dev server

The published server never runs Vite: it serves the client prebuilt in `dist/client/`, with a
one-year cache on the hashed files under `/__mdxserve/assets/`. `yarn dev` (`scripts/dev.ts`)
starts two things. The backend runs from source on a free port, with `MDXSERVE_HOME` set to
`node_modules/.cache/mdxserve-dev` unless you set it, so it never meets the
one-server-per-user lock of an `mdxserve` you already run. In front of it, a Vite dev server
for `apps/web` (`apps/web/vite.config.ts`) serves the client from source with HMR and proxies
`/__mdxserve` (tRPC, `getAsset` and the live update socket at `/__mdxserve/socket.io`) to
the backend. For a page, it asks the backend for the shell and moves its filled blocks into
the source `apps/web/src/index.html` (`apps/web/scripts/dev-shell.ts`). Open the URL Vite
prints.

Run it under a process manager so it outlives your terminal, and pass `-w` to serve another
folder:

```bash
oxmgr start --name mdxserve-dev "yarn dev"
oxmgr start --name mdxserve-dev-notes "yarn dev -w ~/notes"
```

Set `MDXSERVE_DEV_BACKEND_PORT` to pin the backend's port.

The `mdxserve` on your `PATH` is a built `dist/cli.js` (the `@karimsa/mdxserve` npm install, or
your checkout after `npm link`), so a change under `packages/` or `apps/web/` is not visible to
it until you `yarn build`. `yarn dev` picks up a change under `apps/web/` or `packages/shared/`
immediately; restart it after a change under `packages/server/`.

## Where things live

The repository is a set of Yarn workspaces. Only `packages/server` is published.

| Path                                   | Contents                                                                                                                                                                                                                                                                                                    |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `packages/server/`                     | `@karimsa/mdxserve`, the published package: the server and CLI, its tests, its build scripts and the agent skills                                                                                                                                                                                           |
| `packages/server/src/`                 | The server: domain modules (`roots/`, `docs/`, `listing/`, `search/`, `validation/`, `trash/`, `components/`, `setup/`, `diagrams/`, `document/`, `preferences/`, `assets/`, `comments/`, `tailscale/`) and adapters (`api/`, `cli/`, `http/`, `live-update/`, `servers/`, `infra/`); `index.ts` is the CLI |
| `packages/server/tests/`               | Mirrors `src/` module by module                                                                                                                                                                                                                                                                             |
| `packages/server/scripts/`             | `build.ts` (bundles the CLI and diagram worker) and `smoke-pack.sh` (`yarn smoke`)                                                                                                                                                                                                                          |
| `packages/server/skills/mdxserve/`     | The agent writing skill `mdxserve setup` installs                                                                                                                                                                                                                                                           |
| `packages/server/skills/mdxserve-run/` | The agent skill for running the server (`mdxserve:run`), which `mdxserve setup` also installs                                                                                                                                                                                                               |
| `packages/shared/`                     | `@mdxserve/shared` (private): code both sides run — one file per builtin's zod props schema (`builtins/`), the live update socket's events (`live-update.ts`) and mermaid header detection                                                                                                                  |
| `apps/web/`                            | `@mdxserve/web` (private): the web client in `src/`, built by `vite.config.ts` from `src/index.html` into the server's `dist/client/`: the shell, the document renderer (`document/`, which draws the JSON tree from `getDocument`), the editors, mermaid, and `builtins/`; its tests in `tests/`           |
| `apps/web/src/design/`                 | The design tokens and primitives the UI is built from                                                                                                                                                                                                                                                       |
| `apps/web/src/builtins/`               | One file per builtin component, exporting the component as default                                                                                                                                                                                                                                          |
| `apps/web/scripts/`                    | `build-registry.ts` (the builtins' zod schemas → the server's `dist/registry.json`) and `dev-shell.ts` (`yarn dev`)                                                                                                                                                                                         |
| `apps/site/`                           | `@mdxserve/site` (private): the project website, deployed to Vercel (`apps/site/DEPLOYMENT.md`)                                                                                                                                                                                                             |
| `scripts/`                             | `dev.ts` (`yarn dev`) and `changelog.ts` (`yarn changelog`)                                                                                                                                                                                                                                                 |
| `tests/`                               | Tests of the root's scripts and of the GitHub Actions gates                                                                                                                                                                                                                                                 |
| `example/`                             | The tour folder `yarn dev` serves; also a fixture for tests                                                                                                                                                                                                                                                 |
| `docs/`                                | These pages and the README screenshots                                                                                                                                                                                                                                                                      |

The shape in one line: an adapter (`src/api/`, `src/cli/`, `src/http/` in `packages/server`) constructs
the service it needs inline with concrete values, calls one method, and maps the result union
to its transport's error. There is no container, factory, or dependency bag; per-process state
(the doc cache, the search index, the per-file save lock, the roots set, the server lock) is created
once in `startServer` or a CLI command and carried in the request context. `AGENTS.md`
has the full rules.

## Adding a builtin component

1. Create `packages/shared/builtins/<name>.ts` exporting a zod object `<name>Props` describing
   the props, with `.describe()` on each so the registry and `mdxserve components show` can
   explain them. Add it to `packages/shared/builtins/index.ts`, which the server's document
   parser reads to check props.
2. Create `apps/web/src/builtins/<Name>.tsx` exporting the component as default, typed with
   the inferred props from the shared schema.
3. Register it in `apps/web/src/builtins/index.ts` with a `description` and a `whenToUse` —
   the latter is what an agent reads to decide whether to reach for it.
4. `yarn registry` (or `yarn build`) regenerates `packages/server/dist/registry.json`;
   `mdxserve validate`'s unknown-component and unknown-prop checks and the CLI all read from it.
5. A new browser dependency goes in `apps/web/package.json`: the client build bundles it, and
   the published package installs only what the server imports (`yarn build` fails when the
   server imports a package missing from `packages/server/package.json`'s `dependencies`).
6. Show it in `example/06-builtins.mdx` (or `07-charts.mdx` for anything that draws data),
   and add a test under `packages/server/tests/components/`.

## Releasing

The first `@karimsa/mdxserve` release needs an authenticated `npm publish --access public`.
npm only lets a trusted publisher be configured after the package exists. Once it does,
configure the package's Trusted Publisher setting on npmjs.com for the `karimsa/mdxserve`
repository and `.github/workflows/release.yml`. Later releases use npm trusted publishing
(OIDC, with provenance), with no npm token in the repo:

1. Bump `version` in `packages/server/package.json` and merge it into `main`.
2. Tag that commit and push the tag:

```bash
git tag v0.1.1 main
git push origin v0.1.1
```

The workflow checks that the tag matches `packages/server/package.json`, runs the same checks
as `verify-pr.yml`, builds, runs `yarn smoke`, and publishes `packages/server`.

A prerelease version such as `0.6.0-rc.1` (tag `v0.6.0-rc.1`) is a release candidate. The
workflow publishes it to npm under the `next` dist-tag, so `npm install @karimsa/mdxserve`
still resolves to the latest stable release and `npm install @karimsa/mdxserve@next` gets the
candidate. A candidate does not promote the website and gets no `CHANGELOG.md` entry; its changes
are listed under the stable release that follows.

## Tests

Each workspace keeps its tests in its own `tests/`. The server's mirror the modules:
`packages/server/tests/<module>/service.test.ts`, `service.property.test.ts`,
`controller.test.ts`, `controller.property.test.ts`; adapters get `tests/api/`, `tests/cli/`,
`tests/http/`, `tests/servers/`, `tests/live-update/`. Every service has functional tests for its
behaviour and property tests for the guarantees its interface makes. The web client's tests are
in `apps/web/tests/` (`document-view.test.ts` covers the document renderer: every node type,
tab reveal, anchors, and that a refetch of identical JSON renders nothing); they may run server
code, while the server's tests never import the web client.

Anything that starts a server in a test must point `MDXSERVE_HOME` (and
`MDXSERVE_CACHE_HOME`) at a scratch directory. Only one server runs per user, so a test that
uses the default home collides with — or worse, takes down — the developer's real one.

## Pull requests

The template in `.github/pull_request_template.md` asks for what changed, where to look, screenshots, and a
test plan. Screenshots of the working feature are expected for anything visible; the manual
test plan lists what was actually verified, not what could be.
