## Working with mdxserve

- Every worktree will automatically run `yarn` to update dependencies and make sure the build is ready to go
- Run `yarn dev` to start a dev server: it runs the backend from source on a free port, under its own
  `MDXSERVE_HOME` in `node_modules/.cache/mdxserve-dev` (so it never meets the one-server lock of a real
  server), and a Vite dev server for `apps/web` that proxies `/__mdxserve` (tRPC, `getAsset`, the socket)
  to it. Vite prints its URL; it moves off port 5173 when that is taken. Run it through `oxmgr`, for
  example `oxmgr start --name mdxserve-dev "yarn dev"`; `yarn dev -w <dir>` serves another folder
- Test the visual interactivity and rendering in a browser by navigating over to the Vite dev server's port
- Production never runs Vite: `yarn build` compiles `apps/web/src/` into `packages/server/dist/client/`
  (`apps/web/vite.config.ts`), and `node packages/server/dist/cli.js serve` serves that bundle
- Run the `yarn` scripts (`build`, `test`, `lint`, `typecheck`, `deadcode`, …) from the repository root

## Workspaces

| Workspace          | Package                                     | Holds                                                                           |
| ------------------ | ------------------------------------------- | ------------------------------------------------------------------------------- |
| `packages/server/` | `@karimsa/mdxserve`, the only one published | the server and CLI (`src/`), its tests, build scripts and `skills/`             |
| `packages/shared/` | `@mdxserve/shared` (private)                | code both the server and the web client run                                     |
| `packages/client/` | `@mdxserve/client` (private)                | DOM-free client code the web client and the app both run                        |
| `packages/ui/`     | `@mdxserve/ui` (private)                    | components the web client and the app both render (`src/`)                      |
| `apps/web/`        | `@mdxserve/web` (private)                   | the browser client (`src/`) and its tests                                       |
| `apps/site/`       | `@mdxserve/site` (private)                  | the project website, deployed to Vercel, built from the reader's own components |
| `apps/mobile/`     | `@mdxserve/mobile` (private)                | the Expo iOS and Android app (`app/` routes, `src/`) and its tests              |
| `apps/app-store/`  | `@mdxserve/app-store` (private)             | the App Store listing: its copy (`listing.md`), screenshots, upload             |
| `apps/play-store/` | `@mdxserve/play-store` (private)            | the Google Play listing: its copy (`listing.md`), screenshots, upload           |

The root holds the shared tooling, `scripts/dev.ts` and `scripts/changelog.ts`.
A workspace depends on another with a `workspace:*` range. The server's esbuild bundle inlines
`@mdxserve/*` packages, so a workspace package is never left as an import in the published
output. The web client's build writes into the server package's `dist/`.

## Working on the app

`apps/mobile/` is an Expo app (SDK 58, Expo Router). `yarn mobile <script>` runs one of its
scripts from the repository root, and `yarn mobile expo <args>` runs any Expo CLI command:

- The app runs in two hosts. `yarn mobile start --go` starts Metro for Expo Go: scan its QR
  code on a phone on the same network. `yarn mobile start` (no flag) starts it for the
  development build, because `expo-dev-client` is installed
- The development build is the app with its own native code. On iOS it is installed on a
  registered device from the EAS `development` profile (`developmentClient: true`, internal
  distribution). On Android it is built locally: `yarn mobile android` (`expo run:android`)
  needs a JDK and the Android SDK (`JAVA_HOME`, `ANDROID_HOME`, `adb` on the `PATH`), builds a
  debug APK with Gradle, installs it on the running emulator or a connected phone, and starts
  Metro. A JavaScript change reaches it by fast refresh; a new native dependency, a change to
  `app.config.ts` or a local module's Kotlin needs the command again (a full Gradle build). The
  EAS `development` profile has no Android build; the `production` profile builds the Android
  store build (see "Play Store listing"). Some behaviour only exists in a development build: Expo Go
  58.0.5 has no `ExpoStatusBar` native module, so `verticalBarBehaviorIOS` (iPhone Duo's top bar
  when unfolded) does nothing in Expo Go
- A debug build on Android 17 asks for nearby devices (`ACCESS_LOCAL_NETWORK`) at launch: React
  Native and expo-dev-launcher ask for it to reach Metro. A release build neither declares nor
  asks for it
- The app runs on iPhone and iPad (`supportsTablet: true`) and on Android phones; its layouts
  were designed for iPhone. Android tablets and foldables are untried
- A release build is one from the EAS `preview` or `production` profile, which set
  `EXPO_PUBLIC_APP_VARIANT=release` in `eas.json` (`development` sets `development`; Metro for
  Expo Go has none). On Android,
  `EXPO_PUBLIC_APP_VARIANT=release yarn mobile android --variant release` builds and installs
  one locally, which runs without Metro. A release build has no Developer checks: the sample server's `Developer checks` root (`development: true` in
  `sample-server/roots.ts`, from `sample-server/checks/`: the Selection check, tables, diagrams,
  the API explorer) is left out of its bundle (`src/sample-server/data.ts`), and About cannot
  replay the opening. Test the variable inline
  (`process.env.EXPO_PUBLIC_APP_VARIANT === "release"`), never through an imported constant,
  so Metro folds it and leaves developer-only code out of the release bundle
