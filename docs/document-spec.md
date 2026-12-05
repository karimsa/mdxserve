# The mdxserve document format

What a document served by mdxserve can contain, and how the parts the server reads are
written: the elements and components a document may use, the node ids each node gets,
the document metadata and comment threads kept in the frontmatter, and what `mdxserve validate`
reports. `.md` and `.mdx` follow the same rules throughout.

## Document rules

A document can use only the builtin components, a fixed set of lowercase elements, and literal
values. `.md` and `.mdx` follow the same rules. Each break is an `error` diagnostic whose message
names the fix, and the document still renders without the offending part:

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

An `ApiExplorer` shows an API spec, an OpenAPI 3.0 or 3.1 file in JSON or YAML, that its `spec`
prop names, relative to the document as an image's path is: `<ApiExplorer id="photos-api"
interfaceType="http" spec="./openapi.yaml" />`. Its `interfaceType` prop is required and says
what the spec describes: `"http"` for an HTTP API, or `"code"` for a code interface (a service
class's public methods, for example) written as an OpenAPI spec by convention. A block with
`interfaceType` missing or holding any other value gets the `invalid-prop` error any builtin gets
for an invalid prop, and is drawn as an HTTP API. Its
`before` prop names the before spec to compare with: a file
path, a file path followed by `@` and a git commit or ref (`./openapi.yaml@main`; the text after
the last `@` is the ref only when no file exists at the whole value), or `{null}` for none.
Left out, the before spec is the spec as last committed (`@HEAD`) when the spec is tracked in
git, and no comparison is drawn when the two do not differ. `format` takes `"openapi"` only;
left out, the format is read from the file. The document tree carries these props as written
and nothing else: a client asks `getApiExplorer` for the spec. The server reads only files inside
the document's root that `getAsset` would serve, at most 5 MB each, a ref only through
`git` in the repository that holds the root, and a `$ref` in a spec to another file under the
same rules. Descriptions in a spec are parsed as Markdown under these same document rules, with
builtins dropped and no diagnostics; their node ids start with `~api-`, so none is a link target.

A code interface (`interfaceType="code"`) is an OpenAPI file written by a convention (ADR 0003):
each tag is a service and each operation a `post` method of one, with `operationId`
`<Service>.<method>` and `<Service>` among its tags. The method's parameters are the properties
of its JSON request body's object schema, in the file's order (then any `parameters`, which the
convention does not use); its result is its first `2xx` response (a `204` with no content returns
nothing); its errors are the alternatives of the `default` response's top-level `oneOf` (or its
one schema), then any other non-`2xx` response. A line of a tag's or an operation's description
that, trimmed, starts with an annotation sets what the explorer draws and is not drawn: on a tag
`@class`, `@interface`, `@trait`, `@protocol`, `@abstract` or `@struct` says what the service is
(the first wins), and on an operation `@static` marks the method static. Any other `@` line
(`@deprecated`, `@since 2.0`) is drawn as text, and so is an annotation in the middle of a line or
in a fenced code block. No `x-` key changes anything. What does not follow the convention is still
drawn from the file as written: a method named by its `operationId`, or by its HTTP method and
path, in a group per tag. With `interfaceType="http"` no description is searched for annotations.

A literal in a prop reaches the component as is. In prose, a string or number shows as its
text, an array or object as its `JSON.stringify` text, and `true`, `false` and `null` show
nothing. An empty or comment-only expression such as `{/* note */}` is allowed and shows
nothing.

## Node ids

Every section, tab and stateful component has an ID in the JSON document tree that stays the
same across edits elsewhere in the document. A stateful component's authored `id` is what the
the person's state for it (the selected tab, a table's sort and filters, an open `details`) is
kept under.

| Node                                                                                     | ID                                                                                                                                                 |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| A section whose heading text is unique                                                   | The heading's slug: `## Install it` is `install-it`                                                                                                |
| A section whose heading text repeats                                                     | Its path of slugs from the top heading, joined with `>`: `guide>install>examples`                                                                  |
| `DataTable`, `Tabs`, `Diff`, `FileTree`, `Chart`, `Screenshot`, `ApiExplorer`, `details` | The authored `id`: a letter, then letters, digits, `-` and `_`                                                                                     |
| A tab                                                                                    | The `Tabs` id, `>`, and the tab's `value` (the label, lowercased, by default): `os>macos`                                                          |
| A screenshot image shown as `Screenshot`                                                 | `~screenshot-` and the slug of its file name: `shots/Reader-Light.png` is `~screenshot-reader-light`; a second image with the same name gets `>~2` |
| Content before the first heading                                                         | `~preamble`                                                                                                                                        |

