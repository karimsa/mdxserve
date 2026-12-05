# mdxserve

mdxserve serves folders of Markdown as documents a person reads and reviews in a browser or on a phone, with comment threads an agent can answer. This glossary fixes the words for the things it serves, shows and protects.

## Language

### Serving

**Server**:
The one mdxserve process a user runs, which serves their roots to the clients.
_Avoid_: Daemon, host, instance

**Root**:
A folder the server has been told to serve, known to clients by a display name. Roots never nest.
_Avoid_: Served folder, mounted folder, workspace, mount (as a noun)

**Folder**:
A directory inside a root, or the root's own directory.
_Avoid_: Directory, when speaking to a person

**Document**:
One `.md` or `.mdx` file in a root. The two extensions are the same kind of document.
"Doc" is the same word, for copy people read where space is short; code and its comments say "document".
_Avoid_: Page, file

**Asset**:
A file in a root that is not a document and that a document points at, such as an image.
_Avoid_: Attachment, static file, resource

**Listing**:
The folders and documents inside one root or folder, as a client shows them.
_Avoid_: Doc tree, file tree, index

**Trash**:
The operating system's Trash, where a removed document goes so it can be recovered.
_Avoid_: Delete, remove, bin

### Documents

**Document tree**:
The parsed form of a document that a client draws: its metadata, its table of contents and its nodes. Nothing in it can be executed.
_Avoid_: AST, doc tree, tree (alone)

**Node**:
One piece of a document tree, such as a paragraph, a table or a builtin.
_Avoid_: Block, element (which is a kind of node)

**Section**:
A heading together with everything up to the next heading of the same or a higher level.
_Avoid_: Chapter, chunk

**Preamble**:
The part of a document before its first heading.
_Avoid_: Intro, header

**Node id**:
The stable name of a node within its document, which also addresses it in a link.
_Avoid_: Anchor, slug, fragment

**Table of contents**:
The headings and tabs of a document, in order, for moving around it.
_Avoid_: Outline, TOC, contents

**Document metadata**:
What a document's frontmatter says about the document itself: title, description, and how a link to it is previewed.
_Avoid_: Page metadata, front matter (for the values)

**Builtin**:
One of the fixed set of components a document may use, such as `DataTable`, `Chart`, `Callout` or `Tabs`. There are no others.
_Avoid_: Custom component, widget, component (alone, outside the document tree)

**Element**:
An HTML tag a document is allowed to use directly.
_Avoid_: Tag, HTML node

**Document rules**:
What a document may contain: which builtins, which elements and which kinds of value.
_Avoid_: Restrictions, sandbox, allowlist

**Diagnostic**:
A problem found in a document, either an error or a warning, with a code and a message.
_Avoid_: Lint, issue, validation error

**Diagram**:
A drawing made from a Mermaid code block in a document.
_Avoid_: Chart (which is a builtin), graph, figure

**Diagram conversion**:
Turning a description or an image into a diagram's Mermaid source, as a draft the person accepts or revises.
_Avoid_: Diagram generation, import

**Diagram agent**:
The local command-line agent that does diagram conversion.
_Avoid_: Provider, agent (alone)

**Dialog**:
The back-and-forth of one diagram conversion, from the first draft to the accepted one.
_Avoid_: Session, conversation

### Reading

**Reader**:
The interface a person reads and reviews a document in. Both clients show it.
_Avoid_: Viewer, site; reader (for the person)

**Web client**:
The client that runs in a browser, served by the server itself.
_Avoid_: Site, web app, browser app, frontend

**App**:
The client that runs on an iPhone.
_Avoid_: Mobile app, iOS client, mobile

**Saved server**:
A server the app remembers, under a name the person can change.
_Avoid_: Server (alone, when the entry is meant), connection, known server

**Sample server**:
A server that ships inside the app and runs on the phone, so the app can be tried with nothing set up.
_Avoid_: Demo, example server

**Library**:
Every root of every saved server, as the app lists them together.
_Avoid_: Home, browse

**Theme**:
One of the reader's two appearances, light or dark. There are no others and none can be added.
_Avoid_: Mode, colour scheme, skin

**Saved view**:
How a person last sorted and arranged a table, kept for that person and never written to the document.
_Avoid_: Table state, preferences

**Live update**:
A change on disk showing up in an open reader without a reload.
_Avoid_: Realtime, hot reload, sync

**Signal**:
The server's notice that something changed, carrying no content: a document, a listing or the set of roots.
_Avoid_: Event, push, notification

**Open request**:
The mdxserve command asking one paired device to show a document. Unlike a signal, it carries content: the document to show.
_Avoid_: Push, remote open, notification

### Review

**Thread**:
A conversation attached to one passage of a document, stored in that document. It is open or resolved.
_Avoid_: Discussion, conversation, comment (for the whole thread)

**Comment**:
One entry in a thread.
_Avoid_: Message, note

**Reply**:
Any comment in a thread after the first.
_Avoid_: Response, answer

**Author**:
Who wrote a comment: `human` or `agent`.
_Avoid_: User, owner, commenter

**Agent**:
The coding agent that writes documents and answers threads.
_Avoid_: Bot, AI, assistant

**Comment anchor**:
What ties a thread to its passage: the heading it sits under, the block it is in and the text that was quoted.
_Avoid_: Anchor (alone), position, range

