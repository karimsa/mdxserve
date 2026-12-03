<img src="https://raw.githubusercontent.com/karimsa/mdxserve/main/apps/web/src/public/favicon.svg" alt="mdxserve logo" width="96" height="96" />

# mdxserve

The prettiest way to review the documents your agents write.

[![npm version](https://img.shields.io/npm/v/@karimsa/mdxserve)](https://www.npmjs.com/package/@karimsa/mdxserve)
[![MIT license](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

mdxserve turns a folder of `.md` and `.mdx` files into a reader you can browse, search and comment
on. It runs on your own computer: no build step, no config file, no cloud service.

It was made for the documents coding agents write: plans, design documents and reports that are easy
to approve and hard to read in a terminal or a diff. Point mdxserve at the folder and they are
laid out for reading, with diagrams drawn, tables you can sort, and comments your agent can
answer.

![A rendered Markdown document in the light theme: sidebar listing, prose column, table of contents](docs/screenshots/reader-light.jpg)

## Features

- **Works with the Markdown you already have.** Notes, a `docs/` directory or an agent's plan
  files render as they are. `.md` and `.mdx` behave the same.
- **Laid out for reading.** A sidebar for the folder, a table of contents that follows you,
  highlighted code, light and dark themes, and search across every root with `⌘K` or
  `Ctrl K`.
- **Live.** Save a file in your editor and the open document updates in place.
- **Diagrams, charts and tables.** Mermaid diagrams open full screen with pan and zoom. Built-in
  components such as `Callout`, `Tabs`, `Diff`, `Chart` and `DataTable` need no import.
- **A document can explain something and let you try it.** Switch a tab, sort a table or open a
  diagram without changing the file.
- **Review like a pull request.** Select text, start a comment thread, and your agent replies by
  editing the file. Threads are saved in the document's frontmatter, so they travel with it.
- **Edit in place.** Double-click a section to change it. The edit is written back to the file on
  disk.
- **Made for agents too.** `mdxserve setup` installs skills that teach your coding agent to
  write documents that render well here, `mdxserve validate` checks a file before you read
  it, and `mdxserve open` puts it in front of you, in your browser or on your phone.

![Mermaid diagrams rendered in the dark theme](docs/screenshots/diagrams-dark.jpg)

## Is it a good fit?

mdxserve is a good fit if you:

- read and review plans, design documents or reports that coding agents write, and want to comment on
  them the way you would on a pull request
- keep notes or project documents as Markdown files and want a better way to read them than an editor
  preview
- write documents that explain with diagrams, charts and tabs, without setting up a documentation site
- want your documents to stay private: the server runs on your machine, only devices you pair
  can read from it, and nothing is sent to a cloud service

It is free and open source under the MIT license.

It is not a static site generator. There are no custom themes, plugins or custom components, and a
document cannot run code of its own.

## Install

You need Node 22.14 or newer.

```bash
npm install -g @karimsa/mdxserve
```

Or run it without installing:

```bash
npx @karimsa/mdxserve serve -w ~/notes
```

## Quick start

Serve a folder:

```bash
mdxserve serve -w ~/notes
```

The server prints its address, `http://127.0.0.1:4040` by default. Every browser pairs with the
server once before it can read. In another terminal, open a paired browser on this computer:

```bash
mdxserve pair --open
```

A server only you can reach can skip the pairing code: `mdxserve config set defaultAuthMode open`
makes every later `mdxserve serve` start with browsers pairing themselves (see
[Pairing](docs/remote-access.md#pairing)).

To serve more folders, repeat `-w`, or add one while the server runs:

```bash
mdxserve roots add ~/work/docs
```

Install the skills that teach your coding agent to write documents that render well here:

```bash
mdxserve setup
```

It also offers to keep the server running with oxmgr, and to add the folders it finds as roots: `./docs`
and your Claude Code and Codex plans.

### Reading on another device

`mdxserve pair` prints a QR code and a link for a phone or another computer. They work once, for
ten minutes. Start the server with `--auth open` and any browser or phone that reaches it pairs
itself with no code; `mdxserve pair` then prints the server's address and its QR code.

By default the server listens only on this computer. The recommended way to reach it from your
other devices is [Tailscale](https://tailscale.com): when Tailscale is running, the server
prints the `tailscale serve` command to run at startup. See
[Through `tailscale serve`](docs/remote-access.md#through-tailscale-serve).

## App

The iPhone app is on the [App Store](https://apps.apple.com/ca/app/mdxserve/id6840524669). An iPad
app is coming soon, and so is an Android app. The app lets you review your agent's design
documents like a pull request, wherever you are: read the plan, comment on a line, and resolve the thread once
your agent has revised it. The app connects to the server on your computer, so your documents
stay there.

## Learn more

- [mdxserve.karim.build](https://mdxserve.karim.build): the project website
- [`example/`](./example): a tour of the Markdown, components, charts and diagrams a document
  can use
- [`docs/document-spec.md`](./docs/document-spec.md): the document rules, node ids, document
  metadata and comments
- [`docs/remote-access.md`](./docs/remote-access.md): pairing, `tailscale serve` and serving on
  a network
- [`docs/advanced.md`](./docs/advanced.md): the one server per user, roots and URLs, and the
  command line verbs agents use
- [`docs/http-api.md`](./docs/http-api.md): the server's typed HTTP API
- `mdxserve --help` lists every command and flag, and `mdxserve components search` lists the
  built-in components

## Contributing

Issues and pull requests are welcome at
[github.com/karimsa/mdxserve](https://github.com/karimsa/mdxserve). To work on mdxserve itself
you need Node 22.14 or newer and Yarn:

```bash
git clone https://github.com/karimsa/mdxserve.git
cd mdxserve
yarn          # install dependencies
yarn dev      # start a dev server that serves ./example
yarn test     # run the tests
```

`yarn lint` and `yarn typecheck` run the other checks.
[`docs/development.md`](./docs/development.md) covers the day to day, and
[`AGENTS.md`](./AGENTS.md) holds the architecture and the rules the code follows. Coding agents
read that file too.

## License

[MIT](LICENSE)
