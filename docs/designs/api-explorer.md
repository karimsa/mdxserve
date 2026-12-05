# `ApiExplorer`: review an API spec inside a document

Terms: **API explorer**, **Spec**, **Before spec**, **Operation**, **Shape**, **Compatibility note**,
**Builtin**, **Diagnostic**, **Client setting** and **Live update** in
[`GLOSSARY.md`](../../GLOSSARY.md). Decision record:
[`0002-own-spec-diff-and-compatibility-rules.md`](../adr/0002-own-spec-diff-and-compatibility-rules.md).
Status: server, web client and app implemented, not yet merged. The app has been run on an iPhone in Expo Go only.

The interface this design describes is the "Target" variant of the mock at
https://claude.ai/artifact/96UsWECjJqirPvYwrTKbqJ (top bar: "Diff design: Target", "Layout:
Stacked"). The mock is a drawing aid, not a specification: where the two disagree, this document
is right.

## The problem

A document that proposes or changes an API has no good way to show it. An agent pastes fenced
YAML, or writes tables of endpoints by hand, and the reader has to work out the request and
response structures in their head. When the document changes an existing API, the reader also has
to work out what changed and who it breaks, and nothing on the page says so.

The open source explorers (Swagger UI and the like) are built around sending requests. A reviewer
wants the opposite: to read an API, see what a proposal changes, and see which clients the change
breaks. So mdxserve gets its own explorer, for review only.

## Requirements

### User requirements

Users: the **author** (the person or agent writing the document) and the **reader** (the person
reviewing it in the web client or the app).

| ID  | Requirement                                                                                                                                                              | Priority |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| U1  | The author shall be able to show a spec in a document with one builtin that names the spec's file.                                                                       | P0       |
| U2  | The author shall be able to name a before spec as a file.                                                                                                                | P0       |
| U3  | The author shall be able to name a before spec as a file at a git commit or ref.                                                                                         | P0       |
| U4  | The author who names no before spec shall get the spec's last committed version as the before spec when the spec is tracked in git.                                      | P0       |
| U5  | The author shall be able to turn the before spec off.                                                                                                                    | P1       |
| U6  | The author shall see a diagnostic naming the file when a spec or before spec cannot be shown.                                                                            | P0       |
| U7  | The agent shall be told, by the mdxserve skill, to show every API it proposes or changes with this builtin.                                                              | P0       |
| U8  | The reader shall be able to read every operation of the spec: its method, path, summary, description, parameters, request body and each response.                        | P0       |
| U9  | The reader shall be able to limit the operations shown by typed text.                                                                                                    | P0       |
| U10 | The reader shall be able to limit the operations shown by tag.                                                                                                           | P0       |
| U11 | The reader shall be able to view each shape as a field tree, as an example value and as an interface in TypeScript, Python, Go, Rust or Java.                            | P0       |
| U12 | ~~The reader shall be able to copy a shape's interface.~~ Removed 2026-12-04.                                                                                            | P1       |
| U13 | The reader shall see, with a before spec, how many operations were added, how many removed and how many changed.                                                         | P0       |
| U14 | The reader shall be able to limit the operations shown to those that differ, and shall find that limit on when a before spec is given.                                   | P0       |
| U15 | The reader shall be able to view each shape as it was in the before spec, as it is in the spec, and as the differences between the two, in every one of the three views. | P0       |
| U16 | The reader shall see, on each difference, whether it breaks existing clients.                                                                                            | P0       |
| U17 | The reader shall see, on each difference, whether it needs the new server.                                                                                               | P0       |
| U18 | The reader shall be able to hide the compatibility notes in the API explorer view.                                                                                       | P1       |
| U19 | The reader shall be able to read the differences as release notes grouped by who they break.                                                                             | P0       |
| U20 | The reader shall be able to read, for each operation, whether an old client works with the new server and whether a new client works with the old server.                | P0       |
| U21 | The reader shall find their choice of shape view, language, spec side and compatibility notes unchanged after a reload, in every document on that client.                | P0       |
| U22 | The reader shall see a changed spec file in an open document within 2 seconds, without a reload.                                                                         | P1       |
| U23 | The reader shall never cause a request to the API the spec describes.                                                                                                    | P0       |
| U24 | The reader using the app shall be able to do everything the reader using the web client can.                                                                             | P1       |

### System requirements

#### The builtin

S1 no longer holds as written: [`api-explorer-interface-types.md`](api-explorer-interface-types.md)
added the required prop `interfaceType` (`"http"` or `"code"`), TS1 there.

| ID  | Requirement                                                                                                                                                          | Traces to  |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| S1  | The builtin shall be `ApiExplorer` with the props `id` (required), `spec` (required), `before` (optional) and `format` (optional), and no others.                    | U1, U2     |
| S2  | `spec` shall be a file path resolved relative to the document, as `Screenshot`'s `src` is.                                                                           | U1         |
| S3  | `before` shall be a file path, a file path followed by `@` and a commit or ref, or `{null}`.                                                                         | U2, U3, U5 |
| S4  | In `before`, the text after the last `@` shall be the commit or ref when no file exists at the whole value.                                                          | U3         |
| S5  | With `before` omitted and `spec` tracked in git, the before spec shall be `spec` at `HEAD`.                                                                          | U4         |
| S6  | With `before` omitted and no difference between `spec` and `spec` at `HEAD`, the explorer shall be drawn as it is with no before spec.                               | U4         |
| S7  | With `before` given, the explorer shall show the comparison even when the two specs do not differ.                                                                   | U2, U3     |
| S8  | `format` shall accept `"openapi"` only; omitted, the server shall detect the format from the file's content.                                                         | U1         |
| S9  | Without a before spec the explorer shall draw no "View as" menu, no difference counts, no "Changed only", no Previous / Diff / Current and no "Compatibility notes". | U8         |

