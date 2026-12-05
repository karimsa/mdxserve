---
name: mdxserve
description: Use when writing or editing Markdown the user will read — docs, reports, plan files, notes — so the content renders as richly as possible in mdxserve while staying plain, portable Markdown.
allowed-tools: Bash, Read, Grep, Glob
---

# Writing Markdown for mdxserve

mdxserve serves a folder of `.md` / `.mdx` files as documents in a reader: a listing,
rendered documents with syntax highlighting, mermaid diagrams, and a small library of builtin
components. `.md` and `.mdx` are treated identically, so the builtin
components work in either.

To start, stop or reach the server, or to add the folder you are writing in, use the
`mdxserve:run` skill.

Markdown files have many consumers besides mdxserve (GitHub, editors, other tools). The goal
is the **simplest Markdown that is still visual**: reach for richer features only when they
add clarity, and prefer features that degrade gracefully everywhere else.

## The ladder — prefer lower rungs

1. **Plain GitHub-flavored Markdown.** Headings, short paragraphs, lists, task lists, tables,
   links, bold for the one thing that matters. Works everywhere. Most content should stop here.
2. **Fenced code with a language tag.** Always tag the language (`ts`, `bash`, `json`, …). Add
   fence meta when it helps the person reading: `title="path/to/file.ts"`, `showLineNumbers`,
   `{3-5}` to highlight lines. mdxserve renders these richly; other tools ignore the meta.
3. **Mermaid diagrams** for flows, sequences, states, and architecture. mdxserve renders them as
   pan/zoomable diagrams (with a toggle to the source); GitHub renders them too; everywhere else
   they are still readable text. Prefer `flowchart` and `sequenceDiagram`; keep a diagram to
   roughly 15 nodes or fewer — split larger ones. Never use mermaid's `pie`, `xychart-beta`,
   `quadrantChart`, or `sankey-beta` — mdxserve doesn't render them, `mdxserve validate` reports an
   error on them, and they draw data, which is `<Chart>`'s job (or a table). Mermaid is for a
   flow or a shape, not a dataset.
4. **Builtin components** (`<Callout>`, `<Tabs>`, `<Badge>`, `<Tooltip>`, `<Diff>`, `<Card>`,
   `<Kbd>`, `<FileTree>`, `<DataTable>`, `<Chart>` (bar, line, area, histogram), `<Sparkline>`, `<Screenshot>`,
   `<ApiExplorer>`) only when they make
   the content clearer: a warning a person must not miss, per-OS or per-language variants of the
   same instructions, a status label, a small dataset that's clearer as a shape than a table.
   Outside mdxserve these show as raw tags, so use them sparingly and never for decoration.
5. **Screenshots as plain images.** An image alone in its paragraph whose path contains
   `screenshot` (any case) is shown as `<Screenshot>`, its alt text and title carried over:
   `![The settings page](docs/screenshots/settings.png)`. Keep such images on their own line;
   one inside a sentence or a link stays a plain image. Write `<Screenshot>` only to add a
   `caption`.

Don't: write raw HTML or inline styles; import or create custom components; use emoji as
icons where a `Badge` or `Callout` would do; nest components for layout; put a component in a
file the user will mainly read elsewhere (e.g. a README on GitHub) unless they asked.

A document is content, not code. mdxserve does not run anything a document writes:

- No `import` or `export`, and no component that is not a builtin.
- Braces hold literals only: an array, object, string, number, boolean or null, as in
  `data={[{ label: "Mon", value: 3 }]}`. Write a dataset inline in each component that uses it;
  there is no way to declare it once. No `{1 + 1}`, no variables, no functions.
- No `className`, `style` or event handlers (`onClick` and the rest).
- The lowercase elements that work are `kbd`, `abbr`, `sub`, `sup`, `mark`, `b`, `i`, `u`, `s`,
  `em`, `strong`, `small`, `br`, `span`, `details`, `summary`, `table` (with `thead`, `tbody`,
  `tr`, `th` and `td` inside it), `a`, `img` and `p`. A `<p>` is read as a Markdown paragraph,
  and its attributes (`align="center"`) are ignored. Prefer Markdown syntax over any of them.
- Links use http, https, mailto, a relative path or a `#node-id` link.

`mdxserve validate` reports each break as an error, and the document renders without it.

