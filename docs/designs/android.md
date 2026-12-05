# The app on Android

Status: in progress, on branch `android-compat`, one pull request.

## The problem

The app (`apps/mobile/`) was written for iPhone and iPad. On 2026-12-04 it was built for Android
for the first time and run on an emulator (Pixel 9, Android 17, API 37). It compiled without a
change, and then:

| #   | What the reader saw                                                                                                                                                                                                                                                                 | Cause found                                                                                                                                                                                                                                                                             |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | A blank screen at launch                                                                                                                                                                                                                                                            | `Stack.Toolbar` throws on Android without the `@expo/ui` package                                                                                                                                                                                                                        |
| B2  | The app closes when a document with a Mermaid block opens                                                                                                                                                                                                                           | `dataDetectorTypes="none"` in `src/diagram/DiagramWebView.tsx`: Android's WebView takes an array                                                                                                                                                                                        |
| B3  | On every screen the first lines sit under the status bar and the header, washed out                                                                                                                                                                                                 | `headerTransparent: true` (`src/header.tsx`) with `contentInsetAdjustmentBehavior`, which is iOS only                                                                                                                                                                                   |
| B4  | The tab bar has no icons, and only the selected tab has a label; it is Android's pale lavender, barely visible                                                                                                                                                                      | `NativeTabs` icons are SF Symbols only, and the bar takes Material's default colours, not the theme's                                                                                                                                                                                   |
| B5  | Header buttons are missing: add a server, the search filter, a document's, a diagram's                                                                                                                                                                                              | `Stack.Toolbar.Button` and `.Menu` take an image on Android, not an SF Symbol                                                                                                                                                                                                           |
| B6  | The folder's sort button does nothing                                                                                                                                                                                                                                               | `ActionSheetIOS` (`src/library/SortButton.tsx`)                                                                                                                                                                                                                                         |
| B7  | The diagram layout control uses the same API (not reached in the test)                                                                                                                                                                                                              | `ActionSheetIOS` (`src/diagram/DiagramActions.tsx`)                                                                                                                                                                                                                                     |
| B8  | Touch and hold on a table cell does nothing                                                                                                                                                                                                                                         | `src/table-menu/CellMenu.tsx` returns the bare cell when `Platform.OS !== "ios"`                                                                                                                                                                                                        |
| B9  | Every Mermaid block says "The diagram could not be drawn."                                                                                                                                                                                                                          | Android's WebView refuses every `file://` load unless `allowFileAccess` is on, the local page's own                                                                                                                                                                                     |
| B10 | No text can be selected, so no comment thread can be started                                                                                                                                                                                                                        | `modules/selectable-text` is Swift only                                                                                                                                                                                                                                                 |
| B11 | Add a server says "Finding servers on this network needs the full mdxserve app"                                                                                                                                                                                                     | `modules/bonjour-browser` is Swift only                                                                                                                                                                                                                                                 |
| B12 | The development build asks to "find, connect to, and determine the relative position of nearby devices" at launch                                                                                                                                                                   | React Native's debug-only `LocalNetworkPermissionUtil` (and expo-dev-launcher's) asks for `ACCESS_LOCAL_NETWORK` on Android 17 to reach Metro; a release build neither declares nor asks for it                                                                                         |
| B13 | The header has no wordmark on any screen                                                                                                                                                                                                                                            | `unstable_headerLeftItems` (`src/header.tsx`) draws nothing on Android                                                                                                                                                                                                                  |
| B14 | Settings, About lists the emulator's model as "Simulator (…)"                                                                                                                                                                                                                       | `src/app-info.ts` names every non-device a simulator, the iOS word                                                                                                                                                                                                                      |
| B15 | In the dark appearance the Search field's placeholder is almost invisible                                                                                                                                                                                                           | Android fixes a field's hint colour when the field is made: one made in light kept a dark hint in dark                                                                                                                                                                                  |
| B16 | A checked item in a header menu (Search's server filter) is Material's lavender, light even in the dark appearance                                                                                                                                                                  | expo-router's toolbar `Host` takes no `colorScheme` or `colorOverrides`, and `MenuAction` no selected colours; the menu stays light in dark. Open: no fix keeps `isOn`                                                                                                                  |
| B17 | The Contents sheet has no "Table of contents" bar                                                                                                                                                                                                                                   | react-native-screens gives a form sheet no app bar on Android                                                                                                                                                                                                                           |
| B18 | At half height a long comment thread puts its reply field below the screen until the sheet is lifted                                                                                                                                                                                | Same on iOS, out of scope for this work: the sheet is sized to its height and its list scrolls; the active thread's reply field is the list's last row, as on iOS. U13 here means the field stays above the keyboard while typing, which holds                                          |
| B19 | Neither sheet shows a grabber, and the comments sheet seemed not to resize by its top edge                                                                                                                                                                                          | react-native-screens' stack form sheet ignores `sheetGrabberVisible` on Android. A drag that starts in the sheet's top 12 dp does nothing; below that it resizes                                                                                                                        |
| B20 | The launch screen crops the lockup: the wordmark loses its first and last letters                                                                                                                                                                                                   | Android 12+ shows the launch image in a 192 dp circle of a 288 dp square; the lockup's wordmark reaches 97 dp from the centre                                                                                                                                                           |
| B21 | Text is drawn in the system font, not Manrope and JetBrains Mono, and headings' weights look lighter                                                                                                                                                                                | `src/fonts.ts` registered each face under its own name (`Manrope_400Regular`); React Native's `ReactFontManager` on Android finds a family only by its registered name, so "Manrope" fell through to `Typeface.create`: Roboto at regular or bold only (600 drew as 400)                |
| B22 | Inline code chips in `Text` (Expo Go, or wherever the selectable view is absent) sit above the line                                                                                                                                                                                 | `chipShift` (packages/ui/src/document/elements.tsx) followed iOS's placement of an inline view; Android's `TextLayoutManager` puts its bottom on the line's baseline                                                                                                                    |
| B23 | Selecting in a code block scrolls it sideways by about 22 dp, and it stays there                                                                                                                                                                                                    | A selection focuses the text view, and `ReactHorizontalScrollView.requestChildFocus` scrolls the focused child into view: the whole text view, 16 dp of padding in, so the block moved by its padding                                                                                   |
| B24 | At a system font size other than 100%, the selectable view draws text larger than `Text` and wraps it differently (a heading on three lines that `Text` puts on two)                                                                                                                | React Native converts sizes and line heights with Android 14's non-linear font scaling (`TypedValue.applyDimension(COMPLEX_UNIT_SP)`, `PixelUtil.toPixelFromSP`); `SelectableTextView.kt` multiplies by `fontScale`, linearly. No clipping: the view reports its size and the row grows |
| B25 | Starting a selection in a paragraph whose top is under the header scrolls the document down to the paragraph's top, and the long press then extends the selection over the moved text                                                                                               | Same as B23, vertically: the document's scroll view scrolls the newly focused text view into view                                                                                                                                                                                       |
| B26 | A document's Comments and Contents buttons look awkward in its header (the user, 2026-12-04)                                                                                                                                                                                        | The header carries iOS's bar items; Android's pattern for a screen's main actions is a floating action button                                                                                                                                                                           |
| B27 | At 130% system font size, 7 of 75 blocks in the plan, the Markdown tour and Builtin components break a line elsewhere than their `Text` twin; in 3 (all in Builtin components) the view is a line taller, and the block grows to fit, so nothing is clipped. One block does at 100% | React Native's own layout of the twin reports lines up to 23 px wider than the twin's 996 px box at 130% (none past it at 100%), so it fits a word the selectable view, laid out at exactly its box, moves down. Not traced further: React Native's text measurement, not the view      |
| B28 | A touch and hold on a table cell opens its list with no haptic, and the cell is dimmed with the rest of the screen, so it is not clear which cell the list is about (the user, 2026-12-04, on a phone)                                                                              | React Native's long press gives no haptic on Android; Material's `ModalBottomSheet` draws its scrim in its own window, over the whole app, cell included                                                                                                                                |
| B29 | A cell low on the screen is under the sheet while its list is open, so it cannot be seen picked out                                                                                                                                                                                 | The sheet rises over the bottom of the screen (up to about half of it for a header's unit list) and the cell stays where it is; iOS's context menu moves its preview instead                                                                                                            |
| B30 | The document's floating menu opens over the document at full brightness, so its buttons and words compete with the text behind them (the user, 2026-12-04)                                                                                                                          | Its tap-outside layer (`document-actions-scrim`) is transparent                                                                                                                                                                                                                         |
| B31 | Before Android 14, a server on the network whose resolve fails once is never listed in Add a server until Android reports it lost and found again (a review, 2026-12-04)                                                                                                            | `found()` marks the name as seen and returns early for it ever after; `onResolveFailed` only moved on. A failure can be passing, or `FAILURE_ALREADY_ACTIVE` while a stopped browse's resolve, which cannot be cancelled before Android 14, is still running                            |
| B32 | Leaving Add a server just after opening it can leave discovery running, its listener registered (a review)                                                                                                                                                                          | `stop()` stopped discovery only once `onDiscoveryStarted` had set `discovering`, in a posted block that is dropped once the browse is stopped                                                                                                                                           |
| B33 | Choosing a header's Change unit dims the header with the rest of the screen until the unit list has placed it again (a review)                                                                                                                                                      | A choice calls `setShown(null)` and then the submenu's `show`, whose state updater saw that queued null, so the carried hole was always null                                                                                                                                            |
| B34 | A cell its list covers at the end of a document stays dimmed with everything else for about half a second before it is picked out (a review)                                                                                                                                        | The document was asked to scroll though it could not, and the host waits up to 30 frames for a cell that never moves                                                                                                                                                                    |
| B35 | On Android 13 and later, a server seen on two networks at once (Wi-Fi and Ethernet) drops off the list when one of them loses it (a review)                                                                                                                                         | Android finds and loses a service once per network (`NsdManager.discoverServices`: "When a service was found on a network that disconnects, `onServiceLost` will be called"); the module kept one entry per name and removed it at the first loss                                       |
| B36 | A window size change (split screen, a fold) while a table cell's list is open leaves the ring where the cell was (a review)                                                                                                                                                         | The hole is measured once, as the list opens                                                                                                                                                                                                                                            |

Worked in that test: the setup screen, the sample server, folder listings, moving between
screens, document text, callouts, task lists, highlighted code, tables, charts, comment
highlights and the comments sheet with a thread in it.

Not tested: a real server (pairing by code, by address, plain HTTP on a LAN or a tailnet), the
camera scanner, Tailscale, dark appearance, the diagram's full screen view, the keyboard over
the comments sheet, the system back gesture, a release build.

## Requirements

"The reader" is a person using the app on an Android phone. "The iPhone reader" is a person
using it on an iPhone or iPad.

### User requirements

| ID  | Requirement                                                                                                                                             | Priority |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| U1  | The reader shall be able to open the app and reach each of its four tabs without an error screen.                                                       | P0       |
| U2  | The reader shall be able to read every line of every screen: no content is drawn under the status bar, the header or the tab bar.                       | P0       |
| U3  | The reader shall be able to tell the four tabs apart by an icon and a label on each.                                                                    | P0       |
| U4  | The reader shall be able to use every header action the iPhone reader has, each shown as an icon or a label.                                            | P0       |
| U5  | The reader shall be able to choose a folder's sort order.                                                                                               | P0       |
| U6  | The reader shall be able to open, from a touch and hold on a table cell, the same actions the iPhone reader gets without the native menu.               | P0       |
| U7  | The reader shall be able to see a Mermaid block as a drawn diagram.                                                                                     | P0       |
| U8  | The reader shall be able to open a diagram full screen, zoom it, change its layout and close it.                                                        | P0       |
| U9  | The reader shall be able to pair with a server by its address over plain HTTP on the local network.                                                     | P0       |
| U10 | The reader shall be able to pair with a server by scanning its pairing code.                                                                            | P0       |
| U11 | The reader shall be able to read every screen in the dark appearance with the same contrast as in the light one.                                        | P0       |
| U12 | The reader shall be able to go back from any screen, and close any sheet, with the system back gesture.                                                 | P0       |
| U13 | The reader shall be able to type a reply in the comments sheet and see the reply field above the keyboard.                                              | P0       |
| U14 | The reader shall be asked for no permission at launch in a release build.                                                                               | P0       |
| U15 | The reader shall be able to select text in a paragraph and start a comment thread on it.                                                                | P1       |
| U16 | The reader shall be able to copy selected text.                                                                                                         | P1       |
| U17 | The reader shall be able to see the servers on their Wi-Fi network listed in Add a server.                                                              | P1       |
| U18 | The iPhone reader shall see no change on any screen.                                                                                                    | P0       |
| U19 | The reader shall be able to open a document's comments and its table of contents from a floating button at the bottom right of the document.            | P0       |
| U20 | The reader shall be able to close the floating menu by tapping outside it, with the back gesture, by tapping its button again or by choosing an action. | P0       |
| U21 | The reader shall be able to reach each of the floating menu's buttons with TalkBack, hear what each does, and hear whether the menu is open.            | P1       |
| U22 | The reader shall be able to scroll a document's last line clear of the floating button.                                                                 | P0       |
| U23 | The reader shall feel one haptic tick when a touch and hold on a table cell opens its list.                                                             | P1       |
| U24 | The reader shall be able to see which table cell a list is about: the cell stays bright and marked while the rest of the screen is dimmed.              | P1       |
| U25 | The reader shall see the document dimmed behind the floating menu while it is open.                                                                     | P1       |

### System requirements

| ID   | Requirement                                                                                                                                                                                                                                                                                                                                                                                           | Traces to  |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| S1   | `yarn mobile expo run:android` shall build the app and open it on an emulator with no red error screen and no native crash in `adb logcat -b crash`.                                                                                                                                                                                                                                                  | U1         |
| S2   | Opening `sample-server/01-example-plan.mdx` shall leave the app's process running.                                                                                                                                                                                                                                                                                                                    | U1, U7     |
| S3   | On each screen, the top of the first content element shall be at or below the bottom of the header when the screen is scrolled to its top.                                                                                                                                                                                                                                                            | U2         |
| S4   | On each screen, the last content element shall be scrollable to above the tab bar and the system navigation bar.                                                                                                                                                                                                                                                                                      | U2         |
| S5   | The tab bar shall show an icon and a label for Library, Search, Servers and Settings, selected or not.                                                                                                                                                                                                                                                                                                | U3         |
| S5a  | The tab bar shall use the app's theme colours (surface, text and accent tokens from `@mdxserve/ui`) in both appearances, and every tab's icon and label shall have a contrast of at least 4.5:1 against what is behind it, selected or not.                                                                                                                                                           | U3, U11    |
| S6   | Every `Stack.Toolbar` item shall be visible on Android and run the same handler as on iOS.                                                                                                                                                                                                                                                                                                            | U4         |
| S7   | Metro shall log no "requires an ImageSourcePropType icon" warning on any screen.                                                                                                                                                                                                                                                                                                                      | U4         |
| S8   | No code path on Android shall call `ActionSheetIOS`.                                                                                                                                                                                                                                                                                                                                                  | U5, U6, U8 |
| S9   | The sort button, the diagram layout control and a touch and hold on a table cell shall each open a list of the same items the iOS action sheet shows.                                                                                                                                                                                                                                                 | U5, U6, U8 |
| S10  | The diagram WebView shall draw the example plan's flowchart on Android under the page's existing Content-Security-Policy rules: scripts by hash, no network.                                                                                                                                                                                                                                          | U7         |
| S11  | The Android build shall allow plain HTTP to the hosts the iOS build allows: local addresses, `.local` names, `*.ts.net`, 100.64.0.0/10 and `fd7a:115c:a1e0::/48`.                                                                                                                                                                                                                                     | U9         |
| S11a | Android's difference from S11, recorded: its network security config names hosts but not address ranges, so the build allows plain HTTP to any host (`usesCleartextTraffic`), wider than iOS; the app still warns before plain HTTP to another machine.                                                                                                                                               | U9         |
| S12  | The Android build shall declare only the permissions it uses, each with the reason recorded in `app.config.ts`.                                                                                                                                                                                                                                                                                       | U14        |
| S12a | Local network access needs no declared permission while the app targets Android 16 or earlier; Android 17 grants it to such an app, a reader can turn it off (Nearby devices), and Add a server then says so. Once the app targets Android 17, it declares `ACCESS_LOCAL_NETWORK` and asks for it on opening Add a server.                                                                            | U14, U17   |
| S13  | Every theme token shall resolve in the dark appearance on Android: no screen shows light surfaces when the system is dark.                                                                                                                                                                                                                                                                            | U11        |
| S14  | The app shall draw edge to edge with status bar and navigation bar icons that contrast with the surface behind them in both appearances.                                                                                                                                                                                                                                                              | U2, U11    |
| S15  | An Android local module shall follow the rule of the Swift ones: `index.ts` looks it up with `requireOptionalNativeModule` and exports null when it is absent.                                                                                                                                                                                                                                        | U15, U17   |
| S16  | The same JavaScript bundle shall run in Expo Go on Android, with the behaviour from before each local module.                                                                                                                                                                                                                                                                                         | U15, U17   |
| S17  | No file under `apps/mobile/modules/*/ios/` shall change.                                                                                                                                                                                                                                                                                                                                              | U18        |
| S18  | Every change that affects iOS at run time shall be behind a platform check or in a platform file (`Name.android.tsx`).                                                                                                                                                                                                                                                                                | U18        |
| S19  | `yarn mobile test`, `yarn mobile typecheck`, `yarn mobile doctor`, `yarn lint`, `yarn deadcode` and `yarn mobile expo export --platform ios` shall pass.                                                                                                                                                                                                                                              | U18        |
| S20  | The `Mobile` CI job shall also bundle the app for Android (`yarn mobile expo export --platform android`).                                                                                                                                                                                                                                                                                             | U1         |
| S21  | On Android an open document shall show a floating action button at the bottom right, above the tab bar and the system navigation bar, in `surface-accent` in both appearances, with lucide `menu` when closed and `x` when open (C5).                                                                                                                                                                 | U19        |
| S22  | A tap on it shall show, upward from it, two smaller buttons with their words beside them: Comments (`message-square-text`) and Table of contents (`list`), each calling the handler the iOS header button calls and shown under the same rules. With only one of them, the button is that action: its icon, its label, and a tap opens it.                                                            | U19        |
| S23  | The menu shall close on a tap outside it, on the back gesture (which then goes no further), on a second tap of the button, and when an action runs.                                                                                                                                                                                                                                                   | U20, U12   |
| S24  | The button shall be a labelled accessibility button that reports its expanded state, and each action a labelled button.                                                                                                                                                                                                                                                                               | U21        |
| S25  | The button shall not show while the comments or Contents sheet, an action sheet, the diagram's full screen view or the keyboard is up.                                                                                                                                                                                                                                                                | U19        |
| S26  | A document's bottom padding shall let its last content scroll above the button.                                                                                                                                                                                                                                                                                                                       | U22, S4    |
| S27  | On Android the document's header shall show no Comments or Contents button, and keep the back arrow, the wordmark and the server's name; on iOS it shows both and no floating button. The diagram's full screen view keeps its header buttons.                                                                                                                                                        | U4, U18    |
| S28  | On Android a touch and hold on a table body cell or header that opens its list shall call `View.performHapticFeedback` with `LONG_PRESS` once (expo-haptics' `performAndroidHapticsAsync`, no `VIBRATE` permission); a long press that opens nothing, and a submenu's second list, shall not.                                                                                                         | U23        |
| S29  | While a table cell's list is open on Android the screen outside the cell shall be covered by the theme's `--scrim` (the header and the status bar included), the cell drawn as it is inside an accent ring (`border-accent`), and the sheet shall draw no scrim of its own. Lists about no view (the sort button, the diagram layout control) keep Material's scrim.                                  | U24        |
| S30  | The dimmed area's hole shall be the part of the cell on screen: its box cut by its table's sideways scroller and the document's list, so a cell partly scrolled out or under the header is marked where it shows.                                                                                                                                                                                     | U24        |
| S31  | Closing the list by a choice, a tap outside, a swipe or back shall remove the scrim and the ring in the same frame as the sheet; nothing drawn for it shall take a touch, and table scrolling with the list closed is unchanged.                                                                                                                                                                      | U24, U12   |
| S31a | When the open sheet would cover the cell, the document shall scroll by as little as puts the cell's bottom 12 dp above the sheet's top, never taking its top above the document's top edge; immediately with reduced motion. The ring shall be drawn only once the cell has come to rest. A cell clear of the sheet moves nothing; the document stays where it was scrolled to after the list closes. | U24        |
| S32  | While the floating menu is open, the document's content behind it shall be covered by the same `--scrim` as S29 (one class, `SCRIM` in `src/scrim.ts`), from the header's bottom down, fading in and out with the menu, with the button, the small buttons and their words above it; closed, nothing covers the document. A tap on it closes the menu, as do back, the button and a choice.           | U25, U20   |

### Constraints

- C1. The work is one branch, `android-compat`, and one pull request. One commit per task below.
- C2. iOS behaviour does not change (U18). The App Store screenshots are not recaptured for
  this work, so a change the iPhone reader can see is a defect.
- C3. A new package must be one Expo Go ships (Expo SDK 58's `bundledNativeModules.json`), and
  no config plugin may need a native build to keep Expo Go working (`AGENTS.md`, Working on the
  app).
- C4. The diagram WebView loads only `assets/generated/diagram.html`, which is never committed.
- C5. Icons on Android come from the icon set the app already draws (`lucide-react-native`,
  through `@mdxserve/ui/primitives/Icon`) where an image is needed, so both platforms show the
  same shapes where iOS does not use an SF Symbol.
- C6. `apps/mobile/android/` is generated and gitignored. Never commit it.
- C7. No screenshot is committed. Screenshots for the pull request are uploaded to GitHub.

### Out of scope

- A Google Play listing, its screenshots, an EAS `android` build profile and any `eas build` or
  `eas submit` run. They follow in their own pull request once this one is merged.
- Tablets and foldables on Android.
- A native context menu on table cells (the iOS `modules/context-menu`). U6 asks for the
  action list only.

## Tools

- The Android toolchain is on the external drive: `source "/Volumes/External flash/android/env.sh"`
  sets the JDK, the SDK and `adb`. Never install another SDK or JDK.
- The emulator runs under `oxmgr` as `mdxserve-android-emulator` (AVD `mdxserve`). Metro and the
  development build run as `mdxserve-android-run` (`yarn mobile expo run:android`). Check
  `oxmgr list` before starting either. A JavaScript change reaches the app by fast refresh; a
  new native dependency, a change to `app.config.ts` or a new local module needs
  `oxmgr restart mdxserve-android-run`, which rebuilds (about 4 minutes). With a phone also on
  adb, `expo run:android` picks the phone: the process runs with `ANDROID_SERIAL=emulator-5554`
  and `--device mdxserve` (the AVD's name) so it always builds and installs on the emulator.
- Drive the emulator with `adb shell input tap|swipe|keyevent`, read the screen with
  `adb exec-out screencap -p`, and read errors from `adb logcat -b crash` and the Metro log
  (`oxmgr logs mdxserve-android-run`). `adb shell cmd uimode night yes|no` switches the
  appearance. Keep screenshots in `/tmp/android-shots/`.
- From the emulator, the Mac's loopback is `10.0.2.2`. A real server for T8 is `yarn dev`
  through `oxmgr` (`AGENTS.md`).

## Tasks

Do the tasks in order, one at a time. For each: make the change, check its "Done when" on the
emulator, run `yarn mobile typecheck` and the tests that cover the files touched, tick the task,
add a Changelog line, commit, and stop to report. Report what was changed, what was checked and
how, and anything found that this document does not list. Add a new finding to the bug table
and to Tasks before fixing it.

- [x] **T1. Launch (B1, B2).** Keep `@expo/ui` as a dependency at the version Expo SDK 58 pins
      and confirm C3. Fix `dataDetectorTypes` so both platforms get a valid value. The scratch
      edit in the working tree (`dataDetectorTypes={["none"]}`) is a guess: confirm what iOS and
      Android each take. Done when: S1, S2.
- [x] **T2. Header and status bar (B3).** Done when: S3 and S4 hold on every route under
      `app/`, in both appearances, and iOS is unchanged (S18).
- [x] **T3. Tab bar (B4).** Done when: S5, S5a.
- [x] **T4. Header actions (B5, B13).** Done when: S6, S7, C5, and the wordmark shows at the
      leading edge of the header on every tab's screens.
- [x] **T5. Action lists (B6, B7, B8).** One Android replacement for the three `ActionSheetIOS`
      call sites. Done when: S8, S9.
- [x] **T6. Diagrams (B9).** Find why the page fails in Android's WebView, fix it, then check
      the full screen view (`app/diagram.tsx`): zoom, layout, close. Done when: S10, U8.
- [x] **T7. Appearance, system bars, back, keyboard (B14, B15, B16, B17).** Go through every screen in the dark
      appearance. Check the back gesture on each screen and sheet, and the reply field over the
      keyboard. Done when: S13, S14, U12, U13.
- [x] **T7a. Sheets: reply field and grabber (B18, B19).** B18: with a thread long enough to
      overflow, at every sheet height, the reply field is fully on screen and the thread scrolls
      above it, with and without the keyboard. B19: each sheet shows a grabber in the theme's
      colour on Android, and whether dragging resizes it is stated. B19 done; B18 left open
      (its cause, below, puts it on iOS too).
- [x] **T8. A real server and permissions (B12).** Pair with a `yarn dev` server by address
      over plain HTTP and by pairing code. Check the camera scanner opens and asks for the
      camera with the app's own text. Find what asks for nearby devices and whether a release
      variant asks too (`yarn mobile expo run:android --variant release`). Check live updates
      reach an open document. Done when: S11, S12, U9, U10, U14.
- [x] **T9. Servers on this network (B11).** An Android implementation of
      `modules/bonjour-browser` with the same events as the Swift one. Done when: U17, S15, S16.
- [x] **T9a. Launch screen (B20).** Done when: the lockup shows whole on the launch screen in both
      appearances.
- [x] **T10. Select, copy, comment (B10).** An Android implementation of
      `modules/selectable-text` that takes the same `runs` format, with Copy and Comment.
      Done when: U15, U16, S15, S16.
      Approach: the same module name, `runsFormat` (2), props and events as the Swift view, so
      nothing above `index.ts` forks. An `ExpoView` holding an `AppCompatTextView` with
      `setTextIsSelectable(true)` and a `SpannableStringBuilder` built as React Native builds a
      `Text` on Android: faces from React Native's own `ReactFontManager` (so the view resolves a
      family exactly as `Text` does), sizes and line height in px from `fontScale`, React
      Native's line height rule (leading split above and below) and letter spacing in ems,
      `BackgroundColorSpan` for highlights, a rounded box drawn under a chip from the code
      face's ascent to descent, lifted as `chipLift`. Sizing as on iOS: JavaScript keeps its
      hidden `Text` twin for the row's height and the view reports `onTextSize` (its text's
      height at its width; for code, the unwrapped longest line and all lines). Selection: a
      custom `ActionMode.Callback` that keeps Copy, adds Comment when `commentTitle` is set,
      and removes every other item on create and prepare; Copy from code puts plain text on
      the clipboard; one selection at a time across blocks. Taps on pressable runs report
      `onPressRun` when no selection was showing. Headings are accessibility headings and the
      `actions` are accessibility actions.
- [x] **T10a. Fonts and chips (B21, B22, B23).** Done when: Android draws the app's typefaces at
      their weights in `Text` and in the selectable view, chips in `Text` sit on the line, and a
      code block keeps its scroll position when a selection starts.
- [x] **T10c. A floating menu for a document's actions (B26).** Asked by the user after T10a,
      so it comes before T10b. Done when: S21 to S27, in both appearances.
- [x] **T10b. Font scale and focus scrolling (B24, B25).** Done when: at 130% system font size
      the selectable view and its `Text` twin break lines alike, and starting a selection anywhere
      in the document moves nothing.
- [ ] **T10d. Line breaks at a raised font size (B27).** Open: decide whether to pursue (the
      twin's layout, or the native view taking the twin's line breaks) or accept.
- [x] **T11. Checks and docs.** Add the Android bundle to the `Mobile` CI job. Update
      `AGENTS.md` (Working on the app) with how to build and run on Android and what differs
      from iOS. Run everything in S19. Done when: S19, S20.
- [x] **T12. A table cell's list: haptic, dimming and focus (B28).** Asked by the user after
      trying the app on a phone. Done when: S28 to S31 in both appearances, on a body cell, a
      header, a cell in a sideways-scrolled table, a cell partly under the header and one low on
      the screen; iOS unchanged (S18).
- [x] **T13. A scrim under the floating menu (B30).** Asked by the user after T12. Done when:
      S32 in both appearances, and what the scrim cannot cover is recorded.
- [x] **T12a. A cell under its own list (B29).** The user asked for it fixed. Done when, on
      Android, the held cell is above its list whenever the list is open (a body cell, a header,
      the unit submenu), in both appearances, scrolling the document as little as it can; iOS
      unchanged.

- [x] **T14. Pre-merge review (B31 to B36).** Fix the review's confirmed findings:
  - [x] Debug logging left in `ActionSheetHost.android.tsx` (`TMPPLACE`, `TMPHEIGHT`): deleted;
        nothing else in the branch's diff (`console.`, `TMP`, `Log.d`, `println`).
  - [x] B31: a failed resolve is tried again, twice, after 1 s and 2 s; then forgotten.
  - [x] B32: discovery is stopped whenever `discoverServices` took the listener.
  - [x] B33: a submenu's list keeps the cell picked out until it places it again.
  - [x] B34: `keepAbove` says whether it asked for a scroll and stops at the document's end; a
        cell it cannot move is picked out at once.
  - [x] Whether the floating menu's scrim leaves an undimmed band below the header: measured, it
        does not; the comment says why.
  - [x] B36: the cell is placed again when the window changes size.
  - [ ] The document behind the floating menu's scrim stays reachable by TalkBack: not a one-prop
        change, left (Changelog).
  - [x] The spotlight tests restore real timers in `afterEach`.
  - [x] Comments naming the removed component gallery corrected.
  - [x] The T1 Changelog line on `@expo/ui`'s version made accurate.
  - [x] B35: checked against Android's documentation, real, fixed.

### Open for the user

Decisions:

- B16: a checked item in a header menu (Search's server filter) is Material's light lavender,
  in the dark appearance too. No fix keeps `isOn`: expo-router's toolbar takes no colours for it.
- S11a: Android allows plain HTTP to any host (`usesCleartextTraffic`), wider than iOS's local
  and tailnet exceptions. Accept, or find a narrower setting.
- The diagram's full screen view on Android has both the header's back arrow and its Done
  item, which do the same thing. Keep both, or drop one on Android.
- B27 (T10d): at 130% font size 7 of 75 blocks break lines elsewhere than their `Text` twin,
  3 a line taller. Pursue or accept.
- B18 is the same on iOS and out of scope here.

Not verified on Android in any task:

- TalkBack speech (the accessibility tree has the labels, headings, actions and expanded
  state).
- A pinch to zoom a diagram (adb has no two-finger input).
- Scanning a real pairing code with the camera (the AVD's camera is emulated).
- Pairing by a tailnet address, and Tailscale generally.
- Servers on this network on Android 13 and older (`resolveService`, one at a time), and so B31's
  retry: the emulator runs Android 17.
- A server on two networks at once (B35).
- With the floating menu open, TalkBack still reaches the document behind the scrim.
- Expo Go on Android (S16 is checked by the module lookup returning null, not in Expo Go).
- A highlight in code drawn by the selectable view.
- The cell menu's haptic on a phone: the emulator records the call
  (`dumpsys vibrator_manager`: `performHapticFeedback(constant=0)` from the app) but cannot be felt.

Found in T14, predating this branch: `DocumentSelection.onHeights` (`src/selection/`) has had no
caller since the component gallery became the sample server's Developer checks (#169). Its
comment now says so; deleting it is left for a change of its own.

## Changelog

- 2026-12-04: First Android build and emulator test; this document written. `@expo/ui` added
  and `dataDetectorTypes` edited in the working tree to get past B1 and B2, not yet committed.
- 2026-12-04: T1 done. `@expo/ui` pinned to `~58.0.29`, the version installed `expo` 58.0.26
  pins: `expo install` had picked `~58.1.0` from the online SDK list, which the offline
  `yarn mobile doctor` in CI rejects. (Later made the exact `58.0.30`, the version installed,
  which satisfies that pin: `yarn constraints` requires exact versions.) It is in `bundledNativeModules.json` and no config plugin
  is added (C3); only expo-router's `*.android.js` files load it. `dataDetectorTypes` is now
  `["none"]`: Android's native setter takes an array, and `WebView.ios.tsx` already wraps a
  string in one, so iOS gets the same native value as before.
- 2026-12-04: T2 done. On Android the tab stacks' bar is opaque (`headerTransparent` false)
  with a plain `surface-page` background, so every screen starts below it; iOS keeps the
  transparent bar and `BarBackground` (`CONTENT_UNDER_BAR` in `src/header.tsx`). The document's
  `revealRow` leaves out the bar's height where the list does not run under it. Checked in both
  appearances: the Library, a folder, a document, Search and a search result, Servers and a
  server, Add a server, Add manually, Scan, `/open-link`, Settings, Tailscale, Tables, About
  and the comments sheet at half height. Not reached: the Contents sheet (its header item is
  B5), the diagram full screen view (B9), pair and pair-open (a real server, T8). Found B13 and
  B14.
- 2026-12-04: S5a added (the tab bar in the theme's colours, readable selected or not). T3
  done. On Android each tab shows the lucide glyph the app draws (`library-big`, `search`,
  `server`, `settings`), rendered by `yarn mobile icon` into `assets/tabs/` at 1x, 2x and 3x
  and passed as the icon's `src`; iOS keeps its SF Symbols, which take precedence there. The
  bar is `surface-page`, the selected tab `text-accent` on a `surface-accent-soft` indicator,
  the others `text-muted`, every label shown; none of it is passed on iOS. Contrast measured
  from the device's pixels: light 5.0:1 (selected on its indicator), 5.4:1 and 6.2:1; dark
  7.1:1, 9.5:1 and 7.9:1. Found B15, and the `ERR_ACCESS_DENIED` behind B9.
- 2026-12-04: T4 done. Each toolbar item's `icon` is `toolbarIcon(sfSymbol, lucideGlyph)`
  (`src/toolbar.ts`): the SF Symbol on iOS, on Android a lucide PNG that `yarn mobile icon`
  renders into `assets/toolbar/`. On Android each `Stack.Toolbar` also takes the theme's
  colours (`useToolbarColours`): items in `text-heading`, menus on `surface-raised`, each
  item's container in the bar's own colour. The wordmark is the `headerLeft` on Android, which
  draws no `unstable_headerLeftItems`. Checked in both appearances: Add server opens Add, the
  Search filter menu opens and filters, a document's Comments and Contents open their sheets,
  and a Contents entry scrolls its heading to just below the header. The diagram's full screen
  items are not reached until B9 is fixed (T6). Found B16 and B17.
- 2026-12-04: T5 done. The three `ActionSheetIOS` call sites call `useActionSheet()`
  (`src/action-sheet/`), which on iOS calls `ActionSheetIOS` as before. On Android the root's
  `ActionSheetHost.android.tsx` shows the same options in `@expo/ui`'s Material
  `ModalBottomSheet`, in the theme's colours, with no Cancel row: a swipe, a tap outside or the
  back gesture cancels. `CellMenu` no longer returns the bare cell off iOS. Checked in both
  appearances: the sort sheet marks the current order and a choice moves the mark (the sample
  folder's files share one modification time, so the order itself does not change); a body
  cell's sheet copies (12000 pasted back) and comments (the composer opens on the cell); a
  header's sheet sorts, and Change unit opens its second sheet and changes the unit. The
  diagram's layout control is not reached until B9 is fixed (T6). Every toolbar glyph has a
  call site, so none was removed.
- 2026-12-04: T6 done. Cause of B9: react-native-webview turns Android's `allowFileAccess` off
  by default, so the WebView refused its own `file://` page (`net::ERR_ACCESS_DENIED`); iOS
  reads it through `allowingReadAccessToURL`. `DiagramWebView` now sets `allowFileAccess` on
  Android only. Every other setting is unchanged: `allowFileAccessFromFileURLs` and
  `allowUniversalAccessFromFileURLs` stay off, so the page's scripts reach no other file; its
  policy allows no network; `allowsNavigation` still allows only the page's own URI (C4).
  Checked in both appearances: the plan's flowchart draws, the picture/source switch and the
  layout control (the T5 sheet) work, Try again draws again after a failure; the full screen
  view opens from the block, below its bar, and its zoom in, reset, zoom out, layout menu and
  Done work, a drag pans, the back gesture closes it. Not checked: a pinch (adb has no
  two-finger input).
- 2026-12-04: T7 done, B16 left open. B14: About names a non-device "Emulator" on Android,
  "Simulator" on iOS. B15: `TextField` and `SearchField` take the theme's `text-subtle`
  placeholder colour on Android (`usePlaceholderColour`). B17: the Contents sheet starts with its
  title on Android. Checked in the dark appearance: the four tabs, a folder, the plan, the
  Diagrams and API explorer documents, Search with results, Servers, a server, Add a server,
  Add manually, Settings, About and the opening, the comments sheet at half and full height,
  the Contents sheet, the action sheet, the diagram full screen. The system bars contrast in
  both appearances. Back closes the keyboard, then the sheet or menu, then each pushed screen,
  one at a time; at a tab's root it goes to the Library tab, and at the Library's root it
  leaves the app (NativeTabs' default). The reply field stays above the keyboard at half and at
  full height, and a reply to the sample server is kept on the phone and shown at once. The
  comments sheet does not move with a drag on its top edge, but a swipe on its content lifts it
  to full height. B16: expo-router builds the header menu's Compose `Host` itself and passes no
  colour scheme or colours, and `MenuAction` takes no selected colours, so a checked item is
  Material's light lavender even in the dark appearance (also with the app started in dark).
  No fix keeps `isOn`; it is left open for a decision.
- 2026-12-04: T7a. B19 done: both sheets draw a grabber on Android (`src/sheet-grabber.tsx`),
  Material's 32 by 4 dp handle in `text-subtle`, 14 dp down, since a drag from the sheet's top
  12 dp does not start (measured with adb: from 12.5 dp down a drag lifts the sheet to full height
  and a drag down closes it; a very fast one sometimes does nothing). The Contents title clears
  it. B18 left open: its cause is not Android. The sheet is laid out at its own height
  (`comments-sheet` [0,1212][1080,2424] at half height) and its list scrolls; the reply field is
  the last row of the active thread inside that list (`ThreadView`), so a long thread pushes it
  down on iOS as well, and on Android a swipe up first lifts the sheet, as iOS does. Keeping it
  on screen at every height means pinning the field below the list, a layout change to both
  platforms (or an Android-only one), so it waits for a decision.
- 2026-12-04: B18 recorded as the same on iOS and out of scope; U13 holds as the reply field
  staying above the keyboard while typing.
- 2026-12-04: T8 done. S11: `app.config.ts` wraps the config in an Android-only manifest plugin
  (`withAndroidManifest`, `android:usesCleartextTraffic="true"`): Android names hosts but not
  ranges, so this is the narrowest setting that pairs by a LAN address, and it allows plain HTTP
  to any host, wider than iOS (S11a). `expo-build-properties` was tried and dropped: it writes iOS
  Podfile properties even with Android options only. `expo config --type introspect` gives the
  same iOS config before and after. Expo Go applies no app config plugin, so C3 holds. S12:
  `android.blockedPermissions` removes storage, overlay, vibration and biometric; the release APK
  asks for the camera, the internet, network and Wi-Fi state, and androidx's receiver permission
  only. B12: React Native's and expo-dev-launcher's debug-only code asks for
  `ACCESS_LOCAL_NETWORK` to reach Metro on Android 17; the release APK does not declare it
  (Android 17 still lists it as granted for the app, which targets SDK 36). Checked with a
  `yarn dev --auth code --host 0.0.0.0` server at the Mac's LAN address: pairing by a pairing
  link over plain HTTP in the debug build and in a release build; a document open from it updates
  when the file changes on the Mac. The release build (`expo run:android --variant release`,
  data cleared) starts without Metro and asks for nothing at launch, opens the sample server and
  draws the plan's diagram; the camera prompt comes when the scanner opens (Android's own text:
  `cameraPermission` is iOS only) and the preview shows the emulated camera's scene after a few
  seconds. Not checked: scanning a real code (this AVD's camera is `emulated`, not a virtual
  scene), a tailnet address.
- 2026-12-04: T9 done. `modules/bonjour-browser` has an Android implementation
  (`android/…/BonjourBrowserModule.kt`, `NsdManager`), with the Swift module's name, functions and
  events; `index.ts` lost only its iOS guard. Each service is resolved for its TXT record
  (`registerServiceInfoCallback` on Android 14 and later, one `resolveService` at a time before);
  Android does not resolve `.local` names, so the advert's `lan` origin gets the resolved IPv4
  address in its place, which `found.ts` already accepts when private. A refused local network
  permission reads as `denied`; Add a server's link then says "Allow Nearby devices" on Android.
  Checked on the emulator with a `yarn dev` server advertising: it is listed with its LAN address
  and paired (by the pairing link as an app link, since the emulator cannot scan); with the
  permission refused, the app still reaches Metro and the server by IP (not enforced at this
  target) but discovery fails and reads as refused. Found B20.
- 2026-12-04: T9a done. Android's launch image is the lockup's square with the tile alone
  (`assets/opening-mark.png`, rendered by `yarn mobile icon` at 4x, covered by
  tests/app-icon.test.ts), set through `expo-splash-screen`'s `android` options for both
  appearances; the tile, 93 dp from the centre at most, fits Android's circle. On Android a cold
  start's opening starts without the wordmark (`OpeningOverlay`'s `withWordmark`); iOS and a
  replay keep it. iOS's launch screen is unchanged: the `ios` section and the splash options of
  `expo config --type introspect` are identical, and `opening-light.png`/`opening-dark.png` came
  out byte for byte the same. Checked with screen recordings of cold starts in both appearances:
  nothing cropped; the opening's tile lands within a pixel of the launch screen's (x 203–337,
  y 494–628 of 540×1212). In this development build the dev client hides the launch screen
  itself while it downloads the bundle, so the direct hand-off is only seen in a release build,
  which was not rebuilt for this.
- 2026-12-04: T10 done. `modules/selectable-text` has an Android implementation
  (`android/…/SelectableTextModule.kt`, `SelectableTextView.kt`) with the Swift module's name,
  `runsFormat` 2, props and events; `index.ts` lost only its iOS guard (About now says "Module
  runs format 2, app writes 2"). A selectable `AppCompatTextView` built from the runs as React
  Native builds a `Text` on Android (its `ReactFontManager`, its line height rule, high-quality
  breaking); a chip is one span that draws its rounded box and code and takes the padding the
  runs give as letter spacing as its own width, so it never breaks inside; a custom selection
  callback leaves only Comment and Copy. Checked on the emulator, light and dark: a paragraph
  (Copy put exactly the selected words on the clipboard; Comment anchored a thread to "agent",
  which is then highlighted and opens on a tap), a heading, a list item, a quote, a code block
  (Comment and Copy; Copy is plain text) and a Mermaid source (Copy only), a selection across
  an emoji and a line break in the Selection check, a link tap. The plan, the Markdown tour and
  Builtin components match the `Text` fallback line for line at the same scroll positions,
  except where a chip sits: there the fallback draws an inline view and both the native view
  and its `Text` twin use the letter-spaced chip, as on iOS. Not checked: TalkBack (headings
  and actions are set), a font scale change, a highlight in code. Found B21, B22 and B23.
- 2026-12-04: T10a done. B21: on Android `src/fonts.ts` loads each family whole under the tokens'
  names ("Manrope", "JetBrains Mono") with its faces by weight (expo-font's family definitions,
  since 58.0.1, which build one multi-face `Typeface` and register it with `ReactFontManager`);
  iOS loads the same seven files by their own names as before. `Text`, text inputs, code and the
  selectable view (which asks `ReactFontManager` too) now draw Manrope and JetBrains Mono at
  400 to 800. B22: on Android `chipShift` moves a chip down by the code's descent less
  `chipLift`; iOS's arithmetic is unchanged. Measured on the Markdown tour: the fallback's chip
  baseline 2 px (half size) above the text's, the native view's 1 px; before, 9 px. B23: the
  code block's scroll view takes `scrollsChildToFocus={false}` on Android; a selection at either
  scroll position leaves the block where it was, and a swipe still scrolls it. Dragging a handle
  to the block's edge did not scroll it before the change either. Checked, light and dark: the
  plan, the Markdown tour and Builtin components drawn by the native view and by the `Text`
  fallback (module lookup returning null, not committed) have the same text lines at the top and
  at the end of each document, within a pixel; a tap on a comment highlight in a code block
  opens its thread. At 130% font size nothing clips, but the native view and `Text` differ
  (B24); found B25. Expo Go on Android needs an expo-font with family definitions (58.0.1 or
  later); without it the fonts fail to load and the system font stands in, as before.
- 2026-12-04: B26, U19 to U22, S21 to S27 and T10c added at the user's request; the user later
  asked for a hamburger (lucide `menu`) on the closed button, in place of a vertical ellipsis.
  T10c done. On Android `DocumentScreen` leaves Comments and Contents out of the header
  (`ACTIONS_IN_HEADER`) and draws `DocumentActions.android.tsx` over the document: a 56 dp button
  in `surface-accent`, 16 dp from the bottom right of the screen's content, above the tab bar,
  which opens two 40 dp buttons on `surface-raised` with their words beside them, rising in with
  reanimated (a fade only with reduced motion). The actions are the header's own handlers, hoisted
  into `contentsAction` and `commentsAction`. With one action (a document with no headings, or
  one without comments) the button is that action, since a menu of one is a tap wasted. It hides
  while the document is not focused (either sheet, the diagram's full screen view), under
  Android's action sheet (`ActionSheetShownContext`, which only `ActionSheetHost.android.tsx`
  sets) and while the keyboard is up; the document gets 56 dp more bottom padding there. Drawn with
  React Native views and the lucide glyphs `Icon` draws, not `@expo/ui`'s Compose
  `FloatingActionButton`: that is one button with an image icon in its own `Host`, with no speed
  dial (no menu, labels or scrim), so it would need image glyphs rendered for four icons and
  several Compose hosts laid out from React Native to give less than this does. The header's two
  buttons now exist on iOS only, so they take their SF Symbols directly, and the toolbar's
  `list` and `message-square-text` images, which no Android item draws any more, are removed.
  iOS: the header gets the same two items with the same symbols, labels and handlers
  (`toolbarIcon` returned the symbol there), `DocumentActions.tsx` draws nothing, the clearance is
  0, and nothing on iOS sets the action sheet context. Checked on the emulator, light and dark:
  the button shows a hamburger closed and a cross open; Comments and Table of contents open their
  sheets and close the menu; a tap outside, back (the document stays) and a second tap close it;
  the API explorer, with comments only, shows the comments button alone; the plan's last line
  clears the button; the button is absent under the cell menu's action sheet, the comments
  composer, the API explorer's filter keyboard and the diagram's full screen view (whose header
  buttons are unchanged) and comes back after each. Not checked: TalkBack speech itself (the
  accessibility tree has the labels; the expanded state is set through `aria-expanded`).
- 2026-12-04: T10b done, B27 found. B24's cause: React Native converts a `Text`'s font size,
  line height and letter spacing with `PixelUtil.toPixelFromSP` (`TypedValue.applyDimension` in
  sp), which Android 14 and later scale non-linearly, large sizes less (17 sp is 54.9 px at 130%
  on this Pixel, not 58.0); `SelectableTextView.kt` multiplied by `fontScale`, so it drew larger,
  headings most. Nothing in `@mdxserve/ui` caps scaling (no `maxFontSizeMultiplier` or
  `allowFontScaling`), and the runs carry unscaled points. The view now converts with
  `PixelUtil.toPixelFromSP` too, so at 100% it is the same arithmetic as before. A code block's
  height was `lines × line height × fontScale`, linear, which left a blank line's worth under
  short code at 130%: on Android the native view's reported height now replaces that first guess
  (`SelectableCode.tsx`); iOS keeps it. B25's cause, confirmed by setting the document list's
  `scrollsChildToFocus` off for a moment (the jump went away): the editor's long press asks the
  text view for focus, and `ReactScrollView.requestChildFocus` scrolls the whole view into sight.
  Fixed in the view, not the list, so a focused field in a document (the API explorer's filter)
  still scrolls into sight: `RunTextView.requestFocus` puts every ancestor's scroll position back
  before anything is drawn. Checked: a long press in a paragraph and a heading partly under the
  header moves nothing at 100% and 130% and selects the word under the finger; the document
  scrolls normally with a selection showing and the selection stays; a code block keeps its
  sideways position (B23); Copy (the clipboard shows the word) and Comment (the composer opens on
  it) in light and dark. Measured by logging both layouts' lines in the plan, the Markdown tour
  and Builtin components: at 100% the view and its twin break lines alike in 74 of 75 blocks (the
  75th, a line of long inline code, is the same arithmetic as before this change); at 130% in 68
  of 75, with the same heights in the plan and the tour and 3 blocks of Builtin components a line
  taller than the twin (B27). The headings B24 named now break alike.
- 2026-12-04: T11 done. S20: the `Mobile` job bundles for Android after iOS
  (`yarn mobile expo export --platform android`, into the runner's temp folder); it bundled
  locally. `apps/mobile/package.json` has `yarn mobile android` (`expo run:android`) beside
  `ios`. `AGENTS.md`, Working on the app, now covers Android: building and running it, the
  modules' Android sides and `runsFormat` in Kotlin, toolbar glyphs, the action sheet, the
  floating menu, the opaque header, fonts by family, `allowFileAccess`, the manifest settings,
  the launch image, `Name.android.tsx`, and the generated folders; it no longer describes a
  `src/gallery/` (the Developer checks replaced it). S19: `yarn mobile typecheck`,
  `EXPO_OFFLINE=1 yarn mobile doctor`, `yarn constraints`, `yarn deadcode`, oxlint and prettier
  on the branch's files, and the iOS export pass. `yarn mobile test`: 1271 of 1322 passed in the
  full run and the 51 others timed out at 20 s with the machine's load average at 43 (the
  emulator restarted under the same load); the 20 suites they were in pass, 279 of 279, with two
  workers. `yarn lint`, the repository-wide typecheck and `yarn test` are left to CI. Release
  build (`EXPO_PUBLIC_APP_VARIANT=release yarn mobile expo run:android --variant release`,
  data kept): cold starts recorded in light and dark go from the launch screen straight into the
  opening with no blank frame and nothing cropped, the tile at x 202–337, y 493–628 of 540×1212
  on the launch screen and in the opening until it animates; the Library has no Developer
  checks; the plan draws in Manrope and JetBrains Mono, the floating menu opens Table of
  contents, a long press selects a word with Comment and Copy (Copy put it on the clipboard,
  Comment opened the composer on it), and the plan's diagram draws and opens full screen. The
  development build was then put back (`oxmgr restart mdxserve-android-run`).
- 2026-12-04: B28, B29, U23, U24, S28 to S31, T12 and T12a added at the user's request. T12 done.
  Haptic: React Native's long press gives none on Android (no `performHapticFeedback` anywhere in
  React Native or the installed modules), so `expo-haptics` 58.0.8 (the version `expo` 58.0.26
  pins, in `bundledNativeModules.json`) is added and `src/haptics.android.ts` calls
  `performAndroidHapticsAsync(Long_Press)`, `View.performHapticFeedback`, which needs no
  permission; `VIBRATE` stays blocked (the merged manifest has none). `CellMenu` ticks in its long
  press only, so an empty cell (no menu) and a submenu's second list do not. iOS loads
  `src/haptics.ts`, which does nothing. A native rebuild was needed (on the emulator only).
  Dimming: the cause of the dimmed cell is the sheet's own scrim, drawn in the sheet's window
  over everything. Drawing a copy of the cell above it is impossible (React Native cannot draw
  into that window), so `useActionSheet()` takes an optional third argument, the view the list is
  about; with one, `ActionSheetHost.android.tsx` sets the sheet's `scrimColor` to transparent and
  draws its own scrim in the app's window: one view whose 4000 dp border reaches past the screen
  and whose rounded inside is the hole, so the cell shows as itself, with a 2 dp `border-accent`
  ring. The hole is measured once as the list opens (`getBoundingClientRect` on the cell and every
  ancestor, `subject-box.ts`). Being under the sheet's window, none of it takes a touch. The scrim
  fades in over 180 ms (none with reduced motion) and goes with the sheet. The sort button and the
  diagram layout control pass no view and keep Material's scrim: they are controls, not content,
  and nothing needs picking out. The table has no sticky header: a header cell is picked out
  where it scrolls to, as a body cell is. Checked on the emulator, light and dark: a body cell, a
  header, a header cell half outside a sideways-scrolled table (the hole stops at the table's
  edge), a cell half under the header (the hole stops at the header), a Markdown table's cell,
  the unit submenu (the scrim stays, no flash; but the header was dimmed with the rest until the
  second list placed it, B33), and closing by a choice (Copy put the value on
  the clipboard), a tap outside, a swipe down and back, after each of which the screen is as
  before and the table still scrolls sideways. Ten long presses gave ten `performHapticFeedback`
  calls from the app in `dumpsys vibrator_manager`. The tab bar is always under the sheet, so its
  dimming cannot be seen. Found B29: a cell low on the screen is under its own list.
- 2026-12-04: B30, U25, S32 and T13 added at the user's request. T13 done. The floating menu's
  tap-outside layer is now the app's scrim: an `Animated.View` in `SCRIM` (`src/scrim.ts`, the
  theme's `--scrim`, which the table cell's dimming now reads through the same constant) that
  fades in over 180 ms and out over 120 ms with the menu (a fade with reduced motion too), the
  `document-actions-scrim` press inside it. It is drawn inside the document screen, which runs up
  under the header: there the header's background is under it and its items above, so a scrim
  from the top dimmed the bar but not its arrow and words. It now starts at the header's height
  (`HeaderHeightContext`), so the header and the status bar stay whole and only the document is
  dimmed. The tab bar is outside the screen and stays bright; reaching it would mean drawing the
  menu at the app's root, so it is left. The words' `surface-raised` chips keep their border and
  elevation: in light the border is barely seen on the scrim, in dark it is what edges the chip.
  Checked on the emulator, light and dark: the scrim shows under the open menu with the buttons
  and words bright above it, a tap on it closes the menu, and nothing covers the document closed.
- 2026-12-04: T12a done (B29), at the user's request. The sheet's height is measured, not
  predicted: the sheet takes `onSizeChanged` (an `@expo/ui` modifier, no native change), which
  reports the height a few times as it lays out (406 then 352 dp for a header's list); the host
  takes the last one after 60 ms without a change. Material opens a sheet taller than half the
  screen at half height, so its top comes to rest at the screen's height less the smaller of the
  two. The item heights, title and navigation bar inset would have had to be copied from
  Material to predict it, and a wrapped option would break them. If no size arrives within
  500 ms the cell is picked out where it is. When the sheet would cover the cell, the host asks
  the subject's `keepAbove` (`SubjectScrollContext`, which `DocumentScreen` sets and `CellMenu`
  passes with the cell's view; the action sheet knows nothing of documents) to scroll the
  document by as little as puts the cell 12 dp above the sheet's top, never moving its top above
  the document's top edge; FlashList's `scrollToOffset`, animated unless reduced motion is on.
  While it scrolls the whole screen is dimmed, and the ring is drawn once the cell has moved and
  come to rest (`whenMoved`: the cell's top unchanged for three frames; a cell that has not moved
  within 30 frames, because the list is at its end, is picked out where it is). A submenu's
  taller list over the same cell scrolls again the same way. After the list closes the document
  stays where it was scrolled to: scrolling back would move what the reader just chose from, and
  it looked right. At the end of a document the list stops where it can and the cell's lowest
  part may stay under the sheet, with the ring drawn there. The document's bottom padding
  (32 dp plus the floating button's 56 dp) and a table's footer left room for every list in the
  sample documents: the last row of "Data tables" rose clear of its list. No table outside a
  document has a cell menu (the API explorer and the comments' cards set none), so nothing else
  changes. Checked on the emulator, light and dark: the bottom row of "Data tables" (moved up
  until 12 dp above the list), a cell whose bottom was a few dp above the list's top (moved just enough to leave the 12 dp), a header with room
  (nothing moved) and its unit submenu (moved 27 dp, the ring redrawn on the header where it came
  to rest), the last row of the last table at the document's end, and with the system's
  animations off (an immediate scroll).
- 2026-12-04: T14 done, from a pre-merge review; B31 to B36 added. The debug logging left in the
  action sheet host is gone, and the branch's diff has no other. Bonjour (one native rebuild,
  `BonjourBrowserModule.kt`): before Android 14 a failed resolve is queued again after 1 s, then
  2 s, cancelled by `stop()` or the server's loss, and after the second retry a server not yet
  listed is forgotten, so Android finding it again starts over (B31); a failed info callback
  registration on Android 14 and later is forgotten the same way. `stop()` stops discovery
  whenever `discoverServices` returned without throwing, not only once it reported started
  (B32). Each service is kept per network (`NsdServiceInfo.getNetwork`, Android 13 and later): it
  stays listed until every network has lost it, and when the network its TXT record came from
  loses it, it is followed or resolved again on another (B35). Action sheet: `show` reads the
  list last drawn from a ref, not from a state updater that saw the parent's queued close, so a
  submenu over the same cell keeps its ring until it places the cell again (B33); `keepAbove`
  returns whether it asked to scroll, and asks for no more than the distance to the document's
  end (its first item's offset, its items and its bottom padding, which match the scroll view's
  content height exactly on the emulator), so a cell it cannot move is picked out at once and the
  frames are waited only for a real scroll (B34); a window size change places the cell again,
  with the sheet's last height (B36). The floating menu's scrim, measured with the menu open
  (uiautomator): the layer it is drawn in spans [0,0][1080,2150], from the window's top under the
  opaque header, and `document-actions-dim` and `document-pane` are both [0,289][1080,2150]: the
  header (status bar included) is 289 px and the document starts below it. Pixels at x 540: 251
  (the header's page colour) down to y 288, 165 (dimmed) from y 289. No band; the comment now says
  why and a test holds the dim layer's top at `HeaderHeightContext`. Not done: hiding the document
  from TalkBack while the menu is open, since the menu's open state lives in `DocumentActions`
  and the pane in `DocumentScreen`, so it means lifting that state through a new prop, not one
  prop on the pane. Checked on the emulator (Android 17), light: Add a server lists a `yarn dev`
  server by its LAN address, and still does after leaving and coming back six times, twice
  leaving 0.3 s after opening; a header's list (ring at once, nothing to scroll), Change unit
  (the ring stayed on the header between the two lists and with the unit list open) and a unit
  change; a low cell (scrolled clear, ring where it came to rest); the last table's cell at the
  document's end under its list (no scroll asked, ring 2 ms after the sheet's height settled,
  read from a temporary log). Not checkable here: the Android 13-and-older resolve path (B31) and
  two networks at once (B35).