- Keep the app runnable in Expo Go: of the packages, use only modules Expo Go ships (Expo SDK
  58's `bundledNativeModules.json`) and no config plugin that needs a native build
- The app's own native code is local Expo modules in `apps/mobile/modules/<name>/`
  (`expo-module.config.json`, `ios/*.podspec` and Swift, `android/build.gradle` and Kotlin for a
  module that has an Android side, an `index.ts`), which autolinking builds into the
  development build only. Each `index.ts` looks its module up with
  `requireOptionalNativeModule` before asking for its view, and exports null when it is absent,
  so the same bundle runs in Expo Go and the tests with the behaviour from before the module.
  Never let a missing module throw at import. `bonjour-browser` and `selectable-text` exist on
  both platforms, with one name, one set of props and events, and one `index.ts`;
  `context-menu` and `sheet-vertical-bar` are iOS only (`"platforms": ["apple"]`, and their
  `index.ts` looks them up on iOS only)
- `modules/bonjour-browser` lists the servers on this network in Add a server: `NWBrowser` on
  iOS, `NsdManager` on Android (`BonjourBrowserModule.kt`). Android does not resolve `.local`
  names, so there the advert's `lan` origin gets the resolved IPv4 address in its place. With
  Nearby devices turned off for the app, Android reports the browse as `denied`
- `modules/selectable-text` is the document's selectable text: in the development build a
  paragraph, heading, tight list item, quoted paragraph or code block is a `UITextView` on iOS
  and an `AppCompatTextView` on Android (`SelectableTextView.kt`) the reader selects in, whose
  menu has Copy and Comment (`src/selection/`); a Mermaid block's source has Copy only, and Copy
  from code is plain text. In Expo Go those blocks are `Text`, no text can be selected, and no
  thread can be started. The Android view builds its text as React Native builds a `Text`:
  faces from `ReactFontManager`, sizes through `PixelUtil.toPixelFromSP` (Android 14 scales
  font sizes non-linearly), React Native's line height rule. On Android a selection focuses the
  view, so it puts every ancestor's scroll position back (`requestFocus`) and a code block's
  scroll view sets `scrollsChildToFocus={false}`: never let focus scroll the document. Its native
  code cannot be built or run without the development build: check it in the Developer checks'
  "Selection check" on a device or the emulator
- The module's `runs` prop is versioned: `RUNS_FORMAT` in its `index.ts`, `runsFormat` in its
  Swift and `RUNS_FORMAT` in `SelectableTextModule.kt`. Change all three together whenever the
  JSON changes, so a development build made before the change draws `Text` rather than blank
  text
- `modules/context-menu` gives a table cell the system context menu on iOS: a touch and hold lifts the
  cell (`UIContextMenuInteraction`) and the menu acts on the whole cell, never part of it: Copy
  as shown, the value's other forms, links, the sort orders on a header, and Comment on any cell
  or header with a value, anchored by its row and column (`src/table-menu/`, items from
  `@mdxserve/ui/data-table/cell-menu`, anchors from `@mdxserve/client/comments/cells`; a server
  without `cellAnchors` gets the older text anchor, on a Markdown cell drawn as written only). A
  cell with threads is drawn in the highlight's colour and a tap on it opens them. Without the
  module (Android, Expo Go, an older build) a long press on a body cell or a header shows the
  same items in an action sheet. Table cells are never selectable text
- `modules/sheet-vertical-bar` is an empty view the comments sheet renders (`app/comments.tsx`).
  Lifted to full height, or by the keyboard (which iOS reports as no new height), the sheet's
  own view controllers answer `disabled` for `preferredVerticalBarBehavior`, so a folded Duo
  moves only the status bar to the top and the
  document's bar items stay in the vertical bar. It wraps the base getter that expo-status-bar
  also replaces, in either order, so never change the app-wide behaviour (`src/vertical-bar.ts`)
  for one sheet. Without the module the bar is left to iOS
- `yarn mobile ios` (`expo run:ios`) builds the app and opens it in the iOS simulator, which
  needs Xcode and an iOS simulator runtime
- Test anything that touches the local network on a device: the iOS simulator does not enforce
  local network privacy
- An Android-only piece is a `Name.android.tsx` beside `Name.tsx`, which Metro picks on Android
  (`src/document/DocumentActions.android.tsx`, `src/action-sheet/ActionSheetHost.android.tsx`);
  anything else Android does differently sits behind `Platform.OS`. Neither may change what iOS
  draws or does
- `apps/mobile/android/` (written by `expo run:android`) and `modules/*/android/build/` (Gradle's
  output) are generated and gitignored: never commit them
- A header's toolbar items take an SF Symbol on iOS and an image on Android:
  `toolbarIcon(symbol, glyph)` (`src/toolbar.ts`) gives each its own, and `useToolbarColours`
  gives an Android toolbar the theme's colours. The tab bar does the same with images in
  `assets/tabs/`. The images are the lucide glyphs `yarn mobile icon` renders into
  `assets/toolbar/` and `assets/tabs/`: add a glyph there before an Android item uses it. The
  diagram's full screen view uses them too on Android, where there is no vertical bar
- A list of choices (a folder's sort, a diagram's layout, a table cell's menu) goes through
  `useActionSheet()` (`src/action-sheet/`): `ActionSheetIOS` on iOS, and on Android
  `ActionSheetHost.android.tsx`'s Material bottom sheet (`@expo/ui`), which has no Cancel row (a
  swipe, a tap outside or back cancels). Never call `ActionSheetIOS` directly. A list about a
  view passes it as the third argument (a table cell's menu does): on Android the sheet then
  draws no scrim of its own and the host dims the screen around that view, measured with React
  Native's element API (`getBoundingClientRect`, cut by each ancestor's box), in an accent ring,
  under the sheet's window so it takes no touch. When the sheet (its height from
  `onSizeChanged`) would cover the view, the host first asks the subject's `keepAbove` (a
  document's, through `SubjectScrollContext`) to scroll it clear, and picks it out once it rests.
  A cell's long press also gives Android's
  long-press tick (`src/haptics.android.ts`, expo-haptics' `performAndroidHapticsAsync`, which
  needs no `VIBRATE`; never use its vibrator-based calls, which do)
- On Android a document's Comments and Contents are a floating menu at its bottom right
  (`DocumentActions.android.tsx`), not header buttons (`ACTIONS_IN_HEADER`); with one of them it
  is that action alone. Open, it dims the document below the header in `SCRIM` (`src/scrim.ts`,
  the theme's `--scrim`, shared with a table cell's list: keep one scrim). It hides while a
  sheet, an action sheet, the diagram's full screen view
  or the keyboard is up, and the document has `ACTIONS_CLEARANCE` more bottom padding for it
- On Android the header is opaque (`CONTENT_UNDER_BAR` false in `src/header.tsx`), so every
  screen starts below it; iOS draws content under a transparent bar. The wordmark is the
  header's `headerLeft` on Android, which draws no `unstable_headerLeftItems`. A form sheet has
  no grabber or app bar on Android, so the sheets draw their own (`src/sheet-grabber.tsx`) and
  Contents its title
- Fonts: iOS loads each face under its own name (`Manrope_400Regular`); Android's
  `ReactFontManager` finds a family only by the name it was registered under, so on Android
  `src/fonts.ts` loads each family whole ("Manrope", "JetBrains Mono") with its faces by
  weight. Expo Go on Android needs expo-font 58.0.1 or later for that
