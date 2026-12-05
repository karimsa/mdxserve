# `ApiExplorer`: interface types, the Types section and the result accordion

Terms: **API explorer**, **Spec**, **Interface type**, **Before spec**, **Operation**, **Service**,
**Annotation**, **Shape**, **Type** and **Compatibility note** in [`GLOSSARY.md`](../../GLOSSARY.md).
Decision record:
[`0003-code-interfaces-are-written-as-openapi.md`](../adr/0003-code-interfaces-are-written-as-openapi.md).
Status: implemented, all five pull requests: 1 (the prop), 2 (the result accordion, for `http`),
3 (the Types section, for `http`), 4 (code interfaces) and 5 (the skill).

This design changes the builtin described in [`api-explorer.md`](api-explorer.md). Everything that
document says still holds unless this one says otherwise. Requirement ids here carry a `T` so they
do not collide with that document's: `TU1`, `TS1`.

The interface is "Design 1" of the mock at https://claude.ai/artifact/UmXn1fY57UdHdMfnRGiDh6. The
mock is a drawing aid: where the two disagree, this document is right. In particular the mock
shows "Depends on" chips and a "Throws" list of plain names, and this design has neither.

## The problem

A document that proposes or changes internal code (a service class, a trait, a protocol) has no
way to show its interface. The reader wants what the API explorer already gives for an HTTP API:
the signatures, the types going in and coming out, and what changed. They do not want method
bodies.

Two gaps in the explorer show up for HTTP specs as well. A reader cannot browse the types a spec
declares, only meet them inside an operation. And an operation's responses are a row of status
tabs, which reads worse than one result with its errors listed under it.

## Requirements

### User requirements

Users: the **author** (the person or agent writing the document) and the **reader**.

| ID   | Requirement                                                                                                                                                  | Priority |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| TU1  | The author shall say, on every API explorer, whether its spec describes an HTTP API or a code interface.                                                     | P0       |
| TU2  | The author shall be able to show a code interface written in any programming language, without the server compiling, importing or running that code.         | P0       |
| TU3  | The agent shall be told, by a skill, how to write a code interface as a spec.                                                                                | P0       |
| TU4  | The author shall see a diagnostic naming each operation of a code interface's spec that the explorer cannot read as a method.                                | P1       |
| TU5  | The reader of a code interface shall see each service with its methods, and each method as its name, its parameters and what it returns.                     | P0       |
| TU6  | The reader of a code interface shall see no HTTP method, path, status code or media type.                                                                    | P0       |
| TU7  | The reader of a code interface shall see whether a service is a class, an interface, a trait, a protocol, an abstract class or a struct, when the spec says. | P1       |
| TU8  | The reader of a code interface shall see which methods are static.                                                                                           | P1       |
| TU9  | The reader shall be able to read a method's signature in TypeScript, Python, Go, Rust or Java.                                                               | P1       |
| TU10 | The reader shall see an operation's result and each of its errors as separate rows, and shall be able to open any one of them to read its shape.             | P0       |
| TU11 | The reader shall be able to browse every type a spec declares, and see which operations use each one.                                                        | P0       |
| TU12 | The reader shall be able to go from a type's name in a shape to that type.                                                                                   | P1       |
| TU13 | The reader shall have, for a code interface, every view and comparison the explorer gives an HTTP API.                                                       | P0       |
| TU14 | The reader using the app shall be able to do everything the reader using the web client can.                                                                 | P1       |

### System requirements

#### The prop

| ID  | Requirement                                                                                                                                                                                        | Traces to |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| TS1 | `ApiExplorer` shall require a prop `interfaceType` whose value is `"http"` or `"code"`. This replaces S1 of `api-explorer.md`: the props are `id`, `spec`, `interfaceType`, `before` and `format`. | TU1       |
| TS2 | An `ApiExplorer` with `interfaceType` missing or holding any other value shall get the diagnostic every builtin gets for an invalid prop, and shall be read and drawn as if it said `"http"`.      | TU1       |
| TS3 | With `interfaceType="http"` the explorer shall read and draw a spec exactly as it did before this design, except for TS16 to TS27.                                                                 | TU1       |
| TS4 | The before spec shall be read with the same interface type as the spec.                                                                                                                            | TU13      |