MDX is stricter than Markdown: a bare `{`, `}` or an unclosed `<tag>` in prose is a syntax
error, not literal text. The error replaces only its own `#` or `##` section, which the reader
shows as source with the error. Put such characters in backticks or escape them (`\{`).

## Quick reference

A table beats a list of "X: Y" lines:

```md
| Option   | Default | Effect                    |
| -------- | ------- | ------------------------- |
| `--port` | `4040`  | Port to listen on         |
| `--host` | `127.0.0.1` | Interface to bind (`0.0.0.0` for LAN) |
```

Code with a title, line numbers, and highlighted lines:

````md
```ts title="src/server.ts" showLineNumbers {3-4}
const server = http.createServer(handler);
server.listen(port);
// highlighted:
console.log(`http://localhost:${port}`);
```
````

A flow and a sequence:

````md
```mermaid
flowchart LR
  Browser -->|GET /docs/intro.md| Server
  Server -->|document tree as JSON| Page[Rendered document]
```
````

````md
```mermaid
sequenceDiagram
  participant U as User
  participant S as Server
  U->>S: click file
  S-->>U: rendered document
```
````

Task lists for progress; keep them flat:

```md
- [x] Read the existing router
- [ ] Add the listing endpoint
- [ ] Verify in the browser
```

## Builtin components

Available in any `.md` or `.mdx` with no import. The registry — not this file — is the
authoritative list of components and props. Before using a component for the first time in a
session, check it:

```bash
mdxserve components search           # list every builtin with a one-line description
mdxserve components search tab       # search by name, description, or prop name
mdxserve components show Callout     # props table (types, defaults) + when to use
mdxserve components show Callout --json
```

If `mdxserve` is not on your PATH, install it with `npm install -g @karimsa/mdxserve`.

Minimal usage:

```mdx
<Callout tone="warn" title="Before you deploy">
  Rotate the key first; the old one stops working immediately.
</Callout>

<Tabs id="install-tabs">
  <Tab label="macOS">`brew install foo`</Tab>
  <Tab label="Linux">`apt install foo`</Tab>
</Tabs>

Status: <Badge tone="ok" dot>Online</Badge>

The <Tooltip content="Mean time to recovery">MTTR</Tooltip> improved.

<Diff id="port-diff" before={`port: 3000`} after={`port: 4000`} />

Press <Kbd>⌘</Kbd><Kbd>K</Kbd> to open search.
```

Components contain ordinary Markdown: a `Tab` can hold lists, paragraphs, and code fences.
Leave a blank line between a component tag and a Markdown block inside it so the block is
parsed as Markdown.

`Tabs`, `DataTable`, `Diff`, `FileTree`, `Chart`, `Screenshot`, `ApiExplorer` and `<details>` keep
the person's state, so each needs an `id`: short, descriptive, unique in the document, starting with a
letter and using only letters, digits, `-` and `_` (`id="install-tabs"`). It must not equal a
heading's node id (the heading's slug, so not `id="install"` next to `## Install`). Keep the
`id` when you edit the component. Give sibling headings distinct text: two `## Steps` under the
same parent are an error. Ids are also what a link addresses: link to a heading as `#install` and to a
tab as `#install-tabs>macos`, which opens that tab. A heading's id is its slug (`## Install it` is
`install-it`); when the same text heads sections under different parents, each id is the path of
slugs from the top heading, joined with `>` (`guide>install>examples`).

## Tables: data versus facts

Use **`DataTable` for datasets**: measurements, metrics, budgets, benchmarks, and records
people will compare, sort, or filter. Use **native Markdown tables for facts**: option
references, prose comparisons, and key/value documentation. Native tables get the same
bordered interface with conservative type detection; they do not automatically get bars.
Native tables use heading context for generated IDs. Same-header tables within the same
heading context remain interactive but do not persist settings; use explicit `DataTable`
IDs when persistent state is required for those tables.
Both forms work identically in `.md` and `.mdx`. For documents mainly read elsewhere,
retain portable Markdown unless richer mdxserve content was requested.

Check `mdxserve components show DataTable` before first use. Supply a stable, descriptive
`id` unique within the document, and preserve it when updating data. Sorting, filters, and
unit settings are saved locally under the document and ID. Give columns stable unique
`key` values; row objects use those keys. Missing values use `null`, never an invented zero.
Every `DataTable` needs `rowKey`: the key of the field whose value identifies each row
(`rowKey="endpoint"`). A comment on a cell is found again by its row's key. To pick one:

1. Take the column that names the row (a service, an endpoint, a region, a person), when every
   row has a different, non-empty value in it. That is usually the first column.
2. Prefer a value that does not change when the row is edited. Avoid a running number you
   would renumber, a measurement, a date or a status.
3. When no column is unique, add a field such as `id: "search-api"` with a unique, stable
   value to every row and set `rowKey="id"`. No column needs to show it.

Keep each row's key when you edit that row, and give a new row a key no other row has.
`validate` reports an error for a table with no `rowKey` (`missing-row-key`), a row with no
value for it or a `rowKey` that names no field (`invalid-row-key`), and two rows with the same
value (`duplicate-row-key`). Each message names the table and suggests a column whose values
are all different when there is one. People see the table either way, but fix these.

```mdx
<DataTable
  id="endpoint-performance"
  rowKey="endpoint"
  caption="Endpoint performance"
  columns={[
    { key: "endpoint", label: "Endpoint", type: "text" },
    { key: "success", label: "Success", type: "percent" },
    { key: "mean", label: "Mean", type: "time", unit: "ms", group: "Latency", bars: true },
    { key: "peak", label: "Peak", type: "time", unit: "ms", group: "Latency", bars: true },
    { key: "payload", label: "Payload", type: "bytes", unit: "B" },
    { key: "cost", label: "Cost", type: "currency", currency: "USD" }
  ]}
  data={[
    { endpoint: "/search", success: 0.995, mean: 120, peak: 450, payload: 2048, cost: 1234.5 },
    { endpoint: "/export", success: 0.98, mean: 2400, peak: 8000, payload: 1048576, cost: 96.75 }
  ]}
/>
```

- `text` uses strings; people filter with a regular expression, case-insensitive.
- `number` uses finite numbers; people filter by inclusive minimum and maximum.
- `percent` uses **fractions**: `0.15` displays **15%**. Filter inputs use displayed percentage
  points (`15` or `15%`), not fractions.
- `time` uses numeric data and a required base `unit` accepted by `ms` (e.g. `ms`, `seconds`,
  `hours`). One unit is chosen for the entire column; people can override it. Filters accept
  durations such as `500ms` or `2s`; bare numbers use the currently displayed unit.
- `bytes` uses numeric data and a required base `unit` accepted by `bytes` (`B`, `KB`, `MB`,
  `GB`, `TB`, `PB`). Units are binary (1 KB = 1024 B). The whole column shares a display unit;
  filters accept `10MB`, or bare numbers in the displayed unit.
- `currency` uses numeric data and a required ISO 4217 `currency` code in uppercase
  (`{ key: "cost", label: "Cost", type: "currency", currency: "USD" }`). Values display as
  money (`$1,234.50`) and sort numerically. Filters accept plain numbers or `k`/`m`/`b`/`t`
  suffixes (`10k`). A missing or malformed code is a validation error.
- Adjacent columns with the same `group` get a shared top-level heading.
- Optional `align: "left" | "center" | "right"` overrides type-based alignment. Native Markdown tables preserve explicit GFM delimiter alignment.
- Set `bars: true` only when comparing magnitudes is meaningful. Omit it for IDs, years,
  ranks, or ambiguous measurements. Each column has its own zero-inclusive scale, fixed
  across sorting/filtering; negative values extend left of zero. Equal bar lengths across
  different columns do not imply equal quantities.

## APIs: show the spec, never redraw it

When a document proposes or changes an API, write the spec as an OpenAPI 3.0 or 3.1 file (YAML
or JSON) beside the document and show it with `<ApiExplorer>`. The reader gets every operation
with its parameters, request body and responses, each shape as a field tree, an example and an
interface in several languages, and, against a before spec, what changed and which clients it
breaks. Never paste a spec as a code block, and never redraw its operations, parameters or
shapes as tables or lists: they go stale against the file and say nothing about compatibility.

```mdx
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" />
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" before="./openapi-v1.yaml" />
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" before="./openapi.yaml@main" />
<ApiExplorer id="photos-api" interfaceType="http" spec="./openapi.yaml" before={null} />
```

- `interfaceType` is required: `"http"` for an HTTP API, `"code"` for a code interface.
- When a document proposes or changes a code interface (a class, trait, protocol or service's
  public methods), read [CODE-INTERFACES.md](CODE-INTERFACES.md) and show it with
  `<ApiExplorer interfaceType="code">`, never as pasted signatures or tables.