- `yarn mobile test` runs the jest-expo component tests in `apps/mobile/tests/`; the root
  `yarn test` runs them too. `yarn mobile typecheck` and `yarn mobile doctor` (Expo Doctor)
  check the rest. The `Mobile` CI job runs those three and bundles the app for iOS and Android
  (`yarn mobile expo export --platform ios`, `--platform android`)
- Every workspace uses the React version the Expo SDK pins, and `yarn constraints` fails when
  they disagree. Upgrade React only together with the Expo SDK
- `yarn mobile doctor` compares the app's packages with the newest patch of its Expo SDK, so it
  reports new Expo releases. CI runs it with `EXPO_OFFLINE=1`, which compares them with the
  pins of the installed `expo` package instead: a new Expo release alone never fails CI
- The app uses TypeScript 7 like every other workspace, not the 6.x Expo expects, so
  `typescript` is in `expo.install.exclude` in its `package.json`
- Mermaid diagrams draw in a WebView (`src/diagram/`) that loads one local page,
  `assets/generated/diagram.html`: the installed `mermaid.min.js`, two Manrope faces and
  `scripts/diagram-page/page.js`, under a Content-Security-Policy that allows those scripts by
  hash and no network. `scripts/diagram-page/build.js` writes it; `metro.config.js` and jest's
  global setup call it, so it exists before Metro or the tests need it. It is gitignored: never
  commit it, and never load anything else in that WebView. Android's WebView refuses its own
  `file://` page unless `allowFileAccess` is on, so `DiagramWebView` sets it on Android only;
  `allowFileAccessFromFileURLs` and `allowUniversalAccessFromFileURLs` stay off
- A diagram's full screen view (`app/diagram.tsx`) shows its controls as native bar items with
  SF Symbols on iOS, so a folded Duo puts them in its vertical bar. An item with an image icon
  stays across the top instead, so keep them symbols there (`toolbarIcon` gives Android its
  image)
- `app.config.ts` holds the app's identity: bundle identifier and Android package, Apple team,
  Expo account and EAS project. Never run `eas build` or `eas submit` unasked
- `app.config.ts`'s Android settings: `usesCleartextTraffic` (an Android-only manifest plugin)
  allows plain HTTP to any host, since Android's network security config cannot name address
  ranges; that is wider than iOS's local and tailnet exceptions, and the app still warns before
  plain HTTP to another machine (`src/servers/plain-http.ts`). `blockedPermissions` removes the
  permissions the app never uses; add a permission only with its reason there. Android 12 and
  later crop the launch image to a circle, so Android's is the tile alone
  (`assets/opening-mark.png`, from `yarn mobile icon`) and a cold start's opening
  (`src/opening/`) starts without the wordmark. `cameraPermission` is iOS only: Android asks
  with its own text

## Website

`apps/site/` is the project website (`/`, `/get-started`, `/privacy`, `/support`), a static Vite and
React single-page app that Vercel builds with `yarn workspace @mdxserve/site build`
(`apps/site/DEPLOYMENT.md`). Run it with `yarn workspace @mdxserve/site dev`, through `oxmgr`.

- Wherever a page shows a table, a chart or a diagram, it renders the reader's real component,
  never a drawn copy: `DataTable` and `Chart` (`@mdxserve/web/src/builtins/`, which wrap
  `@mdxserve/ui`) and `CodeBlock` with a `mermaid` fence (`@mdxserve/web/src/CodeBlock`), fed the
  example plan's data (`src/sample.ts`, from `apps/mobile/sample-server/01-example-plan.mdx`). The site
  builds the reader's stylesheet and Vite setup (`vite.config.ts`, `src/styles/index.css`) as
  `apps/web` does, and reads the design tokens from `@mdxserve/ui`: it keeps no copy of them
- The site is the only workspace that may import `@mdxserve/web` (`yarn lint` enforces it). Mermaid
  and the code highlighter are bundled lazy chunks, never loaded from a CDN, and the site makes
  no request to another origin
- The phone images are the committed App Store screenshots (`apps/app-store/screenshots/`),
  imported, not copied
- Whatever needs the whole reader (its chrome and comment threads) is a real screenshot:
  `yarn site capture` builds the server and web client (`--skip-build` reuses the last build),
  serves `apps/site/fixtures/upload-benchmark.md` and a copy of the example plan from a temporary
  folder named `docs` (`--auth open`, `--no-advertise`, its own `MDXSERVE_HOME`) and drives it with
  Playwright, writing `src/shots/<shot>-<theme>.png` and `public/og-image.png`. Commit them. It runs
  locally only, never in CI or on Vercel. Re-run it whenever the reader's comment threads, table or
  chrome change visibly, or when `01-example-plan.mdx` or the fixture changes. A shot must show no
  local path
- The site stores its theme choice, and the table state the reader's `DataTable` keeps in
  `localStorage`, in the browser only, and sets no cookies: `/privacy` says so, so change it when
  that changes

## App Store listing

`apps/app-store/` holds everything App Store Connect shows: the copy and the images.

- The generic parser, frame and export code is shared with the Play workspace
  (`apps/play-store/`, see "Play Store listing") through this package's `exports`
  (`listing-parser`, `frame-geometry`, `frame`, `export-frames`, `store.css`). Keep it free of
  Apple's devices, and keep `yarn app-store test` and `yarn play-store test` passing together
- `apps/app-store/listing.md` is the only copy of the listing's text: name, subtitle,
  keywords, description, an optional promotional text (left out today: App Store Connect shows
  it directly above the description, so it is for news), each screenshot's headline and subtitle, URLs,
  categories, copyright and the App Review notes and contact. `src/listing.ts` reads it (its top
  comment says how), so edit the copy there and nowhere else. Prettier leaves it alone: its
  values go to App Store Connect byte for byte. `yarn app-store test` checks Apple's length
  limits and that every shot has copy
- The images come from the real app, never from drawn screens.
  `yarn app-store capture` builds a Release build of the app (`EXPO_PUBLIC_APP_VARIANT=release`),
  installs it on an iPhone 17 Pro, an iPhone Duo and an iPad Pro 13-inch (M5) simulator, one
  booted at a time (dark, 9:41, full bars), and runs the Maestro flows in
  `apps/app-store/maestro/`, which add the sample server and open the example plan
  (`apps/mobile/sample-server/01-example-plan.mdx`). It writes `apps/app-store/captures/<shot>.png`. It needs Xcode, the simulator runtimes and Maestro, so
  it runs locally, never in CI. `--only iphone|duo|ipad` runs one device's flow and
  `--skip-build` reuses the last build