#### Reading a code interface

These hold only when `interfaceType="code"`.

| ID   | Requirement                                                                                                                                                                                                                                                                                                                                                                                               | Traces to |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| TS5  | The spec shall be an OpenAPI 3.0 or 3.1 file read by the existing reader. No `x-` key shall change what is read or drawn.                                                                                                                                                                                                                                                                                 | TU2       |
| TS6  | An operation whose `operationId` is `<Service>.<method>`, with `<Service>` among its tags, shall be a method named `<method>` of the service `<Service>`.                                                                                                                                                                                                                                                 | TU5       |
| TS7  | A method's parameters shall be the properties of its JSON request body's object schema, in the file's order, followed by any `parameters` the operation declares.                                                                                                                                                                                                                                         | TU5       |
| TS8  | A method's result shall be its first `2xx` response.                                                                                                                                                                                                                                                                                                                                                      | TU5       |
| TS9  | A method's errors shall be: each alternative of the `default` response's top-level `oneOf` (or its one schema when there is no `oneOf`), then each other response that is not `2xx`.                                                                                                                                                                                                                      | TU10      |
| TS10 | A line of a tag's or an operation's description that, trimmed, starts with `@` and a word shall be an annotation. It shall be removed from the description that is drawn when it is one the explorer reads, and kept otherwise.                                                                                                                                                                           | TU7, TU8  |
| TS11 | On a tag, the annotations `@class`, `@interface`, `@trait`, `@protocol`, `@abstract` and `@struct` shall set the service's kind. With none, the service shall have no kind.                                                                                                                                                                                                                               | TU7       |
| TS12 | With more than one kind annotation on a tag, the first in the description shall be the kind.                                                                                                                                                                                                                                                                                                              | TU7       |
| TS13 | On an operation, the annotation `@static` shall mark the method static.                                                                                                                                                                                                                                                                                                                                   | TU8       |
| TS14 | The server shall report one `api-spec-convention` warning per explorer, naming each operation that: has no `operationId` of the form `<Service>.<method>` with `<Service>` among its tags; is not a `post`; declares `parameters`; has no `2xx` response or more than one; or has a response other than one `2xx` and `default`. The same warning shall name each tag with more than one kind annotation. | TU4       |
| TS15 | A spec with convention warnings shall still be drawn from what the file says: an operation TS6 does not fit is drawn as a method named by its `operationId`, or by its HTTP method and path when it has none, in a group per tag.                                                                                                                                                                         | TU4       |

With `interfaceType="http"`, descriptions are not searched for annotations.

#### The result accordion

Both interface types.

| ID   | Requirement                                                                                                                                                                                   | Traces to |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| TS16 | An operation's responses shall be drawn under one "Response" title (`http`) or "Result" title (`code`) as an accordion: one row per response, in the spec's order with `2xx` responses first. | TU10      |
| TS17 | In `http` a row shall be one response, labelled with its status and its description. A `oneOf` inside it is drawn as alternatives, as today.                                                  | TU10      |
| TS18 | In `code` the first row shall be the result, labelled "Returns" and the result's type, and each error (TS9) shall be a row labelled "Throws" and the error type's name.                       | TU10      |
| TS19 | At most one row of an operation shall be open. Opening a row shall close the open one. An open row can be closed, leaving none open.                                                          | TU10      |
| TS20 | When an operation is first drawn, its first row that has a body shall be open.                                                                                                                | TU10      |
| TS21 | A response with no body shall be a row that cannot be opened.                                                                                                                                 | TU10      |
| TS22 | An open row shall hold that response's shape viewer, with Previous / Diff / Current and Schema / Example / Code as today.                                                                     | TU13      |
| TS23 | With a before spec, a row for a response only one spec has shall be marked added or removed.                                                                                                  | TU13      |
| TS24 | Which row is open shall be kept per operation while the document stays open, and shall not be saved.                                                                                          | TU10      |