#### Reading specs

| ID  | Requirement                                                                                                                                                                                            | Traces to |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| S10 | The server shall read a spec written as JSON or YAML, in OpenAPI 3.0 or 3.1.                                                                                                                           | U1        |
| S11 | The server shall read only spec files inside the document's root that an asset lookup would allow.                                                                                                     | U1        |
| S12 | The server shall refuse a spec file larger than 5 MB.                                                                                                                                                  | U6        |
| S13 | The server shall read a before spec at a ref with `git show <ref>:<path>`, through the process runner, in the repository that holds the document's root, and in no other.                              | U3        |
| S14 | The server shall raise a diagnostic and draw an error block in place of the explorer when `spec` is missing, outside the root, too large, unparseable, or a format it does not read (Swagger 2.0).     | U6        |
| S15 | The server shall raise a diagnostic and draw the explorer with no before spec when a given `before` cannot be read: no file, no git, no repository, no such ref, no such path at the ref, unparseable. | U6        |
| S16 | The server shall raise no diagnostic when the default before spec (S5) cannot be read.                                                                                                                 | U4        |
| S17 | The server shall read operations, tags, parameters, one request body, responses by status, `deprecated`, `$ref`s within the file and `$ref`s to files S11 allows.                                      | U8        |
| S18 | The server shall merge `allOf` into one object, and shall keep `oneOf` and `anyOf` as alternatives.                                                                                                    | U8        |
| S19 | The server shall take the JSON media type of a body with several media types, and the first when none is JSON.                                                                                         | U8        |
| S20 | The server shall ignore webhooks, callbacks, links, security schemes and `servers`, with no diagnostic.                                                                                                | U8        |
| S21 | The server shall turn every format into one format-neutral model, and nothing after the format parser shall read the spec's own structure.                                                             | U1        |
| S22 | The server shall parse every description in a spec with the document parser, under the document rules, dropping builtins, and shall raise no diagnostic for it.                                        | U8        |
| S23 | The document tree shall carry only the builtin's props; the model shall reach the client through `getApiExplorer`.                                                                                     | U1        |
| S24 | `getApiExplorer` shall take a document and a block `id`, never a spec path, and shall read only the files that block names.                                                                            | U23       |
| S25 | The server shall signal a document's live update room when a file its `spec` or `before` names changes on disk. A moved git ref shall send no signal.                                                  | U22       |

#### Differences and compatibility