A heading inside a tab is pathed from its tab (`os>macos>install`), so the same heading in
two tabs is not a repeat. These ids are what the JSON document tree (`getDocument`) carries, and
they are what a link to the document addresses: a heading, and a tab
(`#os>macos` selects that tab and scrolls to it). A fragment that matches no id goes to the
first heading whose id ends with `>` and the fragment, so `#examples` still
reaches an "Examples" heading after a second one turned both ids into paths. Repeated headings
no longer get the `-1`, `-2` ids of earlier releases, but those still resolve: when no id
and no `>` suffix matches, `#examples-1` goes to the second heading whose own slug is
`examples`, in document order, and `#examples-2` to the third. A heading whose slug really
ends in a number, such as `## Step 1` (`step-1`), matches exactly first.

Each break of these rules is an `error` that names the fix, and the document still renders:

| Code                        | Raised for                                                                                                  | What renders                                           |
| --------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ |
| `missing-id`                | A stateful component or `details` with no `id`                                                              | The component, with a generated ID                     |
| `invalid-id`                | An `id` that does not match the pattern                                                                     | The component, with a generated ID                     |
| `duplicate-id`              | An `id` used earlier in the document                                                                        | The later one, with a generated ID                     |
| `id-conflicts-with-heading` | An `id` equal to the slug of any heading, repeated or not                                                   | The heading keeps the node id                          |
| `duplicate-heading`         | Two headings with the same text under the same parent                                                       | The later one, with a suffixed ID                      |
| `duplicate-tab-value`       | Two tabs with the same `value` in one `Tabs`                                                                | The later tab, with a generated value                  |
| `invalid-tab-default`       | A `defaultValue` that matches no tab                                                                        | The first tab selected                                 |
| `invalid-tabs-structure`    | Content directly inside `Tabs` that is not a `Tab`, a `Tab` outside `Tabs`, or `Tabs` inside a line of text | The content: before the tabs, or in place without tabs |

A `DataTable` names the data field that identifies each row with `rowKey`
(`rowKey="service"`), so a comment on one of its cells stays on its row when rows are added,
removed or reordered. These are errors, so `mdxserve validate` exits 1 on them, but they never
reach the person: the table renders, sorts, filters and takes cell comments as before, and an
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

## Document metadata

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

Canonical links and Open Graph URL values must use absolute HTTP or HTTPS URLs. Use public URLs for shared documents. mdxserve does not infer a production hostname or rewrite local filesystem paths into public URLs.

Malformed metadata produces `frontmatter-metadata` warnings from `mdxserve validate`. Invalid metadata falls back to the filename title and omits the declared head metadata, while the document body can still render. YAML aliases, duplicate keys, oversized metadata, and unsupported tags are rejected for metadata extraction. Edit metadata in the source file; saving a body section preserves the leading YAML block.

The frontmatter block must be at the beginning of the document. A YAML example in a code fence or a later thematic break does not declare document metadata. Frontmatter is the only way to set document metadata: a document cannot import components or evaluate expressions, and head tags such as `<title>` and `<meta>` are not supported elements.

## Comments

On a full-permission server, select text inside one block of a document and a comment button
appears next to the selection. Press it, type, and submit; the text stays highlighted. Threads
are listed in a sidebar on the right on screens 768 px and wider, and in a sheet that rises from
the bottom on narrower ones. Each thread shows a quote of its text and its comments, labelled as
written by a human or by an agent. You can reply, edit a comment a human wrote, resolve a thread,
switch the panel to Resolved, and reopen one. A selection that crosses blocks is clipped to the
block where it starts. While a section editor is open, the controls that write are disabled.
`.md` and `.mdx` behave the same.

Threads are stored in the document's leading frontmatter under `comments`, so they travel with the
file and an agent answers by editing it. Document metadata ignores the key.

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