#### The Types section

Both interface types.

| ID   | Requirement                                                                                                                                                                                                                                                                                                      | Traces to |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| TS25 | After the last group of operations the explorer shall draw a "Types" group with one row per schema the spec declares under `components.schemas`, in the file's order. With a before spec it also lists the schemas only the before spec declares. A name the reader generated for an inline shape is not a type. | TU11      |
| TS26 | An opened type row shall hold the type's description, its shape viewer (TS22's controls), and "Used by": one chip per operation that names the type directly in its parameters, request, result or an error, saying which. Pressing a chip shall open and scroll to that operation.                              | TU11      |
| TS27 | The text filter and "Changed only" shall apply to type rows as they do to operation rows. A type row shall carry an added, removed or changed mark. The header's counts shall count operations only.                                                                                                             | TU11      |
| TS28 | In the Schema and Code views, the name of a declared type shall be a control that opens and scrolls to that type's row, clearing the filter and "Changed only" when they hide it.                                                                                                                                | TU12      |

#### Drawing a code interface

| ID   | Requirement                                                                                                                                                                                                                                                                  | Traces to     |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| TS29 | A group shall be a service: its kind when it has one, its name, and its description.                                                                                                                                                                                         | TU5, TU7      |
| TS30 | A method's row shall read `<name>(<parameter names>) → <result type>`, with `static` before the name of a static method, and no HTTP method, path or status.                                                                                                                 | TU5, TU6, TU8 |
| TS31 | An opened method shall show, in order: its description; its signature; "Input" with one shape viewer for its parameters; "Result" with the accordion.                                                                                                                        | TU5           |
| TS32 | The signature shall be written in the reader's Code language and follow that setting. It shall state the method's name, each parameter with its type, optional parameters as optional, the result type, and `static`. It shall not state whether the method is asynchronous. | TU9           |
| TS33 | With a before spec, a changed signature shall be drawn as a line diff of the before and current signatures, one parameter per line.                                                                                                                                          | TU13          |
| TS34 | No media type shall be drawn. A parameter's place (query, path, header) shall not be drawn.                                                                                                                                                                                  | TU6           |
| TS35 | Compatibility notes, the compatibility chart and the release notes view shall be drawn by the same rules as `http`, with "callers" where `http` says "clients" and "the implementation" where it says "server".                                                              | TU13          |
| TS36 | A method's generated shape names shall be `<Service><Method>Input` and `<Service><Method>Result`, in Pascal case.                                                                                                                                                            | TU13          |

### Descoped

- A `defaultLanguage` prop. The Code language stays one per-reader setting.
- A base URL prop. There is none today and none is added.
- Reading source code, `.d.ts` files or a format of our own (ADR 0003).
- OpenAPI 3.2, including its tag `parent` and `kind`.
- Generics and overloads: the convention writes a type per use (`PageOfInvoice`) and an operation
  per overload.
- "Depends on": a constructor's parameters already show what a service is built from.
- Reading `@throws` from a description. Errors come only from responses.

## Solution

### In a document

```mdx
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" />
<ApiExplorer id="refunds" interfaceType="code" spec="./refund-service.yaml" />
```

`apiExplorerProps` (`packages/shared/builtins/api-explorer.ts`) gains
`interfaceType: z.enum(["http", "code"])`, required, with a description that says what each value
is for. Every `<ApiExplorer>` in the repository gains `interfaceType="http"`: the example document,
the app's sample document, the tests, `docs/document-spec.md` and the skill text.

On the web, the block's settings dialog (`ApiExplorerSettingsDialog`) gains an "Interface type"
choice, HTTP API or Code interface, that reads and writes the attribute like the dialog's other
fields, writing it only when it changed. A block with no valid interface type opens with HTTP API
chosen, so Save adds `interfaceType="http"`. The slash command's template writes
`interfaceType="http"`.