- The set (`apps/app-store/src/shots.ts`) is three display sets, which App Store Connect tells
  apart by image size: iPhone 6.9" (reader, comments, diagram, data, 1320×2868), iPhone Duo,
  which has a folded version of each (`duo-reader`, `duo-comments`, `duo-outer` for the diagram,
  `duo-data`, 1398×2034) and then the unfolded `duo-inner`, and iPad 13" (`ipad-reader`,
  `ipad-comments`, `ipad-diagram`, `ipad-data`, portrait, 2064×2752, which deliver files as
  `APP_IPAD_PRO_3GEN_129`). `maestro/iphone.yaml`, `maestro/duo.yaml` and `maestro/ipad.yaml`
  take the same screens. A Duo or iPad version shows its iPhone shot's headline and subtitle (its
  `copy` in `shots.ts`); only `duo-outer` and `duo-inner` have rows of their own
- The Duo simulator boots folded and cannot be unfolded from the command line: take
  `captures/duo-inner.png` (2853×2007, the diagram full screen) on an unfolded iPhone Duo
- The Duo shots are framed in Apple's own iPhone Duo bezel (Night Sky), drawn over the capture.
  Its licence lets the screenshots show it but forbids redistributing the files, and the
  repository is public, so the bezels are never committed: they live in the gitignored
  `apps/app-store/bezels/`. To get them, download
  `https://devimages-cdn.apple.com/design/resources/download/Bezel-iPhone-Duo.dmg` from
  https://developer.apple.com/design/resources/, open it and accept its licence, and copy
  `iPhone Duo - Night Sky - Outer Closed Portrait.png` and
  `iPhone Duo - Night Sky - Inner Open Landscape.png` into `apps/app-store/bezels/` under those
  names. Never script the download or the mount: a person accepts the licence. Each bezel's
  screen opening, measured from its alpha, is in `shots.ts`. Without the bezels Storybook draws
  the phone instead, the tests that read them skip, and `yarn app-store export` refuses to write
  a captured Duo shot
- The iPad shots are framed the same way, in Apple's iPad Pro 13-inch (M5) bezel (Space Black,
  portrait). Download
  `https://devimages-cdn.apple.com/design/resources/download/Bezel-iPad-Pro-(M5).dmg` from the
  same page, open it, accept its licence, and copy
  `iPad Pro (M5) 13" - Space Black - Portrait.png` from its PNG folder into
  `apps/app-store/bezels/`. Keep Apple's name, double quote included: `shots.ts` looks the bezel
  up by it. Without it the iPad shots fall back as the Duo's do
- `yarn app-store export` builds the Storybook (`apps/app-store/src/Shots.stories.tsx`, one
  story per image, its copy from `listing.md`) and writes each image at its exact size, with no
  alpha channel, to `apps/app-store/screenshots/<shot>.png`. Those are committed: they are what
  goes to App Store Connect. `yarn app-store storybook` shows the frames
- A shot whose capture is missing (today `duo-inner`) is a placeholder: export writes it to the
  gitignored `out/<shot>.png` instead and never overwrites `screenshots/<shot>.png`, so a
  placeholder is never committed or uploaded, and an export without the captures leaves the
  committed images alone. A shot with no `screenshots/<shot>.png` is left out of the upload
- `yarn app-store metadata` writes fastlane deliver's folders: `fastlane-metadata/` from
  `listing.md`, and `fastlane-screenshots/en-US/` from `screenshots/` (checking each image's size
  and that it has no alpha), each named `<position>_<shot>.png` by its place in `SHOTS`: deliver
  orders each display set by a natural sort of the names. It needs no captures. The review phone number is not in the
  repository (it is public): it comes from `~/.appstoreconnect/review-phone.txt` or
  `APP_STORE_REVIEW_PHONE`
- `yarn app-store upload` regenerates them, asks App Store Connect which version deliver would
  edit and runs `fastlane deliver` (`src/deliver.ts` builds its arguments) with the API key at
  `~/.appstoreconnect/api-key.json` (or `APP_STORE_CONNECT_API_KEY_PATH`). It never uploads a
  build, changes the version, runs precheck, submits for review or releases, and it replaces the
  screenshots on App Store Connect. Locally it runs the fastlane on the `PATH` and deliver asks
  before uploading; `APP_STORE_CI=1` runs `bundle exec fastlane` (pinned in
  `apps/app-store/Gemfile`) with `--force`, which skips that question. Never run it unasked
- The upload only writes to a draft: the version deliver would edit (the newest one not yet
  live) must be Prepare for Submission. A version that is waiting for review, in review,
  rejected or live is left alone: the upload prints why and exits 0 without running deliver.
  The listing goes up once the next draft version exists in App Store Connect
- The `App Store sync` workflow (`.github/workflows/app-store-sync.yml`) runs
  `yarn app-store upload` with `APP_STORE_CI=1` on every push to `main` that changes the
  listing, the screenshots or the scripts it runs, and on demand. Its secrets are in the GitHub
  environment `app-store`: `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID`,
  `APP_STORE_CONNECT_KEY` (the `.p8` file's contents) and `APP_STORE_REVIEW_PHONE`. Without
  them it skips with a notice instead of failing
- `captures/`, `out/`, `fastlane-metadata/` and `fastlane-screenshots/` are generated and
  gitignored: never commit them. Commit `screenshots/` whenever export changes it
- Any change to a screen the set shows (the plan, the reader, the comments sheet, the diagram's
  full screen view, the table and its menu) means running `yarn app-store capture` and
  `yarn app-store export` again, checking the images and committing `screenshots/`

## Play Store listing

`apps/play-store/` holds everything Google Play shows: the copy and the images. It mirrors
`apps/app-store/`, and imports the generic parser, frame and export code from it through
`@mdxserve/app-store`'s `exports` (`listing-parser`, `frame-geometry`, `frame`, `export-frames`,
`store.css`), so a change there reaches both stores: check both workspaces' tests.

- `apps/play-store/listing.md` is the only copy of the listing's text: app name, short and full
  description, each screenshot's headline and subtitle, the feature graphic's line, URLs,
  category and contact email. `src/listing.ts` reads it, so edit the copy there and nowhere
  else. Prettier leaves it alone: its values go to Google Play byte for byte. `yarn play-store test`
  checks Google's length limits (name 30, short description 80, full description 4,000), that no
  value names an Apple device or store, that every shot has copy and that each committed image has
  its exact size and no alpha channel (the icon may have one)