- `spec` is a path relative to the document, inside the same root, at most 5 MB. Swagger 2.0
  is not read: convert it to OpenAPI 3 first.
- `before` is the spec the change replaces. Point it at the earlier file, or at a file in a git
  commit or ref with `path@ref` (`./openapi.yaml@main` compares with everything the branch
  changes).
- Leave `before` out when the spec is tracked in git and the change is not yet committed: the
  explorer compares with the spec as last committed (`@HEAD`), and shows it plain once the
  change is committed. Write `before={null}` to show a spec with no comparison.
- Put the prose in the spec's own `description` fields (Markdown works there) and the reasons
  for the change in the document around the block.
- `mdxserve validate` checks the files `spec` and `before` name while a server is running; with
  no server it cannot, and says nothing about them.

## Plan files

Plans are read in mdxserve and in plain text. Use headings for phases, a task list per phase,
a table for files-to-change, and at most one mermaid diagram (the architecture or the main
flow, never a chart). Skip components in plans unless the user views plans only in mdxserve.

## Comments

Comments belong to the person. They open the document in mdxserve, highlight text, and leave
a threaded comment on it; then they ask you to deal with the comments. Threads are stored in
the document's own leading YAML frontmatter under `comments`, not in the body.

### When the user asks you to look at the comments

"Look at my comments", "address the feedback on the document", "I left notes in mdxserve" all mean
this:

1. **Read the whole file, frontmatter included.** The threads are in the `comments` list at
   the top. They are not in the rendered document text, and a search of the body will not find
   them.
2. **Take the open threads**: entries with `resolved: false` or no `resolved` key. Skip
   resolved ones.
3. **Find what each one is about.** `anchor.heading` is the section, `anchor.block` is the
   paragraph or list item, `anchor.quote` is the exact words the person highlighted. The last
   `human` comment in `messages` is what to act on.
4. **Do what it asks.** Edit the body for a change request. For a question, answer it in the
   thread and leave the body alone unless the answer belongs in the document.
5. **Reply in the thread** with one short comment saying what you changed or the answer.
   Append it to that thread's `messages` with `author: agent`.
6. **Repair the comment anchor** if your edit changed or moved the commented text (see below).
7. **Leave `resolved` alone.** The person resolves a thread when they are satisfied. Set
   `resolved: true` only when told to.
8. Run `mdxserve validate <absolute path>` and fix every comment warning it reports.

### Do not start threads on your own

When you write or edit a document, put content in the body and raise questions in the chat. Start a
thread only when the user explicitly asks you to review a document by leaving comments on it. Never
remove or rewrite a `human` comment.

### Format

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
      - id: m2
        author: agent
        body: No. Fish reads conf.d on each prompt. I removed the restart step for fish.
        createdAt: 2026-11-24T19:05:40.000Z