### The convention

A code interface is this OpenAPI file:

```yaml
openapi: 3.1.0
info: { title: Invites, version: "1" }
tags:
  - name: Mailer
    description: |
      Sends mail on behalf of a team.
      @trait
  - name: InviteService
paths:
  /InviteService/invite:
    post:
      operationId: InviteService.invite
      tags: [InviteService]
      summary: Invites someone to a team.
      requestBody:
        content:
          application/json:
            schema:
              type: object
              required: [team_id, email]
              properties:
                team_id: { type: integer }
                email: { type: string }
                role: { $ref: "#/components/schemas/Role" }
      responses:
        "200":
          description: Result
          content:
            application/json:
              schema: { $ref: "#/components/schemas/Invite" }
        default:
          description: Errors
          content:
            application/json:
              schema:
                oneOf:
                  - { $ref: "#/components/schemas/InviteError" }
                  - { $ref: "#/components/schemas/MailError" }
  /InviteService/normalize_email:
    post:
      operationId: InviteService.normalize_email
      tags: [InviteService]
      description: "@static"
      …
```

The path is the file's key for the operation and is never drawn. Two specs have the same method
when the HTTP method and path match, as for any operation, so differences are found as today. A
method that returns nothing has a `204` response with no content. A constructor (`new`,
`__init__`) is an operation like any other.

### The server

`ApiSpecsService` passes the block's `interfaceType` to the reader, and the parsed-spec cache key
includes it, since one file can be read both ways.

The model (`api-specs/model.ts`) gains:

- `ApiModel.interfaceType`: `"http" | "code"`.
- On a tag: `kind`, one of the six kinds or null.
- On an operation: `name` (the method's name) and `service`, both null in `http`; `isStatic`.
- On a response: `label`, null in `http`. In `code` the reader emits one response per error
  (TS9), each with its own `status` key (`default:<TypeName>` for a `oneOf` alternative) so that
  a difference's `response:<status>` part still names one row, and `label` holds the type's name.
- `ApiModel.types`: the names of the schemas declared under `components.schemas`, in order. The
  shapes themselves stay in `ApiModel.shapes`.

`formats/openapi.ts` stays the only file that knows OpenAPI. A new `api-specs/annotations.ts`
holds the pure function that takes a description's source text and returns the annotations found
and the text without them; the reader calls it before a description is parsed as Markdown.
`api-specs/convention.ts` holds the pure check behind TS14 and returns the offending operations
with a reason each. `ValidationService` already asks `ApiSpecsService` for `api-spec-*`
diagnostics and gets this one the same way.

`diff.ts` and `compatibility.ts` do not change: they read the model, and an error that is its own
response is an added or removed response to them.

### The clients

`@mdxserve/client/api-explorer` gains, DOM-free:

- `signature(operation, model, language)`: the lines of a method's signature in each of the five
  languages, built on the code generator's type writer.
- `typeRows(model, before, differences)`: the Types section's rows with their marks.
- `usedBy(model, typeName)`: the operations that name a type directly, and where.
- The wording table for TS35.

`@mdxserve/ui` changes:

- `OperationDetail`: the response tabs become `ResponseAccordion` (TS16 to TS24). In `code` it
  draws the signature and the "Input" and "Result" titles.
- A `TypesSection` after the operation groups, and a `TypeDetail` that reuses `ShapeViewer`.
- The operation row and the group header take their text from the model's `name`, `service` and
  `kind` in `code`.
- `ShapeViewer`'s Schema and Code views take an `onOpenType` callback and draw declared type names
  as controls (TS28).

The web wrapper and the app's `ApiExplorerBlock` pass the model through as they do today. The app
gets the same components; the accordion and the Types section need no native twin.

### The skill

`packages/server/skills/mdxserve/` gains `CODE-INTERFACES.md`: the convention taught by one worked
example (a short Rust source and the spec it becomes) and a few rules: public items only, names
as the source spells them, declare every type mentioned, the annotations, and keep the generated
spec beside the document and commit it so the default before spec (`@HEAD`) works the next time.
`SKILL.md` gains one pointer line to it, the required `interfaceType` in its `ApiExplorer` text,
and the rule that a document proposing or changing a code interface shows it with
`<ApiExplorer interfaceType="code">`. The draft and the eval that tested it are in
`docs/brainstorms/interface-eval/` (not committed).

### Pull requests

One worktree per pull request, stacked, in order:

1. **The prop.** `interfaceType` required; `http` drawn as before; every document, test, the
   document spec and the skill text updated; this design, the glossary and ADR 0003.
2. **The result accordion**, for `http`.
3. **The Types section**, for `http`, with type names as links.
4. **Code interfaces.** The reader, annotations, the convention warning, and the `code`
   presentation in the web client and the app.
5. **The skill.** `CODE-INTERFACES.md` and the pointer.

No release is cut between 4 and 5.

### Risks and notes

- A code spec is the agent's transcription. Nothing checks it against the code (ADR 0003).
- `interfaceType` is a breaking change to a builtin that has only shipped in release candidates.
  There is no fallback for a document without it.
- An agent may write `@static` or a kind in the middle of a sentence. Only a line that starts
  with the annotation is read (TS10).
- A type used by most operations (`Money`) has a long "Used by" list. It wraps; it is not
  truncated.

### Tests

- Server: the reader in `code` (methods, errors, annotations, static, kinds), the annotation
  function and the convention check each with property tests, the cache keyed by interface type,
  the new diagnostic, and that `http` output is unchanged apart from the new fields.
- Client package: signatures in five languages, type rows, "Used by".
- Web and app: the accordion's open and close rules, the Types section with filter and "Changed
  only", type links, and the `code` rows and details.

## Tasks

### 1. The prop

- [x] `interfaceType` in `apiExplorerProps`; passed to `getApiExplorer`'s reader; `ApiModel.interfaceType`
- [x] Every `<ApiExplorer>` in documents, samples and tests gains `interfaceType="http"`
- [x] `docs/document-spec.md`, the skill text, `api-explorer.md` S1 note
- [x] Glossary, ADR 0003, this design
- [x] The web settings dialog's "Interface type" field; the slash command's template

### 2. The result accordion

- [x] `ResponseAccordion` in `@mdxserve/ui`; `OperationDetail` uses it
- [x] Tests in the web client and the app

### 3. The Types section

- [x] `ApiModel.types`; `typeRows`, `usedBy` in the client package
- [x] `TypesSection`, `TypeDetail`; type names as controls in Schema and Code
- [x] Filter and "Changed only" over type rows
- [x] Tests

### 4. Code interfaces

- [x] `annotations.ts`, `convention.ts`; the reader in `code`; model fields
- [x] `api-spec-convention` diagnostic; `docs/document-spec.md`
- [x] `signature` in five languages; the wording table
- [x] `code` rows, group headers, signature, Input and Result in `@mdxserve/ui`
- [x] An example document and spec for a code interface
- [x] Tests, property tests included

### 5. The skill

- [x] `CODE-INTERFACES.md`; the pointer and rule in `SKILL.md`
- [x] A test that reads the skill's example as a code interface

## Changelog of design

- 2026-12-04: Decisions for code interfaces (pull request 4) the design left open.
  - **Input.** In `code` the operation's `parameters` is the method's input (TS7): the JSON
    request body's fields, then the fields of any `parameters`, every `place` null (TS34), named
    `<Service><Method>Input`; `request` is always null. So the input is one part, `parameters`,
    which `diff.ts` already compares and `compatibility.ts` already counts as the request. A body
    that is one `$ref` with no `parameters` keeps that named shape as the input's root and name,
    so a type is compared once. A body that is no object is one parameter, `input`.
  - **Errors.** Each error is a response of its own whose `status` is its key: `default:<Type>`
    for an alternative of the `default` response (its `$ref`'s name, else the generated
    `<Service><Method>Error`, or `<Service><Method>Error<n>` counting from 1 when there are
    several), `default` for a `default` with no body, and the status as written for any other
    response; a key met twice gets `~2`. `label` is the body's shape name (null with no body),
    on the result too. Responses are in the order: `2xx`, the `default` errors, the others. A
    `null` alternative is no error. A `default` whose schema is a `$ref` to a `oneOf` is one error
    of that type: only a `oneOf` written in the response is split.
  - Another non-`2xx` response's inline body is `<Service><Method>Error<Status>`; a second `2xx`
    (against the convention) is `<Service><Method>Result<Status>` and drawn as another "Returns" row.
  - **TS6.** An `operationId` is split at its last dot, so a service named `billing.Invoices` works.
  - **TS15.** A method that does not fit TS6 has `name` = its `operationId` (or `POST /path`) and a
    null `service`, and is listed under each of its tags as an operation is.
  - **Annotations.** Names are matched case-sensitively; text after the word on the same line does
    not stop a line being the annotation (`@static  ` and `@trait objects` are read); a line inside
    a fenced code block is never one. A tag reads only kind annotations and an operation only
    `@static`, so `@static` on a tag stays in its description.
  - **TS14.** Only the spec is checked, never the before spec, and only when it could be read. The
    warning names each operation by its `operationId` (or method and path) followed by its reasons,
    then each tag with two kinds. `parseOpenApi` returns the model and the facts the check reads
    (`convention`, null in `http`); `ApiSpecsService` caches the check with the model.
  - **Method row.** The result's type is written in the reader's Code language, like the signature
    (`→ Invite`, `→ list[Invite]`). A method that returns nothing says that language's word
    (`void`, `None`, `()`); in Go, which has none, the arrow is left out. The row keeps the
    operation's summary, as an HTTP row does.
  - **Signature.** One parameter per line whenever it has one. Python writes `self` first in an
    instance method; Go writes a receiver (`func (i *InviteService) Invite(`) and a static method as
    a plain function; a method's and a parameter's name follow the language's casing, as the Code
    view's fields do (Go Pascal case, Rust snake case, Java camel case). No language states the
    errors: they are the Result's Throws rows. The signature has a bar of its own with the Code
    language menu. A changed signature is always drawn as its diff (the Previous / Diff / Current
    choice belongs to shapes), with no compatibility notes. Type names in it are links to the Types
    section, as in the Code view.
  - **Result rows.** "Returns" is followed by the row's result type ("nothing" for Go's void);
    "Throws" by the error's `label`. Returns has the `2xx` dot, Throws the `4xx` dot.
  - **TS35 and words.** Beside "callers" and "the implementation", a code interface says "method"
    where an HTTP API says "operation": the difference counts, the chart's column and messages,
    the filter's name and empty messages, "unchanged methods are hidden", and a type with no use.
    Release notes name a parameter, `Input`, the result and `error <Type>` where an HTTP API names
    a parameter's place, the request body and a status, and say "Method added". The tag chips are
    named "Limit to services". "Used by" chips say `input`, `result` or the error's type.
  - The filter matches a method's name and its service as well as its summary.