- `apps/play-store/console.md` gives the answer to each Play Console form (app access, ads,
  content rating, target audience, data safety, category) with its reason. Play Console has no
  API for them, so a person fills them in from it. Change it when the app's behaviour changes
- `yarn play-store capture` builds a release build of the app (`EXPO_PUBLIC_APP_VARIANT=release`)
  with Gradle, installs it on one Android emulator (dark, 9:41, full Wi-Fi and battery: Android's
  demo mode) and runs `maestro/phone.yaml`, which adds the sample server and opens the example
  plan (its shared steps come from `apps/app-store/maestro`). It writes
  `apps/play-store/captures/<shot>.png`. It needs a JDK, the Android SDK (`ANDROID_HOME`, `adb`,
  `emulator`), an AVD named `mdxserve` (a Pixel-class phone, 1080×2424) and Maestro, so it runs
  locally, never in CI. It uses the only running emulator, else starts that AVD; `--serial
<emulator-id>` picks one, and it refuses a serial that is not an emulator, so a phone on adb is
  never touched. `--skip-build` reuses the last APK
- The set (`apps/play-store/src/shots.ts`) is four phone screenshots (reader, comments, diagram,
  data) on a 1320×2868 canvas, the App Store's layout with a drawn Android phone (no device
  artwork is licensed), the feature graphic (1024×500) and the icon (512×512, from
  `apps/mobile/assets/icon.png`). Tablet screenshots are left out: Android tablets are untried