**Cell anchor**:
A comment anchor on one table cell, tied to its row and column, not to its text.
_Avoid_: Cell reference, cell position

**Highlight**:
The mark the reader draws over the passage a thread is attached to.
_Avoid_: Mark, selection; highlight (for emphasised lines of code)

**Detached thread**:
A thread whose passage can no longer be found in the document.
_Avoid_: Orphaned, stale, lost

### APIs

**API explorer**:
The builtin that shows a spec inside a document so a person can review the interface it describes. It never sends a request.
_Avoid_: API console, playground, Swagger

**Spec**:
A file that describes an interface: its operations and their shapes.
_Avoid_: Schema (for the whole file), API definition, contract

**Interface type**:
What a spec describes: an HTTP API, or a code interface such as the public methods of a service class.
_Avoid_: Spec kind, mode, format (which is the notation a spec is written in)

**Before spec**:
The earlier spec an API explorer compares its spec with, to show what was added, removed and changed.
_Avoid_: Old spec, base spec, previous version

**Operation**:
One thing an interface can be asked to do. In an HTTP API it is named by its HTTP method and path; in a code interface it is a method of a service. Two specs have the same operation when both name it so.
_Avoid_: Endpoint, route, function

**Service**:
A named group of operations in a code interface: a class, an interface, a trait or a protocol.
_Avoid_: Module, namespace, tag (which is how a spec file groups operations of either interface type)

**Annotation**:
A line in a description that starts with `@` and a word, stating something about a service or an operation that the spec cannot otherwise say.
_Avoid_: Tag (which groups operations), decorator, directive

**Shape**:
The structure of the data one part of an operation carries: its parameters, its request body, or one of its response bodies.
_Avoid_: Schema (for one part), payload

**Type**:
A shape a spec declares once under a name, so several operations can use it.
_Avoid_: Schema, model, named shape (the model's own word for it)

**Compatibility note**:
The mark on a difference between two specs that says who it breaks: a client built for the before spec, or a client built for the spec that meets a server still on the before spec.
_Avoid_: Breaking change (alone), warning, compat issue

### Access

**Auth mode**:
Whether pairing with a server needs a pairing code: `code` (it does) or `open` (it does not). In either mode, the server answers only paired devices.
_Avoid_: Security mode, login, `none`, `jwt`

**Permission mode**:
How much the server lets a client do: `full` or `restricted`. It is separate from the auth mode.
_Avoid_: Access level, role, full-permission

**Pairing**:
The one-time act of letting a browser or phone use a server.
_Avoid_: Login, linking, connecting, sign-in

**Open pairing**:
Pairing that any browser or phone can complete without a pairing code, on a server in auth mode `open`.
_Avoid_: Auto-pairing, guest access

**Unpairing**:
Ending a paired device's pairing, from the server's side. The device must be paired again, by a person, before it can use the server.
_Avoid_: Kicking, revoking, logging out

**Pairing code**:
The short-lived, single-use secret that completes a pairing.
_Avoid_: Token, PIN, invite

**Pairing link**:
The link, usually shown as a QR code, that carries a pairing code to the browser or phone being paired.
_Avoid_: Invite link, magic link

**Paired device**:
A browser or phone that has been paired with a server, until it is unpaired or its pairing lapses.
_Avoid_: Session, pairing (for the record), client

**Connected**:
Said of a paired device that holds a live update connection to the server right now.
_Avoid_: Online, present, active

**This computer**:
The server's own computer. A paired device is on this computer when it was paired from a browser there, not through another address that leads back to it.
_Avoid_: Local device, localhost, same machine

**CLI credential**:
The secret that lets the mdxserve command, on the server's own computer, talk to the running server.
_Avoid_: CLI token, CLI secret

**Server id**:
The permanent, public identity of a server, the same however it is reached.
_Avoid_: Server name (which a person chooses and may change)

**Advert**:
The server's notice on the local network that it exists, which the app uses to find it.
_Avoid_: Announcement, broadcast, beacon

**LAN address**:
The address that reaches a server from the same local network.
_Avoid_: Local address, Bonjour name

**Tailnet address**:
An address that reaches a server over the user's Tailscale network.
_Avoid_: Tailnet URL, tailnet host, Tailscale link

**Allowed host**:
A name the server accepts being addressed by; a request under any other name is refused.
_Avoid_: Trusted host, whitelist

### Settings

**Setting**:
One value a person chooses for how mdxserve behaves.
_Avoid_: Preference, option, flag

**Server setting**:
A setting the server keeps, the same for every client of that server, such as the diagram agent.
_Avoid_: Server preference, global setting

**Client setting**:
A setting one client keeps for itself, such as how its listing is sorted. It never reaches the server.
_Avoid_: Preference, local setting, user setting

**Config**:
The server settings of one computer's mdxserve, as stored.
_Avoid_: Preferences, configuration, options

### Project

**Website**:
The project's own public website, which describes mdxserve.
_Avoid_: Site (alone), landing page, docs site

**App Store listing**:
The copy and images that App Store Connect shows for the app.
_Avoid_: Listing (alone), store page

**Shot**:
One image in the App Store listing, taken from the real app.
_Avoid_: Screenshot (which is a builtin and any picture of a screen), capture (the raw image before framing)