- 2026-12-04: Decisions for the Types section (pull request 3) the design left open.
  - `ApiModel.types` is a list of `{ name, description }`, not of names: TS26 needs the schema's
    description and the model carried none for a named shape.
  - A type is a schema under `components.schemas` of the spec's first file. A schema declared
    only in a file it references is a shape, not a type.
  - Every declared type is in `ApiModel.shapes`, whether an operation uses it or not, and is
    named before any operation is read, so it keeps its own name ahead of a same-named shape of
    another file (which becomes `Error2`). The diff already compares every shape both models
    have, so an unused declared type that differs gets differences that reach no operation:
    Release notes, the chart and the counts never show them, and its row is marked changed.
  - A type row is changed only by a difference in the type itself, not by one in a type it
    uses (the change shows on that type's own row).
  - The text filter matches a type's name. Tags leave the Types section alone: a type has no
    tag. A description change alone does not mark a type, as the diff does not compare a named
    shape's own description.
  - "Used by" for a type only the before spec declares lists the before spec's operations.
  - Type names are links in the Code view as the code generator spells them (Pascal case), so a
    type whose name the generator changes (`upload_session`) is found as `UploadSession`.
  - In the Schema view only the field's name opens its fields, no longer the whole line, so the
    type after it can be a control of its own (a button cannot hold another on the web).

- 2026-12-04: The web's block settings dialog (added to `api-explorer.md` while this design was
  written) gains an "Interface type" field, and the slash command's template writes
  `interfaceType="http"`.