| ID  | Requirement                                                                                                                                               | Traces to |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| S26 | The server shall produce the differences and the compatibility notes itself, with no external program.                                                    | U13, U16  |
| S27 | Two operations shall be the same operation when their method and path are equal; `operationId` shall play no part.                                        | U13       |
| S28 | An operation shall be counted once: added, removed, or changed.                                                                                           | U13       |
| S29 | A changed description, a changed summary and a changed `deprecated` shall each be a difference with no compatibility note.                                | U13       |
| S30 | A changed example value shall not be a difference.                                                                                                        | U13       |
| S31 | A difference shall break existing clients exactly when a rule of the [compatibility table](#the-compatibility-table) names it.                            | U16       |
| S32 | A difference shall need the new server exactly when the same table names it with the two specs exchanged.                                                 | U17       |
| S33 | A difference in a named shape shall be one difference that lists every operation that uses the shape, and shall mark each of those operations as changed. | U19, U20  |

#### The explorer

| ID  | Requirement                                                                                                                                                                                                                                                                     | Traces to    |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| S34 | The explorer shall make no request to any origin but the mdxserve server.                                                                                                                                                                                                       | U23          |
| S35 | The "View as" menu shall sit directly above the explorer's card and offer "API explorer" (the default), "Release notes" and "Compatibility chart".                                                                                                                              | U19, U20     |
| S36 | The difference counts shall sit at the top right of the card as an icon and up to three numbers: operations added, removed and changed.                                                                                                                                         | U13          |
| S37 | Hover on a pointer device, and a tap on a touch device, shall open a card under the counts that names the three numbers.                                                                                                                                                        | U13          |
| S38 | The toolbar shall hold a text filter over method, path and summary, one chip per tag with its count of operations, and "Changed only".                                                                                                                                          | U9, U10, U14 |
| S39 | An operation row shall show its method, path and summary, with its compatibility arrows and its chevron at the row's right edge. It shall carry no status badge.                                                                                                                | U8, U16      |
| S40 | One component shall draw parameters, a request body and a response body.                                                                                                                                                                                                        | U11          |
| S41 | A shape's bar shall hold its label, Previous / Diff / Current in that order when both specs have the shape, and a cog that opens a menu of Schema, Example and Code.                                                                                                            | U11, U15     |
| S42 | A shape's label shall name its media type only when the media type is not JSON.                                                                                                                                                                                                 | U8           |
| S43 | A shape's footer shall hold the "Compatibility notes" switch at its left when both specs have the shape, and the language menu at its right while Code is shown. On a small screen the language menu's trigger shall be the code icon alone.                                    | U11, U18     |
| S44 | Schema in Diff shall mark each added, removed and changed field, with its compatibility notes.                                                                                                                                                                                  | U15, U16     |
| S45 | Example and Code in Diff shall mark each added, removed and changed line, and shall write beside it what changed and its compatibility notes.                                                                                                                                   | U15, U16     |
| S46 | A field whose line reads the same in both specs and whose definition changed shall be drawn as a changed line with its note.                                                                                                                                                    | U15          |
| S47 | The Example and Code diffs shall be built from the differences of S26, never by comparing two generated texts.                                                                                                                                                                  | U15          |
| S48 | Code shall follow one convention per language: TypeScript `interface`, Python `TypedDict`, Go struct with `json` tags, Rust serde struct, Java record. It shall carry no comments.                                                                                              | U11          |
| S49 | "Compatibility notes" off shall hide every note beside a field or a line in the API explorer view (what changed, as well as who it breaks) and the arrows on operation rows, leaving only the added, removed and changed marks. It shall change nothing in the other two views. | U18          |
| S50 | Release notes shall replace the operation list with three groups: breaks existing clients, needs the new server, no client impact.                                                                                                                                              | U19          |
| S51 | The Compatibility chart shall show the four pairings of old and new client with old and new server, and a verdict per operation for the two pairings that mix old and new.                                                                                                      | U20          |
| S52 | "Changed only" shall be hidden in Release notes and shall, in the Compatibility chart, hide the operations that work in both mixed pairings.                                                                                                                                    | U14          |
| S53 | An operation named in Release notes or in the Compatibility chart shall link to that operation: the view changes to API explorer, the operation opens and scrolls into view.                                                                                                    | U19, U20     |
| S54 | Shape view, language, Previous / Diff / Current and "Compatibility notes" shall be four client settings, each one value for every shape of every explorer on that client.                                                                                                       | U21          |
| S55 | The defaults shall be Code, TypeScript, Diff, and compatibility notes on.                                                                                                                                                                                                       | U21          |
| S56 | "View as" and "Changed only" shall be kept per block under its `id`. The filter text, the chosen tags and the open operations shall reset on reload.                                                                                                                            | U14          |
| S57 | The app shall draw a card with the spec's title and "Open this document in a browser to explore the API" until the third pull request lands.                                                                                                                                    | U24          |
| S58 | Operations shall join neither the table of contents nor search, and text inside the explorer shall start no thread.                                                                                                                                                             | U8           |

### Descoped

- Sending requests, a base URL, authentication.
- The mock's Split layout, and its variations 2 ("Before and after") and 4 ("On the wire"). The
  per-line notes of variation 4 live on in the Example and Code diffs (S45).
- Threads on an operation or a field. They need an anchor of their own, as table cells did.
- Showing part of a spec (some tags or operations only).
- Formats other than OpenAPI 3.0 and 3.1. `format` and the neutral model (S21) are there so gRPC
  and others can follow.
- Watching `.git` for a moved ref (S25).
- Operations in the table of contents and in search (S58).
- A compatibility level between "breaks" and "does not break".

## Solution

### Overview

```mermaid
flowchart LR
    subgraph Server
        P[document parser] -->|ApiExplorer node: id, spec, before, format| T[document tree]
        A[ApiSpecsService] --> F[format parser: openapi]
        F --> M[neutral model]
        M --> D[diff + compatibility table]
        G[git show, process runner] --> A
        W[file watcher] -->|spec file changed| L[live update: doc-changed]
    end
    subgraph Client
        B[ApiExplorer block] -->|getApiExplorer path, id| A
        D -->|model, before model, differences| B
        B --> V1[API explorer]
        B --> V2[Release notes]
        B --> V3[Compatibility chart]
        V1 --> S[shape viewer: Schema / Example / Code]
    end
    T --> B
    L --> B
```

The server does everything that needs the files: reading, parsing, resolving `$ref`s, comparing
and judging compatibility. The client draws, filters and generates code. The neutral model and the
list of differences are the contract between the first pull request and the second.

### In a document

```mdx
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" />
<ApiExplorer
	id="photos-api"
	interfaceType="http"
	spec="./openapi.yaml"
	before="./openapi-v1.yaml"
/>
<ApiExplorer
	id="photos-api"
	interfaceType="http"
	spec="./openapi.yaml"
	before="./openapi.yaml@main"
/>
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" before={null} />
```

The first form compares with `./openapi.yaml@HEAD` when the file is tracked (S5), so a reader sees
the uncommitted change. Once the change is committed that comparison is empty and the explorer is
drawn plain (S6); an author who means "everything this branch changes" writes `@main`.

`before={null}` already parses: `docs/document-spec.md` lists `null` among the values a brace
expression may hold. The prop schema is `z.string().nullable().optional()`.

The schema goes in `packages/shared/builtins/api-explorer.ts`, `ApiExplorer` joins
`builtinPropSchemas` and `STATEFUL_COMPONENTS`, and the catalog (`apps/web/src/builtins/catalog.ts`)
gets its entry.

### The server module `api-specs/`

A new domain module in `packages/server/src/api-specs/`, built per the hexagon: a service, a
controller and pure helpers.

| File                 | Holds                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------- |
| `service.ts`         | `ApiSpecsService`: finds a block's props, loads both specs, returns the result union. Owns the cache. |
| `controller.ts`      | `getApiExplorer` and its zod schemas.                                                                 |
| `model.ts`           | The neutral model's zod schema and types.                                                             |
| `formats/openapi.ts` | OpenAPI 3.0 / 3.1 text to the neutral model. The only file that knows OpenAPI.                        |
| `formats/detect.ts`  | Which format a parsed file is.                                                                        |
| `source.ts`          | Splits `before` into path and ref (S4); reads a file under the asset rules (S11, S12).                |
| `git.ts`             | `git show <ref>:<path>` and "is this file tracked", through `src/infra/process-runner.ts`, bounded.   |
| `diff.ts`            | Two models to the list of differences.                                                                |
| `compatibility.ts`   | The compatibility table, as data and one function.                                                    |

`ApiSpecsService` is per-process state (its cache), so `startServer` creates it once and carries
it in the request context, as it does `DocsService`. Its cache is keyed by the file's path, size
and modified time, and for a ref by the object id `git rev-parse <ref>:<path>` answers, so a moved
ref is seen on the next load without a watcher.

#### `getApiExplorer`

```ts
// input
{ path: string, id: string }   // `path` as getDocument takes it

// output
| { kind: "ok", spec: ApiModel, before: ApiModel | null, beforeLabel: string | null,
    differences: Difference[] | null, operations: OperationVerdict[] | null }
| { kind: "no-block" }                       // the document has no ApiExplorer with that id
| { kind: "spec-unavailable", reason: "missing" | "outside-root" | "too-large" | "unparseable" | "unsupported-format", message: string }
```

The procedure reads the document, finds the block by `id`, and loads what its props name. The
client can never name a file (S24): what a paired device may read through this procedure is what
the documents it may read already point at. A document the caller may not read is the same
`TRPCError` `getDocument` gives. A spec problem is a result kind, not an error, because the block
draws it.

`beforeLabel` is what the author wrote or the default (`openapi.yaml@HEAD`), for the difference
card. A before spec that could not be read answers `before: null` (S15, S16).

#### Diagnostics

`DocumentService.parse` stays pure and reads no file. `DocsService.readDocument` asks
`ApiSpecsService` to check each `ApiExplorer` node and adds what it reports:

| Code                     | Level   | When                                                              |
| ------------------------ | ------- | ----------------------------------------------------------------- |
| `api-spec-missing`       | error   | no file at `spec`, or it is outside the root                      |
| `api-spec-too-large`     | error   | `spec` or `before` is over 5 MB                                   |
| `api-spec-unparseable`   | error   | not JSON or YAML, or not a spec                                   |
| `api-spec-unsupported`   | error   | a format or version the server does not read, such as Swagger 2.0 |
| `api-before-unavailable` | warning | a given `before` could not be read; the message says why          |

The check uses the same cache as `getApiExplorer`, so a spec is parsed once. Where exactly the
diagnostics join the document's own is to be settled against `validation/` when the first pull
request is written; the codes and levels above are fixed.

#### Live update

The file watcher already watches every servable file under a root. `ApiSpecsService` keeps an
index from spec file to the documents that name it, filled whenever a document is read. On a
change to an indexed file the watcher's adapter sends `doc-changed` to each of those documents'
rooms. The client refetches the document, as it does today, and the block refetches
`getApiExplorer`. No new signal is needed.

### The neutral model

```ts
interface ApiModel {
	format: "openapi";
	title: string;
	version: string;
	description: DescriptionNodes | null;
	tags: { name: string; description: DescriptionNodes | null }[];
	operations: Operation[];
	/** Named shapes, so a shape used twice is stored once and a recursive shape ends. */
	shapes: Record<string, ShapeNode>;
}

interface Operation {
	/** `GET /photos`: the method and path, which is the operation's identity (S27). */
	key: string;
	method: string;
	path: string;
	summary: string | null;
	description: DescriptionNodes | null;
	tags: string[];
	deprecated: boolean;
	/** Path, query, header and cookie parameters as one object shape. */
	parameters: Shape | null;
	request: Body | null;
	responses: { status: string; description: DescriptionNodes | null; body: Body | null }[];
}

interface Body {
	mediaType: string;
	shape: Shape;
}
interface Shape {
	name: string;
	root: ShapeNode;
}

type ShapeNode =
	| { kind: "object"; fields: Field[] }
	| { kind: "array"; items: ShapeNode }
	| {
			kind: "scalar";
			type: "string" | "integer" | "number" | "boolean";
			format: string | null;
			values: (string | number)[] | null;
			limits: Limits;
	  }
	| { kind: "alternatives"; of: ShapeNode[] }
	| { kind: "named"; name: string }
	| { kind: "any" };

interface Field {
	name: string;
	required: boolean;
	nullable: boolean;
	deprecated: boolean;
	/** Parameters only. */
	place: "path" | "query" | "header" | "cookie" | null;
	description: DescriptionNodes | null;
	defaultValue: unknown;
	example: unknown;
	node: ShapeNode;
}
```

`DescriptionNodes` is an array of document tree nodes: the server parses each description with the
document parser under the document rules, drops builtins (so an explorer cannot nest), and gives
the nodes ids that are never link targets (S22). The client draws them with the reader's own node
renderers. A heading in a description is drawn as a heading and stays out of the table of
contents. An operation row's summary is plain text.

Parameters are one object shape whose fields carry a `place`. That is what lets one component draw
parameters and bodies (S40).

### Differences

```ts
interface Difference {
	id: string;
	/** Where it is: an operation's part, or a named shape. */
	at:
		| { operation: string; part: "operation" | "parameters" | "request" | `response:${string}` }
		| { shape: string };
	/** The field trail inside the shape; empty for the operation or the shape itself. */
	trail: string[];
	kind: "added" | "removed" | "changed";
	/** What changed, in words: "string → string | null", "no longer required". */
	details: string[];
	/** The same for a note beside a line of an Example or Code diff: "data type changed". */
	inlineDetails: string[];
	breaksExistingClients: boolean;
	needsNewServer: boolean;
	/** Every operation it reaches: one for an operation's own part, many for a named shape. */
	reaches: string[];
}

interface OperationVerdict {
	operation: string;
	status: "added" | "removed" | "changed" | "same";
	breaksExistingClients: boolean;
	needsNewServer: boolean;
}
```

`diff.ts` walks the two models together: operations by key, then each part's shape, field by
field. A named shape is compared once and its differences reach every operation that uses it
(S33). The difference counts are counts of `OperationVerdict.status` (S28, S36). Release notes
group `Difference`s; the Compatibility chart reads `OperationVerdict`s and, for the reasons, the
`Difference`s that reach each operation.

#### The compatibility table

The two directions:

- **Breaks existing clients** (`←`): a client built for the before spec fails against a server on
  the spec.
- **Needs the new server** (`→`): a client built for the spec fails against a server still on the
  before spec.

A difference breaks existing clients when this table names it. It needs the new server when the
table names the same difference read from the spec back to the before spec (S32), which the third
column spells out.

| In                  | Breaks existing clients (`←`)     | Needs the new server (`→`)          |
| ------------------- | --------------------------------- | ----------------------------------- |
| Operation           | removed                           | added                               |
| Request, parameters | field or parameter removed        | field or parameter added            |
| Request, parameters | required field or parameter added | required field or parameter removed |
| Request, parameters | field becomes required            | field becomes optional              |
| Request, parameters | a limit tightens                  | a limit loosens                     |
| Request, parameters | an allowed value removed          | an allowed value added              |
| Response            | field removed                     | field added                         |
| Response            | field becomes nullable            | field stops being nullable          |
| Response            | field becomes optional            | field becomes required              |
| Response            | an allowed value added            | an allowed value removed            |
| Anywhere            | a type changes                    | a type changes                      |

Anything the table does not name is a difference with no compatibility note. Named here so nobody
takes the gap for an oversight: a response status added or removed, a response limit changing, a
media type changing, a `format` changing, a parameter moving from one place to another, a default
changing. Each can be added as a row later; a row is data in `compatibility.ts` plus a test.

The table is ours and is the whole rule set. It is stricter than some tools in one place (any new
request parameter needs the new server, since an old server may refuse it) and has no "may break"
level.

### The explorer

#### Layout

```text
View as [API explorer ▾]
┌──────────────────────────────────────────────────────────────────────────────┐
│ Photo Library API  2.0.0                                        ± +5 −1 ~5  │
│ Rendered description                                                         │
├──────────────────────────────────────────────────────────────────────────────┤
│ [ Filter by path, method or summary                                       ]  │
│ (Uploads 5) (Photos 5) (Albums 3)                            (± Changed only) │
├──────────────────────────────────────────────────────────────────────────────┤
│ Photos                                                                       │
│  GET   /photos            List photos                                 ← → ⌄  │
│  ┌ Parameters                       [Previous|Diff|Current]              ⚙ ┐ │
│  │  interface ListPhotosParams {                                           │ │
│  │    albumId?: string;                                                    │ │
│  │ ~  limit?: number;                 → ≤ 100 → ≤ 200                      │ │
│  │ −  page?: number;                  ← breaks existing clients            │ │
│  │ +  cursor?: string;                → needs the new server               │ │
│  │  }                                                                      │ │
│  ├ (●) Compatibility notes                                  [TypeScript ▾] ┤ │
│  └─────────────────────────────────────────────────────────────────────────┘ │
│  Responses  [200] [400] [401]                                                │
│  POST  /photos            Upload a photo                              ← → ⌄  │
└──────────────────────────────────────────────────────────────────────────────┘
```

- **Header.** Title, version, the rendered description, and the difference counts at the top
  right (S36, S37). No chip for the version range, the OpenAPI version or "N of M differ".
- **View as.** A menu above the card, part of the component, hidden without a before spec (S9,
  S35).
- **Toolbar.** The filter, the tag chips and "Changed only" (S38). Chosen tags are joined with
  "or". A tag's count follows "Changed only".
- **Operation list.** Grouped by tag, each a collapsible row (S39). A removed operation's path is
  struck through. An opened operation shows its rendered description, then Parameters, Request
  body and Responses (one tab per status), each drawn by the shape viewer. The status tabs are
  replaced by the result accordion of
  [`api-explorer-interface-types.md`](api-explorer-interface-types.md) (TS16 to TS24): one row
  per response, at most one open, the open row's header holding its shape viewer's bar.
- **Empty states.** No operation matches the filter; nothing differs (S7).

#### The shape viewer

One component, used for parameters, the request body and each response body (S40).

- **Bar.** The label, Previous / Diff / Current when both specs have the shape, and the cog whose
  menu is Schema, Example and Code (S41). A shape of an added or removed operation has nothing to
  compare, so it has no switch and shows its one side.
- **Schema.** The field tree: name, type, required, nullable, limits, allowed values, default and
  the rendered description. In Diff, each added, removed and changed field is marked and carries
  its compatibility notes (S44).
- **Example.** A JSON value: the spec's own example where it gives one, else a value made from the
  types. In Diff, one line per field, marked `+`, `−` or `~`, with the note beside it (S45, S46).
- **Code.** The interface in the chosen language. In Diff, the same marks and
  notes as Example.
- **Footer.** The "Compatibility notes" switch at the left, the unlabelled language menu at the
  right while Code is shown (S43). A shape with no switch has a footer only in Code.

The four choices are client settings (S54), so changing one changes every shape on the page at
once and it is still so after a reload.

Example and Code in Diff are built by walking the differences (S47): for each field, the generator
emits its old line, its new line or both, and knows which field each line belongs to. Comparing
two generated texts pairs lines that merely look alike, such as a removed `Photo.url` with an
added `Variant.url`; the mock did that and it was wrong.

#### Code generation

Pure functions in `@mdxserve/client/api-explorer/codegen/`, one file per language, each from a
`Shape` (and its named shapes) to lines that carry their field trail. The web client and the app
run the same code.

| Language   | Declaration           | Optional             | Nullable      | Names                  |
| ---------- | --------------------- | -------------------- | ------------- | ---------------------- |
| TypeScript | `interface`           | `name?:`             | `\| null`     | as written             |
| Python     | `TypedDict`           | `NotRequired[...]`   | `\| None`     | as written             |
| Go         | `struct`, `json` tags | pointer, `omitempty` | pointer       | exported               |
| Rust       | serde `struct`        | `Option<...>`        | `Option<...>` | `snake_case`, `rename` |
| Java       | `record`              | `@Nullable`          | `@Nullable`   | `camelCase`            |

Go, Rust and Java cannot tell optional from nullable; that is a property of the convention, not a
defect to fix. Code carries no comments (S48): formats, limits and descriptions are in Schema, and
a change to one of them shows in the Code diff as a `~` line with its note (S46).

#### Release notes

The operation list gives way to three groups (S50): **Breaks existing clients**, **Needs the new
server**, **No client impact**. A difference that does both appears in the first two. Each entry
is one `Difference` in words, with a chip per operation it reaches (S53). A named shape's
difference is said once (S33).

#### Compatibility chart

The four pairings of client and server (S51). Old with old and new with new always work, so the
chart's substance is the two mixed pairings: old client with new server, and new client with old
server. Each operation is a row with a verdict in each, and opening a row lists the differences
that cause a failure. A row links to its operation (S53).

#### State

| State                                                         | Kept                                 |
| ------------------------------------------------------------- | ------------------------------------ |
| Shape view, language, Previous / Diff / Current, notes on/off | client setting, one value per client |
| View as, Changed only                                         | per block, under its `id`            |
| Filter text, chosen tags, open operations                     | in memory                            |

The client settings' keys, defaults and validators live in
`@mdxserve/client/api-explorer/settings`. The web client keeps them in `localStorage` beside its
other client settings (`apps/web/src/state.ts`); the app keeps them in its device storage. Per
block state uses `useBlockState` (`packages/ui/src/block-state/`).

### Where the code goes

| Workspace          | Holds                                                                                                                   |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `packages/shared/` | `builtins/api-explorer.ts`: the prop schema                                                                             |
| `packages/server/` | `src/api-specs/`, its tests, the skill text                                                                             |
| `packages/client/` | `api-explorer/`: settings, filtering, code generation, example values, the Diff line builder. No DOM.                   |
| `packages/ui/`     | `builtins/ApiExplorer.tsx` and its parts (shape viewer, the three views), with `.web.tsx` files where the DOM is needed |
| `apps/web/`        | the wrapper that calls `getApiExplorer`, the catalog entry, the client settings' atoms                                  |
| `apps/mobile/`     | the fallback card (second pull request), then the native wrapper (third)                                                |

### The skill

`packages/server/skills/mdxserve/SKILL.md` gains a rule, in the first pull request (U7): when a
document proposes or changes an API, write the spec as a file beside the document and embed it
with `<ApiExplorer>`; point `before` at the spec it replaces, or leave it out when the spec is
tracked in git and the change is uncommitted; never paste a spec as a code block or redraw its
operations as tables. `ApiExplorer` joins the skill's lists of builtins and of builtins that keep
state.
A code interface is taught in `skills/mdxserve/CODE-INTERFACES.md`
([`api-explorer-interface-types.md`](api-explorer-interface-types.md)).

### Pull requests

One worktree, three pull requests, in order:

1. **Server.** The prop schema, `api-specs/`, `getApiExplorer`, diagnostics, live update, the
   skill text, `docs/document-spec.md` and `docs/http-api.md`.
2. **Web client.** `@mdxserve/client/api-explorer`, the `@mdxserve/ui` components, the web
   wrapper and catalog entry, and the app's fallback card.
3. **App.** The same components made to work natively: the menus as action sheets, the difference
   card on tap, code that scrolls sideways.

No release is cut between the first and the second: the first alone teaches agents to write a
builtin no reader can draw.

### Risks and notes

- **The rules are ours to keep right.** A wrong row in the compatibility table tells a reviewer a
  breaking change is safe. Each row has an example-based test and the diff has property tests
  (below). See the decision record.
- **Git.** `git show` runs once per before spec and per changed object id, through the bounded
  process runner. A server with no `git` on its `PATH` behaves as S15 and S16 say.
- **Large specs.** A 5 MB spec gives a large `getApiExplorer` answer. It is fetched when the block
  is shown, not with the document, and cached by the query client.
- **Descriptions are documents.** Parsing them with the document parser means the document rules
  apply to text the author did not write. A description using a disallowed element loses it, with
  no diagnostic (S22).
- **Old clients.** A client from before the second pull request does not know `ApiExplorer` and
  draws its unknown-builtin fallback.

### Tests

- `tests/api-specs/service.property.test.ts`: comparing a model with itself gives no difference;
  exchanging the two specs exchanges added with removed and `breaksExistingClients` with
  `needsNewServer`; every operation is counted once; a difference in a named shape reaches exactly
  the operations that use it.
- `tests/api-specs/service.test.ts`, `controller.test.ts`: each result kind, each diagnostic, the
  `@ref` split, the default `@HEAD`, the root and size limits, a git repository built in a
  temporary folder.
- `tests/api-specs/compatibility.test.ts`: one case per row of the table, in both directions.
- `tests/api-specs/openapi.test.ts`: 3.0 and 3.1, `allOf`, `oneOf`, `$ref` across files, a
  recursive shape, Swagger 2.0 refused.
- `packages/client/tests/api-explorer/`: each language's output for one fixture; the Diff lines for
  each kind of difference; a property test that Current's lines are exactly the Diff's unmarked,
  `+` and `~` lines.
- `apps/web/tests/`: the block's states (loading, error, no before spec, each view), the client
  settings surviving a remount.
- `apps/mobile/tests/`: the fallback card, then the native block.

## Tasks

### 1. Server

- [x] Shared: `apiExplorerProps`; `builtinPropSchemas`, `STATEFUL_COMPONENTS`
- [x] `api-specs/model.ts`: the neutral model's schema
- [x] `api-specs/formats/`: detection, OpenAPI 3.0 and 3.1
- [x] `api-specs/source.ts`, `git.ts`: files under the asset rules, `@ref`, the default `@HEAD`
- [x] Descriptions through the document parser
- [x] `api-specs/diff.ts`, `compatibility.ts`
- [x] `ApiSpecsService` with its cache; `getApiExplorer`
- [x] Diagnostics on the document
- [x] Live update for spec files
- [x] Tests, property tests included
- [x] Skill text; `docs/document-spec.md`, `docs/http-api.md`; AGENTS.md domain module list

### 2. Web client

- [x] `@mdxserve/client/api-explorer`: settings, filter, example values, code generation, Diff lines
- [x] `@mdxserve/ui`: shape viewer (Schema, Example, Code; bar, cog, footer)
- [x] `@mdxserve/ui`: API explorer view (header, counts and card, toolbar, operation list)
- [x] `@mdxserve/ui`: Release notes, Compatibility chart, "View as"
- [x] Web wrapper, catalog entry, client setting atoms
- [x] App: fallback card
- [x] Tests; checked in a browser in both themes and at phone width
- [x] Website and App Store shots: none show the builtin, so no capture is needed
- [x] Block settings dialog in place of the inline editor (pencil button, `ApiExplorerBlock`)

### 3. App

- [x] Native wrapper and client settings in device storage
- [x] Menus as action sheets; the difference card on tap
- [x] Code and Example that scroll sideways
- [x] Tests; checked in Expo Go
- [ ] Checked in the development build, on an iPad and with VoiceOver

## Changelog of design

- 2026-12-04: The response status tabs are replaced by an accordion, one row per response, by
  [`api-explorer-interface-types.md`](api-explorer-interface-types.md) (TS16 to TS24).

- 2026-12-04: `interfaceType`, a required prop, added by
  [`api-explorer-interface-types.md`](api-explorer-interface-types.md) (TS1). S1 is replaced there.

- 2026-12-04: Karim found the inline editor awkward on an explorer. On the web the block has no pencil and no double-click editor, and a double-click inside it no longer opens its section's editor. A pencil button at the top right of the card (and of the message shown when the spec cannot be read) opens a dialog with the block's spec, before spec and id. The dialog has Save and Cancel, like every other edit of a document. The app has no button: it cannot edit.

- 2026-12-04: From Karim's test run in the app. An opened operation has a "Request" title over Parameters and a "Response" title over the status tabs, in one style; both body bars say "Body". The header's title, version and counts are centred on each other.

- 2026-12-04: Karim made a changed type or nullability read "data type changed" in a note beside a line of an Example or Code diff, where the two types are in view (`inlineDetails`). Release notes, the Compatibility chart and the Schema view, which shows one type per field, keep the two types (`details`).

- 2026-12-04: Karim moved "View as" to the left above the card (the mock and the layout sketch had it at the right).

- 2026-12-04: Karim removed the Copy button from Code (U12 struck), and made the language menu an icon dropdown (the code icon) on small screens (S43).

- 2026-12-04: S49 widened after Karim's first test run. With "Compatibility notes" off, a line or field shows no note at all: the words for what changed go too, not only the arrows and who it breaks. Only the marks stay.

- 2026-12-04: First draft, from the brainstorm (`docs/brainstorms/apiexplorer.md`, not committed),
  the mock's Target variant and the grilling session. Decisions made in the session that the mock
  does not show: git refs and the default `@HEAD`; `format`; our own diff and compatibility table
  in place of oasdiff; method and path as an operation's identity; the four client settings, with
  Previous / Diff / Current no longer per shape; descriptions rendered as Markdown; the Example
  and Code diffs built from the differences; a Copy button on Code; media types out of the labels;
  the switch also hiding the operation rows' arrows; three pull requests.

## Changelog of implementation

- 2026-12-04: Block settings dialog on the web.
  - `renderEditable` gets the builtin's name (`component`); the web wraps an `ApiExplorer` in
    `ApiExplorerBlock` (`apps/web/src/MdSection.tsx`) and every other block in `MdSection`.
  - `ApiExplorerBlock` gives the explorer `onOpenSettings` through `BlockSettingsContext`, where
    the reader may edit, and opens `ApiExplorerSettingsDialog` on the block's source
    (`getNodeSource`, `saveDocNode`).
  - The dialog writes only the attributes that changed (`editor/component-attributes.ts`). A
    block with an attribute that is not text or `{null}` is edited as source.
  - `format` is not in the dialog: it has one value.

- 2026-12-04: App implemented (task 3); S57's fallback card is gone.
  - **Block**: `apps/mobile/src/document/ApiExplorerBlock.tsx` asks the document's server for
    `getApiExplorer` and refetches on the document's live update and on pull to refresh. Inside
    it nothing is selectable text, a comment highlight, a cell menu or a task box (S58).
  - **Settings** are in device storage under the web's keys (`ApiExplorerSettingsProvider`).
  - **Menus** are `ActionSheetIOS` (`Menu.tsx`; the web's is `Menu.web.tsx`). The difference
    card is a modal that a tap outside closes.
  - **Code and Example** scroll sideways in `CodeScroller`; a line's mark stays put through a
    native-driver transform bound to the scroll offset, made once per scroller.
  - **Links** from Release notes and the chart scroll the document's list to the operation's
    row, measured in the window.
  - **Descriptions** use a compact text mode in the app (`document/compact-text.ts`): the
    document's own paragraph and heading sizes are too large inside the card.
  - **Sample server**: the build records `getApiExplorer`'s answers, and the developer checks
    have an explorer document over the server tests' specs.
  - Not done: the development build, an iPad and VoiceOver have not been checked. Unfolding an
    iPhone Duo can leave any document blank or cut off (#223), with or without an explorer.

- 2026-12-04: Review fixes in the web client.
  - **A part only one spec has**, in an operation both have (its first parameters, a request
    or response body added or removed), is drawn marked `+` or `−` in all three views, with
    the notes of its own differences. It has no Previous / Diff / Current switch (S41).
  - **Code diff** pairs the two specs' declarations by their place (the named shape, or the
    inline object's trail), not by their name: a renamed `operationId` marks no line.
  - **One version on both specs** (the usual case with the default `@HEAD`): the Compatibility
    chart calls them "old" and "new", and Release notes and an operation's chips "the before
    spec" and "this spec".

- 2026-12-04: Server and web client implemented (tasks 1 and 2). Where the design was silent or
  turned out wrong:
  - **Diagnostics** come from `validation/validate.ts` (`validateDoc`), beside the other checks
    that sit on top of the document's own, because `getDocument` returns no diagnostics.
    `mdxserve validate` reports them while a server is running; with no server it has no roots
    and skips them. A save never runs them.
  - **Git** reads use `rev-parse` and `cat-file`, not `git show`: the size is known before
    reading. A `$ref` in a before spec at a ref is read at the same commit.
  - **Live update** index also records every file reached through a `$ref` and paths that were
    missing, so creating a missing spec file updates the document.
  - **OpenAPI 3.2** and later are refused as unsupported.
  - **Compatibility gaps**: a changed `pattern` counts as tightening both ways; a request or
    response body appearing or disappearing is a field added or removed; a request body counts
    as optional (the model has no `requestBody.required`); `null` becoming allowed in a request
    has no row.
  - **Not read**: `readOnly`, `writeOnly`, `additionalProperties`, a body's own example,
    `minItems`, `maxItems`, `multipleOf`. An unresolvable `$ref` is `any`, with no diagnostic.
  - **Messages** name a file as the author wrote it, never by its absolute path.
  - **Popovers** (View as, the cog menu, the language menu, the difference card) are drawn on
    the page body through a `portal` prop, as `DataTable`'s are.
  - **Difference card**: opens on a mouse hover or a press; closes on a second press, a press
    elsewhere or Escape.
  - **Phone width** (below `md`): a line's note sits on its own row under the line, the mark
    gutter stays fixed while code scrolls sideways, and the language menu is the code icon.
  - **Known limitation**: an object-valued `example` on a field whose type is a named shape
    does not get its nested lines marked in the Example diff.