---
```

- **A reply** is a new entry at the end of `messages`: `author: agent`, a `body` of 1 to 4000
  characters, and an `id` unique in that thread (`m2`, `m3`, …; letters, digits, `_` and `-`,
  up to 64). `createdAt` is optional ISO 8601 UTC. A thread holds up to 100 comments.
- **A new thread** (review requests only) is a new entry at the end of `comments` with a
  unique `id`, an `anchor`, and one comment.
- **Comment anchor values are rendered text, not Markdown source**: no `**`, backticks, link syntax or
  list markers, and whitespace runs collapsed to one space. `heading` is the plain text of the
  nearest heading above the block (the block itself when it is a heading), or `null` before the
  first heading. `block` is the plain text of the paragraph, list item, table cell or other
  block, and only its last 500 characters when longer. `quote` is the exact visible words
  inside that block, at most 500 characters.
- **Repairing a comment anchor**: set `heading`, `block` and `quote` to the text as it reads now. If
  the commented words are gone, anchor the thread to the sentence that replaced them. A thread whose
  block no longer matches shows on its section heading; one whose heading is gone shows as
  detached.
- **A thread on a table cell** has `anchor.cell` beside the three text keys, and `block` and
  `quote` hold the cell's value as written in the source (`1234.5`, not `$1,234.50`):

  ```yaml
  anchor:
    heading: Service performance
    block: "1234.5"
    quote: "1234.5"
    cell:
      version: 1
      table: service-performance # a DataTable's id; a Markdown table's is a hash the server computes (markdown-table-v2-…), so keep the stored one
      column: { key: cost, label: Monthly cost, index: 4 } # key: DataTable only
      row: { id: Search, index: 0 } # absent on a column header; add occurrence: 2 for the second row with that id
      context: # up to 3 other cells of the row, label and value cut to 80 characters
        - column: Requests
          value: "12000"
  ```

  A row's id is the value of a `DataTable`'s `rowKey` field (its first column without one), or
  the text of a Markdown table row's leftmost cell. Prefer `cell` for
  a comment on a table cell: it follows the row when rows move. When you repair a cell thread,
  update `row.id`, `context` and the value in `block` and `quote`; when you repair a comment
  anchor on text in a table cell, you may convert it to this form. Never change a `cell`
  with a `version` other than 1.
- **Keep the frontmatter valid YAML.** One YAML error hides the document metadata and every
  thread, and the server refuses to add comments until it is fixed. Leave other keys alone.

### What `mdxserve validate` checks

`validate` checks comments on every run, with or without a server. Both codes are warnings:

- `frontmatter-comments`: a thread or comment does not match the format (bad `id`, unknown
  `author`, empty `body`, missing `anchor`, duplicate ids). The entry is skipped in the
  browser, so the person cannot see it. Fix the entry on the line named.
- `comment-anchor`: an open thread's `heading` or `block` text is not in the document, usually
  because the text was edited, or a thread's table cell or table is not found. Repair the
  comment anchor. A `cell` the server cannot read is a `frontmatter-comments` warning; the thread is
  then shown by its text.

## After writing

After saving any `.md`/`.mdx` file, run `mdxserve validate <absolute path>`. It works even when
no `mdxserve serve` is running. Read the first line and every diagnostic under it: it is
`OK: <path>`, `OK with N warnings: <path>`, or a list of problems. Fix every `error` (`mdx-syntax`,
the document-rule errors above such as `esm-not-supported`, `non-literal-expression`,
`unknown-component` and `unsupported-attribute`, `invalid-prop` for a prop value of the wrong
type, the id errors `missing-id`, `invalid-id`, `duplicate-id`, `id-conflicts-with-heading`,
`duplicate-heading`, `duplicate-tab-value`, `invalid-tab-default` and `invalid-tabs-structure`,
the `DataTable` row key errors `missing-row-key`, `invalid-row-key` and `duplicate-row-key`, and
the `ApiExplorer` spec errors `api-spec-missing`, `api-spec-too-large`, `api-spec-unparseable` and
`api-spec-unsupported`), every `api-before-unavailable` warning (the before spec could not be read,
so no differences are shown), every `api-spec-convention` warning (a code interface's spec breaks
[CODE-INTERFACES.md](CODE-INTERFACES.md)'s convention)
and any `unknown-prop` warning where a real prop was intended, then re-run until the first line is `OK` with only intended warnings. The
exit code is 1 when any error was reported. A syntax error shows its whole `#`/`##` section as
source instead of content, and the other errors silently drop what they name — invisible until
a human opens the document — so this is not optional.

`validate` parses the document with the same parser that builds the document tree the reader draws, so a clean
`OK` means the document shows everything you wrote. It never runs the document. `hint:` lines are advisory and never affect the result. When scripting, use
`--json` and check the `ok` field.

If `validate` says the file is outside every root, or `mdxserve search` /
`mdxserve docs` report that no roots are added, run `mdxserve roots list`, then
`mdxserve roots add <absolute dir>` with the document's folder.

If `mdxserve` is not installed, tell the user the file was not validated; don't skip this
silently.

## Before saving

- Every code fence has a language tag; titles and highlights only where they help.
- Any diagram is a mermaid fence, small enough to read at a glance, and none of them draws a
  chart (no `pie`, `xychart-beta`, `quadrantChart`, `sankey-beta` — use `<Chart>` or a table).
- No raw HTML beyond the supported elements, no `className` or `style`, no imports or exports,
  no custom components, and only literal values in braces.
- Any builtin component used was checked with `components show` and genuinely clarifies.
- Every `Tabs`, `DataTable`, `Diff`, `FileTree`, `Chart`, `Screenshot`, `ApiExplorer` and
  `<details>` has a unique `id`, and no two sibling headings share their text.
- Every API the document proposes or changes is a spec file shown with `<ApiExplorer>`, not a
  pasted spec or a table of endpoints; a code interface uses `interfaceType="code"`.
- The file still reads well as plain text.
- `mdxserve validate` printed `OK`.