- 2026-12-04: Written from `docs/brainstorms/interfaceexplorer.md`.

- 2026-12-04: TS2 changed. A missing or invalid `interfaceType` is still a validation error, but
  at run time the block is read as `http` and not drawn as an error block.

## Changelog of implementation

- 2026-12-04: Pull request 5, the skill.
  - `packages/server/skills/mdxserve/CODE-INTERFACES.md`: the eval's draft with the final
    convention (no `x-` keys, `@static` and the kinds as description lines; `Mailer` is a
    `@trait`, `InviteService` a `@struct`), then one-line rules: public items, names, declared
    types, the method's path and `operationId`, `204`, the `default` `oneOf` errors,
    constructors, generics (`PageOfInvite`), overloads, annotations, no `x-` keys, the embed,
    committing the spec, a `before` file when none is committed, and `mdxserve validate` with a
    server running (with none it does not read the spec).
  - `SKILL.md`: `interfaceType="code"`, the pointer and the rule beside the `ApiExplorer` text,
    `api-spec-convention` among the diagnostics to fix, and the checklist line.
  - `tests/api-specs/code-interfaces.test.ts` reads the example's YAML out of
    `CODE-INTERFACES.md` and checks it follows the convention, has no `x-` key, and reads as the
    services, methods, static flag, kinds, errors and types it shows. Checked once by hand with a
    built `mdxserve validate` against a running server in a scratch home: `OK`, and an
    `api-spec-convention` warning once its methods were turned into `get`s.
  - The skill folder ships whole (`files: ["skills"]`, installed by `npx skills add`), so the new
    file needs no manifest.

- 2026-12-04: Pull request 4, code interfaces.
  - Server: `api-specs/annotations.ts` (`takeAnnotations`), `api-specs/convention.ts`
    (`methodOf`, `checkConvention`, `conventionMessage`), the `code` reader in
    `formats/openapi.ts` (`methodOperationOf`, `inputOf`, `errorsOf`), the model's tag `kind`,
    operation `name`, `service`, `isStatic` and response `label`, and the `api-spec-convention`
    warning from `ApiSpecsService.checkDocument`. `diff.ts` and `compatibility.ts` are unchanged.
  - Client package: `api-explorer/signature.ts` (`signature`, `signatureDiff`, `methodRow`,
    `methodLabel`) on the code generator's type writers, `api-explorer/wording.ts` (TS35),
    `whereUsed` for "Used by", and the filter, groups and Release notes sentences for `code`.
  - `@mdxserve/ui`: service headers with their kind, method rows, `OperationName` for chips and
    the chart, the signature block, Input and the Result accordion's Returns and Throws rows, and
    `useWording` wherever the explorer says clients or the server.
  - The example: `invites-v1.yaml` and `invites-v2.yaml` in the server tests' fixtures, which the
    app's developer checks copy, and an `interfaceType="code"` block in
    `apps/mobile/sample-server/checks/api-explorer.mdx`. Two agent-written specs from the
    evaluation are fixtures in `packages/server/tests/fixtures/code-interfaces/`.
  - Not checked visually in a browser or on a device.