- `yarn play-store export` builds the Storybook and writes each image at its exact size to
  `apps/play-store/screenshots/` (no alpha channel but for the icon's). Those are committed:
  they are what goes to Google Play. A phone shot whose capture is missing goes to the
  gitignored `out/` instead and never overwrites `screenshots/`. `yarn play-store storybook`
  shows the frames. Any change to a screen the set shows means running `capture` and `export`
  again, checking the images and committing `screenshots/`
- `yarn play-store metadata` writes fastlane supply's folder, `fastlane-metadata/android/en-US/`,
  from `listing.md` and `screenshots/` with no network: `title.txt`, `short_description.txt`,
  `full_description.txt` and `images/` (`icon.png`, `featureGraphic.png`,
  `phoneScreenshots/<position>_<shot>.png`, numbered `01_` to keep supply's string sort in the
  set's order). It checks each image's size and alpha channel and clears the folder first
- `yarn play-store upload` runs `metadata`, then `fastlane supply` (`src/supply.ts` builds its
  arguments and says why each option is off). It sends the listing's text, icon, feature graphic
  and phone screenshots and nothing else: it never uploads a build, never creates or changes a
  release or a track, and never writes a changelog. The edit is saved with
  `changes_not_sent_for_review`, so a live app's changes wait in Play Console's Publishing
  overview until a person sends them. It reads the service account key at
  `~/.googleplay/service-account.json` (or `GOOGLE_PLAY_KEY_PATH`) and runs the fastlane on the
  `PATH`. Locally it first has Google Play validate the edit (`validate_only`), prints the text
  lengths and the image list and asks `Send it to Google Play? [y/N]` before it sends. Never run
  it unasked
- supply must find a release to attach the edit to, on the track it names (`internal`, the one
  `eas.json` submits to): the app needs exactly one release there, and a track with none, or
  with several, fails the run with supply's own message
- The `Play Store sync` workflow (`.github/workflows/play-store-sync.yml`) runs
  `yarn play-store upload` with `PLAY_STORE_CI=1` (`bundle exec fastlane`, pinned in
  `apps/play-store/Gemfile` to the App Store's version, which asks nothing) on every push to
  `main` that changes the listing, the images or the scripts and modules it runs, and on demand.
  Its one secret, `GOOGLE_PLAY_SERVICE_ACCOUNT_KEY` (the JSON key's contents), is in the GitHub
  environment `play-store`; the workflow writes it to a 0600 file and removes it afterwards.
  Without it the workflow skips with a notice
- The Google Play API works only after one build has been uploaded by hand in Play Console. Until
  then Google answers `Package not found: co.alibhai.mdxserve` and the upload prints a notice and
  exits 0, sending nothing (the same answer comes when the service account was never invited, so
  check that first when it persists). The package name `co.alibhai.mdxserve` never changes: Google
  fixes it at the first upload
- The store build is `eas build --platform android --profile production`: an Android App Bundle
  (`android.buildType` in `eas.json`) of the release variant, with the permissions
  `app.config.ts` leaves (camera, internet, network state, Wi-Fi state). The first build asks
  EAS to create the upload keystore, and a person answers that prompt. Later builds go up with
  `eas submit --platform android --profile production`, which sends them to the `internal` testing
  track as a `draft` release, with the service account key at `$HOME/.googleplay/service-account.json`
  (`submit.production.android` in `eas.json`; the key is never in the repository). No agent runs
  `eas build` or `eas submit` unasked
- The track: the personal Play Console account was created after 2023-11-13, so production
  access needs a closed test with 12 testers opted in for 14 days in a row. Internal testing
  takes up to 100 testers and has no such rule, so builds go there first. Moving to closed
  testing is changing `track` in `eas.json` from `internal` to `alpha` (and `TRACK` in
  `apps/play-store/src/supply.ts`, which a test keeps equal to it)
- `captures/`, `out/`, `fastlane-metadata/` and `storybook-static/` are generated and
  gitignored: never commit them. Commit `screenshots/` whenever export changes it. Never commit a
  service account key: the repository is public

## Architecture

(`packages/server`) is hexagonal: domain modules in the middle, adapters at the
edges. An adapter only ever reaches the domain through a service, and a service never knows
which adapter is calling it. Paths in this section are relative to `packages/server/`.

### Domain modules

Each top-level folder in `src/` with a `service.ts` is a domain module: `roots/`, `docs/`,
`listing/`, `search/`, `validation/`, `trash/`, `components/`, `setup/`, `diagrams/`,
`document/`, `assets/`, `comments/`, `config/`, `server-info/`, `tailscale/`, `discovery/`, `host-check/`, `auth/`, `open-request/`, and `api-specs/`. `setup/` is
CLI-only (no `controller.ts`), and its `runner.ts` delegates to `src/infra/process-runner.ts`, the only process-spawning
adapter. Non-interactive diagram agents use that same bounded, cancellable adapter.
`tailscale/` has no controller either: `TailscaleService.detect` asks the Tailscale CLI (through
`tailscale/runner.ts`, the same adapter) which `tailscale serve` addresses reach this server.
`startServer` holds the result in `TailnetHosts`, which the host check trusts.
`host-check/` has no controller either: `HostCheckService.check` decides whether a request's
`Host` is one of the server's own addresses (pure rules in `allowlist.ts` and `host-header.ts`;
loopback, interface addresses, `.local` names, MagicDNS, `tailscale serve`, `--allow-host`).
`handleRequest` calls it first, before routing, and refuses with 403; the live update
handshake calls it after `isSameOrigin`, so the two cannot drift.
`discovery/` has no controller either: `DiscoveryService.sync` keeps the Bonjour advert
(`_mdxserve._tcp`, TXT schema in `@mdxserve/shared/discovery`) equal to what `buildAdvert`
says, through `adapters/mdns-publisher.ts`, a publish-only multicast DNS responder of our own
over `node:dgram` (the codec is `dns-message.ts`, the protocol rules `responder.ts`).
`document/` has no controller either: `DocumentService.parse` turns source text into the JSON
document tree, its diagnostics and its line ranges, and its procedure (`getDocument`) lives in
`docs/controller.ts`, behind `DocsService.readDocument`.
`config/` has no controller either: `schema.ts` is the one zod schema of `MDXSERVE_HOME/config.json`
(the server settings, with their defaults), and `ConfigService` reads it (`load`, `current`),
writes it (`update`, which changes the raw object so unknown keys survive and no default is
written) and polls it (`watch`, `onChange`). The whole file is valid or it is not: a server
refuses to start on an invalid one and keeps the last valid config when it turns invalid.
`RootsService`, the server id, `DiagramsService`, `serve`'s default auth mode, the update check
and `mdxserve config` all read it through `ConfigService`; no procedure writes the auth mode or
the update check.
`auth/` is auth mode `code` or `open` (`serve --auth code|open`, or `defaultAuthMode` in the config, `code`
unless changed; a server `startServer` starts without `auth` is `open`; `jwt` and `none` are gone).
`AuthService` is built in both modes and decides who a request is (`authenticate`, from a `Bearer`
header or the auth cookie, read by
`src/http/credentials.ts`), and owns pairing, refresh and the paired-device list
(`auth-sessions-<kid>.json` in `MDXSERVE_HOME`, no secret in it). `openAuth` (`auth/open.ts`)
picks where the Ed25519 signing key is kept: the macOS keychain through `/usr/bin/security`
(`auth/adapters/keychain.ts`, secrets on stdin through the process runner), else the key file
`MDXSERVE_HOME/auth-key` (`auth/adapters/key-file.ts`, 0600 in a 0700 directory); mode `open` has its
own key, in keychain account `<serverId>-open` or `auth-key-open`, so a mode change ends every pairing;
`MDXSERVE_KEY_STORE=keychain|file` forces one. `handleRequest` authenticates after the `Host`
check and before routing; every procedure says who may call it (`procedure`, `pairedDeviceProcedure`,
`openProcedure`, `cliProcedure` in `src/api/trpc.ts`). A pairing link carries a one-time code
(`/pair?code=`), never a token; refresh tokens last 30 days and every refresh replaces them. In mode `open`, `redeemPairing` takes no code and pairs the caller at once (at most 5 per remote address per minute, `auth/rate-limit.ts`; at most 32 paired devices).
CLI verbs present the credential each server start writes to `MDXSERVE_HOME/cli-credential`
(`auth/adapters/cli-credential.ts`, read by `src/servers/cli-credentials.ts`); they never read
the signing key. Tests never touch a real keychain or
`MDXSERVE_HOME`: they pass memory stores (`tests/helpers/auth.ts`).
`open-request/` is `mdxserve open`: `OpenRequestService.open` checks the path (a root, a
document, the permission mode), finds the paired device the request names (`deviceId` is required: the CLI
chooses it, `devices pick` or the terminal picker in `open`, and the server never does; a device's
`thisComputer` is recorded by `redeemPairing` for a browser paired over loopback at a loopback
`Host` with no `X-Forwarded-For`) and sends the open request through the
`DeviceConnections` port, which the live update adapter implements. Its one procedure,
`openDocument`, is CLI only and answers every refusal as an outcome kind, not a `TRPCError`.
`api-specs/` is the `ApiExplorer` builtin's server side (`docs/designs/api-explorer.md`).
`ApiSpecsService` finds a block by its `id` in a document, reads the spec files it names
(`source.ts`: under `AssetsService.locate`'s rules, inside the document's root, 5 MB at most; a
`path@ref` through `git.ts`, which runs `git` with the process runner in the root's repository),
turns them into the format-neutral model (`model.ts`, which the clients `import type`;
`formats/openapi.ts` is the only file that knows OpenAPI) and compares two models (`diff.ts`,
with the compatibility table as data in `compatibility.ts`). Its procedure is `getApiExplorer`,
which takes a document and a block id, never a file. `ValidationService` asks it for the
`api-spec-*` diagnostics when a server validates; the file watcher asks it which documents name
a changed spec file and signals their rooms.
`assets/` has no controller: `AssetsService.locate` decides which non-document file in a root
may be served, and its endpoint, `getAsset`, is a plain HTTP GET in `src/http/asset.ts`
because its result is the file's bytes, not JSON. Its query is still a zod schema.

- `service.ts` — a small class whose constructor takes the concrete values it needs (a
  `RootInfo[]`, a `Registry`, another service instance). Business rules
  live here and nowhere else. Any mutable state (a cache, an index, a lock) is an instance
  field, never module scope, so a test can build a fresh one. Methods return result unions
  (`{ kind: "ok", … } | { kind: "not-found", message } | …`), never transport errors, and the
  file imports nothing from `@trpc/*`, `@modelcontextprotocol/*`, `node:http`, or any
  `controller.ts`.
- `controller.ts` — the tRPC procedures for that module plus the zod schemas for their inputs
  and outputs. Every procedure is built with `procedure("<description>")` from
  `src/api/trpc.ts`, so it must say what it is for. A procedure constructs the service it
  needs, calls one method, and maps the result `kind` to a `TRPCError`; this is the only file
  allowed to throw one. It exports a `<module>Controller` object that `src/api/router.ts`
  spreads into the aggregate router. A schema `src/cli/` needs is exported so the verb reuses
  it instead of keeping a second copy; the rest stay private to the file.
- Pure helpers stay plain exported functions in their own files (`roots/paths.ts`,
  `docs/edit.ts`, `listing/nested-listing.ts`, …). Write a class only when there is a dependency to hold
  or state to own — never wrap a pure function in one for symmetry.

### No container

There is no service registry, factory, or dependency-injection bag. An adapter `new`s the
service it needs, inline, with the values it already has; a stateless service may be
constructed per request, and two adapters constructing the same service is fine. Only
genuinely per-process state is created once — in `startServer` (`src/http/start.ts`) or a
CLI command — and carried through the request context: `ConfigService` (it owns the last valid
config, the raw object it came from, its listeners and the poll of the file), `DocCache`, `SearchService`,
`DocsService` (it owns the per-file save lock), `ApiSpecsService` (it owns the parsed-spec cache and the index of which documents name which spec files), `RootsService` (it owns the mutable set of mounted roots and its change hook), `ServerLock`,
`DiagramsService` (it owns conversion scheduling, dialogs, temporary uploads and the detected diagram agent),
`TailnetHosts` (it owns the trusted tailnet `Host` set, the MagicDNS name and their
refresh, at most once every 30 seconds), `HostCheckService` (it owns the cached allowlist and
which refused hosts it has logged),
`ServerInfoService` (the server's id, name, version and permissions, and its `TailnetHosts`;
the id is written once to `MDXSERVE_HOME/config.json` by `server-info/server-id.ts`),
`DiscoveryService` (whether the advert is out; absent with `--no-advertise`), `AuthService` (the signing key, the paired-device list, the open-mode rate limit and its listeners), and `ServerRegistry`. Anything that is per-request rather than per-process — whether the caller
is on loopback, and so whether a root mutation may run (`allowMutation`) — is a method
argument, not a constructor argument.

### Adapters

Adapters contain no business logic:

| Folder             | Role                                                                                                                                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/api/`         | tRPC init, `ApiContext`, the `procedure()` factory, and the aggregate router (`router({ ...listingController, … })`)                                                                                                                                                                                                    |
| `src/cli/`         | the commander verbs, one file per verb; they call the same services the tRPC procedures do, so a verb and a procedure cannot drift                                                                                                                                                                                      |
| `src/http/`        | the node `http` request handler, `startServer` (which creates the chokidar file watcher), the shell filled into the built `index.html`, the prebuilt client's static files, and `getAsset`                                                                                                                              |
| `src/live-update/` | the socket.io live update adapter (`attachLiveUpdates`): handshake check, `join`/`leave` rooms resolved through `DocsService`, the three no-payload signals, and the `DeviceConnections` port: each connection's `openRequests` handshake capability and `focused` time, and the `open-document` event with its 5 s ack |
| `src/servers/`     | the pid lockfile that keeps one server per user, the sqlite record of that server (pid, port, roots), and the tRPC client the CLI and stdio bridge use to reach it                                                                                                                                                      |
| `src/infra/`       | package root and cache-dir helpers                                                                                                                                                                                                                                                                                      |
| `src/index.ts`     | the commander CLI                                                                                                                                                                                                                                                                                                       |

### Dependency direction

`yarn lint` enforces these:

- The web client's source (`apps/web/src/`) may only `import type` from `@karimsa/mdxserve`
  (nothing in the server package is served to the browser); for example `AppRouter` from
  `@karimsa/mdxserve/src/api/router` and the document tree types from
  `@karimsa/mdxserve/src/document/schema` (re-exported for the renderer by
  `apps/web/src/document/tree-types.ts`). Its tests may run server code.
- `@mdxserve/shared` holds code both sides run: each builtin's zod prop schema
  (`builtins/<name>.ts`), the live update socket's event names and payload schemas
  (`live-update.ts`), mermaid header detection (`mermaid-chart.ts`) and the table cell comment
  anchor: its resolver (`cell-anchor.ts`, no zod, so a client can run it without the schema)
  and its zod schema (`cell-anchor-schema.ts`). The server and the web
  client import values from it through the subpaths in its `exports`. It imports no React value
  (type-only imports are fine) and nothing from the server or the web client.
- `@mdxserve/client` holds the DOM-free client code both clients run: the tRPC client factory
  (`createApiClient(baseUrl)`), the live update client (`createLiveUpdates(baseUrl)`), comment anchor
  logic, the document index, plain text and date formatting. It has no DOM global (its tsconfig
  has no DOM lib), no `react-dom`, `react-native` or Expo import and no import of either app; it
  may only `import type` from `@karimsa/mdxserve` and may import values from `@mdxserve/shared`.
  The server and `@mdxserve/shared` never import it. Anything that touches `window` stays in
  the web client.
- `@mdxserve/ui` holds the components both clients render, written with React Native
  primitives and Tailwind class names. Uniwind turns the class names into styles: through
  react-native-web in the web client (`apps/web/vite.config.ts`) and through Metro in the app
  (`apps/mobile/metro.config.js`). It imports neither client nor the server, no `react-dom`
  and no Expo module. A file that needs the DOM is a `Name.web.tsx` beside `Name.tsx`, which
  the web build picks instead; browser globals and web-only modules appear only there. Its `src/theme.css` holds the design tokens both clients
  read; a token that changes with the theme sits in a `@variant light` and a `@variant dark`
  block, which follow `data-theme` on the web and Uniwind's theme (the system's) in the app
- The server, its tests included, never imports the web client or `@mdxserve/ui`.
- Only the website (`apps/site/`) may import `@mdxserve/web`: it renders the web client's own table,
  chart and diagram viewer. No other workspace does.

## General philosophy

- Settings autosave when changed and take effect immediately. Do not add Save or Apply
  buttons to settings. For asynchronous persistence, show saving status and failures,
  preserve the last saved value on failure, and prevent overlapping writes from losing changes.
  The one exception is entering a credential, such as the app's Tailscale API key: it is checked
  with its service before it is stored, so its screen has a button ("Save key") that sends the
  finished value once, and never sends what is typed as it is typed.

- `.md` and `.mdx` must always have identical syntax and behavior. Never choose parsing,
  rendering, validation, or editing behavior based on which extension a document has.
  Any syntax rule or escape hatch must work the same way in both.
- Every service should be cognizant of its service boundaries, revalidating assumptions across boundaries
- All HTTP API methods made available should be strongly typed on both input parameters and result, using zod, ensuring we have both compile-time and runtime type safety
- All HTTP API methods should be GET or POST methods, written as RPC methods (i.e. `getEntityById` vs. `/entity/:id`)
- Never use single-letter variable names, even for small things like `.map(e => e)` or try/catch
  statements. `yarn lint` enforces this (`eslint/id-length`); the only exceptions are `_` for a
  binding you deliberately ignore, and `x`/`y` for a coordinate pair. Property names are not
  checked — `{ opacity: 0, y: 4 }` is a framer-motion key, not a name we chose
- No dead code. `yarn deadcode` (knip, configured per workspace in `knip.ts`) fails on an unused file,
  export, type, dependency or devDependency, and on a package imported but not listed. It
  runs twice: once over everything, and once with `--production`, which leaves the tests out,
  so an export only a test uses also fails. Delete what it reports. When a test genuinely
  needs a helper the product keeps private, prefer testing through the public function; failing
  that, tag the export `/** @internal Exported for its tests. */`. Do not add ignore entries
  to `knip.ts` without a one-line reason. It cannot see CSS selectors that match nothing, or
  comments about code that is gone: check those by hand

## Writing tests

- Each workspace keeps its tests in its own `tests/` and its own `vitest.config.ts`; `yarn test` at the root runs them all
- Server tests mirror the modules: `packages/server/tests/<module>/service.test.ts`, `service.property.test.ts`, `controller.test.ts`, `controller.property.test.ts`; adapters get `tests/api/`, `tests/cli/`, `tests/http/`, `tests/servers/`, `tests/live-update/`
- App component tests live in `apps/mobile/tests/` and run under jest-expo, not vitest
- Web client tests live in `apps/web/tests/`, shared code tests in `packages/shared/tests/`, client package tests in `packages/client/tests/`, and tests of the root scripts and GitHub Actions gates in `tests/automation/`
- Every service should have a set of property tests that validate the guarantees provided by the interface
- Every service should have tests that validate its core functionality
- The client renders documents from the JSON tree (`apps/web/src/document/`): one memoized renderer per node type, keyed by node id or index. Heading and tab anchors are tree ids; navigate to a node with `revealNode(id)`, which selects the tabs on the way

## Creating PRs

- Take screenshots of working functionality and upload them directly to GitHub in the PR description. Do not commit screenshots to the repository.

### PR titles and changelog entries

- Squash-merge PRs using the PR title as the commit subject and preserve GitHub's
  appended PR reference (`(#123)`). `yarn changelog <version>` uses these subjects as release
  notes and turns the references into PR links.
- Use `feat: <change>` for new features and improvements, and `fix: <change>` for
  bug fixes. An optional scope is allowed, for example,
  `feat(editor): Add slash commands for document blocks` or
  `fix(network): Prevent hosted sites from connecting to localhost`.
- Describe the resulting behavior in a concise, standalone title that makes sense
  to someone reading the changelog. Keep implementation details in the PR body.
- Use `docs:`, `chore:`, `build:`, `ci:`, `refactor:`, `style:`, or `test:` for
  maintenance without a user-visible feature or fix. These are omitted from the
  changelog. `perf:` appears under What's new and `revert:` under Bug fixes.
- Mark breaking changes with `!` before the colon and explain the migration in the
  PR body. Choose the release version explicitly, including any breaking changes.
- Title release PRs with only the version number, for example `0.5.0`. The
  changelog generator omits these version commits.

## Releasing

1. Create a release branch from the latest `origin/main`. In `packages/server`, run
   `npm version minor --no-git-tag-version --no-workspaces-update` (or the requested version
   bump; without `--no-workspaces-update` npm fails on the `workspace:` ranges). Then fetch
   tags and, from the repository root, run `yarn changelog <version>` to generate the new
   root `CHANGELOG.md` entry from merged commit subjects and PR references. Review
   the notes, commit the version and changelog together with the required
   `Co-authored-by` trailer, and open a PR titled only with the version number.
   Regenerate the changelog if more changes merge before the release PR. `main`
   requires a PR and passing status checks.
2. Wait for the release PR to merge, then fetch and check out the merged commit on `main`.
   Confirm `packages/server/package.json` contains the intended release version.
3. Create an annotated tag on that merged commit matching the package version
   (for example, `git tag -a v0.5.0 -m 'Release 0.5.0'`), then push that tag
   (`git push origin v0.5.0`). Create and push the release tag only after the PR merges.
4. Verify the tag-triggered Release workflow succeeds. It publishes the package to
   npm, points the `next` dist-tag at it too, so `next` is never older than `latest`,
   and then promotes the site deployment. Moving `next` needs "Allow npm dist-tag" on the
   package's trusted publisher on npmjs.com; without it the step warns and the release goes on.

### Release candidates

A release candidate is an npm-only release: it is published under the `next` dist-tag and
never changes the live site or `CHANGELOG.md`.

1. Create a release branch from the latest `origin/main` and set the version explicitly in
   `packages/server`, for example
   `npm version 0.6.0-rc.1 --no-git-tag-version --no-workspaces-update`. For a later candidate
   of the same release, `npm version prerelease --no-git-tag-version --no-workspaces-update`
   gives `0.6.0-rc.2`. Do not run `yarn changelog`: it accepts stable versions only.
2. Commit the version with the required `Co-authored-by` trailer and open a PR titled only
   with the version number (`0.6.0-rc.1`). The changelog generator omits these commits.
3. After the PR merges, tag the merged commit to match the package version
   (`git tag -a v0.6.0-rc.1 -m 'Release 0.6.0-rc.1'`) and push the tag.
4. Verify the Release workflow publishes to npm and skips the site promotion job. Install a
   candidate with `npm install @karimsa/mdxserve@next`.
5. For the stable release, follow the steps above with
   `npm version 0.6.0 --no-git-tag-version --no-workspaces-update`.
   `yarn changelog 0.6.0` lists every change since the previous stable release, including
   those that shipped in candidates.

## Agent skills

### Issue tracker

Issues live in GitHub Issues on `karimsa/mdxserve`, through the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default triage labels: `needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `wontfix`. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one `GLOSSARY.md` and `docs/adr/` at the repository root, shared by every workspace. See `docs/agents/domain.md`.
