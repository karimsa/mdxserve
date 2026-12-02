v0.8.1

What's new

- feat(mobile): Run the app at full size on iPad, with iPad App Store screenshots ([#193](https://github.com/karimsa/mdxserve/pull/193))

Bug fixes

- fix: Use the glossary's words in the reader, the CLI and the docs ([#201](https://github.com/karimsa/mdxserve/pull/201))

- fix: Use the glossary's words across the copy and say the iPhone app is on the App Store ([#202](https://github.com/karimsa/mdxserve/pull/202))

- fix(editor): Keep escaped pipes in table cells when saving a section ([#203](https://github.com/karimsa/mdxserve/pull/203))

v0.8.0

What's new

- feat(store): Build the App Store screenshots from the real app ([#178](https://github.com/karimsa/mdxserve/pull/178))

- feat(app-store): Keep the App Store listing in one Markdown file ([#180](https://github.com/karimsa/mdxserve/pull/180))

- feat(setup): Let setup ask its questions, offer common folders and start the server ([#184](https://github.com/karimsa/mdxserve/pull/184))

- feat: Rewrite the README, read <p> as a paragraph and frame screenshot images ([#183](https://github.com/karimsa/mdxserve/pull/183))

- feat: Show the git branch each served folder is on ([#186](https://github.com/karimsa/mdxserve/pull/186))

- feat(site): Redesign the website around reviewing agent docs ([#188](https://github.com/karimsa/mdxserve/pull/188))

- feat(site): Show a dark banner in link previews and shorten the description ([#189](https://github.com/karimsa/mdxserve/pull/189))

Bug fixes

- fix(mobile): Leave a whole hash behind when the opening's arrow flies off ([#176](https://github.com/karimsa/mdxserve/pull/176))

- fix(mobile): Sit inline code on the sentence's baseline ([#172](https://github.com/karimsa/mdxserve/pull/172))

- fix(store): Drop filtering from the data screenshot's subtitle ([#179](https://github.com/karimsa/mdxserve/pull/179))

- fix(app-store): Rewrite the listing copy and let mdxserve render it ([#181](https://github.com/karimsa/mdxserve/pull/181))

- fix(mobile): Fix comment, selection and table copy bugs found on the iPhone Duo ([#182](https://github.com/karimsa/mdxserve/pull/182))

- fix(app-store): Sync the listing from CI and frame the screenshots for 6.9-inch iPhone and iPhone Duo ([#187](https://github.com/karimsa/mdxserve/pull/187))

v0.7.0

What's new

- feat(mobile): Open Add a server from the empty home screen when a server is found ([#143](https://github.com/karimsa/mdxserve/pull/143))

- feat(mobile): Redesign Add a server with compact actions, one-line warnings and a Tailscale hint ([#144](https://github.com/karimsa/mdxserve/pull/144))

- feat: Open a pairing link in the app from a phone ([#141](https://github.com/karimsa/mdxserve/pull/141))

- feat(auth)!: Require pairing by default ([#145](https://github.com/karimsa/mdxserve/pull/145))

- feat(mobile): Open on the logo lockup and spring the arrow away once the app is ready ([#149](https://github.com/karimsa/mdxserve/pull/149))

- feat(mobile): Copy or comment on a whole table cell from a touch-and-hold menu ([#147](https://github.com/karimsa/mdxserve/pull/147))

- feat: Round numbers in tables, with a Tables section in Settings ([#150](https://github.com/karimsa/mdxserve/pull/150))

- feat(mobile): Confirm a pairing on a centred "Pair with <name>?" page ([#148](https://github.com/karimsa/mdxserve/pull/148))

- feat: Show durations and sizes in a unit where no value reads 0 ([#151](https://github.com/karimsa/mdxserve/pull/151))

- feat(mobile): Choose a duration or size column's unit from its header's menu ([#153](https://github.com/karimsa/mdxserve/pull/153))

- feat(mobile): Connect Tailscale with a Paste button and the key's promises on one screen ([#154](https://github.com/karimsa/mdxserve/pull/154))

- feat: Find table cell comments by row and column ([#155](https://github.com/karimsa/mdxserve/pull/155))

- feat(mobile): Show a neutral network icon instead of Tailscale's logo on the Tailscale page ([#157](https://github.com/karimsa/mdxserve/pull/157))

- feat(mobile): Ship the app for iPhone only, without the component gallery outside development builds ([#158](https://github.com/karimsa/mdxserve/pull/158))

- feat!: Require rowKey on every DataTable for validate ([#156](https://github.com/karimsa/mdxserve/pull/156))

- feat(mobile): Add a sample server from Add a server ([#166](https://github.com/karimsa/mdxserve/pull/166))

- feat(mobile): Keep comments, ticks and deletions in the sample server on this phone ([#168](https://github.com/karimsa/mdxserve/pull/168))

- feat(mobile): Spring charts to their new width when the window changes size ([#173](https://github.com/karimsa/mdxserve/pull/173))

- feat(mobile): Comment on any table cell or column header ([#160](https://github.com/karimsa/mdxserve/pull/160))

- feat(mobile): Move the developer checks into the sample server ([#169](https://github.com/karimsa/mdxserve/pull/169))

- feat: Comment on any table cell or column header in the browser ([#164](https://github.com/karimsa/mdxserve/pull/164))

- feat(mobile): Move the table menu check into the sample server's developer checks ([#175](https://github.com/karimsa/mdxserve/pull/175))

- feat(mobile): Give the app the CLI's version number ([#174](https://github.com/karimsa/mdxserve/pull/174))

Bug fixes

- fix(mobile): Keep the found servers on screen when the app leaves the foreground ([#146](https://github.com/karimsa/mdxserve/pull/146))

- fix(mobile): Round every button and field like the rest of the app ([#152](https://github.com/karimsa/mdxserve/pull/152))

- fix(mobile): Move only the clock to the top while the comments sheet is at full height on a folded iPhone Duo ([#162](https://github.com/karimsa/mdxserve/pull/162))

- fix(mobile): Space callouts and other block builtins like paragraphs ([#170](https://github.com/karimsa/mdxserve/pull/170))

- fix: Shorten chart category labels to their column so they never overlap ([#171](https://github.com/karimsa/mdxserve/pull/171))

v0.6.0

What's new

- feat(comments): Read and validate comment threads in frontmatter ([#33](https://github.com/karimsa/mdxserve/pull/33))

- feat(comments): Rewrite a doc's frontmatter without touching its body ([#34](https://github.com/karimsa/mdxserve/pull/34))

- feat(comments): Add the comment thread API ([#35](https://github.com/karimsa/mdxserve/pull/35))

- feat(comments): Highlight commented text in the doc ([#36](https://github.com/karimsa/mdxserve/pull/36))

- feat(comments): Reply to, edit and resolve threads ([#38](https://github.com/karimsa/mdxserve/pull/38))

- feat(comments): Open a thread in a popover on its highlight ([#39](https://github.com/karimsa/mdxserve/pull/39))

- feat(comments): Add comments by selecting text ([#31](https://github.com/karimsa/mdxserve/pull/31))

- feat(comments): Animate the comments sidebar and sent comments ([#44](https://github.com/karimsa/mdxserve/pull/44))

- feat(mobile): Open panels as bottom sheets and add table of contents placements ([#48](https://github.com/karimsa/mdxserve/pull/48))

- feat!: Remove HTML export ([#49](https://github.com/karimsa/mdxserve/pull/49))

- feat!: Limit documents to builtin components and literal values ([#51](https://github.com/karimsa/mdxserve/pull/51))

- feat!: Serve documents as a JSON tree with stable ids ([#54](https://github.com/karimsa/mdxserve/pull/54))

- feat: Render documents from the JSON tree ([#55](https://github.com/karimsa/mdxserve/pull/55))

- feat: Ship a prebuilt client and remove Vite from the server ([#57](https://github.com/karimsa/mdxserve/pull/57))

- feat: Work through tailscale serve and say how to set it up ([#62](https://github.com/karimsa/mdxserve/pull/62))

- feat(mobile): Add the Expo iOS app workspace with a starter screen ([#74](https://github.com/karimsa/mdxserve/pull/74))

- feat(ui): Render Badge, Callout and Tabs from one shared package in the web client and the app ([#76](https://github.com/karimsa/mdxserve/pull/76))

- feat(mobile): Show the wordmark in the app header and keep content beside iPhone Duo's vertical bar ([#77](https://github.com/karimsa/mdxserve/pull/77))

- feat(ui): Share the design tokens with the app and load Manrope and JetBrains Mono on iOS ([#78](https://github.com/karimsa/mdxserve/pull/78))

- feat(ui): Add shared Text, Heading, Link, Code, List, Pressable and Icon primitives ([#79](https://github.com/karimsa/mdxserve/pull/79))

- feat(mobile): Give the app its icon ([#81](https://github.com/karimsa/mdxserve/pull/81))

- feat(mobile): Build a development client for a registered iPhone from the EAS development profile ([#82](https://github.com/karimsa/mdxserve/pull/82))

- feat(ui): Render Kbd, Card and FileTree from one shared package in the web client and the app ([#83](https://github.com/karimsa/mdxserve/pull/83))

- feat(ui): Share the DataTable builtin with the app ([#84](https://github.com/karimsa/mdxserve/pull/84))

- feat(ui): Share the Sparkline and Chart builtins with the app ([#85](https://github.com/karimsa/mdxserve/pull/85))

- feat(server): Give each server a persistent id and name that apps read with getServerInfo ([#89](https://github.com/karimsa/mdxserve/pull/89))

- feat(ui): Render Tooltip and Screenshot from one shared package in the web client and the app ([#86](https://github.com/karimsa/mdxserve/pull/86))

- feat(ui): Render Diff from one shared package in the web client and the app ([#87](https://github.com/karimsa/mdxserve/pull/87))

- feat(mobile): Add, rename and remove mdxserve servers in the app by their address ([#91](https://github.com/karimsa/mdxserve/pull/91))

- feat(mobile): Show every shared component on a gallery screen ([#95](https://github.com/karimsa/mdxserve/pull/95))

- feat(mobile): List every server's folders in one Library and browse into them ([#94](https://github.com/karimsa/mdxserve/pull/94))

- feat(mobile): Move listing rows with a spring when folders change or are re-sorted ([#97](https://github.com/karimsa/mdxserve/pull/97))

- feat(mobile): Search every server at once, with results grouped by server ([#98](https://github.com/karimsa/mdxserve/pull/98))

- feat(ui): Render documents from one shared set of node renderers in the web client and the app ([#96](https://github.com/karimsa/mdxserve/pull/96))

- feat(mobile): Choose which servers to search, and clear the search field with its own control ([#100](https://github.com/karimsa/mdxserve/pull/100))

- feat(mobile): Open and read documents in the app, with live updates ([#99](https://github.com/karimsa/mdxserve/pull/99))

- feat(mobile): Check every address at once when connecting to a server ([#103](https://github.com/karimsa/mdxserve/pull/103))

- feat(mobile): Show a document's comment threads and highlights in the app ([#104](https://github.com/karimsa/mdxserve/pull/104))

- feat(mobile): Reply to, edit, resolve and reopen comment threads in the app ([#107](https://github.com/karimsa/mdxserve/pull/107))

- feat(mobile): Draw Mermaid diagrams in documents, with a full screen view to pan and zoom ([#106](https://github.com/karimsa/mdxserve/pull/106))

- feat(mobile): Draw the search field as a Liquid Glass capsule, and its filter as a bare glyph ([#109](https://github.com/karimsa/mdxserve/pull/109))

- feat(mobile): Select document text to copy it or comment on it ([#114](https://github.com/karimsa/mdxserve/pull/114))

- feat(mobile): Show version and device details on an About screen in Settings ([#119](https://github.com/karimsa/mdxserve/pull/119))

- feat(mobile): Move a document to the Trash from its folder listing ([#120](https://github.com/karimsa/mdxserve/pull/120))

- feat(discovery): Advertise the server on the local network with Bonjour ([#121](https://github.com/karimsa/mdxserve/pull/121))

- feat(mobile): Find servers on your Wi-Fi and your tailnet when adding a server ([#122](https://github.com/karimsa/mdxserve/pull/122))

- feat(mobile): Highlight code blocks by language ([#128](https://github.com/karimsa/mdxserve/pull/128))

- feat(server): Add auth mode jwt with pairing from the CLI ([#130](https://github.com/karimsa/mdxserve/pull/130))

- feat(web): Keep a paired browser signed in and say when it is not ([#131](https://github.com/karimsa/mdxserve/pull/131))

- feat(auth): Pair with a one-time code and keep a device paired while it is used ([#135](https://github.com/karimsa/mdxserve/pull/135))

- feat(mobile): Select part of a code block to copy it or comment on it ([#127](https://github.com/karimsa/mdxserve/pull/127))

- feat(mobile): Select text in a table cell to copy it or comment on it ([#129](https://github.com/karimsa/mdxserve/pull/129))

- feat(cli): Print the pairing link as a QR code ([#136](https://github.com/karimsa/mdxserve/pull/136))

- feat(mobile): Pair with a server by scanning its code ([#138](https://github.com/karimsa/mdxserve/pull/138))

- feat(mobile): Show how to set up a server on the home screen before one is added ([#139](https://github.com/karimsa/mdxserve/pull/139))

- feat: Replace the logo with a Markdown heading hash whose lower bar is an arrow ([#140](https://github.com/karimsa/mdxserve/pull/140))

Bug fixes

- fix(mobile): Stop page drift and stuck sidebar state on phones ([#30](https://github.com/karimsa/mdxserve/pull/30))

- fix(deployment): Build the site container with site/ as its context ([#41](https://github.com/karimsa/mdxserve/pull/41))

- fix(viewer): Update an open doc in place instead of reloading the page ([#43](https://github.com/karimsa/mdxserve/pull/43))

- fix(comments): Slide the comments sidebar over a reserved track ([#46](https://github.com/karimsa/mdxserve/pull/46))

- fix(data-table): Let documents declare currency columns without a function ([#52](https://github.com/karimsa/mdxserve/pull/52))

- fix: Keep attribute values intact when a tag spans lines or spaces its equals sign ([#53](https://github.com/karimsa/mdxserve/pull/53))

- fix: Keep stray content in Tabs and report every problem on unsupported tags ([#59](https://github.com/karimsa/mdxserve/pull/59))

- fix: Stop a killed process from locking the server registry for good ([#60](https://github.com/karimsa/mdxserve/pull/60))

- fix: Detect Tailscale when the server runs under a process manager ([#64](https://github.com/karimsa/mdxserve/pull/64))

- fix: Reload a page left open across a server update instead of going blank ([#66](https://github.com/karimsa/mdxserve/pull/66))

- fix: Show the error and a Reload button instead of a blank page ([#68](https://github.com/karimsa/mdxserve/pull/68))

- fix: Stop the section editor crashing when it opens on iOS and Safari ([#69](https://github.com/karimsa/mdxserve/pull/69))

- fix(watcher): Skip hidden folders and keep serving when the watcher runs out of file handles ([#75](https://github.com/karimsa/mdxserve/pull/75))

- fix(mobile): Line up table columns like an HTML table in the app ([#101](https://github.com/karimsa/mdxserve/pull/101))

- fix(mobile): Open screenshots from the image and close the full view without a Done button ([#108](https://github.com/karimsa/mdxserve/pull/108))

- fix(mobile): Show the table of contents under the system's navigation bar ([#110](https://github.com/karimsa/mdxserve/pull/110))

- fix(mobile): Drop the Done item from the table of contents sheet ([#111](https://github.com/karimsa/mdxserve/pull/111))

- fix(mobile): Tidy the server page: read-only address fields, a red Remove button, no name in the header ([#113](https://github.com/karimsa/mdxserve/pull/113))

- fix(mobile): Show comments in a native sheet over the document on a narrow screen ([#112](https://github.com/karimsa/mdxserve/pull/112))

- fix(mobile): Keep a diagram's full view clear of the top bar on an unfolded display ([#115](https://github.com/karimsa/mdxserve/pull/115))

- fix(mobile): Keep the status area in a folded display's vertical bar after returning from the background ([#116](https://github.com/karimsa/mdxserve/pull/116))

- fix(mobile): Dim the document behind the comments sheet, so a tap outside closes it ([#117](https://github.com/karimsa/mdxserve/pull/117))

- fix(mobile): Remove the selection diagnostics from the component gallery ([#118](https://github.com/karimsa/mdxserve/pull/118))

- fix(mobile): Go back to Settings from the component gallery ([#123](https://github.com/karimsa/mdxserve/pull/123))

- fix(network)!: Refuse requests whose Host is not one of the server's own addresses ([#126](https://github.com/karimsa/mdxserve/pull/126))

- fix(server): Never send a stack trace in an API error ([#132](https://github.com/karimsa/mdxserve/pull/132))

v0.5.1

What's new

Bug fixes

- fix(release): Promote with project-scoped Vercel token ([#21](https://github.com/karimsa/mdxserve/pull/21))

- fix(editor): Restore section editing in installed packages ([#25](https://github.com/karimsa/mdxserve/pull/25))

- fix(deployment): Authenticate registry cleanup with the project token ([#26](https://github.com/karimsa/mdxserve/pull/26))

- fix(deployment): Use short-lived registry credentials for cleanup ([#27](https://github.com/karimsa/mdxserve/pull/27))

- fix(deployment): Report safe registry authentication errors ([#28](https://github.com/karimsa/mdxserve/pull/28))

v0.5.0

What's new

- Add slash commands for document blocks and built-in components ([#16](https://github.com/karimsa/mdxserve/pull/16))

- feat: Add frontmatter page metadata and Open Graph tags ([#15](https://github.com/karimsa/mdxserve/pull/15))

Bug fixes

- Prevent hosted sites from connecting to localhost ([#14](https://github.com/karimsa/mdxserve/pull/14))

v0.4.0

What's new

- Persist roots in a watched JSON config ([#2](https://github.com/karimsa/mdxserve/pull/2))

- Ignore leading YAML frontmatter in Markdown documents ([#6](https://github.com/karimsa/mdxserve/pull/6))

- Add interactive typed tables and Markdown table cards ([#8](https://github.com/karimsa/mdxserve/pull/8))

- Add AI-assisted Mermaid diagram authoring ([#7](https://github.com/karimsa/mdxserve/pull/7))

- Add shared dialogs and content layout settings ([#9](https://github.com/karimsa/mdxserve/pull/9))

- Add full and restricted permission modes ([#10](https://github.com/karimsa/mdxserve/pull/10))

- Add layout settings to standalone HTML exports ([#11](https://github.com/karimsa/mdxserve/pull/11))

- Add interactive MDX site and release-controlled Vercel deployment ([#12](https://github.com/karimsa/mdxserve/pull/12))

Bug fixes

- Fix dependency warnings in npm installs ([#3](https://github.com/karimsa/mdxserve/pull/3))

v0.3.0

What's new

- Add background CLI update notifications

Bug fixes

v0.2.0

What's new

Bug fixes

v0.1.0

What's new

- Add builtin component library, JSON registry, and components CLI

- Add pan/zoom to mermaid diagrams with custom controls

- Add framer-motion enter/exit transitions with client-side navigation

- Add Button, Tooltip, Tabs, and Badge builtin components

- Add jotai for shared state, resizable sidebar, absolute-path listing breadcrumb (#10)

- Add teal-550 as the fill under white text (#11)

- Add a resizable full-screen view for mermaid diagrams and charts (#28)

- Add `mdxserve export`: one doc into one self-contained HTML file (#34)

- Add an Export menu to the viewer's top bar (#35)

- Add a <Screenshot> builtin with an expand view, and validate_doc hints (#40)

Bug fixes

- Fix npm CLI bin declaration