| Field                   | Rule                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------ |
| `id` (thread, comment)  | 1 to 64 characters of letters, digits, `_` and `-`; unique in the document / in the thread |
| `anchor.heading`        | 1 to 300 characters, or `null` before the first heading                                    |
| `anchor.block`          | 1 to 500 characters                                                                        |
| `anchor.quote`          | 1 to 500 characters                                                                        |
| `resolved`              | `true` or `false`; `false` when absent                                                     |
| `messages`              | 1 to 100 entries                                                                           |
| `author`                | `human` or `agent`                                                                         |
| `body`                  | 1 to 4000 characters                                                                       |
| `createdAt`, `editedAt` | ISO 8601 date-time, optional                                                               |

The comment anchor's strings hold rendered text with whitespace collapsed to single spaces. `heading` is
the nearest heading, `block` is the last 500 characters of the block's text, and `quote` is the
highlighted words. When the document changes, a thread is placed in this order:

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
or reordered, and whatever unit, rounding, sort or filter the person has. `block` and `quote`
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

A thread made on a cell before cell anchors existed keeps its comment anchor on the text until it is next
replied to, edited or resolved; a client that found it on a cell then adds `cell` in that same
write.

Frontmatter is limited to 64 KiB, shared with document metadata. A comment write that would exceed it
is refused; that holds roughly 50 to 80 threads, resolved ones included, so remove old resolved
threads from the file by hand. A write is also refused when the existing frontmatter is not valid
YAML. The first server write re-serializes the frontmatter: keys, values and YAML comments are
kept, but quoting and indentation can change. Body lines are never touched.

Restricted servers show threads read-only, with no control that adds, edits, replies to or
resolves one. Comments are public wherever the document is served, and they are committed with the
file.

`mdxserve validate` reports a malformed `comments` entry as a `frontmatter-comments` warning and
a thread whose heading or block cannot be found as a `comment-anchor` warning. The comment anchor check
reads the Markdown tree, so text a component produces from props is invisible to it; a thread
with `anchor.cell` is looked up in the document's tables the way the clients do, and is warned
about when its cell or its table is not found. Both are warnings and never fail validation.

## What `mdxserve validate` checks

Each `ApiExplorer`'s files are checked against the server's roots, so these are reported only by a
running server (`mdxserve validate` with no server says nothing about them). Each message names
the file and why it cannot be read:

| Code                     | Level   | Raised for                                                                                                                                                                                                                                                                                                                                                                               | What renders                                 |
| ------------------------ | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `api-spec-missing`       | error   | No file at `spec`, or one outside the root or one `getAsset` would not serve                                                                                                                                                                                                                                                                                                             | An error block in place of the block         |
| `api-spec-too-large`     | error   | A `spec` or a given `before` over 5 MB                                                                                                                                                                                                                                                                                                                                                   | An error block, or no before spec            |
| `api-spec-unparseable`   | error   | A `spec` that is not JSON or YAML, or not an API spec                                                                                                                                                                                                                                                                                                                                    | An error block in place of the block         |
| `api-spec-unsupported`   | error   | A `spec` in a format or version the server does not read, such as Swagger 2.0                                                                                                                                                                                                                                                                                                            | An error block in place of the block         |
| `api-before-unavailable` | warning | A given `before` that cannot be read: no file, no git, no repository, no such ref or path at the ref, unparseable                                                                                                                                                                                                                                                                        | The explorer, with no before spec            |
| `api-spec-convention`    | warning | A code interface's `spec` (`interfaceType="code"`) with an operation or a tag the convention does not allow: one warning per explorer naming each offender and why (no `<Service>.<method>` `operationId` with the service among its tags, not a `post`, `parameters`, no `2xx` response or more than one, a response other than a `2xx` and `default`; a tag with two kind annotations) | The explorer, drawn from the file as written |

The default before spec (`@HEAD`) never raises one: a spec that is not tracked is simply shown
with no comparison.

`validate` reads the file with the parser that builds the document tree a reader gets and
checks it statically: syntax (per `#`/`##` section), the document rules, component and prop
names, prop values against each builtin's schema, ids, mermaid chart fences and comments. It
does not run or render the document; a document is data, so a builtin that throws for props it
accepted is a bug in mdxserve, shown in the document as an error box in place of that builtin.

A `pie`, `xychart-beta`, `quadrantChart`, or `sankey-beta` mermaid fence is always an `error`
diagnostic with code `mermaid-chart` — mdxserve doesn't render these, so the document should use the
builtin `<Chart>` component (bar, line, area, histogram) or a table instead. Every other mermaid
diagram (flow, sequence, class, state, ER, gantt, timeline, gitGraph, mindmap, journey, …) is
unaffected.