- 2026-12-04: Pull request 3, the Types section, for `http`.
  - `parseOpenApi` names every schema of `components.schemas` first (in the file's order) and
    reads each one's description last, so the other descriptions keep their ids. A
    declared schema merged by an `allOf` (the fixture's `PhotoBase`) is now a shape and a type;
    the server fixture's differences gain `shape PhotoBase width`, which reaches nothing.
  - `@mdxserve/client/api-explorer/types`: `typeRows`, `filterTypes`, `usedBy`, and
    `typeSpellings` and `linkPieces`, which find the type names in a line of the Schema or Code
    view.
  - `TypesSection` (`packages/ui/src/builtins/api-explorer/TypesSection.tsx`) draws the group
    after the operations and each opened type: its description, a shape viewer labelled
    "Shape" (Previous / Diff / Current when both specs declare it, the cog's Schema / Example /
    Code), and "Used by" as the Release notes' operation chips with where each uses the type
    ("request", "201", "parameters, 404"). A type that no operation names directly says so.
  - A row reads the name, a summary ("9 fields", "3 values", "string · uuid", "one of 2"), the
    Added / Removed / Changed pill of the response rows (now `MarkPill` in `parts.tsx`) and the
    chevron. A removed type's name is struck through.
  - A type name is a `Text` with `role="button"` and the name "Go to type Photo": a `<button>`
    inside the line on the web, pressable text in the app. `ShapeViewer` takes `typeLinks`; an
    opened type passes every type but itself. The Example view has none.
  - Going to a type clears the filter text when it hides the row, turns "Changed only" off when
    the type is unchanged, opens the row and scrolls to it as an operation link does: the web
    by the row's DOM id (`typeRowId`), the app through the same `reveal(element)` the document
    screen gives operation rows. The rows' elements share one map, a type's under `type:<name>`.
  - The filter field says "Filter by path, method, summary or type" and is named "Filter
    operations and types". With nothing left in either list it says "No operation or type
    matches".
  - Not checked visually in a browser or on a device.

- 2026-12-04: Pull request 2, the result accordion, for `http`.
  - `@mdxserve/client/api-explorer/operations` gains `responseRows` (the rows in order, `2xx`
    first, each marked added, removed or changed), `hasBody` and `openResponse` (which row is
    open, from the reader's last pick for the operation).
  - `ResponseAccordion` (`packages/ui/src/builtins/api-explorer/ResponseAccordion.tsx`) draws
    the rows in one frame. A row's label, detail and status dot are data, so the `code` rows of
    pull request 4 ("Returns", "Throws") are other data. An open row is its shape viewer with
    the row's header in place of the viewer's label, so the header and the viewer's Previous /
    Diff / Current and cog share one bar; a closed row is that bar alone. `ShapeViewer` takes
    the header (`header`) and its place in the frame (`inFrame`), and then draws no border.
  - A row is labelled with its status and its description as plain text: a link or code in a
    response's description is drawn as its text. Added, removed and changed are a pill with the
    word. A removed response no longer says "No longer answered": its row is marked Removed.
  - Which row is open lives in the explorer's state (`openResponses` in its context), beside
    which operations are open: it outlives closing the operation, is lost when the document
    closes, and is never saved.
  - Not checked visually in a browser or on a device.

- 2026-12-04: Pull request 1, the prop.
  - `apiExplorerProps` requires `interfaceType`; a missing or other value gets the `invalid-prop`
    error from the document's prop check, as any builtin does.
  - **Missing prop**: the server reads a block with no valid `interfaceType` as `http`, so it is
    still drawn; the prop check alone reports it. (First built as an error block with a new
    `invalid-prop` reason on `getApiExplorer`; removed the same day.)
  - `parseOpenApi` takes the interface type and puts it on the model; `code` is read as `http`
    for now. The spec and the before spec are read with the block's interface type, and both
    parsed-spec caches (disk and git) key on it.
  - The web's settings dialog has the "Interface type" field; the slash template writes
    `interfaceType="http"`.
